export const LINK_PLATFORMS = ['x', 'github', 'youtube', 'bilibili', 'web'] as const

export type LinkPlatform = (typeof LINK_PLATFORMS)[number]

export interface LinkPreviewData {
  url: string
  platform: LinkPlatform
  status: 'ok' | 'degraded' | 'failed'
  title: string
  description: string
}

const X_HOSTS = new Set(['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'])
const X_CANONICAL_ALIASES = new Set(['twitter.com', 'mobile.twitter.com', 'mobile.x.com'])
const GITHUB_HOSTS = new Set(['github.com', 'www.github.com', 'gist.github.com'])
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'music.youtube.com'])
const BILIBILI_HOSTS = new Set(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com', 'b23.tv'])

function hasUnsafeUrlChars(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code <= 32 || code === 127 || char === '\\') return true
  }
  return false
}

export function isHttpUrl(value: string): boolean {
  if (!value || hasUnsafeUrlChars(value)) return false
  try {
    const url = new URL(value)
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password && Boolean(url.hostname)
    )
  } catch {
    return false
  }
}

export function matchLinkPlatform(url: string): LinkPlatform {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, '')
  } catch {
    return 'web'
  }
  if (X_HOSTS.has(host)) return 'x'
  if (GITHUB_HOSTS.has(host)) return 'github'
  if (YOUTUBE_HOSTS.has(host)) return 'youtube'
  if (BILIBILI_HOSTS.has(host)) return 'bilibili'
  return 'web'
}

export function canonicalizeLinkUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed || hasUnsafeUrlChars(trimmed)) return null

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null

  const cleanHost = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!cleanHost) return null

  url.username = ''
  url.password = ''
  url.hash = ''
  url.hostname = X_CANONICAL_ALIASES.has(cleanHost) ? 'x.com' : cleanHost

  if ((url.protocol === 'http:' && url.port === '80') || (url.protocol === 'https:' && url.port === '443')) {
    url.port = ''
  }

  const platform = matchLinkPlatform(url.href)
  if (platform === 'x') {
    url.searchParams.delete('s')
    url.searchParams.delete('t')
  } else if (platform === 'bilibili') {
    url.searchParams.delete('spm_id_from')
    url.searchParams.delete('vd_source')
  }

  return url.href
}

export function buildFallbackLinkPreview(url: string): LinkPreviewData {
  const canonical = canonicalizeLinkUrl(url) ?? url
  const platform = matchLinkPlatform(canonical)

  let title = canonical
  try {
    const parsed = new URL(canonical)
    const statusHandleMatch = platform === 'x' ? /^\/(\w{1,15})\/status\/\d+/.exec(parsed.pathname) : null
    const statusHandle = statusHandleMatch?.[1]
    if (statusHandle && statusHandle.toLowerCase() !== 'i') {
      title = `@${statusHandle} on X`
    } else {
      const host = parsed.hostname.replace(/^www\./, '')
      const pathAndQuery = `${parsed.pathname === '/' ? '' : parsed.pathname}${parsed.search}`
      title = pathAndQuery ? `${host}${pathAndQuery}` : host
    }
  } catch {
    title = canonical
  }

  if (title.length > 300) {
    title = `${title.slice(0, 297)}...`
  }

  return {
    url: canonical,
    platform,
    status: 'degraded',
    title: title || canonical,
    description: '',
  }
}
