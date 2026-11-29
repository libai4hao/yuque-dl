import { access, writeFile } from 'node:fs/promises'
import { stdout, env } from 'node:process'
import ora, { type Ora } from 'ora'
import mdImg from 'pull-md-img'
import mdToc from 'markdown-toc'

import { getDocsMdData } from '../api'
import { ARTICLE_CONTENT_TYPE, ARTICLE_CONTENT_MAP } from '../constant'
import { fixInlineCode, fixLatex, fixMarkdownImage, fixPath } from '../parse/fix'
import { parseSheet } from '../parse/sheet'
import { captureImageURL } from '../crypto'
import { formateDate, getMarkdownImageList, isValidDate, logger } from '../utils'

import type { DownloadArticleParams, DownloadArticleRes, IHandleMdDataOptions, IProgressItem } from '../types'
import { downloadAttachments } from './attachments'
import { downloadVideo } from './video'


/** 下载单篇文章 */
export async function downloadArticle(params: DownloadArticleParams): Promise<DownloadArticleRes> {
  const { articleInfo, progressBar, options, progressItem, oldProgressItem } = params
  const { token, key, convertMarkdownVideoLinks, hideFooter, ignoreImg, ignoreAttachments } = options
  const {
    bookId,
    itemUrl,
    savePath,
    saveFilePath,
    uuid,
    articleUrl,
    articleTitle,
    host,
    imageServiceDomains
  } = articleInfo
  const reqParams = {
    articleUrl: itemUrl,
    bookId,
    token,
    host,
    key,
  }
  let imageFailedCount = 0
  let skipWrite = false
  const { httpStatus, apiUrl, response } = await getDocsMdData(reqParams)

  updateProgressItemTime()
  const { needDownload, isUpdateDownload } = checkProgressItemUpdate(progressItem, oldProgressItem)

  // console.log('需要下载??', needDownload, articleUrl)
  if (!needDownload) {
    return {
      needDownload,
      isUpdateDownload,
      isDownloadFinish: true
    }
  }

  const contentType = response?.data?.type?.toLowerCase() as ARTICLE_CONTENT_TYPE
  let mdData = ''
  /** 浏览器直接访问拿到的源内容（html），图片修复/音视频/行内代码修正都要用 */
  let htmlData = ''
  let htmlDataLoaded = false
  /** 表格类型 */
  if (contentType === ARTICLE_CONTENT_TYPE.SHEET) {
    const {response} = await getDocsMdData(reqParams, false)
    try {
      const rawContent = response?.data?.content
      htmlData = rawContent ?? ''
      htmlDataLoaded = true
      const content = rawContent ? JSON.parse(rawContent) : {}
      const sheetData = content?.sheet
      mdData = sheetData ? parseSheet(sheetData) : ''
      // 表格类型默认忽略图片
      // ignoreImg = true
      // TODO 表格类型中插入图表 vessels字段
    } catch(e) {
      const notSupportType = ARTICLE_CONTENT_MAP.get(contentType)
      throw new Error(`download article Error: “${notSupportType}”解析错误 ${e}`)
    }
  } else if ([
      ARTICLE_CONTENT_TYPE.BOARD,
      ARTICLE_CONTENT_TYPE.TABLE
    ].includes(contentType)) {
    // 暂时不支持的文档类型
    const notSupportType = ARTICLE_CONTENT_MAP.get(contentType)
    throw new Error(`download article Error: 暂不支持“${notSupportType}”的文档`)
  } else if (typeof response?.data?.sourcecode !== 'string') {
    throw new Error(`download article Error: ${apiUrl}, http status ${httpStatus}`)
  } else {
    mdData = response.data.sourcecode
    // fix latex
    mdData = fixLatex(mdData)
  }
  const imgList = getMarkdownImageList(mdData)
  // fix md image url

  // 图片修复、音视频解析、行内代码修正都要这份内容；
  // 既不需要图片也不需要附件时省掉这次请求（表格类型上面已经拿过了）
  const needHtmlData =
    (imgList.length > 0 && !ignoreImg) ||
    !ignoreAttachments ||
    typeof ignoreAttachments === 'string'
  if (!htmlDataLoaded && needHtmlData) {
    const rawData = await getDocsMdData(reqParams, false)
    htmlData = rawData.response?.data?.content ?? ''
    htmlDataLoaded = true
  }

  // TODO: 待定 需不需要区分文档类型呢？
  if (imgList.length && !ignoreImg) {
    // 没图片的话不需要修复图片url 且 没有忽略图片下载
    // console.log('old', mdData)
    mdData = fixMarkdownImage(imgList, mdData, htmlData)
    // console.log('new', mdData)
  }

  const handleMdDataOptions = {
    toc: options.toc,
    articleTitle,
    articleUrl,
    articleUpdateTime: formateDate(response?.data?.content_updated_at ?? ''),
    convertMarkdownVideoLinks,
    hideFooter
  }

  const attachmentsErrInfo = []

  // 附件下载
  if (!ignoreAttachments || typeof ignoreAttachments === 'string') {
    try {
      progressBar.pause()
      console.log('')
      const resData = await downloadAttachments({
        mdData,
        savePath,
        attachmentsDir: `./attachments/${fixPath(uuid)}`,
        articleTitle,
        token,
        key,
        ignoreAttachments
      })
      mdData = resData.mdData
    } catch (e) {
      attachmentsErrInfo.push(`附件下载失败: ${e.message || 'unknown error'}`)
    } finally {
      progressBar.continue()
    }
  }


  // 音、视频下载
  if (!ignoreAttachments || typeof ignoreAttachments === 'string') {
    try {
      progressBar.pause()
      console.log('')
      const resData = await downloadVideo({
        mdData,
        htmlData,
        savePath,
        attachmentsDir: `./attachments/${fixPath(uuid)}`,
        articleTitle,
        token,
        key,
        host,
        ignoreAttachments
      })
      mdData = resData.mdData
    } catch (e) {
      attachmentsErrInfo.push(`音视频下载失败: ${e.message || 'unknown error'}`)
    } finally {
      progressBar.continue()
    }
  }
  // 行内代码修复只依赖 htmlData，必须在图片块之前完成：
  // 图片失败降级会提前落盘并跳过后续写入，晚做会让降级文件保留错误的代码转义
  mdData = fixInlineCode(mdData, htmlData)

  // 有图片 且 未忽略图片
  if (imgList.length && !ignoreImg) {
    progressBar.pause()
    let spinnerDiscardingStdin: Ora
    console.log('')
    if (env.NODE_ENV !== 'test') {
      spinnerDiscardingStdin = ora({
        text: `下载 "${articleTitle}" 的图片中...`,
        stream: stdout
      })
      spinnerDiscardingStdin.start()
    }
    let errorInfo = []
    let data = mdData
    try {
      const mdImgRes = await mdImg.run(mdData, {
        dist: savePath,
        imgDir: `./img/${uuid}`,
        isIgnoreConsole: true,
        errorStillReturn: true,
        referer: articleUrl || '',
        transform(url: string) {
          // 去除水印参数
          url = url.replace('x-oss-process=image%2Fwatermark%2C', '')
          return captureImageURL(url, imageServiceDomains)
        },
        // 默认设置图片下载超时3分钟
        timeout: 3 * 60 * 1000
      })
      errorInfo = mdImgRes.errorInfo
      data = mdImgRes.data
    } catch(e) {
      errorInfo = [e]
    }
    mdData = data
    const stopProgress = () => {
      if (spinnerDiscardingStdin) spinnerDiscardingStdin.stop()
      progressBar.continue()
    }

    if (errorInfo.length > 0) {
      const e = errorInfo[0]
      let errMessage = '图片下载失败(失败的以远程链接保存): '
      errMessage = e.url ? `${errMessage}${e.error?.message} ${e.url.slice(0, 20)}...` : `${errMessage}${e.message}`
      imageFailedCount = errorInfo.length
      // 已有成功文件时保留旧版本，避免把已经图片本地化的好版本覆盖降级
      const fileExists = await access(saveFilePath).then(() => true).catch(() => false)
      skipWrite = true
      if (!fileExists) {
        await writeFile(saveFilePath, handleMdData(mdData, handleMdDataOptions))
      }
      stopProgress()
      // 图片失败降级为告警：正文按远程链接保存、进度照写，不因一张图让整篇失败
      logger.warn(`图片未本地化 ${imageFailedCount} 张，已保留远程链接: 《${articleTitle}》 ${errMessage}`)
    }
    stopProgress()
  }

  // 更新单篇文档进度时间相关信息
  function updateProgressItemTime() {
    const createAt = response?.data?.created_at || ''
    const contentUpdatedAt = response?.data?.content_updated_at || ''
    const publishedAt = response?.data?.published_at || ''
    const firstPublishedAt = response?.data?.first_published_at || ''
    progressItem.createAt = createAt
    progressItem.contentUpdatedAt = contentUpdatedAt
    progressItem.publishedAt = publishedAt
    progressItem.firstPublishedAt = firstPublishedAt
  }

  try {
    if (!skipWrite) {
      await writeFile(saveFilePath, handleMdData(mdData, handleMdDataOptions))
    }
    // 把未本地化的图片张数记进进度：下次 --incremental 会据此重跑补图
    if (imageFailedCount > 0) {
      progressItem.imageFailed = imageFailedCount
    } else if (progressItem.imageFailed) {
      delete progressItem.imageFailed
    }
    // 保存后检查附件是否下载失败
    if (attachmentsErrInfo.length > 0) {
      throw new Error(attachmentsErrInfo[0])
    }
    return {
      needDownload,
      isUpdateDownload,
      isDownloadFinish: true,
      imageFailedCount
    }
  } catch(e) {
    throw new Error(`${e.message}`)
  }
}

