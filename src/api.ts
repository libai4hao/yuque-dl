import { publicEncrypt, constants } from 'node:crypto'
import { env } from 'node:process'
import axios from 'axios'
import { parseSetCookie, randUserAgent } from './utils'
import {
  DEFAULT_COOKIE_KEY,
  DEFAULT_DOMAIN,
  PASSWORD_PUBLIC_KEY,
  VERIFIED_COOKIE_KEY_MAP
} from './constant'

import type {
  ArticleResponse,
  KnowledgeBase,
  GetHeaderParams,
  IReqHeader,
  TGetKnowledgeBaseInfo,
  TGetMdData,
  TGetDocInfoFromUrl
} from './types'
import type { AxiosRequestConfig } from 'axios'


type IYuqueAppData = Partial<KnowledgeBase.Response> & {
  timestamp?: number
  matchCondition?: {
    targetType?: keyof typeof VERIFIED_COOKIE_KEY_MAP
    needVerifyTargetId?: number
  }
}

/** 普通接口请求超时，避免半开连接导致进程永久挂起 */
const DEFAULT_REQUEST_TIMEOUT = 30 * 1000
/** 5xx/429/连接被重置时的重试次数 */
const DEFAULT_RETRY_COUNT = 2

function getHeaders(params: GetHeaderParams): IReqHeader {
  const { key = DEFAULT_COOKIE_KEY, token } = params
  const headers: IReqHeader = {
    'user-agent': randUserAgent({
      browser: 'chrome',
      device: 'desktop'
    })
  }
  if (token) headers.cookie = `${key}=${token};`
  return headers
}

/**
 * 取主域名，用于判断重定向目标与请求源是否同站
 * 只会用于“是否补发 cookie”。
 * 注意不能简单取最后两段：example.com.cn / example.co.uk 这类
 * 「二级后缀」取两段会把不同站点判成同一主域，这里对常见二级后缀多看一段。
 */
const SECOND_LEVEL_LABELS = new Set([
  'com', 'co', 'net', 'org', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'mil', 'sch'
])

function getRegistrableHost(hostname?: string): string {
  if (!hostname) return ''
  const parts = hostname.toLowerCase().split('.').filter(Boolean)
  if (parts.length <= 2) return parts.join('.')
  const lastTwo = parts.slice(-2)
  // 形如 xxx.com.cn / xxx.co.uk：第二段是二级后缀标签时，主域要取三段
  if (SECOND_LEVEL_LABELS.has(lastTwo[0])) return parts.slice(-3).join('.')
  return lastTwo.join('.')
}

function getHostFromUrl(url?: string): string {
  if (!url) return ''
  try {
    return getRegistrableHost(new URL(url).hostname)
  } catch {
    return ''
  }
}

export function genCommonOptions(params: GetHeaderParams): AxiosRequestConfig {
  const originHost = getHostFromUrl(params.host)
  const config: AxiosRequestConfig = {
    timeout: DEFAULT_REQUEST_TIMEOUT,
    headers: getHeaders(params),
    // 语雀免费非企业空间会重定向如: www.yuque.com -> gxr404.yuque.com
    // 此时axios自动重定向并不会带上cookie
    beforeRedirect: (options) => {
      const redirectHost = getRegistrableHost(options?.hostname as string | undefined)
      // 只在同一主域内补发 cookie，避免 token 随外域重定向泄露
      // 源或目标域名未知时保持原有行为，兼容自定义企业域
      if (originHost && redirectHost && originHost !== redirectHost) return
      options.headers = {
        ...(options?.headers || {}),
        ...getHeaders(params)
      }
    }
  }
  if (env.NODE_ENV === 'test') {
    config.proxy = false
  }
  return config
}

function isRetryableError(e: any): boolean {
  const status = e?.response?.status
  if (typeof status === 'number' && (status === 429 || status >= 500)) return true
  const code = e?.code
  return code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'ECONNABORTED'
}

/** 对 5xx/429/连接类错误做有限次退避重试 */
async function requestWithRetry<T>(request: () => Promise<T>): Promise<T> {
  let lastError: any
  for (let attempt = 0; attempt <= DEFAULT_RETRY_COUNT; attempt++) {
    try {
      return await request()
    } catch (e) {
      lastError = e
      if (!isRetryableError(e) || attempt === DEFAULT_RETRY_COUNT) break
      await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)))
    }
  }
  throw lastError
}

function parseAppData(html: string): IYuqueAppData | undefined {
  const appDataReg = /decodeURIComponent\("(.+)"\)\);/m
  const data = appDataReg.exec(html) ?? ''
  if (!data[1]) return undefined
  return JSON.parse(decodeURIComponent(data[1]))
}


/**
 * 密码加密：服务端校验的是「服务器时间戳:密码」。
 * timestamp 来自页面里的 appData.timestamp（服务器时间），取不到时退回本地时间。
 */
function encryptPassword(password: string, timestamp = Date.now()) {
  const passwordText = `${timestamp}:${password}`
  const chunks = passwordText.match(/.{1,100}/g) || []
  return chunks
    .map(chunk => publicEncrypt({
      key: PASSWORD_PUBLIC_KEY,
      padding: constants.RSA_PKCS1_PADDING
    }, Buffer.from(chunk)).toString('base64'))
    .join(':')
}

