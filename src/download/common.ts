import * as stream from 'node:stream'
import path from 'node:path'
import { promisify } from 'node:util'
import { createWriteStream } from 'node:fs'
import { rename, unlink } from 'node:fs/promises'
import axios from 'axios'

import { genCommonOptions } from '../api'

interface IDownloadFileParams {
  fileUrl: string,
  savePath: string,
  token?: string
  key?: string,
  fileName: string,
  /** 流式 body 的空闲超时（毫秒）：axios timeout 只覆盖到响应头，body 停滞靠这个兜底 */
  idleTimeout?: number
}

/**
 * 解析出落盘路径，并确保它仍在 dir 目录内（防御 ../ 之类的越界写入）
 */
export function resolveInside(dir: string, fileName: string) {
  const baseDir = path.resolve(dir)
  const targetPath = path.resolve(baseDir, fileName)
  if (targetPath !== baseDir && !targetPath.startsWith(baseDir + path.sep)) {
    throw new Error(`非法文件名，拒绝写到目录外: ${fileName}`)
  }
  return targetPath
}

const pipeline = promisify(stream.pipeline)
/** 附件/音视频流式下载的超时，比普通接口宽松 */
const DOWNLOAD_TIMEOUT = 5 * 60 * 1000

export async function downloadFile(params: IDownloadFileParams) {
  const {fileUrl, savePath, token, key, fileName} = params
  /** 先写临时文件，成功后再改名：中途失败不留半截文件，下次也不会误判成已下载 */
  const tempPath = `${savePath}.part`
  return axios.get(fileUrl, {
    ...genCommonOptions({token, key, host: fileUrl}),
    responseType: 'stream',
    timeout: DOWNLOAD_TIMEOUT
  }).then(async response => {
    // 未登录/无权限时语雀会重定向到登录页或返回 html，不再依赖 axios 内部 request.path
    const finalUrl = response.request?.res?.responseUrl as string | undefined
    const contentType = String(response.headers?.['content-type'] ?? '')
    if ((finalUrl && finalUrl.includes('/login')) || contentType.includes('text/html')) {
      // 200 的登录页也是可读流，不销毁会挂住 socket
      response.data?.destroy()
      throw new Error(`"${fileName}" need token`)
    } else if (response.status === 200) {
      const idleTimeout = params.idleTimeout ?? 60 * 1000
      const writer = createWriteStream(tempPath)
      // body 停滞（如代理挂起）时 finished 永不 resolve，按空闲时间销毁流兜底
      let idleTimer: NodeJS.Timeout
      const resetIdle = () => {
        clearTimeout(idleTimer)
        idleTimer = setTimeout(() => {
          response.data?.destroy(new Error(`"${fileName}" 下载超时: ${idleTimeout}ms 内无数据`))
        }, idleTimeout)
      }
      resetIdle()
      response.data?.on('data', resetIdle)
      // pipeline 会在源流出错（含 idle 超时 destroy）时自动销毁两端并把错误抛出，
      // pipe+finished 做不到：pipe 不转发 error，destroy 也不触发 dest end
      return pipeline(response.data, writer)
        .then(() => {
          clearTimeout(idleTimer)
          return rename(tempPath, savePath)
        })
        .then(() => ({
          fileUrl,
          savePath
        }))
        .catch(async e => {
          clearTimeout(idleTimer)
          await unlink(tempPath).catch(() => {})
          throw e
        })
    }
    throw new Error(`response status ${response.status}`)
  })
}
