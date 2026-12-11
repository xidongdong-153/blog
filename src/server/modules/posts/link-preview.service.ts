import type { Root as MdastRoot } from 'mdast'
import type { Agent } from 'undici'
import type { LinkPlatform, LinkPreviewData } from '@/lib/link-cards'
import type { AppDatabase } from '@/server/infra/db/client'
import type { LinkPreviewRecord } from '@/server/infra/db/schema/link-previews'
import net from 'node:net'
import { eq, inArray } from 'drizzle-orm'
import remarkCjkFriendly from 'remark-cjk-friendly'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkMdx from 'remark-mdx'
import remarkParse from 'remark-parse'
import { fetch } from 'undici'
import { unified } from 'unified'
import { buildFallbackLinkPreview, canonicalizeLinkUrl, matchLinkPlatform } from '@/lib/link-cards'
import { db as defaultDb } from '@/server/infra/db/client'
import { linkPreviews } from '@/server/infra/db/schema/link-previews'
import { createSsrfSafeAgent, isPublicIpAddress } from '@/server/infra/ssrf'
import { collectLinkCardUrlsFromTree, remarkGfmAlerts } from './mdx-plugins'

const MAX_REDIRECTS = 3
const FETCH_TIMEOUT_MS = 8000
const MAX_JSON_BYTES = 128 * 1024
const MAX_HTML_BYTES = 512 * 1024
const MAX_TITLE_LENGTH = 300
const MAX_DESCRIPTION_LENGTH = 1000
const MAX_UNFURL_URLS = 20
const UNFURL_CONCURRENCY = 3

const OK_TTL_MS = 7 * 24 * 60 * 60 * 1000
const DEGRADED_TTL_MS = 60 * 60 * 1000
const FAILED_TTL_MS = 15 * 60 * 1000

const USER_AGENT = 'Mozilla/5.0 (compatible; XiDongDongBlog-LinkPreview/1.0; +https://github.com/wuwanzhu)'

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  laquo: '«',
  raquo: '»',
  bull: '•',
  slash: '/',
}

class BlockedTargetError extends Error {
  constructor(message = '目标地址不是公网地址，已拒绝探测') {
    super(message)
    this.name = 'BlockedTargetError'
  }
}

class UpstreamFetchError extends Error {
  readonly code: string
  readonly transient: boolean

  constructor(code: string, message: string, transient: boolean) {
    super(message)
    this.name = 'UpstreamFetchError'
    this.code = code
    this.transient = transient
  }
}

interface ProviderFetchResult {
  platform: LinkPlatform
  status: LinkPreviewData['status']
  title: string
  description: string
  errorCode: string | null
  transient: boolean
}

type FetchResponse = Awaited<ReturnType<typeof fetch>>

function assertSafePublicUrl(rawUrl: string): URL {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new BlockedTargetError('网址格式不正确')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BlockedTargetError('仅支持 http / https 协议')
  }
  if (url.username || url.password) {
    throw new BlockedTargetError('网址不得包含账号或密码')
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!hostname || hostname.toLowerCase() === 'localhost') {
    throw new BlockedTargetError('网址缺少有效公网主机名')
  }
  if (net.isIP(hostname) && !isPublicIpAddress(hostname)) {
    throw new BlockedTargetError()
  }
  return url
}

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#\d+|#x[\da-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) {
        return String.fromCodePoint(code)
      }
      return full
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) {
        return String.fromCodePoint(code)
      }
      return full
    }
    return NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? full
  })
}