export async function verifyPublicPassword(
  url: string,
  password: string,
  headerParams: GetHeaderParams
) {
  const { html } = await getPageHtml(url, headerParams)
  const jsonData = parseAppData(html)
  const { targetType, needVerifyTargetId } = jsonData?.matchCondition || {}
  if (!targetType || !needVerifyTargetId) return false

  const verifiedCookieKey = VERIFIED_COOKIE_KEY_MAP[targetType]
  if (!verifiedCookieKey) return false

  const apiUrl = `${new URL(url).origin}/api/${targetType === 'Book' ? 'books' : 'docs'}/${needVerifyTargetId}/verify`
  const config = genCommonOptions({ ...headerParams, host: url })
  if (!config.headers) {config.headers = {}}
  config.headers.referer = url
  const { headers: resHeaders } = await requestWithRetry(() => axios.put(apiUrl, {
    password: encryptPassword(password, jsonData?.timestamp)
  }, config))

  const cookieList = Reflect.get(resHeaders, 'set-cookie')
  // cookieList 可能是字符串也可能是数组
  if (!cookieList) return false
  if (Array.isArray(cookieList) && cookieList.length === 0) return false

  const cookies = parseSetCookie(cookieList)
  // Some document shares return verified_books instead of verified_docs.
  const cookieKeys = targetType === 'Doc'
    ? [verifiedCookieKey, VERIFIED_COOKIE_KEY_MAP.Book]
    : [verifiedCookieKey]
  const key = cookieKeys.find(cookieKey => Boolean(cookies[cookieKey]))
  if (!key) return false

  return {
    key,
    token: cookies[key]
  }
}

async function getPageHtml(url: string, headerParams: GetHeaderParams) {
  const config = genCommonOptions({ ...headerParams, host: headerParams.host || url })
  const { data = '', status, headers } = await requestWithRetry(() => axios.get<string>(url, config))
  // 非 200 时不再返回空 html，避免调用方把状态错误误报成 “No found book id”
  if (status !== 200) throw new Error(`请求失败(${status}): ${url}`)
  return {
    html: data,
    resHeaders: headers,
    status
  }
}

function normalizeRequestError(e: any) {
  const errMsg = e?.message ?? ''
  if (!errMsg) return new Error('unknown error')
  const netErrInfoList = [
    'getaddrinfo ENOTFOUND',
    'read ECONNRESET',
    'Client network socket disconnected before secure TLS connection was established'
  ]
  const isNetError = netErrInfoList.some(netErrMsg => errMsg.startsWith(netErrMsg))
  if (isNetError) {
    return new Error('Please check the network connection or proxy settings')
  }
  return new Error(errMsg)
}

export const getKnowledgeBaseInfo: TGetKnowledgeBaseInfo = async (url, headerParams) => {
  try {
    const { html } = await getPageHtml(url, headerParams)
    const jsonData = parseAppData(html)
    if (!jsonData?.book) return {}
    return {
      bookId: jsonData.book.id,
      bookSlug: jsonData.book.slug,
      tocList: jsonData.book.toc || [],
      bookName: jsonData.book.name || '',
      bookDesc: jsonData.book.description || '',
      host: jsonData.space?.host || DEFAULT_DOMAIN,
      imageServiceDomains: jsonData.imageServiceDomains || []
    }
  } catch (e) {
    throw normalizeRequestError(e)
  }
}

export const getDocsMdData: TGetMdData = (params, isMd = true) => {
  const { articleUrl, bookId, token, key, host = DEFAULT_DOMAIN } = params
  let apiUrl = `${host}/api/docs/${articleUrl}`
  const queryParams: any = {
    'book_id': String(bookId),
    'merge_dynamic_data': String(false)
    // plain=false
    // linebreak=true
    // anchor=true
  }
  if (isMd) queryParams.mode = 'markdown'
  const query = new URLSearchParams(queryParams).toString()
  apiUrl = `${apiUrl}?${query}`
  return requestWithRetry(() => axios.get<ArticleResponse.RootObject>(
    apiUrl,
    genCommonOptions({ token, key, host })
  )).then(({ data, status }) => {
    const res = {
      apiUrl,
      httpStatus: status,
      response: data
    }
    return res
  })
}

export const getDocInfoFromUrl: TGetDocInfoFromUrl = async (url, headerParams) => {
  try {
    const { html } = await getPageHtml(url, headerParams)
    const jsonData = parseAppData(html)
    if (!jsonData?.doc) return {}
    return {
        docId: jsonData.doc.id,
        docSlug: jsonData.doc.slug,
        docTitle: jsonData.doc.title || '',
        bookId: jsonData.doc.book_id,
        bookSlug: jsonData.book?.slug || '',
        bookName: jsonData.book?.name || '',
        host: jsonData.space?.host || DEFAULT_DOMAIN,
        imageServiceDomains: jsonData.imageServiceDomains || []
      }
  } catch (e) {
    throw normalizeRequestError(e)
  }
}

/** 用户知识库列表项 */
export interface UserBookItem {
  type: 'Book' | 'Resource'
  id: number
  slug: string
  name: string
  items_count: number
  public: number
  user: {
    login: string
  }
}

/** 获取当前用户的所有知识库列表 */
export async function getUserBooks(
  headerParams: GetHeaderParams,
  host: string = DEFAULT_DOMAIN
): Promise<UserBookItem[]> {
  const books: UserBookItem[] = []
  const limit = 50
  /** 分页上限：接口异常时不至于无限翻页（50 × 40 已远超单账号知识库数量） */
  const maxPages = 40

  try {
    for (let page = 0; page < maxPages; page++) {
      const offset = page * limit
      const url = `${host}/api/mine/books?limit=${limit}&offset=${offset}`
      const { data } = await requestWithRetry(() => axios.get<{ data: UserBookItem[] }>(
        url,
        genCommonOptions({ ...headerParams, host })
      ))
      const items = data?.data || []
      if (items.length === 0) break
      books.push(...items)
      if (items.length < limit) break
    }
    return books
  } catch (e) {
    throw normalizeRequestError(e)
  }
}
