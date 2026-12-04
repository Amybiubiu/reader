export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    const url = new URL(path, 'reed://app')
    const customScheme = url.protocol === 'reed:' || url.protocol === 'com.reeddaily.reednative:'
    const source = customScheme && url.hostname && url.hostname !== 'app' ? '/' + url.hostname + url.pathname : url.pathname
    const route = source.replace(/^\/reed(?=\/|$)/, '')
    if (customScheme) {
      const home = /^\/home(?:\/([^/]+))?\/?$/.exec(route)
      const forYou = /^\/foryou\/?$/i.test(route)
      const bareReedLink = url.protocol === 'reed:' && !url.hostname && !url.pathname
      if (home || forYou || bareReedLink) {
        const segment = home?.[1]?.toLowerCase()
        if (forYou || segment === 'foryou' || segment === 'for-you') return '/for-you' + url.search
        const homeTab = segment === 'today' ? 'today' : segment === 'follow' || segment === 'following' ? 'follow' : 'discover'
        url.searchParams.set('homeTab', homeTab)
        return '/' + url.search
      }
    }
    const article = /^\/post\/(\d+)\/?$/.exec(route)
    if (article) {
      if (url.searchParams.get('commentId')) url.searchParams.set('comments', '1')
      return '/post/' + article[1] + url.search
    }
    const profile = /^\/(?:site-user|user)\/(\d+)\/?$/.exec(route)
    if (profile) return '/user/' + profile[1] + url.search
    const relations = /^\/user\/(\d+)\/followings\/?$/.exec(route)
    if (relations) {
      url.searchParams.set('userId', relations[1])
      return '/my-following' + url.search
    }
    const collection = /^\/follow\/subscription\/([^/]+)\/?$/.exec(route)
    if (collection) return '/subscription/' + collection[1] + url.search
    return path
  } catch {
    return '/'
  }
}
