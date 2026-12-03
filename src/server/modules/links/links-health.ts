import type { LookupFunction } from 'node:net'
import { lookup } from 'node:dns'
import { isIP } from 'node:net'
import { Agent, fetch } from 'undici'
import { extractIpv4FromMappedIpv6, isPrivateOrReservedIp } from '@/server/infra/ai/summary-model'

const CHECK_TIMEOUT_MS = 8000
const MAX_REDIRECTS = 3
const BATCH_CONCURRENCY = 5
const HEAD_FALLBACK_STATUSES = new Set([405, 403, 501])

export interface FriendLinkHealthResult {
  url: string
  ok: boolean
  statusCode: number | null
  latencyMs: number
  finalUrl: string | null
  error: string | null
}

class BlockedTargetError extends Error {
  constructor(message = '目标地址不是公网地址，已拒绝探测') {
    super(message)
    this.name = 'BlockedTargetError'
  }
}

function isPublicAddress(address: string): boolean {
  const family = isIP(address)
  if (!family || isPrivateOrReservedIp(address)) return false
  const ipv4 = family === 4 ? address : extractIpv4FromMappedIpv6(address)
  if (ipv4) return !/^(?:192\.0\.2|192\.88\.99|198\.51\.100|203\.0\.113)\./.test(ipv4)
  // 公开 IPv6 单播地址，排除文档地址和封装 IPv4 流量的过渡网段。
  return /^[23][\da-f]{3}:/i.test(address) && !/^(?:2002:|2001:(?:0:|:)|3fff:)/i.test(address)
}

/** 解析域名并要求所有解析结果都是公网地址，防止 DNS 指向内网。 */
const lookupPublicHost: LookupFunction = (host, options, callback) => {
  lookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '')
    const first = addresses[0]
    if (!first || addresses.some(({ address }) => !isPublicAddress(address))) {
      return callback(new BlockedTargetError(), '')
    }
    if (options.all) callback(null, addresses)
    else callback(null, first.address, first.family)
  })
}

/** 只允许 http(s)，且 IP 字面量主机必须是公网地址（IP 字面量不会经过 lookup）。 */
function assertSafeUrl(rawUrl: string): URL {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new BlockedTargetError('网址格式不正确')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BlockedTargetError('仅支持 http / https 协议')
  }
  if (url.username || url.password) throw new BlockedTargetError('网址不得包含账号或密码')
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!hostname) throw new BlockedTargetError('网址缺少主机名')
  if (isIP(hostname) && !isPublicAddress(hostname)) throw new BlockedTargetError()
  return url
}

type ProbeResponse = Awaited<ReturnType<typeof fetch>>

function cancelBody(response: ProbeResponse) {
  return response.body?.cancel().catch(() => {})
}

async function requestOnce(url: URL, agent: Agent, signal: AbortSignal): Promise<ProbeResponse> {
  const options = {
    redirect: 'manual',
    dispatcher: agent,
    signal,
    headers: { 'user-agent': 'XiDongDongBlog-LinkChecker/1.0' },
  } as const
  const head = await fetch(url, { ...options, method: 'HEAD' })
  if (!HEAD_FALLBACK_STATUSES.has(head.status)) return head
  await cancelBody(head)
  return fetch(url, { ...options, method: 'GET' })
}

function describeError(err: unknown): string {
  if (err instanceof BlockedTargetError) return err.message
  if (err instanceof Error) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') return `请求超时（${CHECK_TIMEOUT_MS / 1000} 秒）`
    const cause = (err as Error & { cause?: unknown }).cause
    if (cause instanceof BlockedTargetError) return cause.message
    if (cause && typeof cause === 'object') {
      const code = (cause as { code?: string }).code
      if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return '域名无法解析'
      if (code === 'ECONNREFUSED') return '连接被拒绝'
      if (code === 'ECONNRESET') return '连接被重置'
      if (code && /CERT|TLS|SSL/i.test(code)) return `证书或 TLS 异常（${code}）`
      if (code) return `网络错误（${code}）`
    }
    return err.message || '未知网络错误'
  }
  return '未知网络错误'
}

/**
 * 检测单个友链地址的连通性。
 * 仅探测公网 http(s) 地址；手动处理最多 3 次跳转，每一跳都重新校验 URL 与解析出的 IP。
 */
export async function checkFriendLinkHealth(url: string): Promise<FriendLinkHealthResult> {
  const startedAt = Date.now()
  const elapsed = () => Date.now() - startedAt
  const agent = new Agent({ connect: { lookup: lookupPublicHost } })
  const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS)
  let currentUrl = url
  let statusCode: number | null = null

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const target = assertSafeUrl(currentUrl)
      const response = await requestOnce(target, agent, signal)
      statusCode = response.status
      await cancelBody(response)
      currentUrl = target.href

      const location = response.headers.get('location')
      if (response.status >= 300 && response.status < 400 && location) {
        if (hop === MAX_REDIRECTS) {
          return {
            url,
            ok: false,
            statusCode,
            latencyMs: elapsed(),
            finalUrl: currentUrl,
            error: `重定向超过 ${MAX_REDIRECTS} 次`,
          }
        }
        try {
          currentUrl = new URL(location, target).href
        } catch {
          return { url, ok: false, statusCode, latencyMs: elapsed(), finalUrl: currentUrl, error: '重定向地址无效' }
        }
        continue
      }

      const ok = response.status >= 200 && response.status < 400
      return {
        url,
        ok,
        statusCode,
        latencyMs: elapsed(),
        finalUrl: currentUrl,
        error: ok ? null : `站点返回 HTTP ${response.status}`,
      }
    }
    return {
      url,
      ok: false,
      statusCode,
      latencyMs: elapsed(),
      finalUrl: currentUrl,
      error: `重定向超过 ${MAX_REDIRECTS} 次`,
    }
  } catch (err) {
    return { url, ok: false, statusCode, latencyMs: elapsed(), finalUrl: null, error: describeError(err) }
  } finally {
    await agent.close()
  }
}

/** 批量检测友链连通性，并发上限 5，返回结果顺序与输入一致。 */
export async function checkFriendLinksBatch<T extends { url: string }>(
  items: T[],
): Promise<Array<{ item: T; result: FriendLinkHealthResult }>> {
  const results = Array.from({ length: items.length }) as Array<{ item: T; result: FriendLinkHealthResult }>
  let cursor = 0

  async function worker() {
    for (;;) {
      const index = cursor++
      if (index >= items.length) return
      const item = items[index]
      results[index] = { item, result: await checkFriendLinkHealth(item.url) }
    }
  }

  await Promise.all(Array.from({ length: Math.min(BATCH_CONCURRENCY, items.length) }, worker))
  return results
}