function cleanText(raw: string, maxLength: number): string {
  const normalized = decodeHtmlEntities(raw).replace(/\s+/g, ' ').trim()
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, maxLength - 1)}…`
}

function cancelBody(response: FetchResponse) {
  return response.body?.cancel().catch(() => {})
}

async function fetchWithSafeRedirects(
  rawUrl: string,
  accept: string,
  agent: Agent,
  signal: AbortSignal,
): Promise<{ response: FetchResponse; finalUrl: string }> {
  let currentUrl = rawUrl
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = assertSafePublicUrl(currentUrl)
    const response = await fetch(target, {
      method: 'GET',
      redirect: 'manual',
      dispatcher: agent,
      signal,
      headers: {
        'user-agent': USER_AGENT,
        accept,
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    })

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      await cancelBody(response)
      if (!location) {
        return { response, finalUrl: target.href }
      }
      if (hop === MAX_REDIRECTS) {
        throw new UpstreamFetchError('TOO_MANY_REDIRECTS', `重定向超过 ${MAX_REDIRECTS} 次`, false)
      }
      try {
        currentUrl = new URL(location, target).href
      } catch {
        throw new UpstreamFetchError('INVALID_REDIRECT', '重定向地址无效', false)
      }
      continue
    }

    return { response, finalUrl: target.href }
  }

  throw new UpstreamFetchError('TOO_MANY_REDIRECTS', `重定向超过 ${MAX_REDIRECTS} 次`, false)
}

async function readJsonWithCap(response: FetchResponse, maxBytes: number): Promise<unknown> {
  if (!response.body) {
    throw new UpstreamFetchError('EMPTY_BODY', '响应体为空', true)
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new UpstreamFetchError('PAYLOAD_TOO_LARGE', 'JSON 响应体超过上限', false)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const buffer = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    buffer.set(chunk, offset)
    offset += chunk.byteLength
  }

  const text = new TextDecoder('utf-8').decode(buffer)
  try {
    return JSON.parse(text)
  } catch {
    throw new UpstreamFetchError('INVALID_JSON', '响应不是有效的 JSON', true)
  }
}

function resolveCharset(contentType: string | null): string {
  if (!contentType) return 'utf-8'
  const match = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType)
  return match?.[1]?.trim().toLowerCase() || 'utf-8'
}

function createHtmlDecoder(charset: string): TextDecoder {
  try {
    return new TextDecoder(charset, { fatal: false })
  } catch {
    return new TextDecoder('utf-8', { fatal: false })
  }
}

async function readHtmlHeadWithCap(response: FetchResponse, maxBytes: number): Promise<string> {
  if (!response.body) return ''

  const decoder = createHtmlDecoder(resolveCharset(response.headers.get('content-type')))
  const reader = response.body.getReader()
  let total = 0
  let html = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue

      const remaining = maxBytes - total
      if (remaining <= 0) {
        await reader.cancel().catch(() => {})
        break
      }

      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
      total += slice.byteLength
      html += decoder.decode(slice, { stream: true })

      const headEndMatch = /<\/head>/i.exec(html)
      if (headEndMatch) {
        html = html.slice(0, headEndMatch.index + headEndMatch[0].length)
        await reader.cancel().catch(() => {})
        return html
      }

      if (total >= maxBytes) {
        await reader.cancel().catch(() => {})
        break
      }
    }
  } finally {
    reader.releaseLock()
  }

  html += decoder.decode()
  return html
}

function isHtmlContentType(contentType: string | null): boolean {
  if (!contentType) return true
  const lower = contentType.toLowerCase()
  return lower.includes('text/html') || lower.includes('application/xhtml+xml')
}

function parseMetaAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const attrRegex = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  for (const match of tag.matchAll(attrRegex)) {
    const name = match[1].toLowerCase()
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    attrs[name] = value
  }
  return attrs
}

function extractOgpMetadata(html: string): { title: string; description: string } {
  const headEndMatch = /<\/head>/i.exec(html)
  const headHtml = headEndMatch ? html.slice(0, headEndMatch.index + headEndMatch[0].length) : html

  const metaValues = new Map<string, string>()
  const metaTagRegex = /<meta\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi
  for (const match of headHtml.matchAll(metaTagRegex)) {
    const attrs = parseMetaAttributes(match[0])
    const key = (attrs.property || attrs.name || '').toLowerCase().trim()
    const content = attrs.content
    if (!key || typeof content !== 'string' || !content.trim()) continue
    if (!metaValues.has(key)) {
      metaValues.set(key, content)
    }
  }

  const titleTagMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(headHtml)
  const rawTitleTag = titleTagMatch ? titleTagMatch[1].replace(/<[^>]+>/g, ' ') : ''

  const rawTitle = metaValues.get('og:title') || metaValues.get('twitter:title') || rawTitleTag
  const rawDescription =
    metaValues.get('og:description') || metaValues.get('twitter:description') || metaValues.get('description') || ''

  return {
    title: rawTitle ? cleanText(rawTitle, MAX_TITLE_LENGTH) : '',
    description: rawDescription ? cleanText(rawDescription, MAX_DESCRIPTION_LENGTH) : '',
  }
}

function isTransientHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

function classifyError(error: unknown): { code: string; transient: boolean } {
  if (error instanceof BlockedTargetError) {
    return { code: 'BLOCKED_TARGET', transient: false }
  }
  if (error instanceof UpstreamFetchError) {
    return { code: error.code, transient: error.transient }
  }
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      return { code: 'TIMEOUT', transient: true }
    }
    const cause = (error as Error & { cause?: unknown }).cause
    if (cause instanceof BlockedTargetError) {
      return { code: 'BLOCKED_TARGET', transient: false }
    }
    if (cause && typeof cause === 'object' && 'code' in cause && typeof cause.code === 'string') {
      return { code: cause.code, transient: true }
    }
  }
  return { code: 'FETCH_ERROR', transient: true }
}

function isXLoginWallTitle(title: string): boolean {
  const normalized = title.trim().toLowerCase()
  return (
    normalized === 'x' ||
    normalized === 'twitter' ||
    normalized === 'log in to x' ||
    normalized === 'log in to x / x' ||
    normalized === 'sign in to x' ||
    normalized === 'x (formerly twitter)'
  )
}

function extractXHandleFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl)
    const match = /^\/(\w{1,15})(?:\/|$)/.exec(parsed.pathname)
    if (!match) return null
    const candidate = match[1]
    if (['i', 'home', 'explore', 'search', 'intent', 'share'].includes(candidate.toLowerCase())) {
      return null
    }
    return candidate
  } catch {
    return null
  }
}

function extractTweetParagraphText(oembedHtml: string): string {
  const pMatch = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(oembedHtml)
  if (!pMatch) return ''
  const withoutBreaks = pMatch[1].replace(/<br\s*\/?>/gi, ' ')
  const withoutTags = withoutBreaks.replace(/<[^>]+>/g, '')
  return cleanText(withoutTags, MAX_DESCRIPTION_LENGTH)
}

async function fetchOgpResult(
  targetUrl: string,
  platform: LinkPlatform,
  agent: Agent,
  signal: AbortSignal,
  options: { filterXLoginWall?: boolean; prefetched?: { response: FetchResponse; finalUrl: string } } = {},
): Promise<ProviderFetchResult> {
  const fallback = buildFallbackLinkPreview(targetUrl)

  const { response } =
    options.prefetched ??
    (await fetchWithSafeRedirects(targetUrl, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', agent, signal))

  if (response.status < 200 || response.status >= 300) {
    await cancelBody(response)
    const transient = isTransientHttpStatus(response.status) || (platform === 'x' && response.status === 403)
    return {
      platform,
      status: 'failed',
      title: fallback.title,
      description: '',
      errorCode: `HTTP_${response.status}`,
      transient,
    }
  }

  if (!isHtmlContentType(response.headers.get('content-type'))) {
    await cancelBody(response)
    return {
      platform,
      status: 'degraded',
      title: fallback.title,
      description: '',
      errorCode: 'NON_HTML',
      transient: false,
    }
  }

  const html = await readHtmlHeadWithCap(response, MAX_HTML_BYTES)
  const meta = extractOgpMetadata(html)
  const resolvedTitle = platform === 'x' ? meta.title.replace(/\s+\/\s+X$/i, '').trim() : meta.title

  if (!resolvedTitle || (options.filterXLoginWall && isXLoginWallTitle(resolvedTitle))) {
    return {
      platform,
      status: 'degraded',
      title: fallback.title,
      description: '',
      errorCode: options.filterXLoginWall && resolvedTitle ? 'X_LOGIN_WALL' : 'NO_METADATA',
      transient: Boolean(options.filterXLoginWall && resolvedTitle),
    }
  }

  return {
    platform,
    status: 'ok',
    title: resolvedTitle,
    description: meta.description,
    errorCode: null,
    transient: false,
  }
}

function isXStatusUrl(canonicalUrl: string): boolean {
  try {
    const parsed = new URL(canonicalUrl)
    return /\/status\/\d+/i.test(parsed.pathname)
  } catch {
    return false
  }
}

async function resolveXPreview(canonicalUrl: string, agent: Agent, signal: AbortSignal): Promise<ProviderFetchResult> {
  const fallback = buildFallbackLinkPreview(canonicalUrl)

  if (isXStatusUrl(canonicalUrl)) {
    const oembedUrl = `https://publish.twitter.com/oembed?url=${encodeURIComponent(canonicalUrl)}&omit_script=true`
    try {
      const { response } = await fetchWithSafeRedirects(oembedUrl, 'application/json', agent, signal)
      if (response.status === 404) {
        await cancelBody(response)
        return {
          platform: 'x',
          status: 'degraded',
          title: fallback.title,
          description: '',
          errorCode: 'X_OEMBED_404',
          transient: false,
        }
      }
      if (response.status === 200) {
        const json = (await readJsonWithCap(response, MAX_JSON_BYTES)) as {
          author_name?: unknown
          author_url?: unknown
          html?: unknown
        } | null
        const authorName =
          json && typeof json.author_name === 'string' ? cleanText(json.author_name, MAX_TITLE_LENGTH) : ''
        const handle =
          (json && typeof json.author_url === 'string' ? extractXHandleFromUrl(json.author_url) : null) ??
          extractXHandleFromUrl(canonicalUrl)
        const tweetText = json && typeof json.html === 'string' ? extractTweetParagraphText(json.html) : ''
        if (authorName || tweetText) {
          const title = authorName
            ? cleanText(handle ? `${authorName} (@${handle})` : `${authorName} on X`, MAX_TITLE_LENGTH)
            : cleanText(tweetText, MAX_TITLE_LENGTH)
          const description = authorName ? tweetText : ''
          return {
            platform: 'x',
            status: 'ok',
            title,
            description,
            errorCode: null,
            transient: false,
          }
        }
      } else {
        await cancelBody(response)
      }
    } catch (error) {
      if (error instanceof BlockedTargetError) throw error
      // 非 404 异常继续回退至 OGP 抓取
    }
  }

  return fetchOgpResult(canonicalUrl, 'x', agent, signal, { filterXLoginWall: true })
}

