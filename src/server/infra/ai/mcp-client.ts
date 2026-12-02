import type { CallToolResult, ListToolsResult } from '@ai-sdk/mcp'
import type { ToolSet } from 'ai'
import type { LookupFunction } from 'node:net'
import type { AiMcpToolSummary } from '@/lib/ai-capabilities'
import type { AiMcpConnectionTarget } from '@/server/modules/ai/capabilities/capabilities.service'
import { createHash } from 'node:crypto'
import { lookup } from 'node:dns'
import { isIP } from 'node:net'
import { createMCPClient, MCPClientError } from '@ai-sdk/mcp'
import { dynamicTool, jsonSchema } from 'ai'
import { Agent } from 'undici'
import { z } from 'zod/v3'
import { MAX_AI_MCP_TOOL_SUMMARIES } from '@/lib/ai-capabilities'
import { MAX_MCP_RESULT_LENGTH } from '@/lib/ai-capability-tools'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import {
  classifyAiError,
  createRestrictedFetch,
  extractIpv4FromMappedIpv6,
  isPrivateOrReservedIp,
  SummaryModelError,
  validateAiBaseUrl,
} from './summary-model'

const MCP_DISCOVERY_TIMEOUT_MS = 8_000
const MCP_CALL_TIMEOUT_MS = 15_000
const MCP_CLOSE_TIMEOUT_MS = 1_000
const MCP_MAX_PAGES = 4
const MCP_MAX_TOOL_NAME_LENGTH = 128
const MCP_MAX_TOOL_DESCRIPTION_LENGTH = 240
const MCP_MAX_SCHEMA_BYTES = 8 * 1024
const MCP_MAX_ARGUMENT_BYTES = 32 * 1024
const toolArguments = z.record(z.unknown())

type McpConnection = Pick<AiMcpConnectionTarget, 'endpoint' | 'getBearerToken'>
type McpTool = ListToolsResult['tools'][number]
type McpClient = Awaited<ReturnType<typeof createMCPClient>>

function isPublicMcpAddress(address: string): boolean {
  const family = isIP(address)
  if (!family || isPrivateOrReservedIp(address)) return false
  if (family === 4 || extractIpv4FromMappedIpv6(address)) return true
  // 连接只使用公开的 IPv6 单播地址，排除封装 IPv4 流量的过渡网段。
  return /^[23][\da-f]{3}:/i.test(address) && !/^(?:2002:|2001:(?:0:|:))/.test(address)
}

const lookupMcpHost: LookupFunction = (host, options, callback) => {
  lookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '')
    const first = addresses[0]
    if (!first || addresses.some(({ address }) => !isPublicMcpAddress(address))) {
      return callback(new SummaryModelError('INVALID_BASE_URL', '生产环境的 MCP 地址必须指向公网', 400), '')
    }
    if (options.all) callback(null, addresses)
    else callback(null, first.address, first.family)
  })
}

function mcpConnectionError(error: unknown): AiAgentServiceError {
  if (error instanceof AiAgentServiceError) return error
  if (classifyAiError(error).code === 'INVALID_BASE_URL') {
    return new AiAgentServiceError('AI_MCP_INVALID_ENDPOINT', '生产环境的 MCP 地址必须使用 HTTPS 并指向公网')
  }
  if (MCPClientError.isInstance(error) && (error.statusCode === 401 || error.statusCode === 403)) {
    return new AiAgentServiceError('AI_MCP_AUTH_FAILED', 'MCP 服务拒绝连接，请检查令牌和权限。', 502)
  }
  return new AiAgentServiceError('AI_MCP_UNAVAILABLE', 'MCP 服务无法连接或读取工具，请检查地址和服务状态。', 502)
}

function createMcpFetch(endpoint: URL, bearerToken: string | null, dispatcher: Agent) {
  const limitedFetch = createRestrictedFetch({
    // 生产环境由 dispatcher 在建立连接时校验 DNS 返回的地址。
    isProduction: false,
    timeoutMs: MCP_CALL_TIMEOUT_MS,
    maxResponseBytes: 512 * 1024,
    fetch: (input, init) => {
      const request = { ...init, dispatcher }
      return globalThis.fetch(input, request)
    },
  })
  const fetchMcp: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    if (url.href !== endpoint.href) {
      throw new AiAgentServiceError('AI_MCP_INVALID_ENDPOINT', 'MCP 请求地址与保存的连接地址不一致')
    }
    const headers = new Headers(init?.headers)
    headers.delete('cookie')
    headers.delete('proxy-authorization')
    headers.delete('host')
    headers.delete('authorization')
    if (bearerToken) headers.set('Authorization', `Bearer ${bearerToken}`)
    const isClose = init?.method === 'DELETE'
    const closeTimeout = isClose ? AbortSignal.timeout(MCP_CLOSE_TIMEOUT_MS) : undefined
    const signal =
      closeTimeout && init?.signal ? AbortSignal.any([closeTimeout, init.signal]) : (closeTimeout ?? init?.signal)
    const response = await limitedFetch(url, { ...init, headers, signal })
    if (isClose) await response.body?.cancel().catch(() => {})
    return response
  }
  return fetchMcp
}

