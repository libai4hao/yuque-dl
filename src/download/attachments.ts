import { stdout, env } from 'node:process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import ora from 'ora'

import { downloadFile, resolveInside } from './common'
import { safeFileName, escapeRegExp } from '../parse/fix'
import type { Attachments } from '../types/Attachments'

const mdUrlReg = /\[(.*?)\]\((.*?)\)/g
const AttachmentsReg = /\[(.*?)\]\((.*?\.yuque\.com\/attachments.*?)\)/

/** 自定义域企业版的附件 URL 不在 *.yuque.com 下，按知识库 host 动态扩展匹配 */
function getAttachmentsReg(host?: string) {
  if (!host) return AttachmentsReg
  const hostPart = escapeRegExp(host.replace(/^https?:\/\//, '').replace(/\/$/, ''))
  return new RegExp(`\\[(.*?)\\]\\((.*?(?:\\.yuque\\.com|${hostPart})\\/attachments.*?)\\)`)
}

export async function downloadAttachments(params: Attachments.IDownloadAttachments) {
  const {
    mdData,
    savePath,
    attachmentsDir,
    articleTitle,
    token,
    key,
    ignoreAttachments,
    host
  } = params

  const attachmentsReg = getAttachmentsReg(host)
  const attachmentsList = (mdData.match(mdUrlReg) || []).filter(item => attachmentsReg.test(item))
  // 无附件
  if (attachmentsList.length === 0) {
    return {
      mdData
    }
  }

  const attachmentsDirPath = path.resolve(savePath, attachmentsDir)
  let attachmentsDataList = attachmentsList
    .map(item => parseAttachments(item, attachmentsDirPath, attachmentsReg))
    .filter(item => item !== false) as Attachments.IAttachmentsItem[]

  // 指定忽略附件后缀名
  if (typeof ignoreAttachments === 'string') {
    const ingoreExtList = ignoreAttachments.split(',')
    attachmentsDataList = attachmentsDataList.filter((item) => {
      const extIndex = item.url.lastIndexOf('.')
      if (extIndex === -1) return true
      const currentExt = item.url.slice(extIndex+1)
      return !ingoreExtList.find(ext => ext === currentExt)
    })
  }

  // 过滤掉忽略的附件后缀后 无附件
  if (attachmentsDataList.length === 0) {
    return {
      mdData
    }
  }

  const spinner = ora({
    text: `下载 "${articleTitle}" 的附件中...`,
    stream: stdout
  })

  if (env.NODE_ENV !== 'test') {
    spinner.start()
  }

  // 创建文件夹
  mkdirSync(attachmentsDirPath, { recursive: true })
  const promiseList = attachmentsDataList.map((item) => {
    return downloadFile({
      fileUrl: item.url,
      savePath: item.currentFilePath,
      token,
      key,
      fileName: item.fileName
    })
  })
  // 用 allSettled 而不是 all，单个附件失败不影响其它附件落盘
  const results = await Promise.allSettled(promiseList).finally(spinnerStop)
  const downloadFileInfo = results
    .filter((item): item is PromiseFulfilledResult<{ fileUrl: string, savePath: string }> => item.status === 'fulfilled')
    .map(item => item.value)
  const failedResults = results.filter((item): item is PromiseRejectedResult => item.status === 'rejected')

  let resMdData = mdData
  downloadFileInfo.forEach(info => {
    const replaceInfo = attachmentsDataList.find(item => item.url === info.fileUrl)
    if (replaceInfo) {
      const replaceData = `[附件: ${replaceInfo.fileName}](${attachmentsDir}/${replaceInfo.fileName})`
      resMdData = resMdData.replace(replaceInfo.rawMd, replaceData)
    }
  })

  function spinnerStop() {
    if (spinner) spinner.stop()
  }
  if (failedResults.length > 0) {
    const firstReason = failedResults[0].reason
    throw new Error(`${failedResults.length}/${results.length} 个附件下载失败: ${firstReason?.message || firstReason}`)
  }
  return {
    mdData: resMdData
  }
}

function parseAttachments(mdData: string, attachmentsDirPath: string, attachmentsReg: RegExp): Attachments.IAttachmentsItem | false {
  const [, rawFileName, url] = attachmentsReg.exec(mdData) || []
  if (!url) return false
  // 链接文本来自文档正文，必须净化后再拼路径（去掉 ../、非法字符、Windows 保留名）
  const fileName = safeFileName(rawFileName || url.split('/').at(-1) || '', 'attachment')
  if (!fileName) return false
  const currentFilePath = resolveInside(attachmentsDirPath, fileName)
  return {
    fileName,
    url,
    rawMd: mdData,
    currentFilePath
  }
}
