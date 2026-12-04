import { Buffer } from 'node:buffer'
import process from 'node:process'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { access, mkdir, mkdtemp, readFile, rename, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { DomUtils, parseDocument } from 'htmlparser2'
import ts from 'typescript'
import { assetDir, manifestPath, writeOfflineLibrary } from './write-offline-library.mjs'

const candidatePath = process.argv[2]
if (!candidatePath) throw new Error('Pass the JSON file exported by offline-candidates.sql')
const candidates = JSON.parse(await readFile(candidatePath, 'utf8'))
const origin = 'https://reeddaily.com'
const previous = await readFile(manifestPath, 'utf8').then(JSON.parse, () => ({}))
const staging = await mkdtemp('/tmp/reed-offline-library-')
const minWords = 900
const width = 1280
const maxImageBytes = 10 * 1024 * 1024
const maxSources = 90
const discoverCount = Math.max(440, previous.discover?.length ?? 0)
const sourceArticleCount = 5
const previousProfiles = new Map((previous.profiles ?? []).map((profile) => [profile.userId, profile]))
const maxToday = 20

// Run the same reader sanitizer in the packer so dropped markup never counts as readable content.
const readerSource = await readFile(new URL('../src/lib/article-body.ts', import.meta.url), 'utf8')
const readerExports = {}
const compiled = ts.transpileModule(readerSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
new Function('exports', 'require', compiled.outputText)(readerExports, createRequire(import.meta.url))
const { looksLikeArticleHtml, prepareArticleBody } = readerExports

const pendingRequests = []
let requestCount = 0

async function request(url, read) {
  if (requestCount < 16) requestCount++
  else await new Promise((resolve) => pendingRequests.push(resolve))
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) })
    if (!response.ok) throw new Error(url + ': ' + response.status)
    return await read(response)
  } finally {
    const next = pendingRequests.shift()
    if (next) next()
    else requestCount--
  }
}

const api = (path) => request(origin + '/api' + path, (response) => response.json())

function urlFor(value, base = origin) {
  if (!value) return undefined
  const url = new URL(value, base)
  return /^https?:$/.test(url.protocol) ? url.href : undefined
}

const assets = new Map()
function image(value, base) {
  const url = urlFor(value, base)
  if (!url) return Promise.resolve(undefined)
  if (!assets.has(url)) assets.set(url, (async () => {
    const key = createHash('sha256').update(url).digest('hex').slice(0, 24)
    const file = key + '.webp'
    if (await access(join(assetDir, file)).then(() => true, () => false)) return [url, file]
    const bytes = await request(url, async (response) => {
      if (Number(response.headers.get('content-length')) > maxImageBytes) throw new Error('Image exceeds limit: ' + url)
      return Buffer.from(await response.arrayBuffer())
    })
    if (bytes.length > maxImageBytes) throw new Error('Image exceeds limit: ' + url)
    const raw = join(staging, key)
    await writeFile(raw, bytes)
    try {
      execFileSync('magick', [raw + '[0]', '-auto-orient', '-resize', width + 'x' + width + '>', '-strip', '-quality', '76', join(staging, file)], { stdio: 'pipe' })
    } finally {
      await rm(raw, { force: true })
    }
    return [url, file]
  })().catch((error) => { throw new Error('Image ' + url, { cause: error }) }))
  return assets.get(url)
}

async function downloadImages(values, base) {
  return (await Promise.all(values.filter(Boolean).map((value) => image(value, base)))).filter(Boolean)
}

function wordCount(text) {
  return (text.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || []).length
}

function renderedBody(article, html) {
  if (!looksLikeArticleHtml(html)) return undefined
  return prepareArticleBody(html, article.url || origin, article.contentImageMode === 'inline_article')
}

function isLongEnglish(article, original) {
  const body = article.content || (article.htmlContent && DomUtils.textContent(parseDocument(article.htmlContent))) || ''
  const visible = original ? DomUtils.textContent(parseDocument(original.html)) : body
  return /^en(?:$|[-_])/i.test(article.contentLang || '') && !!article.title
    && wordCount(body) >= minWords && wordCount(visible) >= minWords
    && !['pending', 'rejected', 'degraded'].includes(article.mod)
}