function handleMdData (
  rawMdData: string,
  options: IHandleMdDataOptions,
): string {
  const {articleTitle, articleUrl, toc, convertMarkdownVideoLinks, hideFooter} = options
  let mdData = rawMdData

  /**
   * https://github.com/gxr404/yuque-dl/issues/46 ps: 还是不修改用户的源数据！ <br />
    // Close: https://github.com/gxr404/yuque-dl/issues/35
    // '| <br />- [x] xxx\n\n\nx|' ==> '| - [x] xxxx|'
    mdData = mdData.replace(/\|\s?<br \/>- \[(x|\s)\]([\s\S\n]*?)\|/gm, (text, $1, $2) => {
      return `| <br />- [${$1}]${$2}|`.replace(/\n/gm, '').replace(/<br(\s?)\/>/gm, '')
    })
    // '| <br />xxx<br /> xxx <br/> |' ==> '| xxx xxx  |'
    // '| <br /> | <br/> | <br/> | <br/> |' ==> '|  |  |  |  |'
    mdData = mdData.replace(/(\|?)(.*?)\|/gm,(text, $1, $2) => {
      return `${$1}${$2.replace(/<br(\s?)\/>/gm, '')}|`
    })
    mdData = mdData.replace(/<br(\s?)\/>/gm, '\n')
   */

  mdData = mdData.replace(/<a\b[^>]*?>(\s*?)<\/a>/gm, '')
  const  header = articleTitle ? `# ${articleTitle}\n\n` : ''
  // toc 目录添加
  let tocData = toc ? mdToc(mdData).content : ''
  if (tocData) tocData = `${tocData}\n\n---\n\n`

  let footer = ''
  if (!hideFooter) {
    footer = '\n\n'
    if (options.articleUpdateTime) {
      footer += `> 更新: ${options.articleUpdateTime}  \n`
    }
    if (articleUrl) {
      footer += `> 原文: <${articleUrl}>`
    }
  }

  mdData = `${header}${tocData}${mdData}${footer}`
  if (convertMarkdownVideoLinks) {
    mdData = handleVideoMd(mdData)
  }
  return mdData
}

