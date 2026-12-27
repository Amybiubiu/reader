import { fetch as streamingFetch } from 'expo/fetch'
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto'
import { requireOptionalNativeModule } from 'expo-modules-core'
import { Platform } from 'react-native'
import type { AppLocale } from './i18n'
import * as SecureStore from 'expo-secure-store'

export const origin = 'https://reeddaily.com'
const base = (process.env.EXPO_PUBLIC_API_BASE_URL || origin + '/api').replace(/\/$/, '')
const tokenKey = 'reed.session.' + new URL(base).host.replace(/[^\w.-]/g, '_')
const viewerKey = tokenKey + '.viewer'
type Param = string | number | boolean | null | undefined
type Options = { params?: Record<string, Param>; method?: string; body?: unknown; signal?: AbortSignal; responseType?: 'text' }

export interface User {
  userId: number
  username: string
  avatar?: string
  description?: string
  userType?: string
  self?: boolean
  isAdmin?: boolean
  hasFollow?: boolean
  followCnt?: number
  beFollowedCnt?: number
}
export interface Article {
  articleId: number
  recommId?: string
  title?: string
  content?: string
  htmlContent?: string
  translatedContentZh?: string
  translatedTitleZh?: string
  contentLang?: string
  summaryZh?: string
  source?: string
  url?: string
  mainPicUrl?: string
  picSize?: number
  imageUrls?: string[]
  firstContentImage?: { url: string; aspectRatio?: number }
  contentImageMode?: string
  nativeUserPost?: boolean
  userId?: number
  userType?: string
  userUrlKey?: string
  username?: string
  userName?: string
  userAvatar?: string
  avatar?: string
  gmtCreate?: number | string
  label?: string
  labels?: string[]
  labelEmoji?: string
  actionName?: string
  commentsCnt?: number
  likeCnt?: number
  liked?: boolean
  disliked?: boolean
  bookmarked?: boolean
  mod?: string
}
export interface Comment {
  commentId: number
  articleId?: number
  userId: number
  username: string
  gmtCreate?: number | string
  content: string
  avatar?: string
  liked?: boolean
  likeCount?: number
  mod?: string
  replyToArticle?: boolean
  replyToComment?: boolean
  replyToSecondComment?: boolean
  replyUsername?: string
  replyUserId?: number
  replyList?: Comment[]
}
export interface Detail {
  article: Article
  user?: User
  siteUser?: User
  comments?: Comment[]
  referList?: { referId: number; title: string; url: string; referArticleId?: number }[]
  theme?: { fontFamily?: 'system' | 'serif'; bodyLineHeight?: number; paragraphSpacing?: number; backgroundColor?: string; textColor?: string }
}
export interface FeedResponse {
  items: Article[]
  recommId?: string
  nextCursor?: string
  sessionReset?: boolean
  hasMore?: boolean
  filteringPending?: boolean
}
export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: number) {
    super(message)
  }
}

const nativeCookies = Platform.OS === 'ios' ? requireOptionalNativeModule<{
  sessionCookie: (url: string) => string | null
  clearSessionCookie: (url: string) => void
}>('ReedSession') : null
const web = Platform.OS === 'web'
const currentUserPath = '/auth/currentUser'
// On native, adding a Cookie header on top of the system cookie jar sends the session twice.
const credentials = web ? 'include' : 'omit'
let token = web ? Promise.resolve(null) : SecureStore.getItemAsync(tokenKey).catch(() => null)
  .then((saved) => saved || nativeCookies?.sessionCookie(base + currentUserPath) || null)

export async function clearSession() {
  token = Promise.resolve(null)
  nativeCookies?.clearSessionCookie(base + currentUserPath)
  if (!web) {
    await SecureStore.deleteItemAsync(tokenKey)
    await SecureStore.deleteItemAsync(viewerKey).catch(() => {})
  }
}

export async function publicApi<T>(path: string, options: Options = {}): Promise<T> {
  return (await request<T>(path, options, null)).data
}

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  return (await request<T>(path, options, await token)).data
}