const card = (article) => ({
  articleId: article.articleId, userId: article.userId, username: article.username, userAvatar: article.userAvatar,
  userType: article.userType, userUrlKey: article.userUrlKey, title: article.title, url: article.url,
  source: article.source, contentLang: article.contentLang, content: (article.content || '').slice(0, 420),
  translatedTitleZh: article.translatedTitleZh, summaryZh: article.summaryZh,
  mainPicUrl: article.mainPicUrl, picSize: article.picSize, imageUrls: article.imageUrls,
  firstContentImage: article.firstContentImage, contentImageMode: article.contentImageMode,
  gmtCreate: article.gmtCreate, likeCnt: article.likeCnt,
  commentsCnt: article.commentsCnt, label: article.label, labelEmoji: article.labelEmoji,
})

const loaded = new Map()
async function loadArticle(id) {
  if (!loaded.has(id)) loaded.set(id, (async () => {
    const raw = await api('/seo/public/posts/' + id)
    const { article, user, siteUser, theme } = raw
    if (article?.articleId !== id) return undefined
    const original = renderedBody(article, article.htmlContent)
    if (!isLongEnglish(article, original)) return undefined
    const translated = renderedBody(article, article.translatedContentZh)
    const assets = await downloadImages([article.userAvatar, user?.avatar, siteUser?.avatar,
      article.mainPicUrl, ...article.imageUrls ?? [], article.firstContentImage?.url, ...original?.images ?? [], ...translated?.images ?? []])
    const { liked, disliked, bookmarked, ...publicArticle } = article
    return { detail: { article: publicArticle, user, siteUser, theme }, assets }
  })().catch((error) => {
    console.warn('Skipping article', id, error.cause?.message || error.message)
    return undefined
  }))
  return loaded.get(id)
}

async function loadSource(id, ranked, minimum = sourceArticleCount) {
  try {
    const profile = await api('/profile?userId=' + id)
    if (profile.userId !== id || !profile.username || !profile.rss?.length) return undefined
    const profileAssets = await downloadImages([profile.avatar, profile.bgImage])
    const posts = []
    const tried = new Set()
    async function append(ids, limit = sourceArticleCount) {
      const untried = [...new Set(ids)].filter((id) => !tried.has(id))
      for (let index = 0; index < untried.length && posts.length < limit; index += 3) {
        const batch = untried.slice(index, index + 3)
        batch.forEach((id) => tried.add(id))
        const read = await Promise.all(batch.map(loadArticle))
        posts.push(...read.filter((item) => item?.detail.article.userId === id).slice(0, limit - posts.length))
      }
    }
    await append(ranked.map((row) => row.id))
    if (posts.length < sourceArticleCount) {
      const firstPage = await api('/mySubmit?userId=' + id + '&pageNo=1&pageSize=20')
      await append(firstPage.filter((item) => /^en(?:$|[-_])/i.test(item.contentLang || '') &&
        !['pending', 'rejected', 'degraded'].includes(item.mod)).map((item) => item.articleId))
    }
    const earlier = previousProfiles.get(id)?.submitList ?? []
    await append(earlier.map(({ articleId }) => articleId), sourceArticleCount + earlier.length)
    if (posts.length < minimum) return undefined
    const ordered = posts.slice(0, sourceArticleCount + earlier.length)
    const { userId, username, avatar, bgImage, userType, description, descriptionZh, rss, urlKey, rating, initialRating, ratingVisible, followCnt, beFollowedCnt } = profile
    return { profile: { userId, username, avatar, bgImage, userType, description, descriptionZh, rss, urlKey, rating, initialRating, ratingVisible,
      followCnt, beFollowedCnt, submitList: ordered.map(({ detail }) => card(detail.article)) }, profileAssets, posts: ordered }
  } catch (error) {
    console.warn('Skipping RSS source', id, error.cause?.message || error.message)
    return undefined
  }
}

