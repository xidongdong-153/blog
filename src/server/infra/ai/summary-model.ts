import type { LookupAddress } from 'node:dns'
import type {
  BodyInit as UndiciBodyInit,
  HeadersInit as UndiciHeadersInit,
  RequestInit as UndiciRequestInit,
} from 'undici'
import type { SummaryProtocol, UpstreamModelItem } from './types'
import dns from 'node:dns/promises'
import net from 'node:net'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'

import { APICallError, generateText } from 'ai'
import { fetch as undiciFetch } from 'undici'
import {
  createSsrfSafeAgent,
  extractIpv4FromMappedIpv6,
  isPrivateOrReservedIp,
  isPublicIpAddress,
} from '@/server/infra/ssrf'
import { isSupportedProtocol } from './types'

export { extractIpv4FromMappedIpv6, isPrivateOrReservedIp }

export type SummaryModelErrorCode =
  | 'INVALID_BASE_URL'
  | 'AUTH_FAILED'
  | 'UPSTREAM_TIMEOUT'
  | 'REQUEST_ABORTED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_INVALID_RESPONSE'
  | 'UPSTREAM_EMPTY_RESPONSE'
  | 'UPSTREAM_TRUNCATED'
  | 'UPSTREAM_RESPONSE_TOO_LARGE'
  | 'CONFIG_INVALID'

export class SummaryModelError extends Error {
  readonly code: SummaryModelErrorCode
  readonly statusCode: number

  constructor(code: SummaryModelErrorCode, message: string, statusCode = 500) {
    super(message)
    this.name = 'SummaryModelError'
    this.code = code
    this.statusCode = statusCode
  }
}

export const MAX_SUMMARY_RESPONSE_BYTES = 1024 * 1024 // 1 MiB

const safeSsrfAgent = createSsrfSafeAgent({
  onBlocked: () =>
    new SummaryModelError('INVALID_BASE_URL', '目标地址解析到了不受允许的内网或保留地址，出于安全考虑已拦截', 400),
})

/**
 * 生产环境 DNS 解析与 IP 安全校验。
 * 拦截 loopback、私网、链路本地、云 metadata 及保留地址。
 * 对 DNS 解析失败返回安全的上游不可用错误。
 */
export async function validateHostResolution(hostname: string): Promise<void> {
  let cleanHost = hostname.toLowerCase().trim()
  if (cleanHost.startsWith('[') && cleanHost.endsWith(']')) {
    cleanHost = cleanHost.slice(1, -1)
  }

  // 如果本身就是 IP 地址（包括 IPv4-mapped IPv6）
  if (net.isIP(cleanHost) || extractIpv4FromMappedIpv6(cleanHost)) {
    if (isPrivateOrReservedIp(cleanHost) || !isPublicIpAddress(cleanHost)) {
      throw new SummaryModelError('INVALID_BASE_URL', '生产环境禁止使用私网、环回或云 metadata IP 地址', 400)
    }
    return
  }

  let addresses: LookupAddress[]
  try {
    addresses = await dns.lookup(cleanHost, { all: true })
  } catch {
    throw new SummaryModelError('UPSTREAM_UNAVAILABLE', '无法解析上游服务域名，请检查 Base URL', 503)
  }

  if (!addresses || addresses.length === 0) {
    throw new SummaryModelError('UPSTREAM_UNAVAILABLE', '无法解析上游服务域名，请检查 Base URL', 503)
  }

  for (const item of addresses) {
    if (isPrivateOrReservedIp(item.address) || !isPublicIpAddress(item.address)) {
      throw new SummaryModelError(
        'INVALID_BASE_URL',
        '生产环境下 Base URL 域名解析结果指向私网、环回或保留地址，已被安全策略拦截',
        400,
      )
    }
  }
}

/**
 * 校验 Base URL 合法性及安全规则。
 * 生产环境下严格拒绝 loopback、私网、链路本地及云 metadata 地址。
 */
