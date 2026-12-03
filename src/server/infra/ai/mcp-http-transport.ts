import type { JSONRPCError, JSONRPCResponse, MCPTransport } from '@ai-sdk/mcp'
import type { Response } from 'undici'
import type { parseMcpEndpoint } from './mcp-endpoint'
import { MCPClientError, validateJSONRPCMessage } from '@ai-sdk/mcp'
import { parseJsonEventStream } from 'ai'
import { Agent, fetch, Headers } from 'undici'
import { z } from 'zod/v3'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { lookupMcpHost } from './mcp-endpoint'

const MCP_CLOSE_TIMEOUT_MS = 1_000
const eventSchema = z.unknown()

function incompleteResponse() {
  return new AiAgentServiceError('AI_MCP_UPSTREAM_ERROR', 'MCP 服务未返回完整的协议响应。', 502)
}

function cancelBody(response: Response) {
  return response.body?.cancel().catch(() => {})
}

function encodeMcpName(value: string): string {
  // MCP 文本头保留普通 ASCII，其他值使用协议规定的 Base64 形式。
  if (/^[\t\x20-\x7E]+$/.test(value) && value.trim() === value && !/^=\?base64\?.*\?=$/.test(value)) return value
  return `=?base64?${Buffer.from(value).toString('base64')}?=`
}

function readRpcMessage(value: unknown) {
  if (value === null || typeof value !== 'object' || !('jsonrpc' in value)) return undefined
  return validateJSONRPCMessage(value)
}

