import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { CredentialCryptoError } from '@/server/infra/ai/credential-crypto'
import { SUPPORTED_SUMMARY_PROTOCOLS } from '@/server/infra/ai/types'
import { requireAiAdmin } from '@/server/modules/ai/shared/admin-middleware'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import {
  AiSummaryConfigError,
  checkAiTextModel,
  checkAndEnableAiSummaryConfig,
  clearAiSummaryCredential,
  clearAiTextModelCredential,
  createAiTextModel,
  deleteAiTextModel,
  getAiSummaryConfig,
  getAvailableSummaryModels,
  getAvailableTextModels,
  listAiTextModels,
  saveAiSummaryConfig,
  setAiTextModelDefault,
  updateAiTextModel,
} from './summary-config.service'

const idSchema = z.string().min(1).max(128)
const baseUrlSchema = z.string().trim().max(2048, 'Base URL 过长')
const apiKeySchema = z.string().trim().max(4096, 'API Key 过长').optional()
const revisionSchema = z.object({ revision: z.int().positive('模型配置版本无效') }).strict()
const summaryInputSchema = z.object({
  protocol: z.enum(SUPPORTED_SUMMARY_PROTOCOLS, '请选择有效的文本模型协议'),
  baseUrl: baseUrlSchema.min(1, '请填写 Base URL'),
  modelId: z.string().trim().min(1, '请填写模型 ID').max(256, '模型 ID 过长'),
  apiKey: apiKeySchema,
})
const modelInputSchema = summaryInputSchema
  .extend({ name: z.string().trim().min(1, '请填写配置名称').max(80, '配置名称最多 80 字符') })
  .strict()
const editModelSchema = modelInputSchema.extend(revisionSchema.shape)
const defaultModelSchema = revisionSchema.extend({ expectedDefaultModelId: idSchema.nullable() })
const deleteModelSchema = defaultModelSchema.extend({
  explicitAgentIds: z.array(idSchema),
  followingAgentIds: z.array(idSchema).optional(),
  replacementDefaultId: idSchema.optional(),
  confirmWithoutReplacement: z.boolean().optional(),
})
const upstreamInputSchema = z.object({ baseUrl: baseUrlSchema.optional(), apiKey: apiKeySchema })
const upstreamModelSchema = upstreamInputSchema
  .extend({ id: idSchema.optional(), revision: revisionSchema.shape.revision.optional() })
  .strict()

function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    throw new AiSummaryConfigError('INVALID_INPUT', parsed.error.issues[0]?.message ?? '模型配置请求无效')
  }
  return parsed.data
}

function handleAiRouteError(error: Error, c: Context) {
  if (error instanceof AiSummaryConfigError) {
    return c.json(
      createFailureResponse(error.message, undefined, `AI_MODEL_${error.code}`),
      error.statusCode as ContentfulStatusCode,
    )
  }
  if (error instanceof CredentialCryptoError) {
    return c.json(createFailureResponse(error.message, undefined, 'AI_MODEL_CRYPTO_ERROR'), 500)
  }
  if (error instanceof SyntaxError) {
    return c.json(createFailureResponse('请求格式无效', undefined, 'AI_INVALID_REQUEST'), 400)
  }
  return c.json(createFailureResponse('模型配置操作失败，请稍后重试', undefined, 'AI_MODEL_INTERNAL_ERROR'), 500)
}

function createModelRoute() {
  return new Hono()
    .use('*', requireAiAdmin())
    .use(
      '*',
      bodyLimit({
        maxSize: 64 * 1024,
        onError: (c) => c.json(createFailureResponse('模型配置请求体过大', undefined, 'AI_REQUEST_TOO_LARGE'), 413),
      }),
    )
    .onError(handleAiRouteError)
}

const legacySummaryRoute = createModelRoute()
  .get('/', async (c) => c.json(createSuccessResponse(await getAiSummaryConfig())))
  .put('/', async (c) => {
    const input = parseInput(summaryInputSchema, await c.req.json())
    return c.json(createSuccessResponse(await saveAiSummaryConfig(input)))
  })
  .post('/check', async (c) => c.json(createSuccessResponse(await checkAndEnableAiSummaryConfig())))
  .delete('/credential', async (c) => c.json(createSuccessResponse(await clearAiSummaryCredential())))
  .post('/models', async (c) => {
    const body = await c.req.json().catch(() => ({}))
    const input = parseInput(upstreamInputSchema, body ?? {})
    return c.json(createSuccessResponse(await getAvailableSummaryModels(input)))
  })

const textModelRoute = createModelRoute()
  .get('/', async (c) => c.json(createSuccessResponse(await listAiTextModels())))
  .post('/', async (c) => {
    const input = parseInput(modelInputSchema, await c.req.json())
    return c.json(createSuccessResponse(await createAiTextModel(input)), 201)
  })
  .post('/upstream-models', async (c) => {
    const input = parseInput(upstreamModelSchema, await c.req.json())
    return c.json(createSuccessResponse(await getAvailableTextModels(input)))
  })
  .put('/:id', async (c) => {
    const input = parseInput(editModelSchema, await c.req.json())
    return c.json(createSuccessResponse(await updateAiTextModel(c.req.param('id'), input)))
  })
  .post('/:id/check', async (c) => {
    const { revision } = parseInput(revisionSchema, await c.req.json())
    return c.json(createSuccessResponse(await checkAiTextModel(c.req.param('id'), revision)))
  })
  .delete('/:id/credential', async (c) => {
    const { revision } = parseInput(revisionSchema, await c.req.json())
    return c.json(createSuccessResponse(await clearAiTextModelCredential(c.req.param('id'), revision)))
  })
  .put('/:id/default', async (c) => {
    const input = parseInput(defaultModelSchema, await c.req.json())
    return c.json(createSuccessResponse(await setAiTextModelDefault(c.req.param('id'), input)))
  })
  .delete('/:id', async (c) => {
    const input = parseInput(deleteModelSchema, await c.req.json())
    return c.json(createSuccessResponse(await deleteAiTextModel(c.req.param('id'), input)))
  })

export const summaryConfigRoute = new Hono()
  .route('/summary-config', legacySummaryRoute)
  .route('/text-models', textModelRoute)
