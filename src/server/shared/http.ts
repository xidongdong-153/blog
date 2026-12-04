import type { Context, MiddlewareHandler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { createHash, randomUUID } from 'node:crypto'
import { createMiddleware } from 'hono/factory'
import { ZodError } from 'zod/v3'
import { createFailureResponse, createSuccessResponse } from './response'

export const DEFAULT_MAX_JSON_BYTES = 256 * 1024
export const REQUEST_ID_HEADER = 'X-Request-Id'
export const REQUEST_ID_CONTEXT_KEY = 'requestId'

const REQUEST_ID_PATTERN = /^[\w.-]{1,64}$/
const RATE_LIMIT_HASH_LENGTH = 16
const MAX_IP_TOKEN_LENGTH = 64

interface RequestIdEnv {
  Variables: {
    [REQUEST_ID_CONTEXT_KEY]: string
  }
}

export class PayloadTooLargeError extends Error {
  constructor(message = '请求内容过大') {
    super(message)
    this.name = 'PayloadTooLargeError'
  }
}

/**
 * 读取并限制请求体字节大小。
 * 避免在 NextRequest 上使用 hono/body-limit 克隆请求触发 Node 24/26 #state 异常。
 */
export async function readBodyBytes(c: Context, maxBytes: number): Promise<Uint8Array> {
  const contentLength = c.req.header('content-length')
  if (contentLength && !c.req.header('transfer-encoding')) {
    const parsedLength = Number.parseInt(contentLength, 10)
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new PayloadTooLargeError()
    }
  }

  const body = c.req.raw.body
  if (!body) return new Uint8Array(0)

  const reader = body.getReader()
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
        throw new PayloadTooLargeError()
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  if (total === 0) return new Uint8Array(0)
  const buffer = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    buffer.set(chunk, offset)
    offset += chunk.byteLength
  }
  return buffer
}

/**
 * 读取并限制 JSON 请求体大小。
 */
export async function readJsonBody(c: Context, maxBytes: number = DEFAULT_MAX_JSON_BYTES): Promise<unknown> {
  const bytes = await readBodyBytes(c, maxBytes)
  if (bytes.byteLength === 0) return {}
  const text = new TextDecoder().decode(bytes)
  return text.trim() ? JSON.parse(text) : {}
}

/**
 * 读取并限制 FormData 请求体大小，通过受限字节流重建 Request 解析表单。
 */
export async function readLimitedFormData(c: Context, maxBytes: number): Promise<FormData> {
  const bytes = await readBodyBytes(c, maxBytes)
  const bodyBuffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(bodyBuffer).set(bytes)
  const request = new Request(c.req.url, {
    method: c.req.method,
    headers: c.req.raw.headers,
    body: bodyBuffer,
  })
  return request.formData()
}

/**
 * 为每个 API 请求注入或透传符合格式约束的 RequestId，并写入响应头。
 */
export function requestIdMiddleware(): MiddlewareHandler {
  return createMiddleware(async (c, next) => {
    const incoming = c.req.header(REQUEST_ID_HEADER)
    const id = incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID()
    ;(c as unknown as Context<RequestIdEnv>).set(REQUEST_ID_CONTEXT_KEY, id)
    // 在 next() 前写入预处理响应头，确保下游异常进入 onError 时也能携带 X-Request-Id
    c.header(REQUEST_ID_HEADER, id)
    await next()
    c.header(REQUEST_ID_HEADER, id)
  })
}

/**
 * 安全读取当前请求上下文中的 RequestId。
 */
export function getRequestId(c: Context): string | undefined {
  try {
    const value = (c as unknown as Context<RequestIdEnv>).get(REQUEST_ID_CONTEXT_KEY)
    if (typeof value === 'string' && value.length > 0) return value
  } catch {
    // 忽略上下文未初始化时的读取异常
  }
  if (c.finalized) {
    const headerValue = c.res.headers.get(REQUEST_ID_HEADER)
    if (headerValue) return headerValue
  }
  return undefined
}

/**
 * 返回带 requestId 元数据的成功 JSON 响应。
 */
export function jsonSuccess<T, S extends ContentfulStatusCode = 200>(c: Context, data: T, status: S = 200 as S) {
  return c.json(createSuccessResponse(data, getRequestId(c)), status)
}

/**
 * 返回带 requestId 元数据的失败 JSON 响应。
 */
export function jsonFailure<S extends ContentfulStatusCode = ContentfulStatusCode>(
  c: Context,
  error: string,
  status: S,
  code?: string,
) {
  return c.json(createFailureResponse(error, getRequestId(c), code), status)
}

export interface RouteErrorHandlerOptions {
  logTag?: string
  defaultMessage: string
  defaultCode?: string
  tooLargeMessage?: string
  tooLargeCode?: string
  invalidRequestMessage?: string
  invalidRequestCode?: string
  formatZodError?: (err: ZodError) => { message: string; code?: string }
  mapError?: (error: unknown) => { message: string; status: ContentfulStatusCode; code?: string } | null
}

/**
 * 构造统一路由异常处理器：按业务映射 -> 413 -> Zod -> SyntaxError -> 500 兜底顺序处理。
 */
