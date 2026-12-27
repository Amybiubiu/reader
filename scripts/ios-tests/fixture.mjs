import { createServer } from 'node:http'
import { readdir, readFile } from 'node:fs/promises'

const seed = JSON.parse(await readFile(new URL('../../src/learning/offline-seed-data.json', import.meta.url)))
const detailDirectory = new URL('../../src/learning/offline-seed-details/', import.meta.url)
const detailFiles = seed.details ? [] : (await readdir(detailDirectory)).filter((name) => name.endsWith('.json'))
const detailBuckets = await Promise.all(detailFiles.map(async (name) =>
  Object.values(JSON.parse(await readFile(new URL(name, detailDirectory), 'utf8')))))
const details = new Map((seed.details ?? detailBuckets.flat()).map((detail) => [detail.article.articleId, detail]))
const profiles = new Map(seed.profiles.map((profile) => [profile.userId, profile]))
const today = new Set(seed.today.map((article) => article.articleId))
const pageTwoArticleId = seed.discover.slice(23, 40).find((article) => !today.has(article.articleId))?.articleId
const deepArchiveIndex = seed.discover.findIndex((article, index) =>
  index >= 159 && !today.has(article.articleId) && profiles.get(article.userId)?.submitList?.length >= 5)
const deepArchiveArticle = seed.discover[deepArchiveIndex]
const archive = {
  articleCount: seed.discover.length,
  profileCount: profiles.size,
  profilesWithThreeArticles: seed.profiles.filter((profile) => profile.submitList?.length >= 3).length,
  profilesWithFiveArticles: seed.profiles.filter((profile) => profile.submitList?.length >= 5).length,
  deepArticle: deepArchiveArticle && {
    id: deepArchiveArticle.articleId,
    position: deepArchiveIndex + 1,
    aheadOfTargetId: seed.discover[deepArchiveIndex - 25].articleId,
    pastTargetId: seed.discover[deepArchiveIndex + 15]?.articleId,
    sourceArticleIds: profiles.get(deepArchiveArticle.userId).submitList.slice(0, 5).map((article) => article.articleId),
  },
}
const user = { userId: 999001, username: 'Offline XCTest', userType: 'NORMAL' }
const liked = new Set()
const bookmarked = new Set()
let online = true
let deletedArticleId
let writes = []
let requests = []

async function bodyOf(request) {
  let json = ''
  for await (const data of request) json += data
  return json ? JSON.parse(json) : {}
}

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost')
  const send = (value, status = 200) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
  if (url.pathname === '/control') {
    if (url.searchParams.has('online')) online = url.searchParams.get('online') === '1'
    if (url.searchParams.has('deletedArticleId')) deletedArticleId = Number(url.searchParams.get('deletedArticleId'))
    if (url.searchParams.has('reset')) {
      deletedArticleId = undefined
      writes = []
      requests = []
      liked.clear()
      bookmarked.clear()
    }
    return send({ online, writes, requests, pageTwoArticleId, archive, liked: [...liked], bookmarked: [...bookmarked] })
  }
  const path = url.pathname.replace(/^\/api/, '')
  requests.push(path)
  if (!online) return request.socket.destroy()
  if (path === '/auth/currentUser') return send(request.headers.cookie?.includes('bp-token=offline-fixture') ? { code: 200, data: user } : { code: 401 })
  if (path === '/auth/login' && request.method === 'POST') {
    const { phone, code } = await bodyOf(request)
    if (phone !== '13000000000' || code !== '000000') return send({ code: 401 }, 401)
    response.setHeader('Set-Cookie', 'bp-token=offline-fixture; Path=/; HttpOnly')
    return send({ code: 200, msg: String(user.userId) })
  }
  if (path === '/article/today') return send(seed.today)
  if (path === '/rec/feed') {
    const count = Number(url.searchParams.get('count') || 20)
    const start = url.searchParams.has('recommId') ? 20 : 0
    return send({ items: seed.discover.slice(start, start + count), recommId: 'fixture-round', hasMore: true })
  }
  if (path === '/profile' || path === '/mySubmit') {
    const id = Number(url.searchParams.get('userId'))
    const profile = profiles.get(id)
    return path === '/mySubmit' ? send(profile?.submitList ?? []) : send(profile ?? user)
  }
  if (path === '/myLike' || path === '/bookmarks') {
    return send([...(path === '/myLike' ? liked : bookmarked)].map((id) => details.get(id).article))
  }
  const detailMatch = path.match(/^\/(?:article|seo\/public\/posts)\/(\d+)$/)
  if (detailMatch) {
    const id = Number(detailMatch[1])
    if (id === deletedArticleId) return response.writeHead(200).end()
    const detail = details.get(id)
    return detail ? send({ ...detail, article: { ...detail.article, liked: liked.has(id), disliked: false,
      bookmarked: bookmarked.has(id), likeCnt: (detail.article.likeCnt ?? 0) + Number(liked.has(id)) } }) : send({}, 404)
  }
  const bookmarkMatch = path.match(/^\/bookmarks\/(\d+)$/)
  if (path === '/like' || path === '/cancel' || bookmarkMatch) {
    if (!request.headers.cookie?.includes('bp-token=offline-fixture')) return send({}, 401)
    const id = bookmarkMatch ? Number(bookmarkMatch[1]) : (await bodyOf(request)).articleId
    if (bookmarkMatch) {
      if (request.method === 'PUT') bookmarked.add(id)
      if (request.method === 'DELETE') bookmarked.delete(id)
    } else if (path === '/like') liked.add(id)
    else liked.delete(id)
    writes.push({ path, id, method: request.method })
    return send(true)
  }
  return send(path === '/hasBlockedUser' ? false : [])
}).listen(42027, '127.0.0.1')
