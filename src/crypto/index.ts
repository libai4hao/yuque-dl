import crypto from 'node:crypto'
import { env } from 'node:process'
import { IMAGE_SING_KEY } from '../constant'

// 签名 key 由静态常量改为可用环境变量覆盖：
// 语雀轮换该 key 时无需等发版，也便于在 CI/私有部署里统一注入
function getImageSignKey() {
  // 空白值视为未设置，避免误把空白当 key 签出全错签名
  const override = (env.YUQUE_IMAGE_SIGN_KEY || '').trim()
  return override || IMAGE_SING_KEY
}

function isCaptureImageURL(url: string, imageServiceDomains: string[]) {
  // try Invalid URL
  try {
    const {host, pathname} = new URL(url)
    if (imageServiceDomains.includes(host)) return false
    return Boolean(pathname)
  } catch {
    return false
  }
}

export function genSign(url: string) {
  const hash = crypto.createHash('sha256')
  hash.update(`${getImageSignKey()}${url}`)
  return hash.digest('hex')
}

export function captureImageURL(url: string, imageServiceDomains: string[] = []) {
  if (!isCaptureImageURL(url, imageServiceDomains)) return url
  // try {
  //   const {origin, pathname, hash} = new URL(targetURL)
  //   // 存在多个 https://xxx/xxx#id=111&...#id=222&...
  //   // 仅取一个则移除最后一个
  //   const hastArr = hash.split('#')
  //   hastArr.splice(hastArr.length-1, 1)
  //   targetURL = `${origin}${pathname}${hastArr.join('#')}`

  // } catch (e) {
  //   return url
  // }
  return `https://www.yuque.com/api/filetransfer/images?url=${encodeURIComponent(url)}&sign=${genSign(url)}`
}