export function validateAiBaseUrl(rawUrl: string, options?: { isProduction?: boolean }): string {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new SummaryModelError('INVALID_BASE_URL', 'Base URL 不能为空', 400)
  }

  const trimmed = rawUrl.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new SummaryModelError('INVALID_BASE_URL', 'Base URL 格式无效，必须为合法的 HTTP(S) 地址', 400)
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SummaryModelError('INVALID_BASE_URL', 'Base URL 仅允许 http 或 https 协议', 400)
  }

  if (parsed.username || parsed.password) {
    throw new SummaryModelError('INVALID_BASE_URL', 'Base URL 不得包含用户名或密码', 400)
  }

  if (parsed.search) {
    throw new SummaryModelError('INVALID_BASE_URL', 'Base URL 不得包含 query 查询参数', 400)
  }

  if (parsed.hash) {
    throw new SummaryModelError('INVALID_BASE_URL', 'Base URL 不得包含 hash 片段', 400)
  }

  if (!parsed.hostname) {
    throw new SummaryModelError('INVALID_BASE_URL', 'Base URL 主机名不能为空', 400)
  }

  const isProd = options?.isProduction ?? process.env.NODE_ENV === 'production'
  if (isProd) {
    let host = parsed.hostname.toLowerCase()
    if (host.startsWith('[') && host.endsWith(']')) {
      host = host.slice(1, -1)
    }

    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      host === 'instance-data'
    ) {
      throw new SummaryModelError('INVALID_BASE_URL', '生产环境禁止使用本地或内部网络 Base URL', 400)
    }

    if (
      isPrivateOrReservedIp(host) ||
      ((net.isIP(host) || extractIpv4FromMappedIpv6(host)) && !isPublicIpAddress(host))
    ) {
      throw new SummaryModelError('INVALID_BASE_URL', '生产环境禁止使用私网、环回或云 metadata IP 地址', 400)
    }
  }

  return trimmed
}

export async function validateAiBaseUrlAsync(rawUrl: string, options?: { isProduction?: boolean }): Promise<string> {
  const validated = validateAiBaseUrl(rawUrl, options)
  const isProd = options?.isProduction ?? process.env.NODE_ENV === 'production'
  if (isProd) {
    const parsed = new URL(validated)
    await validateHostResolution(parsed.hostname)
  }
  return validated
}

export interface RestrictedFetchOptions {
  isProduction?: boolean
  timeoutMs?: number
  maxResponseBytes?: number
  fetch?: typeof globalThis.fetch
}

function responseTooLarge(maxBytes: number): SummaryModelError {
  return new SummaryModelError(
    'UPSTREAM_RESPONSE_TOO_LARGE',
    `上游模型服务响应内容超出安全大小限制 (${maxBytes / (1024 * 1024)} MiB)`,
    502,
  )
}

function createSizeLimitedStream(stream: ReadableStream<Uint8Array>, maxBytes: number): ReadableStream<Uint8Array> {
  let totalBytes = 0
  return stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        totalBytes += chunk.byteLength
        if (totalBytes > maxBytes) {
          controller.error(responseTooLarge(maxBytes))
          return
        }
        controller.enqueue(chunk)
      },
    }),
  )
}

function buildUndiciFetchArgs(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  signal: AbortSignal,
): { url: string | URL; init: UndiciRequestInit } {
  const isRequestObject = typeof input !== 'string' && !(input instanceof URL)
  let headersInit: UndiciHeadersInit | undefined
  if (isRequestObject) {
    const merged = new Headers(input.headers)
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => merged.set(key, value))
    }
    headersInit = Array.from(merged.entries())
  } else {
    headersInit = init?.headers as UndiciHeadersInit | undefined
  }

  const method = init?.method ?? (isRequestObject ? input.method : undefined)
  const body = init?.body !== undefined ? init.body : isRequestObject ? input.body : undefined
  const undiciInit: UndiciRequestInit = {
    method,
    headers: headersInit,
    body: body as UndiciBodyInit | undefined,
    signal,
    redirect: 'manual',
    dispatcher: safeSsrfAgent,
  }
  if (typeof body === 'object' && body !== null && (body instanceof ReadableStream || Symbol.asyncIterator in body)) {
    undiciInit.duplex = 'half'
  }
  return {
    url: isRequestObject ? input.url : input,
    init: undiciInit,
  }
}

/**
 * 构造受限安全 fetch，支持生产环境地址拦截、禁止跟随重定向、限制读取大小与超时。
 */
