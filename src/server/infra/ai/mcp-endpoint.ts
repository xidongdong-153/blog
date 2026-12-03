import type { LookupFunction } from 'node:net'
import { lookup } from 'node:dns'
import { isIP } from 'node:net'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { extractIpv4FromMappedIpv6, isPrivateOrReservedIp, validateAiBaseUrl } from './summary-model'

function invalidMcpEndpoint() {
  return new AiAgentServiceError(
    'AI_MCP_INVALID_ENDPOINT',
    '请输入有效的 MCP 地址。地址不得包含账号、密码或片段，生产环境须使用公网 HTTPS 地址。',
  )
}

function isPublicMcpAddress(address: string): boolean {
  const family = isIP(address)
  if (!family || isPrivateOrReservedIp(address)) return false
  const ipv4 = family === 4 ? address : extractIpv4FromMappedIpv6(address)
  if (ipv4) return !/^(?:192\.0\.2|192\.88\.99|198\.51\.100|203\.0\.113)\./.test(ipv4)
  // 公开 IPv6 单播地址，排除文档地址和封装 IPv4 流量的过渡网段。
  return /^[23][\da-f]{3}:/i.test(address) && !/^(?:2002:|2001:(?:0:|:)|3fff:)/i.test(address)
}

export const lookupMcpHost: LookupFunction = (host, options, callback) => {
  lookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '')
    const first = addresses[0]
    if (!first || addresses.some(({ address }) => !isPublicMcpAddress(address))) {
      return callback(invalidMcpEndpoint(), '')
    }
    if (options.all) callback(null, addresses)
    else callback(null, first.address, first.family)
  })
}

export function parseMcpEndpoint(rawUrl: string, isProduction: boolean) {
  const endpoint = rawUrl.trim()
  const match = /^(https?:\/\/[^/?#]+)([/?][^#]*)?$/i.exec(endpoint)
  if (!match || match[1].includes('@') || /[\s\\]/u.test(endpoint)) throw invalidMcpEndpoint()
  if ([...endpoint].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    throw invalidMcpEndpoint()
  }

  try {
    const url = new URL(endpoint)
    const hostname = url.hostname.replace(/^\[|\]$|\.$/g, '')
    const origin = new URL(url.origin)
    origin.hostname = url.hostname.replace(/\.$/, '')
    validateAiBaseUrl(origin.href, { isProduction })
    if (isProduction && (url.protocol !== 'https:' || (isIP(hostname) && !isPublicMcpAddress(hostname)))) {
      throw invalidMcpEndpoint()
    }

    // 构造原始请求目标，避免序列化 URL 时改写 query 的编码或顺序。
    const requestTarget = match[2] ?? ''
    const target = requestTarget.startsWith('/') ? requestTarget : `/${requestTarget}`
    const path = target.replace(/[^\x20-\x7E]/gu, (character) => encodeURIComponent(character))
    return { endpoint, url, path }
  } catch {
    throw invalidMcpEndpoint()
  }
}

export function validateMcpEndpoint(rawUrl: string, options?: { isProduction?: boolean }): string {
  return parseMcpEndpoint(rawUrl, options?.isProduction ?? process.env.NODE_ENV === 'production').endpoint
}
