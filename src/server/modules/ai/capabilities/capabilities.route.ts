import type { Context } from 'hono'
import type { AiMcpCheckEvent } from '@/lib/ai-capabilities'
import { Hono } from 'hono'
import { accepts } from 'hono/accepts'
import { z } from 'zod/v3'
import {
  AI_MCP_CHECK_STREAM_TYPE,
  MAX_AI_CAPABILITY_NAME_LENGTH,
  MAX_AI_SKILL_DESCRIPTION_LENGTH,
  MAX_AI_SKILL_INSTRUCTIONS_LENGTH,
} from '@/lib/ai-capabilities'
import { requireAiAdmin } from '@/server/modules/ai/shared/admin-middleware'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { jsonFailure, jsonSuccess, PayloadTooLargeError, readJsonBody } from '@/server/shared/http'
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

const MAX_CAPABILITY_REQUEST_BYTES = 128 * 1024

const capabilityName = z.string().trim().min(1)
const capabilityId = z.string().trim().min(1).max(128)
const revisionSchema = z.object({ revision: z.number().int().positive() }).strict()
const mcpSchema = z
  .object({
    name: capabilityName,
    endpoint: z.string().trim().min(1),
    enabled: z.boolean(),
    bearerToken: z
      .string()
      .trim()
      .min(1)
      .regex(/^[\x21-\x7E]+$/)
      .nullable()
      .optional(),
  })
  .strict()
const skillSchema = z
  .object({
    name: capabilityName.max(MAX_AI_CAPABILITY_NAME_LENGTH),
    description: z.string().trim().max(MAX_AI_SKILL_DESCRIPTION_LENGTH),
    instructions: z.string().trim().min(1).max(MAX_AI_SKILL_INSTRUCTIONS_LENGTH),
    enabled: z.boolean(),
  })
  .strict()
const editMcpSchema = mcpSchema.extend({ ...revisionSchema.shape, endpoint: mcpSchema.shape.endpoint.optional() })
const editSkillSchema = skillSchema.extend(revisionSchema.shape)

function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    throw new AiAgentServiceError('AI_CAPABILITY_INVALID_INPUT', '配置无效，请检查字段、内容长度和版本号')
  }
  return parsed.data
}

function describeCapabilityError(error: unknown) {
  if (error instanceof AiAgentServiceError) {
    return { error: error.message, code: error.code, status: error.statusCode }
  }
  if (error instanceof PayloadTooLargeError) {
    return { error: '配置内容过大', code: 'AI_REQUEST_TOO_LARGE', status: 413 as const }
  }
  if (error instanceof SyntaxError) {
    return { error: '请求格式无效', code: 'AI_INVALID_REQUEST', status: 400 as const }
  }
  return { error: '配置操作失败，请稍后重试', code: 'AI_CAPABILITY_INTERNAL_ERROR', status: 500 as const }
}

function createCapabilityRoute() {
  return new Hono().use('*', requireAiAdmin()).onError((cause, c) => {
    const { error, code, status } = describeCapabilityError(cause)
    return jsonFailure(c, error, status, code)
  })
}

function streamMcpCheck(c: Context, id: string, revision: number) {
  const disconnected = new AbortController()
  const signal = AbortSignal.any([c.req.raw.signal, disconnected.signal])
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (signal.aborted) {
        controller.close()
        return
      }
      const keepAlive = encoder.encode(': keep-alive\n\n')
      const timer = setInterval(() => {
        if ((controller.desiredSize ?? 0) > 0) controller.enqueue(keepAlive)
      }, 10_000)
      const finish = () => {
        clearInterval(timer)
        if (!disconnected.signal.aborted) controller.close()
      }
      signal.addEventListener('abort', finish, { once: true })

      const send = (event: AiMcpCheckEvent) => {
        if (!signal.aborted) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }
      async function verify() {
        try {
          const data = await verifyAiMcpConnection(id, revision, signal, undefined, (stage) => {
            send({ type: 'progress', stage })
          })
          send({ type: 'success', data })
        } catch (error) {
          send({ type: 'error', ...describeCapabilityError(error) })
        } finally {
          signal.removeEventListener('abort', finish)
          if (!signal.aborted) finish()
        }
      }
      void verify()
    },
    cancel() {
      disconnected.abort()
    },
  })
  c.header('Content-Type', `${AI_MCP_CHECK_STREAM_TYPE}; charset=utf-8`)
  c.header('Cache-Control', 'private, no-store, no-transform')
  c.header('X-Accel-Buffering', 'no')
  return c.newResponse(stream)
}

const mcpConnectionsRoute = createCapabilityRoute()
  .get('/', async (c) => jsonSuccess(c, await listAiMcpConnections()))
  .post('/', async (c) => {
    const input = parseInput(mcpSchema, await readJsonBody(c, MAX_CAPABILITY_REQUEST_BYTES))
    return jsonSuccess(c, await createAiMcpConnection(input), 201)
  })
  .put('/:id', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const input = parseInput(editMcpSchema, await readJsonBody(c, MAX_CAPABILITY_REQUEST_BYTES))
    return jsonSuccess(c, await updateAiMcpConnection(id, input))
  })
  .delete('/:id', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const { revision } = parseInput(revisionSchema, await readJsonBody(c, MAX_CAPABILITY_REQUEST_BYTES))
    return jsonSuccess(c, await deleteAiMcpConnection(id, revision))
  })
  .post('/:id/check', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const { revision } = parseInput(revisionSchema, await readJsonBody(c, MAX_CAPABILITY_REQUEST_BYTES))
    c.header('Vary', 'Accept')
    const contentType = accepts(c, {
      header: 'Accept',
      supports: ['application/json', AI_MCP_CHECK_STREAM_TYPE],
      default: 'application/json',
    })
    if (contentType === AI_MCP_CHECK_STREAM_TYPE) return streamMcpCheck(c, id, revision)
    return jsonSuccess(c, await verifyAiMcpConnection(id, revision, c.req.raw.signal))
  })

const skillsRoute = createCapabilityRoute()
  .get('/', async (c) => jsonSuccess(c, await listAiSkills()))
  .post('/', async (c) => {
    const input = parseInput(skillSchema, await readJsonBody(c, MAX_CAPABILITY_REQUEST_BYTES))
    return jsonSuccess(c, await createAiSkill(input), 201)
  })
  .put('/:id', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const input = parseInput(editSkillSchema, await readJsonBody(c, MAX_CAPABILITY_REQUEST_BYTES))
    return jsonSuccess(c, await updateAiSkill(id, input))
  })
  .delete('/:id', async (c) => {
    const id = parseInput(capabilityId, c.req.param('id'))
    const { revision } = parseInput(revisionSchema, await readJsonBody(c, MAX_CAPABILITY_REQUEST_BYTES))
    return jsonSuccess(c, await deleteAiSkill(id, revision))
  })

export const aiCapabilitiesRoute = new Hono()
  .route('/mcp-connections', mcpConnectionsRoute)
  .route('/skills', skillsRoute)