export function createRestrictedFetch(options?: RestrictedFetchOptions): typeof globalThis.fetch {
  const isProd = options?.isProduction ?? process.env.NODE_ENV === 'production'
  const timeoutMs = options?.timeoutMs ?? 20_000
  const maxResponseBytes = options?.maxResponseBytes ?? MAX_SUMMARY_RESPONSE_BYTES
  const request = options?.fetch

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlString = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    validateAiBaseUrl(urlString, { isProduction: isProd })

    const callerSignal =
      init?.signal ?? (typeof input !== 'string' && !(input instanceof URL) ? input.signal : undefined)
    const timeoutSignal = AbortSignal.timeout(timeoutMs)
    const effectiveSignal = callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal
    effectiveSignal.throwIfAborted()

    let response: Response
    try {
      if (isProd && !request) {
        // 生产默认路径使用带自定义 lookup 的 undici.Agent，在同一建连周期内校验解析 IP，消除 DNS-rebinding TOCTOU。
        const { url, init: undiciInit } = buildUndiciFetchArgs(input, init, effectiveSignal)
        response = (await undiciFetch(url, undiciInit)) as unknown as Response
      } else {
        if (isProd) {
          const parsed = new URL(urlString)
          const { promise: interrupted, reject } = Promise.withResolvers<never>()
          const abortLookup = () => reject(effectiveSignal.reason)
          effectiveSignal.addEventListener('abort', abortLookup, { once: true })
          try {
            await Promise.race([validateHostResolution(parsed.hostname), interrupted])
          } finally {
            effectiveSignal.removeEventListener('abort', abortLookup)
          }
        }

        // 严禁跟随任何重定向。
        const modifiedInit: RequestInit = {
          ...init,
          signal: effectiveSignal,
          redirect: 'manual',
        }
        response = await (request ?? globalThis.fetch)(input, modifiedInit)
      }
    } catch (err) {
      throw classifyAiError(err)
    }

    // 拦截 3xx 重定向并释放底层连接
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {})
      throw new SummaryModelError('UPSTREAM_ERROR', '上游服务发生重定向，出于安全考虑已拦截', 502)
    }

    // 检查 Content-Length 响应头
    const contentLength = response.headers.get('content-length')
    if (contentLength) {
      const parsedLength = Number.parseInt(contentLength, 10)
      if (!Number.isNaN(parsedLength) && parsedLength > maxResponseBytes) {
        try {
          await response.body?.cancel()
        } catch {
          // ignore
        }
        throw responseTooLarge(maxResponseBytes)
      }
    }

    if (!response.body) {
      return response
    }

    const limitedStream = createSizeLimitedStream(response.body, maxResponseBytes)
    const limitedResponse = new Response(limitedStream, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    })

    try {
      Object.defineProperty(limitedResponse, 'url', { value: response.url })
    } catch {
      // ignore
    }

    return limitedResponse
  }
}

export interface SummaryModelFactoryConfig {
  protocol: SummaryProtocol
  baseURL: string
  modelId: string
  apiKey: string
  fetch?: typeof globalThis.fetch
}

/**
 * 创建统一模型实例（三协议分发）
 */
export function createSummaryModel(config: SummaryModelFactoryConfig) {
  if (!config.protocol || !isSupportedProtocol(config.protocol)) {
    throw new SummaryModelError('CONFIG_INVALID', `不支持的模型协议: ${String(config.protocol)}`, 400)
  }

  if (!config.apiKey || typeof config.apiKey !== 'string' || !config.apiKey.trim()) {
    throw new SummaryModelError('CONFIG_INVALID', '模型 API Key 不能为空', 400)
  }

  const effectiveFetch = config.fetch || createRestrictedFetch()

  if (config.protocol === 'anthropic-messages') {
    const provider = createAnthropic({
      baseURL: config.baseURL,
      apiKey: config.apiKey,
      fetch: effectiveFetch,
    })
    return provider.messages(config.modelId)
  }

  const provider = createOpenAI({
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    fetch: effectiveFetch,
  })

  return config.protocol === 'openai-completions' ? provider.chat(config.modelId) : provider.responses(config.modelId)
}

function findSummaryModelError(error: unknown, visited = new Set<unknown>()): SummaryModelError | null {
  if (!error || typeof error !== 'object' || visited.has(error)) {
    return null
  }
  if (error instanceof SummaryModelError) {
    return error
  }
  visited.add(error)

  if ('cause' in error) {
    const found = findSummaryModelError((error as { cause?: unknown }).cause, visited)
    if (found) return found
  }
  if ('lastError' in error) {
    const found = findSummaryModelError((error as { lastError?: unknown }).lastError, visited)
    if (found) return found
  }
  if ('errors' in error && Array.isArray((error as { errors?: unknown }).errors)) {
    for (const item of (error as { errors: unknown[] }).errors) {
      const found = findSummaryModelError(item, visited)
      if (found) return found
    }
  }
  return null
}