async function receive(response: Response, accept: (message: unknown) => boolean) {
  const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  if (contentType === 'application/json') {
    const body: unknown = await response.json()
    if ((Array.isArray(body) ? body : [body]).some(accept)) return
    throw incompleteResponse()
  }
  if (contentType !== 'text/event-stream' || !response.body) {
    await cancelBody(response)
    throw incompleteResponse()
  }

  // Undici and the SDK describe Node's native Web Streams with different type declarations.
  const stream = response.body as unknown as ReadableStream<Uint8Array>
  const reader = parseJsonEventStream({ stream, schema: eventSchema }).getReader()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw incompleteResponse()
      // SSE 服务可能通过独立事件发送心跳，只有 JSON-RPC 消息可以完成请求。
      if (value.success && accept(value.value)) return
    }
  } finally {
    // RPC 回包已到达时释放当前 POST 的 SSE，即使服务端还保持连接。
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export function createMcpHttpTransport(
  endpoint: ReturnType<typeof parseMcpEndpoint>,
  bearerToken: string | null,
  isProduction: boolean,
  signal?: AbortSignal,
): MCPTransport {
  const agent = new Agent({
    connections: 3,
    headersTimeout: 0,
    bodyTimeout: 0,
    connect: isProduction ? { lookup: lookupMcpHost } : undefined,
  })
  const dispatcher = agent.compose(
    (dispatch) => (options, handler) => dispatch({ ...options, path: endpoint.path }, handler),
  )
  const controller = new AbortController()
  const lifetime = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
  let protocolVersion: string | undefined
  let sessionId: string | undefined
  let legacy = false
  let discoveryError: Error | undefined
  let closing: Promise<void> | undefined
  let inboundActive = false
  let inboundUnsupported = false
  type InboundResult = { message: JSONRPCResponse | JSONRPCError } | { error: unknown }
  const pending = new Map<string, (reply: InboundResult) => void>()

  async function request(
    method: 'GET' | 'POST' | 'DELETE',
    signal: AbortSignal,
    headers = new Headers(),
    body?: string,
    includeSession = true,
  ) {
    if (protocolVersion) headers.set('mcp-protocol-version', protocolVersion)
    const requestSession = includeSession ? sessionId : undefined
    if (requestSession) headers.set('mcp-session-id', requestSession)
    if (bearerToken) headers.set('authorization', `Bearer ${bearerToken}`)
    const response = await fetch(endpoint.url.origin, { method, headers, body, signal, dispatcher, redirect: 'manual' })
    if (response.status >= 300 && response.status < 400) {
      await cancelBody(response)
      const error = new AiAgentServiceError('AI_MCP_UPSTREAM_REDIRECT', 'MCP 服务返回重定向，请填写最终服务地址。', 502)
      if (headers.get('mcp-method') === 'server/discover') discoveryError = error
      throw error
    }
    if (!response.ok) {
      if (response.status === 404 && requestSession === sessionId) sessionId = undefined
      await cancelBody(response)
      const error = new MCPClientError({ message: 'MCP HTTP request failed', statusCode: response.status })
      // SDK 会尝试回落到 initialize；真实的上游拒绝不应被第二次请求掩盖。
      if (
        headers.get('mcp-method') === 'server/discover' &&
        ![400, 404, 405, 415, 422, 501].includes(response.status)
      ) {
        discoveryError = error
      }
      throw error
    }
    if (method !== 'DELETE' && legacy) sessionId = response.headers.get('mcp-session-id') ?? sessionId
    return response
  }

  async function openInbound(onMessage: MCPTransport['onmessage']) {
    if (inboundActive || inboundUnsupported || lifetime.aborted) return
    inboundActive = true
    try {
      const response = await request('GET', lifetime, new Headers({ Accept: 'text/event-stream' }))
      await receive(response, (value) => {
        const message = readRpcMessage(value)
        if (!message) return false
        if ('method' in message) onMessage?.(message)
        else if (message.id !== undefined) pending.get(String(message.id))?.({ message })
        return false
      })
    } catch (error) {
      if (MCPClientError.isInstance(error) && error.statusCode === 405) inboundUnsupported = true
      for (const resolve of pending.values()) resolve({ error })
    } finally {
      inboundActive = false
    }
  }

  async function waitForInbound(reply: Promise<InboundResult>, signal: AbortSignal) {
    signal.throwIfAborted()
    const { promise, reject } = Promise.withResolvers<never>()
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    try {
      const result = await Promise.race([reply, promise])
      if ('error' in result) throw result.error
      return result.message
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }

  const transport: MCPTransport = {
    supportsProtocolVersionDiscovery: true,
    waitsForProtocolVersionDiscovery: true,
    supportsMcpToolParameterHeaders: true,
    setProtocolVersion(value) {
      protocolVersion = value
    },
    async start() {
      lifetime.throwIfAborted()
    },
    async send(message, options) {
      const signal = options?.signal ? AbortSignal.any([lifetime, options.signal]) : lifetime
      signal.throwIfAborted()
      const isRequest = 'method' in message && 'id' in message
      const initializing = isRequest && message.method === 'initialize'
      if (initializing) {
        if (discoveryError) throw discoveryError
        legacy = true
      }
      const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' })
      if (isRequest && !legacy) {
        headers.set('mcp-method', message.method)
        if (message.method === 'tools/call' && typeof message.params?.name === 'string') {
          headers.set('mcp-name', encodeMcpName(message.params.name))
        }
        for (const [name, value] of Object.entries(options?.headers ?? {})) {
          if (name.toLowerCase().startsWith('mcp-param-')) headers.set(name, value)
        }
      }
      if (!isRequest) {
        if (legacy) void openInbound(transport.onmessage)
        const response = await request('POST', signal, headers, JSON.stringify(message))
        await cancelBody(response)
        return
      }

      const id = String(message.id)
      const reply = legacy ? Promise.withResolvers<InboundResult>() : undefined
      if (reply) pending.set(id, reply.resolve)
      try {
        // Legacy MCP 可以把回包发到预开的 GET 流，当 POST 只返回 202 时从该流获取。
        if (legacy && !initializing) void openInbound(transport.onmessage)
        const response = await request('POST', signal, headers, JSON.stringify(message), !initializing)
        if (response.status === 202 && reply) {
          await cancelBody(response)
          if (inboundUnsupported) throw incompleteResponse()
          void openInbound(transport.onmessage)
          const incoming = await waitForInbound(reply.promise, signal)
          transport.onmessage?.(incoming)
          return
        }
        await receive(response, (value) => {
          const incoming = readRpcMessage(value)
          if (!incoming) return false
          if ('method' in incoming) {
            transport.onmessage?.(incoming)
            return false
          }
          if (String(incoming.id) !== id) return false
          transport.onmessage?.(incoming)
          return true
        })
      } finally {
        pending.delete(id)
      }
    },
    close() {
      return (closing ??= (async () => {
        controller.abort()
        transport.onclose?.()
        try {
          if (sessionId) {
            const response = await request('DELETE', AbortSignal.timeout(MCP_CLOSE_TIMEOUT_MS))
            await cancelBody(response)
          }
        } catch {
          // 对端可不支持 DELETE，连接仍需关闭。
        } finally {
          await agent.destroy()
        }
      })())
    },
  }
  return transport
}
