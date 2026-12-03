import type { CallToolResult, ListToolsResult, MCPClient } from '@ai-sdk/mcp'
import type { ToolSet } from 'ai'
import type { AiMcpToolSummary } from '@/lib/ai-capabilities'
import type { AiMcpConnectionTarget } from '@/server/modules/ai/capabilities/capabilities.service'
import { createHash } from 'node:crypto'
import { createMCPClient, MCPClientError } from '@ai-sdk/mcp'
import { dynamicTool, jsonSchema } from 'ai'
import { z } from 'zod/v3'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { parseMcpEndpoint } from './mcp-endpoint'
import { createMcpHttpTransport } from './mcp-http-transport'

export { validateMcpEndpoint } from './mcp-endpoint'

const MCP_DISCOVERY_REQUEST_TIMEOUT_MS = 120_000
const toolArguments = z.record(z.unknown())
const redacted = '[已隐藏凭据]'

type McpConnection = Pick<AiMcpConnectionTarget, 'getEndpoint' | 'getBearerToken'>
type McpTool = ListToolsResult['tools'][number]

function mcpOperationError(error: unknown, toolCall = false): AiAgentServiceError {
  const visited = new Set<unknown>()
  while (error instanceof Error && !visited.has(error)) {
    visited.add(error)
    if (error instanceof AiAgentServiceError) return error
    if (MCPClientError.isInstance(error) && error.statusCode) {
      if (error.statusCode === 401 || error.statusCode === 403) {
        return new AiAgentServiceError('AI_MCP_AUTH_FAILED', 'MCP 服务拒绝连接，请检查凭据和权限。', 502)
      }
      return new AiAgentServiceError('AI_MCP_UPSTREAM_ERROR', `MCP 服务返回 HTTP ${error.statusCode}。`, 502)
    }
    error = error.cause
  }
  return toolCall
    ? new AiAgentServiceError('AI_MCP_TOOL_FAILED', 'MCP 工具执行失败，请检查服务状态和工具参数。', 502)
    : new AiAgentServiceError('AI_MCP_UNAVAILABLE', 'MCP 服务无法连接或读取工具，请检查地址和服务状态。', 502)
}

async function discover<T>(signal: AbortSignal | undefined, request: (signal: AbortSignal) => Promise<T>) {
  const deadline = AbortSignal.timeout(MCP_DISCOVERY_REQUEST_TIMEOUT_MS)
  const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
  try {
    requestSignal.throwIfAborted()
    const result = await request(requestSignal)
    requestSignal.throwIfAborted()
    return result
  } catch (error) {
    if (deadline.aborted && requestSignal.reason === deadline.reason) {
      throw new AiAgentServiceError('AI_MCP_TIMEOUT', '等待 MCP 握手或工具目录单页响应超时。', 504)
    }
    signal?.throwIfAborted()
    throw error
  }
}

function createMcpRedactor(path: string, bearerToken: string | null) {
  const secrets = new Set<string>()
  function addSecret(value: string) {
    if (!value) return
    secrets.add(value)
    secrets.add(encodeURIComponent(value.toWellFormed()))
    secrets.add(JSON.stringify(value).slice(1, -1))
  }
  if (bearerToken) addSecret(bearerToken)
  const queryIndex = path.indexOf('?')
  if (queryIndex >= 0) {
    const query = path.slice(queryIndex + 1)
    if (query) addSecret(`?${query}`)
    for (const entry of query.split('&')) {
      if (!entry) continue
      const divider = entry.indexOf('=')
      if (divider === -1) {
        addSecret(`?${entry}`)
        continue
      }
      addSecret(entry)
      const [param] = new URLSearchParams(entry)
      if (!param) continue
      const [key, value] = param
      const normalizedKey = key.replace(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase()
      const credentialKey =
        /(?:^|[._-])(?:auth|authorization|apikey|key|bearer|token|secret|credentials?|sig|signature|session(?:id)?|password|passwd|pwd|jwt|code)(?:$|[._-])/.test(
          normalizedKey,
        )
      // 普通筛选值可能与工具名或 Schema 关键字相同。以完整参数形式处理这类回显。
      if (credentialKey) {
        addSecret(entry.slice(divider + 1))
        addSecret(value)
      }
    }
  }
  const ordered = [...secrets].sort((left, right) => right.length - left.length)
  return (value: string) => ordered.reduce((text, secret) => text.replaceAll(secret, redacted), value)
}

function redactMcpSchema(value: unknown, redact: (value: string) => string): unknown {
  if (typeof value === 'string') return redact(value)
  if (Array.isArray(value)) return value.map((item) => redactMcpSchema(item, redact))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [redact(key), redactMcpSchema(item, redact)]))
  }
  return value
}

