import type { Context } from 'hono'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import {
  MAX_AI_CAPABILITY_NAME_LENGTH,
  MAX_AI_MCP_ENDPOINT_LENGTH,
  MAX_AI_MCP_TOKEN_LENGTH,
  MAX_AI_SKILL_DESCRIPTION_LENGTH,
  MAX_AI_SKILL_INSTRUCTIONS_LENGTH,
} from '@/lib/ai-capabilities'
import { requireAiAdmin } from '@/server/modules/ai/shared/admin-middleware'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import {
  createAiMcpConnection,
  createAiSkill,
  deleteAiMcpConnection,
  deleteAiSkill,
  listAiMcpConnections,
  listAiSkills,
  updateAiMcpConnection,
  updateAiSkill,
  verifyAiMcpConnection,
} from './capabilities.service'

const capabilityName = z.string().trim().min(1).max(MAX_AI_CAPABILITY_NAME_LENGTH)
const capabilityId = z.string().trim().min(1).max(128)
const revisionSchema = z.strictObject({ revision: z.int().positive() })
const mcpSchema = z.strictObject({
  name: capabilityName,
  endpoint: z.string().trim().min(1).max(MAX_AI_MCP_ENDPOINT_LENGTH),
  enabled: z.boolean(),
  bearerToken: z
    .string()
    .trim()
    .min(1)
    .max(MAX_AI_MCP_TOKEN_LENGTH)
    .regex(/^[\x21-\x7E]+$/)
    .nullable()
    .optional(),
})
const skillSchema = z.strictObject({
  name: capabilityName,
  description: z.string().trim().max(MAX_AI_SKILL_DESCRIPTION_LENGTH),
  instructions: z.string().trim().min(1).max(MAX_AI_SKILL_INSTRUCTIONS_LENGTH),
  enabled: z.boolean(),
})
const editMcpSchema = mcpSchema.extend(revisionSchema.shape)
const editSkillSchema = skillSchema.extend(revisionSchema.shape)

function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    throw new AiAgentServiceError('AI_CAPABILITY_INVALID_INPUT', '配置无效，请检查字段、内容长度和版本号')
  }
  return parsed.data
}

function createCapabilityRoute() {
  return new Hono()
    .use('*', requireAiAdmin())
    .use(
      '*',
      bodyLimit({
        maxSize: 128 * 1024,
        onError: (c) => c.json(createFailureResponse('配置内容过大', undefined, 'AI_REQUEST_TOO_LARGE'), 413),
      }),
    )
    .onError((error: Error, c: Context) => {
      if (error instanceof AiAgentServiceError) {
        return c.json(createFailureResponse(error.message, undefined, error.code), error.statusCode)
      }
      if (error instanceof SyntaxError) {
        return c.json(createFailureResponse('请求格式无效', undefined, 'AI_INVALID_REQUEST'), 400)
      }
      return c.json(createFailureResponse('配置操作失败，请稍后重试', undefined, 'AI_CAPABILITY_INTERNAL_ERROR'), 500)
    })
}

const mcpConnectionsRoute = createCapabilityRoute()
  .get('/', async (c) => c.json(createSuccessResponse(await listAiMcpConnections())))
  .post('/', async (c) => {
    const input = parseInput(mcpSchema, await c.req.json())
    return c.json(createSuccessResponse(await createAiMcpConnection(input)), 201)
  })
  .put('/:id', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const input = parseInput(editMcpSchema, await c.req.json())
    return c.json(createSuccessResponse(await updateAiMcpConnection(id, input)))
  })
  .delete('/:id', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const { revision } = parseInput(revisionSchema, await c.req.json())
    return c.json(createSuccessResponse(await deleteAiMcpConnection(id, revision)))
  })
  .post('/:id/check', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const { revision } = parseInput(revisionSchema, await c.req.json())
    return c.json(createSuccessResponse(await verifyAiMcpConnection(id, revision, c.req.raw.signal)))
  })

const skillsRoute = createCapabilityRoute()
  .get('/', async (c) => c.json(createSuccessResponse(await listAiSkills())))
  .post('/', async (c) => {
    const input = parseInput(skillSchema, await c.req.json())
    return c.json(createSuccessResponse(await createAiSkill(input)), 201)
  })
  .put('/:id', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const input = parseInput(editSkillSchema, await c.req.json())
    return c.json(createSuccessResponse(await updateAiSkill(id, input)))
  })
  .delete('/:id', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const { revision } = parseInput(revisionSchema, await c.req.json())
    return c.json(createSuccessResponse(await deleteAiSkill(id, revision)))
  })

export const aiCapabilitiesRoute = new Hono()
  .route('/mcp-connections', mcpConnectionsRoute)
  .route('/skills', skillsRoute)
