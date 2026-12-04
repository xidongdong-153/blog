import type { LookupFunction } from 'node:net'
import { isIP } from 'node:net'
import { createPublicLookup, isPublicIpAddress } from '@/server/infra/ssrf'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { validateAiBaseUrl } from './summary-model'

function invalidMcpEndpoint() {
  return new AiAgentServiceError(
    'AI_MCP_INVALID_ENDPOINT',
    '请输入有效的 MCP 地址。地址不得包含账号、密码或片段，生产环境须使用公网 HTTPS 地址。',
  )
}

export const lookupMcpHost: LookupFunction = createPublicLookup(invalidMcpEndpoint)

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
    if (isProduction && (url.protocol !== 'https:' || (isIP(hostname) && !isPublicIpAddress(hostname)))) {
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