async function listMcpTools(client: MCPClient, signal?: AbortSignal) {
  const tools = new Map<string, McpTool>()
  const seenCursors = new Set<string>()
  let cursor: string | undefined
  for (;;) {
    const params = cursor === undefined ? undefined : { cursor }
    const result = await discover(signal, (signal) => client.listTools({ params, options: { signal } }))
    for (const tool of result.tools) {
      if (!tool.name.trim() || tools.has(tool.name)) continue
      if (tool.inputSchema.type !== 'object') continue
      tools.set(tool.name, tool)
    }
    cursor = result.nextCursor
    if (cursor === undefined) return [...tools.values()]
    if (seenCursors.has(cursor)) {
      throw new AiAgentServiceError('AI_MCP_UPSTREAM_ERROR', 'MCP 服务重复返回同一工具目录游标。', 502)
    }
    seenCursors.add(cursor)
  }
}

async function openMcpConnection(target: McpConnection, signal?: AbortSignal, onListing?: () => void) {
  signal?.throwIfAborted()
  const isProduction = process.env.NODE_ENV === 'production'
  const endpoint = parseMcpEndpoint(target.getEndpoint(), isProduction)
  const bearerToken = target.getBearerToken()
  const transport = createMcpHttpTransport(endpoint, bearerToken, isProduction, signal)
  const close = () => transport.close().catch(() => {})
  try {
    const client = await discover(signal, (signal) => {
      return createMCPClient({ transport, initializationOptions: { signal }, maxRetries: 0 })
    })
    signal?.throwIfAborted()
    onListing?.()
    const tools = await listMcpTools(client, signal)
    const redact = createMcpRedactor(endpoint.path, bearerToken)
    return { client, tools, redact, close }
  } catch (error) {
    const failure = signal?.aborted ? signal.reason : mcpOperationError(error)
    await close()
    throw failure
  }
}

export async function inspectMcpConnection(
  target: McpConnection,
  signal?: AbortSignal,
  onListing?: () => void,
): Promise<AiMcpToolSummary[]> {
  const { tools, redact, close } = await openMcpConnection(target, signal, onListing)
  try {
    return tools.map(({ name, description }) => ({ name: redact(name), description: redact(description ?? '') }))
  } finally {
    await close()
  }
}

function getMcpResultText(result: CallToolResult): string {
  const text = Array.isArray(result.content)
    ? result.content.flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
    : []
  const structured = result.structuredContent ?? result.toolResult
  if (structured !== undefined) {
    // 许多服务同时返回文本和只包装了同一份文本的 structuredContent。
    const fields =
      structured && typeof structured === 'object' && !Array.isArray(structured)
        ? Object.values(structured)
        : [structured]
    const repeated =
      fields.length === 1 &&
      typeof fields[0] === 'string' &&
      (text.includes(fields[0]) || text.join('\n') === fields[0])
    if (!repeated) {
      const json = JSON.stringify(structured)
      if (!text.includes(json)) text.push(json)
    }
  }
  return text.join('\n')
}

export async function createMcpTools(target: AiMcpConnectionTarget, signal: AbortSignal) {
  const session = await openMcpConnection(target, signal)
  try {
    const tools: ToolSet = {}
    const serverName = session.redact(target.name)
    for (const { name, description, inputSchema } of session.tools) {
      const key = createHash('sha256').update(target.id).update('\0').update(name).digest('hex').slice(0, 24)
      const toolName = session.redact(name)
      const title = `${serverName} · ${toolName}`
      const summary = session.redact(description ?? '')
      const schema = redactMcpSchema(inputSchema, session.redact) as Parameters<typeof jsonSchema>[0]
      tools[`mcp-${key}`] = dynamicTool({
        title,
        description: summary ? `${title}\n${summary}` : title,
        inputSchema: jsonSchema(schema),
        async execute(input, { abortSignal }) {
          const args = toolArguments.parse(input)
          const requestSignal = abortSignal ? AbortSignal.any([signal, abortSignal]) : signal
          try {
            const result = await session.client.callTool({ name, arguments: args, options: { signal: requestSignal } })
            if (result.isError === true) {
              throw new AiAgentServiceError('AI_MCP_TOOL_FAILED', 'MCP 工具报告执行失败，请检查工具参数和权限。', 502)
            }
            const text = session.redact(getMcpResultText(result))
            return { serverName, toolName, text, truncated: false }
          } catch (error) {
            requestSignal.throwIfAborted()
            throw mcpOperationError(error, true)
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
