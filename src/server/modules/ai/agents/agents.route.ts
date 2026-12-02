import type { AgentRegistry } from './agent-definition'
import type { AppDatabase } from '@/server/infra/db/client'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod/v3'
import { aiAgentConfigIdSchema, MAX_AI_REQUEST_BYTES } from '@/lib/ai-agent'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { requireAiAdmin } from '@/server/modules/auth/admin-middleware'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import { chatWithAgent } from './agent-chat.service'
import {
  copyAiAgent,
  createAiAgent,
  deleteAiAgent,
  listAiAgents,
  resetAiAgent,
  saveAiAgent,
} from './agent-config.service'
import { findBuiltInAgent, getAgentTools } from './agent-definition'

const chatRequestSchema = z
  .object({
    agentId: aiAgentConfigIdSchema.optional(),
    modelConfigId: aiAgentConfigIdSchema.optional(),
    messages: z.unknown().refine((messages) => messages !== undefined),
    id: z.string().optional(),
    messageId: z.string().optional(),
    trigger: z.string().optional(),
  })
  .strict()

export function createAgentsRoute<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  options: {
    database?: AppDatabase
    session?: (headers: Headers) => Promise<AuthSession | null>
  } = {},
) {
  const route = new Hono()
  const { database } = options
  const canonicalId = (id: string) => findBuiltInAgent(registry, id)?.defaults.id ?? id
  const startChat = (input: unknown, signal: AbortSignal, pathAgentId?: string) => {
    const parsed = chatRequestSchema.safeParse(input)
    if (!parsed.success) throw new AiAgentServiceError('AI_INVALID_REQUEST', '对话请求格式无效')
    const { agentId: bodyAgentId, messages, modelConfigId } = parsed.data
    const agentId = pathAgentId ?? bodyAgentId
    if (!agentId || (bodyAgentId && canonicalId(bodyAgentId) !== canonicalId(agentId))) {
      throw new AiAgentServiceError('AI_INVALID_REQUEST', '请选择本轮对话的 Agent')
    }
    return chatWithAgent(registry, agentId, messages, { database, signal, modelConfigId })
  }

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
  route.get('/agents', async (c) => c.json(createSuccessResponse(await listAiAgents(registry, database))))
  route.post('/agents', async (c) => {
    const saved = await createAiAgent(registry, await c.req.json(), database)
    return c.json(createSuccessResponse(saved), 201)
  })
  route.put('/agents/:agentId', async (c) => {
    const saved = await saveAiAgent(registry, c.req.param('agentId'), await c.req.json(), database)
    return c.json(createSuccessResponse(saved))
  })
  route.post('/agents/:agentId/copy', async (c) => {
    const copied = await copyAiAgent(registry, c.req.param('agentId'), await c.req.json(), database)
    return c.json(createSuccessResponse(copied), 201)
  })
  route.post('/agents/:agentId/reset', async (c) => {
    const reset = await resetAiAgent(registry, c.req.param('agentId'), await c.req.json(), database)
    return c.json(createSuccessResponse(reset))
  })
  route.delete('/agents/:agentId', async (c) => {
    const deleted = await deleteAiAgent(registry, c.req.param('agentId'), await c.req.json(), database)
    return c.json(createSuccessResponse(deleted))
  })
  route.get('/tools', (c) => c.json(createSuccessResponse(getAgentTools(registry.custom))))
  route.post('/agents/chat', async (c) => startChat(await c.req.json(), c.req.raw.signal))
  route.post('/agents/:agentId/chat', async (c) => {
    const agentId = c.req.param('agentId')
    return startChat(await c.req.json(), c.req.raw.signal, agentId)
  })
  route.all('/agents/*', (c) => c.json(createFailureResponse('Agent 不存在', undefined, 'AI_AGENT_NOT_FOUND'), 404))
  return route
}