export function createRouteErrorHandler(options: RouteErrorHandlerOptions): (error: unknown, c: Context) => Response {
  const {
    logTag,
    defaultMessage,
    defaultCode,
    tooLargeMessage = '请求内容过大',
    tooLargeCode,
    invalidRequestMessage = '请求格式无效',
    invalidRequestCode,
    formatZodError,
    mapError,
  } = options

  return (error: unknown, c: Context): Response => {
    const mapped = mapError?.(error)
    if (mapped) {
      return jsonFailure(c, mapped.message, mapped.status, mapped.code)
    }
    if (error instanceof PayloadTooLargeError) {
      return jsonFailure(c, tooLargeMessage, 413, tooLargeCode)
    }
    if (error instanceof ZodError) {
      if (formatZodError) {
        const formatted = formatZodError(error)
        return jsonFailure(c, formatted.message, 400, formatted.code ?? invalidRequestCode)
      }
      const message = error.issues.map((issue) => issue.message).join('；') || invalidRequestMessage
      return jsonFailure(c, message, 400, invalidRequestCode)
    }
    if (error instanceof SyntaxError) {
      return jsonFailure(c, invalidRequestMessage, 400, invalidRequestCode)
    }

    const prefix = logTag ? (logTag.startsWith('[') ? logTag : `[${logTag}]`) : '[API]'
    const errorKind = error instanceof Error ? error.name : typeof error
    console.error(`${prefix} 操作失败:`, errorKind)
    return jsonFailure(c, defaultMessage, 500, defaultCode)
  }
}

/**
 * 判断当前是否信任反向代理转发的客户端头信息。
 */
export function isProxyTrusted(): boolean {
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase()
  return raw !== 'false' && raw !== '0'
}

function sanitizeIpToken(raw: string | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_IP_TOKEN_LENGTH) return null
  if (/[\s,]/.test(trimmed)) return null
  if (!/^[\w.:[\]%-]+$/.test(trimmed)) return null
  return trimmed
}

function getTrustedProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim()
  if (!raw || !/^\d+$/.test(raw)) return 1
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1
}

/**
 * 从受信任代理头提取客户端 IP；不可信或缺失时返回 null。
 */
export function getClientIp(c: Context): string | null {
  if (!isProxyTrusted()) return null

  const realIp = sanitizeIpToken(c.req.header('x-real-ip'))
  if (realIp) return realIp

  const forwardedFor = c.req.header('x-forwarded-for')
  if (!forwardedFor) return null

  const list = forwardedFor
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  if (list.length === 0) return null

  const hops = getTrustedProxyHops()
  const index = Math.max(0, list.length - hops)
  return sanitizeIpToken(list[index])
}

/**
 * 生成限流键：优先使用可信客户端 IP，否则按请求特征摘要避免匿名流量全量碰撞。
 */
export function getRateLimitKey(c: Context, fallbackScope = 'anon'): string {
  const ip = getClientIp(c)
  if (ip) return ip

  const userAgent = c.req.header('user-agent') || ''
  const acceptLanguage = c.req.header('accept-language') || ''
  const hash = createHash('sha256')
    .update(`${userAgent}\n${acceptLanguage}`)
    .digest('hex')
    .slice(0, RATE_LIMIT_HASH_LENGTH)
  return `${fallbackScope}:${hash}`
}

function readHeaderValue(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
  const direct = headers[name]
  const value =
    direct !== undefined
      ? direct
      : Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1]
  if (Array.isArray(value)) return value[0]
  return value
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase()
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '[::1]' || normalized === '::1'
}

interface ParsedHost {
  host: string
  hostname: string
  port: string
}

function parseHostHeader(rawHost: string): ParsedHost | null {
  const candidate = rawHost.split(',')[0]?.trim().toLowerCase()
  if (!candidate || /[\s/?#@]/.test(candidate)) return null
  try {
    const parsed = new URL(`http://${candidate}`)
    const explicitPortMatch = candidate.match(/^(?:\[[^\]]+\]|[^:]+):(\d+)$/)
    return {
      host: candidate,
      hostname: parsed.hostname.toLowerCase(),
      port: explicitPortMatch ? explicitPortMatch[1] : parsed.port,
    }
  } catch {
    return null
  }
}

function isMatchingOriginTarget(originUrl: URL, target: ParsedHost): boolean {
  const originHost = originUrl.host.toLowerCase()
  if (originHost === target.host) return true

  const originHostname = originUrl.hostname.toLowerCase()
  if (originUrl.port === target.port && isLoopbackHostname(originHostname) && isLoopbackHostname(target.hostname)) {
    return true
  }
  return false
}

/**
 * 校验 WebSocket 握手 Origin：优先绑定 BETTER_AUTH_URL，未配置时回退至 Host 头。
 */
export function isAllowedWebSocketOrigin(
  origin: string | undefined,
  headers: Record<string, string | string[] | undefined>,
): boolean {
  if (!origin) return true

  let originUrl: URL
  try {
    originUrl = new URL(origin)
  } catch {
    return false
  }

  const configuredAuthUrl = process.env.BETTER_AUTH_URL?.trim()
  if (configuredAuthUrl) {
    try {
      const authUrl = new URL(configuredAuthUrl)
      return isMatchingOriginTarget(originUrl, {
        host: authUrl.host.toLowerCase(),
        hostname: authUrl.hostname.toLowerCase(),
        port: authUrl.port,
      })
    } catch {
      // BETTER_AUTH_URL 非法时回退至请求 Host 校验
    }
  }

  const hostHeader = readHeaderValue(headers, 'host')
  const effectiveHost =
    hostHeader ||
    (isProxyTrusted() && process.env.TRUST_FORWARDED_HOST === 'true'
      ? readHeaderValue(headers, 'x-forwarded-host')
      : undefined)
  if (!effectiveHost) return false

  const parsedTarget = parseHostHeader(effectiveHost)
  if (!parsedTarget) return false
  return isMatchingOriginTarget(originUrl, parsedTarget)
}
