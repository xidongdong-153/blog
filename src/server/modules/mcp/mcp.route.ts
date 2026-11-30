import type { AuthInfo, StandardSchemaWithJSON } from '@modelcontextprotocol/server'
import type { ZodTypeAny } from 'zod/v3'
import { createMcpHandler, hostHeaderValidationResponse, McpServer, requireScopes } from '@modelcontextprotocol/server'
import { Hono } from 'hono'
import { zodToJsonSchema } from 'zod-to-json-schema'
import { MAX_POST_BYTES } from '@/lib/posts'
import { MCP_RESOURCE, withMcpAuth } from './mcp-auth'
import { mcpPostTools } from './mcp-posts'
import { McpPostToolError } from './mcp-posts-types'

const resource = new URL(MCP_RESOURCE)

function toolInput(schema: ZodTypeAny): StandardSchemaWithJSON {
  const json = zodToJsonSchema(schema, { $refStrategy: 'none' })
  const jsonSchema = { input: () => json, output: () => json }
  return {
    '~standard': {
      ...schema['~standard'],
      jsonSchema,
      validate(value) {
        const parsed = schema.safeParse(value)
        // 回执按客户端原始参数识别请求，默认字段由文章工具在执行时补齐。
        return parsed.success ? { value } : { issues: parsed.error.issues }
      },
    },
  }
}

const tools = Object.entries(mcpPostTools).map(([name, tool]) => ({
  name,
  tool,
  config: {
    description: tool.description,
    inputSchema: toolInput(tool.inputSchema),
    scopeChallenge: requireScopes(tool.scope),
    annotations: {
      readOnlyHint: tool.scope === 'posts:read',
      destructiveHint: tool.scope !== 'posts:read' && name !== 'posts_create',
      idempotentHint: true,
      openWorldHint: false,
    },
  },
}))

function createPostServer({ authInfo }: { authInfo?: AuthInfo }) {
  const ownerId = authInfo?.extra?.ownerId
  if (!authInfo || typeof ownerId !== 'string') throw new Error('MCP 请求缺少站长授权')
  const server = new McpServer({ name: 'xdd-blog', version: '1.0.0', title: '喜东东的博客文章' })
  for (const { name, tool, config } of tools) {
    server.registerTool(name, config, async (input, ctx) => {
      try {
        const result = await tool.execute(input, {
          ownerId,
          clientId: authInfo.clientId,
          origin: resource.origin,
          signal: ctx.mcpReq.signal,
        })
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }
      } catch (error) {
        if (ctx.mcpReq.signal.aborted) throw error
        const detail =
          error instanceof McpPostToolError
            ? { code: error.code, message: error.message, currentRevision: error.currentRevision }
            : { code: 'MCP_POST_OPERATION_FAILED', message: '文章请求中断。写入操作可用原请求号和参数重试。' }
        if (!(error instanceof McpPostToolError)) console.error('[MCP] 文章工具执行中断', name)
        return { isError: true, content: [{ type: 'text', text: JSON.stringify(detail) }], structuredContent: detail }
      }
    })
  }
  return server
}

const handler = createMcpHandler(createPostServer, {
  // 正文上限按 UTF-8 原文计算。JSON 转义一个字节最多会占六个字符。
  maxRequestBodySize: 6 * MAX_POST_BYTES + 128 * 1024,
})

export const mcpRoute = new Hono()

mcpRoute.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'private, no-store')
})

mcpRoute.all('/', async (c) => {
  const request = c.req.raw
  const hostError = hostHeaderValidationResponse(request, [resource.hostname])
  if (hostError) return hostError
  const origin = request.headers.get('Origin')
  if (origin && origin !== resource.origin) {
    return c.json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: '请求来源与博客地址不符' } }, 403)
  }
  if (request.method === 'OPTIONS') return c.body(null, 204, { Allow: 'POST, OPTIONS' })
  return withMcpAuth(request, (verifiedRequest, principal) => {
    const authInfo: AuthInfo = {
      token: principal.token,
      clientId: principal.clientId,
      scopes: [...principal.scopes],
      expiresAt: principal.expiresAt,
      resource,
      extra: { ownerId: principal.userId },
    }
    return handler.fetch(verifiedRequest, { authInfo })
  })
})
