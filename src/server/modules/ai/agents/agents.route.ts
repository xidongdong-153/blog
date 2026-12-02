import type { AgentDefinition } from './agent-definition'
import type { AppDatabase } from '@/server/infra/db/client'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { MAX_AI_REQUEST_BYTES } from '@/lib/ai-agent'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { requireAiAdmin } from '@/server/modules/auth/admin-middleware'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import { chatWithAgent } from './agent-chat.service'
import { getAiAgent, saveAiAgent } from './agent-config.service'
import { getAgentTools } from './agent-definition'

const agentNotFound = () => createFailureResponse('Agent 不存在', undefined, 'AI_AGENT_NOT_FOUND')

export function createAgentsRoute(
  definitions: readonly AgentDefinition[],
  options: {
    database?: AppDatabase
    session?: (headers: Headers) => Promise<AuthSession | null>
  } = {},
) {
  const findAgent = (id: string) =>
    definitions.find((definition) => definition.defaults.id === id || definition.aliases?.includes(id))
  const route = new Hono()
  route.use('*', requireAiAdmin(options.session))
  route.use(
    '*',
    bodyLimit({
      maxSize: MAX_AI_REQUEST_BYTES,
      onError: (c) => c.json(createFailureResponse('对话内容过大，请新建对话', undefined, 'AI_REQUEST_TOO_LARGE'), 413),
    }),
  )
  route.onError((error, c) => {
    if (error instanceof AiAgentServiceError)
      return c.json(createFailureResponse(error.message, undefined, error.code), error.statusCode)
    if (error instanceof SyntaxError)
      return c.json(createFailureResponse('请求格式无效', undefined, 'AI_INVALID_REQUEST'), 400)
    return c.json(createFailureResponse('AI 操作失败，请稍后重试', undefined, 'AI_INTERNAL_ERROR'), 500)
  })
  route.get('/agents', async (c) => {
    const agents = await Promise.all(definitions.map((definition) => getAiAgent(definition, options.database)))
    return c.json(createSuccessResponse(agents))
  })
  route.put('/agents/:agentId', async (c) => {
    const definition = findAgent(c.req.param('agentId'))
    if (!definition) return c.json(agentNotFound(), 404)
    const saved = await saveAiAgent(definition, await c.req.json(), options.database)
    return c.json(createSuccessResponse(saved))
  })
  route.get('/tools', (c) => c.json(createSuccessResponse(definitions.flatMap(getAgentTools))))
  route.post('/agents/:agentId/chat', async (c) => {
    const definition = findAgent(c.req.param('agentId'))
    if (!definition) return c.json(agentNotFound(), 404)
    const body: unknown = await c.req.json()
    if (!body || typeof body !== 'object' || !('messages' in body))
      throw new AiAgentServiceError('AI_INVALID_REQUEST', '请提供对话消息')
    return chatWithAgent(definition, body.messages, { database: options.database, signal: c.req.raw.signal })
  })
  route.all('/agents/*', (c) => c.json(agentNotFound(), 404))
  return route
}
