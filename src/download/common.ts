import * as stream from 'node:stream'
import { promisify } from 'node:util'
import { createWriteStream } from 'node:fs'
import axios from 'axios'

import { genCommonOptions } from '../api'

interface IDownloadFileParams {
  fileUrl: string,
  savePath: string,
  token?: string
  key?: string,
  fileName: string
}

const finished = promisify(stream.finished)
/** 附件/音视频流式下载的超时，比普通接口宽松 */
const DOWNLOAD_TIMEOUT = 5 * 60 * 1000

export async function downloadFile(params: IDownloadFileParams) {
  const {fileUrl, savePath, token, key, fileName} = params
  return axios.get(fileUrl, {
    ...genCommonOptions({token, key, host: fileUrl}),
    responseType: 'stream',
    timeout: DOWNLOAD_TIMEOUT
  }).then(async response => {
    // 未登录/无权限时语雀会重定向到登录页或返回 html，不再依赖 axios 内部 request.path
    const finalUrl = response.request?.res?.responseUrl as string | undefined
    const contentType = String(response.headers?.['content-type'] ?? '')
    if ((finalUrl && finalUrl.includes('/login')) || contentType.includes('text/html')) {
      throw new Error(`"${fileName}" need token`)
    } else if (response.status === 200) {
      const writer = createWriteStream(savePath)
      response.data?.pipe(writer)
      return finished(writer)
        .then(() => ({
          fileUrl,
          savePath
        }))
    }
    throw new Error(`response status ${response.status}`)
  })
}