try {
  const sources = new Map()
  const todayFromApi = await api('/article/today?pageNo=1&pageSize=40')
  const todayIds = new Set(todayFromApi.map(({ articleId }) => articleId))
  const bySource = new Map()
  const priority = new Map(candidates.map((item, position) => [item.id, position]))
  for (const candidate of candidates) {
    const rows = bySource.get(candidate.userId) ?? []
    rows.push(candidate)
    bySource.set(candidate.userId, rows)
  }
  const currentSources = candidates.filter(({ id, today }) => today || todayIds.has(id)).map(({ userId }) => userId)
  const priorSources = [...previousProfiles.keys()]
  const sourceIds = [...new Set([...priorSources, ...currentSources, ...bySource.keys()])]
    .filter((id) => (bySource.get(id)?.length ?? 0) >= sourceArticleCount)
  for (let index = 0; index < sourceIds.length && sources.size < maxSources; index += 8) {
    const results = await Promise.all(sourceIds.slice(index, index + 8).map((id) => loadSource(id, bySource.get(id))))
    for (const source of results) if (source && sources.size < maxSources) sources.set(source.profile.userId, source)
    if (index % 24 === 16) console.log('RSS profiles ready:', sources.size, 'of', maxSources)
  }

  if (sources.size < 80) throw new Error('Too few RSS sources with five readable posts: ' + sources.size)
  // Retain shorter, still-public RSS snapshots from earlier bundles as well.
  for (const id of priorSources) {
    if (sources.has(id) || !bySource.has(id)) continue
    const source = await loadSource(id, bySource.get(id), 3)
    if (source) sources.set(id, source)
  }
  console.log('Prepared RSS profiles:', sources.size)
  const details = new Map()
  const outputAssets = new Map()
  const profiles = [...sources.values()].map(({ profile, profileAssets, posts }) => {
    profileAssets.forEach(([url, file]) => outputAssets.set(url, file))
    posts.forEach(remember)
    return profile
  })
  function remember(result) {
    if (!result) return
    const { detail, assets } = result
    assets.forEach(([url, file]) => outputAssets.set(url, file))
    details.set(detail.article.articleId, detail)
    return card(detail.article)
  }
  async function select(rows, limit) {
    const items = []
    for (let index = 0; index < rows.length && items.length < limit; index += 6) {
      const results = await Promise.all(rows.slice(index, index + 6).map(({ id }) => loadArticle(id)))
      items.push(...results.filter((result, offset) => result?.detail.article.userId === rows[index + offset].userId)
        .slice(0, limit - items.length).map(remember))
    }
    return items
  }
  const eligible = candidates.filter(({ userId }) => sources.has(userId))
  // Keep every public RSS profile in reach from For You, then fill the remaining slots in quality order.
  const firstBySource = profiles.map(({ submitList }) => submitList[0])
  const available = new Set(eligible.map(({ id }) => id))
  const anchorIds = new Set(firstBySource.map(({ articleId }) => articleId))
  const previousCards = (previous.discover ?? []).filter(({ articleId }) => available.has(articleId) && !anchorIds.has(articleId))
  firstBySource.push(...await select(previousCards.map(({ articleId, userId }) => ({ id: articleId, userId })),
    discoverCount - firstBySource.length))
  const anchors = new Set(firstBySource.map(({ articleId }) => articleId))
  const extras = await select(eligible.filter(({ id }) => !anchors.has(id)), discoverCount - anchors.size)
  const discover = [...firstBySource, ...extras].sort((a, b) =>
    (priority.get(a.articleId) ?? candidates.length) - (priority.get(b.articleId) ?? candidates.length))
  if (discover.length < 400 || profiles.length < 80) {
    throw new Error('Offline library is too small: ' + discover.length + ' articles / ' + profiles.length + ' RSS sources')
  }
  const today = await select(eligible.filter(({ today, id }) => today || todayIds.has(id)), maxToday)
  const snapshot = { discover, today, profiles }

  await mkdir(assetDir, { recursive: true })
  for (const file of new Set(outputAssets.values())) {
    const candidate = join(staging, file)
    if (await access(candidate).then(() => true, () => false)) await rename(candidate, join(assetDir, file))
  }
  await writeOfflineLibrary(snapshot, details, outputAssets)
  console.log({ discover: discover.length, today: today.length, profiles: profiles.length, details: details.size, images: outputAssets.size,
    adminLiked: discover.filter(({ articleId }) => candidates.find(({ id }) => id === articleId)?.adminLiked).length })
} finally {
  await rm(staging, { recursive: true, force: true })
}