/** 将video链接转化成html video */
function handleVideoMd(mdData: string) {
  return mdData.replace(/\[(.*?)\]\((.*?)\.(mp4|mp3)\)/gm, (match, alt, url, extType) => {
    const htmlTag = extType === 'mp3' ? 'audio' : 'video'
    return `<${htmlTag} controls width="800" alt="${alt}" src="${url + '.' + extType}"></${htmlTag}>`
  })
}

/** 检查当前是否是 是否增量下载 或者是否初次下载 */
function checkProgressItemUpdate(progressItem: IProgressItem, oldProgressItem?: IProgressItem) {
  const defaultRes =  {
    isFirstDownload: true,
    isUpdateDownload: false,
    needDownload: true
  }
  // 上次图片未本地化：时间戳不可比也要重跑，补完图后 imageFailed 归零
  if (oldProgressItem?.imageFailed && oldProgressItem.imageFailed > 0) {
    return {
      needDownload: true,
      isUpdateDownload: true,
      isFirstDownload: false
    }
  }
  if (!progressItem.contentUpdatedAt || !oldProgressItem || !oldProgressItem?.contentUpdatedAt) {
    return defaultRes
  }
  const currentUpdateDate = new Date(progressItem.contentUpdatedAt)
  const preUpdateDate = new Date(oldProgressItem.contentUpdatedAt)

  if (!isValidDate(currentUpdateDate) || !isValidDate(preUpdateDate)) {
    return defaultRes
  }

  if (currentUpdateDate.getTime() > preUpdateDate.getTime()) {
    return {
      needDownload: true,
      isUpdateDownload: true,
      isFirstDownload: false
    }
  } else if (currentUpdateDate.getTime() === preUpdateDate.getTime()) {
    return {
      needDownload: false,
      isUpdateDownload: false,
      isFirstDownload: false
    }
  }
  return defaultRes
}