function getCauseErrorCode(error: unknown): string | undefined {
  let current: unknown = error
  const visited = new Set<unknown>()
  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current)
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string' && code) {
      return code
    }
    current = 'cause' in current ? (current as { cause?: unknown }).cause : undefined
  }
  return undefined
}

/**
 * 将 AI SDK 或网络调用错误分类为安全友好的统一异常，不泄露上游 body、key 或 prompt。
 */
export function classifyAiError(error: unknown): SummaryModelError {
  const embedded = findSummaryModelError(error)
  if (embedded) {
    return embedded
  }

  if (error instanceof Error) {
    if (error.message.includes('超出安全大小限制')) {
      return new SummaryModelError('UPSTREAM_RESPONSE_TOO_LARGE', '上游模型服务响应内容超出安全大小限制 (1 MiB)', 502)
    }
    const name = error.name
    if (name === 'TimeoutError' || error.message.toLowerCase().includes('timeout')) {
      return new SummaryModelError('UPSTREAM_TIMEOUT', '请求上游模型服务超时', 504)
    }
    if (name === 'AbortError') {
      return new SummaryModelError('REQUEST_ABORTED', '模型请求已取消', 499)
    }
  }

  if (APICallError.isInstance(error)) {
    const status = error.statusCode
    if (status === 401 || status === 403) {
      return new SummaryModelError('AUTH_FAILED', '上游模型认证失败，请检查 API Key 是否正确或具有权限', 401)
    }
    if (!status) {
      return new SummaryModelError('UPSTREAM_UNAVAILABLE', '无法连接至上游模型服务，请检查网络或 Base URL', 503)
    }
    if (status >= 400 && status < 500) {
      return new SummaryModelError('UPSTREAM_ERROR', `上游模型服务请求错误 (HTTP ${status})`, status)
    }
    return new SummaryModelError('UPSTREAM_ERROR', `上游模型服务内部故障 (HTTP ${status})`, 502)
  }

  const errorCode = getCauseErrorCode(error)
  if (errorCode === 'UND_ERR_CONNECT_TIMEOUT' || errorCode === 'ETIMEDOUT') {
    return new SummaryModelError('UPSTREAM_TIMEOUT', '请求上游模型服务超时', 504)
  }
  if (errorCode === 'ENOTFOUND' || errorCode === 'EAI_AGAIN' || errorCode === 'ENODATA') {
    return new SummaryModelError('UPSTREAM_UNAVAILABLE', '无法解析上游服务域名，请检查 Base URL', 503)
  }
  if (
    errorCode === 'ECONNREFUSED' ||
    errorCode === 'ECONNRESET' ||
    errorCode === 'EHOSTUNREACH' ||
    errorCode === 'ENETUNREACH' ||
    errorCode === 'EPIPE'
  ) {
    return new SummaryModelError('UPSTREAM_UNAVAILABLE', '无法连接至上游模型服务，请检查网络或 Base URL', 503)
  }

  // JSON 解析或 schema 不匹配
  if (error instanceof SyntaxError || (error instanceof Error && error.message.includes('JSON'))) {
    return new SummaryModelError('UPSTREAM_INVALID_RESPONSE', '上游模型服务返回了非法的响应格式', 502)
  }

  return new SummaryModelError('UPSTREAM_ERROR', '调用模型服务时发生未知错误', 500)
}

export const TEST_CONNECTION_PROMPT = '只回复：摘要测试成功'

export interface TestSummaryConnectionResult {
  text: string
  finishReason: string
  usage?: {
    inputTokens?: number
    outputTokens?: number
  }
}

/**
 * 使用当前配置发起短文本测试，验证服务可用性、返回文本及 finishReason。
 */