async function request<T>(path: string, { method = 'GET', params, body, signal, responseType }: Options, session: string | null) {
  const form = body instanceof FormData
  const response = await fetch(endpoint(path, params).toString(), {
    method,
    signal,
    credentials,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
      ...(session ? { Cookie: 'bp-token=' + session } : {}),
    },
    body: form ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  const raw = await response.text()
  if (response.ok && responseType === 'text') return { data: raw as T, headers: response.headers }
  let data: unknown = null
  if (raw.trim()) {
    try { data = JSON.parse(raw) }
    catch { if (response.ok) throw new ApiError(response.status, '服务器返回了无法读取的数据') }
  }
  const envelope = data as { code?: number; msg?: string } | null
  if (!response.ok) throw new ApiError(response.status, envelope?.msg || `请求失败（${response.status}）`, envelope?.code)
  return { data: data as T, headers: response.headers }
}

async function readCurrentUser(session: string | null) {
  try {
    const { data } = await request<{ code: number; data?: User }>(currentUserPath, {}, session)
    return data?.code === 200 && data.data?.userId ? data.data : null
  } catch (error) {
    if (error instanceof ApiError && [401, 404].includes(error.status)) return null
    throw error
  }
}

export async function readCachedSessionUser(): Promise<User | null> {
  if (web) return null
  try {
    const [session, stored] = await Promise.all([token, SecureStore.getItemAsync(viewerKey)])
    if (!session || !stored) return null
    const cached = JSON.parse(stored) as { fingerprint: string; user?: User }
    const fingerprint = await digestStringAsync(CryptoDigestAlgorithm.SHA256, session)
    return fingerprint === cached.fingerprint && Number.isSafeInteger(cached.user?.userId) &&
      typeof cached.user?.username === 'string' ? cached.user : null
  } catch {
    return null
  }
}

async function saveCachedSessionUser(session: string, user: User | null) {
  try {
    const fingerprint = await digestStringAsync(CryptoDigestAlgorithm.SHA256, session)
    if (session !== await token) return
    if (!user) return await SecureStore.deleteItemAsync(viewerKey)
    const { userId, username, avatar, userType } = user
    await SecureStore.setItemAsync(viewerKey, JSON.stringify({ fingerprint, user: { userId, username, avatar, userType } }))
  } catch {
    // The live session can still be used when the local viewer snapshot is unavailable.
  }
}

export async function getCurrentUser() {
  const session = await token
  if (!web && !session) return null
  const user = await readCurrentUser(session)
  if (session) await saveCachedSessionUser(session, user)
  return user
}

export async function signInWithCode(phone: string, code: string) {
  const { data, headers } = await request<{ code?: number; msg?: string }>('/auth/login', {
    method: 'POST', body: { phone, code },
  }, null)
  if (data?.code !== 200) throw new Error(data?.msg || '登录失败，请重试')

  const session = web ? null : headers.get('set-cookie')?.match(/(?:^|,)\s*bp-token=([^;,\s]+)/i)?.[1] || null
  if (!web && !session) throw new Error('服务器未返回登录凭据，请重新获取验证码')
  const current = await readCurrentUser(session)
  const expectedUserId = Number(data.msg)
  if (!current || (expectedUserId > 0 && Number(current.userId) !== expectedUserId)) {
    throw new Error('登录凭据验证失败，请重新获取验证码')
  }
  if (session) {
    await SecureStore.setItemAsync(tokenKey, session)
    token = Promise.resolve(session)
    await saveCachedSessionUser(session, current)
  }
  return current
}

function endpoint(path: string, params?: Options['params']) {
  const url = new URL(base + path)
  for (const [key, value] of Object.entries(params || {})) {
    if (value != null) url.searchParams.append(key, String(value))
  }
  return url
}

export async function streamEvents<T>(
  path: string,
  { params, body, signal }: Pick<Options, 'params' | 'body' | 'signal'>,
  onEvent: (event: string, data: T) => boolean | void,
) {
  const session = await token
  const response = await streamingFetch(endpoint(path, params).toString(), {
    signal,
    method: body === undefined ? 'GET' : 'POST',
    credentials,
    headers: {
      Accept: 'text/event-stream',
      ...(session ? { Cookie: 'bp-token=' + session } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { msg?: string; message?: string } | null
    throw new ApiError(response.status, result?.msg || result?.message || `请求失败（${response.status}）`)
  }
  const reader = response.body?.getReader()
  if (!reader) throw new Error('服务没有返回数据流')
  const decoder = new TextDecoder()
  let buffer = ''

  function dispatch(block: string) {
    const lines = block.split(/\r?\n/)
    const event = lines.find((line) => line.startsWith('event:'))?.slice(6).trim() || 'message'
    const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n')
    if (!data) return false
    let value: T
    try { value = JSON.parse(data) as T }
    catch { if (event === 'error') throw new Error(data); return false }
    if (event === 'error') {
      const result = value as { msg?: string; message?: string } | null
      throw new Error(result?.msg || result?.message || '生成失败，请重试')
    }
    return onEvent(event, value) || event === 'done'
  }

  try {
    for (;;) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      let boundary = /\r?\n\r?\n/.exec(buffer)
      while (boundary) {
        const block = buffer.slice(0, boundary.index)
        buffer = buffer.slice(boundary.index + boundary[0].length)
        if (dispatch(block)) return
        boundary = /\r?\n\r?\n/.exec(buffer)
      }
      if (done) {
        dispatch(buffer)
        return
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export function assertSuccess(response: unknown) {
  const result = response as { code?: number; msg?: string } | null
  if (response === false || (result?.code != null && result.code !== 200 && result.code !== 0)) {
    throw new Error(result?.msg || '操作失败，请重试')
  }
}

export function webUrl(value?: string) {
  if (!value) return null
  try {
    const url = new URL(value, origin)
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : null
  } catch { return null }
}

const englishErrors: Readonly<Record<string, string>> = {
  '服务器返回了无法读取的数据': 'The server returned an unreadable response. Please try again.',
  '登录失败，请重试': 'Sign-in failed. Please try again.',
  '服务器未返回登录凭据，请重新获取验证码': 'The server did not provide a sign-in session. Request a new verification code.',
  '登录凭据验证失败，请重新获取验证码': 'Your sign-in session could not be verified. Request a new verification code.',
  '服务没有返回数据流': 'The service did not return a response. Please try again.',
  '生成失败，请重试': 'Could not generate the result. Please try again.',
  '操作失败，请重试': 'The action could not be completed. Please try again.',
  '服务器未返回图片地址': 'The server did not return a link to the uploaded image.',
  '用户不存在': 'This user could not be found.',
  '验证码错误': 'That verification code is incorrect.',
  '验证码已过期': 'That verification code has expired. Request a new code.',
  '验证码发送过于频繁': 'Please wait before requesting another code.',
  '系统繁忙，请稍后再试': 'The service is busy. Please try again in a moment.',
}

export function message(error: unknown, locale: AppLocale = 'zh-CN') {
  if (locale === 'zh-CN') {
    return error instanceof Error && error.message !== 'Network request failed' ? error.message : '网络连接失败，请重试'
  }
  const text = error instanceof Error ? error.message.trim() : ''
  if (!text || ['Network request failed', 'Failed to fetch', 'Load failed'].includes(text)) {
    return 'Could not connect. Check your connection and try again.'
  }
  const translated = Object.hasOwn(englishErrors, text) ? englishErrors[text] : undefined
  if (translated) return translated
  if (!/\p{Script=Han}/u.test(text)) return text
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Please sign in to continue.'
    if (error.status === 403) return 'You do not have access to this content.'
    if (error.status === 404) return 'This content could not be found.'
    if (error.status === 429) return 'Too many requests. Please try again in a moment.'
    if (error.status >= 500) return 'The service is unavailable right now. Please try again later.'
  }
  return 'Something went wrong. Please try again.'
}

export function timeAgo(value?: number | string, locale: AppLocale = 'zh-CN') {
  if (!value) return ''
  const timestamp = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value).getTime()
  if (!Number.isFinite(timestamp)) return ''
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000))
  if (locale === 'en') {
    if (minutes < 1) return 'Just now'
    const [quantity, unit] = minutes < 60 ? [minutes, 'minute']
      : minutes < 1440 ? [Math.floor(minutes / 60), 'hour'] : [Math.floor(minutes / 1440), 'day']
    return `${quantity} ${unit}${quantity === 1 ? '' : 's'} ago`
  }
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`
  return `${Math.floor(minutes / 1440)} 天前`
}