async function resolveYouTubePreview(
  canonicalUrl: string,
  agent: Agent,
  signal: AbortSignal,
): Promise<ProviderFetchResult> {
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`
  try {
    const { response } = await fetchWithSafeRedirects(oembedUrl, 'application/json', agent, signal)
    if (response.status === 200) {
      const json = (await readJsonWithCap(response, MAX_JSON_BYTES)) as {
        title?: unknown
        author_name?: unknown
      } | null
      const title = json && typeof json.title === 'string' ? cleanText(json.title, MAX_TITLE_LENGTH) : ''
      if (title) {
        const description =
          json && typeof json.author_name === 'string' ? cleanText(json.author_name, MAX_DESCRIPTION_LENGTH) : ''
        return {
          platform: 'youtube',
          status: 'ok',
          title,
          description,
          errorCode: null,
          transient: false,
        }
      }
    } else {
      await cancelBody(response)
    }
  } catch (error) {
    if (error instanceof BlockedTargetError) throw error
    // oEmbed 失败回退至 OGP
  }

  return fetchOgpResult(canonicalUrl, 'youtube', agent, signal)
}

function extractBilibiliBvid(urlString: string): string | null {
  try {
    const parsed = new URL(urlString)
    const match = /\/video\/(BV[\da-z]+)/i.exec(parsed.pathname)
    return match ? match[1] : null
  } catch {
    return null
  }
}

async function fetchBilibiliApiByBvid(
  bvid: string,
  agent: Agent,
  signal: AbortSignal,
): Promise<{ title: string; description: string } | null> {
  const apiUrl = `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`
  try {
    const { response } = await fetchWithSafeRedirects(apiUrl, 'application/json', agent, signal)
    if (response.status !== 200) {
      await cancelBody(response)
      return null
    }
    const json = (await readJsonWithCap(response, MAX_JSON_BYTES)) as {
      code?: unknown
      data?: { title?: unknown; desc?: unknown }
    } | null
    if (!json || typeof json !== 'object' || json.code !== 0 || !json.data?.title) {
      return null
    }
    const title = cleanText(String(json.data.title), MAX_TITLE_LENGTH)
    if (!title) return null
    const rawDesc = typeof json.data.desc === 'string' ? json.data.desc.trim() : ''
    const description = rawDesc && rawDesc !== '-' ? cleanText(rawDesc, MAX_DESCRIPTION_LENGTH) : ''
    return { title, description }
  } catch (error) {
    if (error instanceof BlockedTargetError) throw error
    return null
  }
}

async function resolveBilibiliPreview(
  canonicalUrl: string,
  agent: Agent,
  signal: AbortSignal,
): Promise<ProviderFetchResult> {
  let parsedHost = ''
  try {
    parsedHost = new URL(canonicalUrl).hostname.toLowerCase()
  } catch {
    parsedHost = ''
  }

  if (parsedHost === 'b23.tv') {
    const prefetched = await fetchWithSafeRedirects(
      canonicalUrl,
      'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      agent,
      signal,
    )
    const resolvedUrl = canonicalizeLinkUrl(prefetched.finalUrl) ?? prefetched.finalUrl
    const resolvedPlatform = matchLinkPlatform(resolvedUrl)

    if (resolvedPlatform === 'bilibili') {
      const bvid = extractBilibiliBvid(resolvedUrl)
      if (bvid) {
        const apiData = await fetchBilibiliApiByBvid(bvid, agent, signal)
        if (apiData) {
          await cancelBody(prefetched.response)
          return {
            platform: 'bilibili',
            status: 'ok',
            title: apiData.title,
            description: apiData.description,
            errorCode: null,
            transient: false,
          }
        }
      }
      return fetchOgpResult(resolvedUrl, 'bilibili', agent, signal, { prefetched })
    }

    if (resolvedPlatform === 'x') {
      await cancelBody(prefetched.response)
      return resolveXPreview(resolvedUrl, agent, signal)
    }
    if (resolvedPlatform === 'youtube') {
      await cancelBody(prefetched.response)
      return resolveYouTubePreview(resolvedUrl, agent, signal)
    }
    return fetchOgpResult(resolvedUrl, resolvedPlatform, agent, signal, { prefetched })
  }

  const bvid = extractBilibiliBvid(canonicalUrl)
  if (bvid) {
    const apiData = await fetchBilibiliApiByBvid(bvid, agent, signal)
    if (apiData) {
      return {
        platform: 'bilibili',
        status: 'ok',
        title: apiData.title,
        description: apiData.description,
        errorCode: null,
        transient: false,
      }
    }
  }

  return fetchOgpResult(canonicalUrl, 'bilibili', agent, signal)
}

async function fetchProviderPreview(canonicalUrl: string): Promise<ProviderFetchResult> {
  const platform = matchLinkPlatform(canonicalUrl)
  const fallback = buildFallbackLinkPreview(canonicalUrl)
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  const agent = createSsrfSafeAgent({
    onBlocked: () => new BlockedTargetError(),
    headersTimeout: FETCH_TIMEOUT_MS,
    bodyTimeout: FETCH_TIMEOUT_MS,
  })

  try {
    if (platform === 'x') {
      return await resolveXPreview(canonicalUrl, agent, signal)
    }
    if (platform === 'youtube') {
      return await resolveYouTubePreview(canonicalUrl, agent, signal)
    }
    if (platform === 'bilibili') {
      return await resolveBilibiliPreview(canonicalUrl, agent, signal)
    }
    return await fetchOgpResult(canonicalUrl, platform, agent, signal)
  } catch (error) {
    const { code, transient } = classifyError(error)
    return {
      platform,
      status: 'failed',
      title: fallback.title,
      description: '',
      errorCode: code,
      transient,
    }
  } finally {
    await agent.close()
  }
}

function getTtlMs(status: LinkPreviewData['status']): number {
  if (status === 'ok') return OK_TTL_MS
  if (status === 'degraded') return DEGRADED_TTL_MS
  return FAILED_TTL_MS
}

function rowToLinkPreviewData(row: LinkPreviewRecord): LinkPreviewData {
  return {
    url: row.url,
    platform: row.platform,
    status: row.status,
    title: row.title,
    description: row.description,
  }
}

/**
 * 使用与 `remarkLinkCards` 一致的 MDX AST 规则提取正文中的链接卡片 URL（已规范化并去重）。
 */
export function extractLinkCardUrlsFromMdx(source: string): string[] {
  if (!source.trim()) return []
  try {
    const processor = unified()
      .use(remarkParse)
      .use(remarkMdx)
      .use(remarkGfm)
      .use(remarkMath)
      .use(remarkCjkFriendly)
      .use(remarkGfmAlerts)
    const tree = processor.runSync(processor.parse(source)) as MdastRoot
    return collectLinkCardUrlsFromTree(tree)
  } catch {
    return []
  }
}

/**
 * 批量读取已缓存的链接预览快照（只读查库，单次 IN 查询）。
 */
export async function getLinkPreviewMap(
  urls: readonly string[],
  database: AppDatabase = defaultDb,
): Promise<ReadonlyMap<string, LinkPreviewData>> {
  const canonicalUrls = new Set<string>()
  for (const rawUrl of urls) {
    const canonical = canonicalizeLinkUrl(rawUrl)
    if (canonical) canonicalUrls.add(canonical)
  }

  if (canonicalUrls.size === 0) return new Map()

  const rows = await database
    .select()
    .from(linkPreviews)
    .where(inArray(linkPreviews.url, [...canonicalUrls]))

  const map = new Map<string, LinkPreviewData>()
  for (const row of rows) {
    map.set(row.url, rowToLinkPreviewData(row))
  }
  return map
}

/**
 * 解析并缓存单个链接的预览信息；遇到瞬时上游故障时不降级已有 `ok` 快照。
 */
export async function resolveLinkPreview(
  rawUrl: string,
  options?: { forceRefresh?: boolean; database?: AppDatabase },
): Promise<LinkPreviewData | null> {
  const canonicalUrl = canonicalizeLinkUrl(rawUrl)
  if (!canonicalUrl) return null

  const database = options?.database ?? defaultDb
  const forceRefresh = options?.forceRefresh ?? false

  const [existing] = await database.select().from(linkPreviews).where(eq(linkPreviews.url, canonicalUrl)).limit(1)

  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()

  if (!forceRefresh && existing && existing.expiresAt > nowIso) {
    return rowToLinkPreviewData(existing)
  }

  const fetched = await fetchProviderPreview(canonicalUrl)

  // 已有 ok 记录遇瞬时上游故障且非强制刷新时，保留原元数据并延后重试，不自动降级。
  if (existing && existing.status === 'ok' && fetched.status !== 'ok' && fetched.transient && !forceRefresh) {
    const retryExpiresAt = new Date(nowMs + DEGRADED_TTL_MS).toISOString()
    await database
      .update(linkPreviews)
      .set({
        fetchedAt: nowIso,
        expiresAt: retryExpiresAt,
        errorCode: fetched.errorCode,
      })
      .where(eq(linkPreviews.url, canonicalUrl))
    return rowToLinkPreviewData(existing)
  }

  const expiresAt = new Date(nowMs + getTtlMs(fetched.status)).toISOString()
  const nextRecord: LinkPreviewRecord = {
    url: canonicalUrl,
    platform: matchLinkPlatform(canonicalUrl),
    status: fetched.status,
    title: fetched.title,
    description: fetched.description,
    fetchedAt: nowIso,
    expiresAt,
    errorCode: fetched.errorCode,
  }

  await database
    .insert(linkPreviews)
    .values(nextRecord)
    .onConflictDoUpdate({
      target: linkPreviews.url,
      set: {
        platform: nextRecord.platform,
        status: nextRecord.status,
        title: nextRecord.title,
        description: nextRecord.description,
        fetchedAt: nextRecord.fetchedAt,
        expiresAt: nextRecord.expiresAt,
        errorCode: nextRecord.errorCode,
      },
    })

  return rowToLinkPreviewData(nextRecord)
}

/**
 * 尽力预解析正文中的链接卡片（最多 20 条，并发上限 3，失败静默忽略）。
 */
export async function unfurlPostLinkPreviews(source: string, database: AppDatabase = defaultDb): Promise<void> {
  try {
    const urls = extractLinkCardUrlsFromMdx(source).slice(0, MAX_UNFURL_URLS)
    if (urls.length === 0) return

    let cursor = 0
    async function worker() {
      for (;;) {
        const index = cursor++
        if (index >= urls.length) return
        try {
          await resolveLinkPreview(urls[index], { database })
        } catch {
          // 尽力预解析，单个链接异常不阻断主流程
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(UNFURL_CONCURRENCY, urls.length) }, worker))
  } catch {
    // 永不抛错
  }
}