async function listMcpTools(client: McpClient, signal: AbortSignal, bearerToken: string | null) {
  const tools = new Map<string, McpTool>()
  const seenCursors = new Set<string>()
  const encodedToken = bearerToken ? JSON.stringify(bearerToken).slice(1, -1) : null
  let cursor: string | undefined
  for (let page = 0; page < MCP_MAX_PAGES; page++) {
    const result = await client.listTools({ params: cursor ? { cursor } : undefined, options: { signal } })
    for (const tool of result.tools) {
      if (!tool.name.trim() || tool.name.length > MCP_MAX_TOOL_NAME_LENGTH || tools.has(tool.name)) continue
      if (tool.inputSchema.type !== 'object') continue
      const schema = JSON.stringify(tool.inputSchema)
      if (Buffer.byteLength(schema) > MCP_MAX_SCHEMA_BYTES || (encodedToken && schema.includes(encodedToken))) continue
      tools.set(tool.name, tool)
      if (tools.size === MAX_AI_MCP_TOOL_SUMMARIES) return [...tools.values()]
    }
    cursor = result.nextCursor
    if (!cursor || seenCursors.has(cursor)) break
    seenCursors.add(cursor)
  }
  return [...tools.values()]
}

async function openMcpConnection(target: McpConnection, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(MCP_DISCOVERY_TIMEOUT_MS)
  const discoverySignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  const isProduction = process.env.NODE_ENV === 'production'
  const dispatcher = new Agent({ connections: 2, connect: isProduction ? { lookup: lookupMcpHost } : undefined })
  let client: McpClient | undefined
  let closing: Promise<void> | undefined
  const close = () =>
    (closing ??= (async () => {
      try {
        await client?.close()
      } finally {
        await dispatcher.destroy()
      }
    })().catch(() => {}))
  try {
    const endpoint = new URL(validateAiBaseUrl(target.endpoint, { isProduction }))
    const hostname = endpoint.hostname.replace(/^\[|\]$/g, '')
    if (isProduction && (endpoint.protocol !== 'https:' || (isIP(hostname) && !isPublicMcpAddress(hostname)))) {
      throw new SummaryModelError('INVALID_BASE_URL', '生产环境的 MCP 地址必须使用 HTTPS 并指向公网', 400)
    }
    const bearerToken = target.getBearerToken()
    client = await createMCPClient({
      transport: { type: 'http', url: endpoint.href, fetch: createMcpFetch(endpoint, bearerToken, dispatcher) },
      initializationOptions: { signal: discoverySignal },
      maxRetries: 0,
    })
    const tools = await listMcpTools(client, discoverySignal, bearerToken)
    const redact = (value: string) => (bearerToken ? value.replaceAll(bearerToken, '[已隐藏凭据]') : value)
    return { client, tools, redact, close }
  } catch (error) {
    await close()
    if (timeout.aborted) throw new AiAgentServiceError('AI_MCP_TIMEOUT', '连接 MCP 服务超时，请检查服务状态。', 504)
    throw mcpConnectionError(error)
  }
}

export async function inspectMcpConnection(target: McpConnection, signal?: AbortSignal): Promise<AiMcpToolSummary[]> {
  const { tools, redact, close } = await openMcpConnection(target, signal)
  try {
    return tools.map(({ name, description }) => ({
      name: redact(name).slice(0, MCP_MAX_TOOL_NAME_LENGTH),
      description: redact(description ?? '')
        .trim()
        .slice(0, MCP_MAX_TOOL_DESCRIPTION_LENGTH),
    }))
  } finally {
    await close()
  }
}

function getMcpResultText(result: CallToolResult): string {
  if (Array.isArray(result.content)) {
    const text = result.content.flatMap((part) =>
      part.type === 'text' && typeof part.text === 'string' ? [part.text] : [],
    )
    if (text.length) return text.join('\n')
  }
  const structured = result.structuredContent ?? result.toolResult
  return structured === undefined ? '' : JSON.stringify(structured)
}

export async function createMcpTools(target: AiMcpConnectionTarget, signal: AbortSignal) {
  const session = await openMcpConnection(target, signal)
  try {
    const tools: ToolSet = {}
    for (const { name, description, inputSchema } of session.tools) {
      const key = createHash('sha256').update(target.id).update('\0').update(name).digest('hex').slice(0, 24)
      const toolName = session.redact(name).slice(0, MCP_MAX_TOOL_NAME_LENGTH)
      const title = `${target.name} · ${toolName}`
      const summary = session
        .redact(description ?? '')
        .trim()
        .slice(0, MCP_MAX_TOOL_DESCRIPTION_LENGTH)
      tools[`mcp-${key}`] = dynamicTool({
        title,
        description: summary ? `${title}\n${summary}` : title,
        inputSchema: jsonSchema(inputSchema as Parameters<typeof jsonSchema>[0]),
        async execute(input, { abortSignal }) {
          const args = toolArguments.parse(input)
          if (Buffer.byteLength(JSON.stringify(args)) > MCP_MAX_ARGUMENT_BYTES) {
            throw new AiAgentServiceError('AI_MCP_INPUT_TOO_LARGE', 'MCP 工具参数过大。')
          }
          try {
            const result = await session.client.callTool({
              name,
              arguments: args,
              options: { signal: abortSignal, timeout: MCP_CALL_TIMEOUT_MS },
            })
            if (result.isError === true) throw new Error('MCP tool returned an error')
            const text = session.redact(getMcpResultText(result))
            return {
              serverName: target.name,
              toolName,
              text: text.slice(0, MAX_MCP_RESULT_LENGTH),
              truncated: text.length > MAX_MCP_RESULT_LENGTH,
            }
          } catch {
            abortSignal?.throwIfAborted()
            throw new AiAgentServiceError('AI_MCP_TOOL_FAILED', 'MCP 工具执行失败，请检查服务状态和工具参数。', 502)
          }
        },
      })
    }
    return { tools, close: session.close }
  } catch (error) {
    await session.close()
    throw error
  }
}