export async function testSummaryModelConnection(
  config: SummaryModelFactoryConfig,
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<TestSummaryConnectionResult> {
  const timeoutMs = options?.timeoutMs ?? 20_000
  const model = createSummaryModel({
    ...config,
    fetch: config.fetch || createRestrictedFetch({ timeoutMs }),
  })

  let result
  try {
    result = await generateText({
      model,
      prompt: TEST_CONNECTION_PROMPT,
      maxOutputTokens: 64,
      maxRetries: 0,
      timeout: { totalMs: timeoutMs },
      telemetry: { isEnabled: false },
      abortSignal: options?.signal,
    })
  } catch (err) {
    throw classifyAiError(err)
  }

  const text = result.text.trim()
  if (text.length === 0) {
    throw new SummaryModelError('UPSTREAM_EMPTY_RESPONSE', '模型返回了空文本', 502)
  }

  if (result.finishReason !== 'stop') {
    throw new SummaryModelError(
      'UPSTREAM_TRUNCATED',
      `模型未正常完成文本生成 (finishReason: ${result.finishReason})`,
      502,
    )
  }

  return {
    text,
    finishReason: result.finishReason,
    usage: {
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
    },
  }
}

export interface FetchUpstreamModelsOptions {
  baseUrl: string
  apiKey: string
  fetch?: typeof globalThis.fetch
  timeoutMs?: number
}

/**
 * 探测并拉取上游服务提供的模型列表（兼容 OpenAI、DeepSeek、通用中转等 /models 规范）
 */
export async function fetchUpstreamModels(options: FetchUpstreamModelsOptions): Promise<UpstreamModelItem[]> {
  if (!options.baseUrl || typeof options.baseUrl !== 'string' || !options.baseUrl.trim()) {
    throw new SummaryModelError('INVALID_BASE_URL', 'Base URL 不能为空', 400)
  }

  if (!options.apiKey || typeof options.apiKey !== 'string' || !options.apiKey.trim()) {
    throw new SummaryModelError('CONFIG_INVALID', '模型 API Key 不能为空', 400)
  }

  const timeoutMs = options.timeoutMs ?? 10_000
  const effectiveFetch = options.fetch || createRestrictedFetch({ timeoutMs })

  const rawBaseUrl = options.baseUrl.trim().replace(/\/+$/, '')
  const candidates: string[] = []

  if (rawBaseUrl.endsWith('/v1')) {
    candidates.push(`${rawBaseUrl}/models`)
    candidates.push(`${rawBaseUrl.slice(0, -3)}/models`)
  } else {
    candidates.push(`${rawBaseUrl}/models`)
    candidates.push(`${rawBaseUrl}/v1/models`)
  }

  let lastError: Error | null = null

  for (let i = 0; i < candidates.length; i++) {
    const candidateUrl = candidates[i]
    try {
      const res = await effectiveFetch(candidateUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${options.apiKey.trim()}`,
          Accept: 'application/json',
        },
      })

      if (res.status === 200) {
        const json = await res.json().catch(() => null)
        if (!json || typeof json !== 'object' || !Array.isArray(json.data)) {
          throw new SummaryModelError('UPSTREAM_INVALID_RESPONSE', '上游模型列表响应不是合法的 JSON 格式', 502)
        }

        const models: UpstreamModelItem[] = []
        for (const item of json.data) {
          if (item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim()) {
            models.push({
              id: item.id.trim(),
              displayName:
                typeof item.display_name === 'string' && item.display_name.trim()
                  ? item.display_name.trim()
                  : item.id.trim(),
            })
          }
        }

        return models
      }

      if (res.status === 401 || res.status === 403) {
        throw new SummaryModelError('AUTH_FAILED', '上游模型认证失败，请检查 API Key 是否正确或具有权限', 401)
      }

      if (res.status === 404 || res.status === 405) {
        lastError = new SummaryModelError('UPSTREAM_ERROR', '未探测到上游服务的 models 接口 (HTTP 404)', 404)
        continue
      }

      throw new SummaryModelError(
        'UPSTREAM_ERROR',
        `上游模型服务请求错误 (HTTP ${res.status})`,
        res.status >= 400 && res.status < 600 ? res.status : 502,
      )
    } catch (err) {
      if (err instanceof SummaryModelError && (err.code === 'AUTH_FAILED' || err.statusCode === 401)) {
        throw err
      }

      lastError = err instanceof Error ? err : new Error(String(err))
      if (i === candidates.length - 1) {
        throw classifyAiError(lastError)
      }
    }
  }

  throw classifyAiError(lastError ?? new SummaryModelError('UPSTREAM_ERROR', '获取模型列表失败', 502))
}
