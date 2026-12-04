import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { SummaryProtocol } from '@/server/infra/ai/types'
import { Hono } from 'hono'
import { z } from 'zod/v3'
import { CredentialCryptoError } from '@/server/infra/ai/credential-crypto'
import { SUPPORTED_SUMMARY_PROTOCOLS } from '@/server/infra/ai/types'
import { requireAiAdmin } from '@/server/modules/ai/shared/admin-middleware'
import { createRouteErrorHandler, jsonSuccess, readJsonBody } from '@/server/shared/http'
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

const MAX_MODEL_CONFIG_REQUEST_BYTES = 64 * 1024

const idSchema = z.string().min(1).max(128)
const baseUrlSchema = z.string().trim().max(2048, 'Base URL 过长')
const apiKeySchema = z.string().trim().max(4096, 'API Key 过长').optional()
const revisionSchema = z.object({ revision: z.number().int().positive('模型配置版本无效') }).strict()
const summaryInputSchema = z.object({
  protocol: z.enum(SUPPORTED_SUMMARY_PROTOCOLS as [SummaryProtocol, ...SummaryProtocol[]], {
    errorMap: () => ({ message: '请选择有效的文本模型协议' }),
  }),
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

const handleAiRouteError = createRouteErrorHandler({
  logTag: 'AI Model Config',
  defaultMessage: '模型配置操作失败，请稍后重试',
  defaultCode: 'AI_MODEL_INTERNAL_ERROR',
  tooLargeMessage: '模型配置请求体过大',
  tooLargeCode: 'AI_REQUEST_TOO_LARGE',
  invalidRequestMessage: '请求格式无效',
  invalidRequestCode: 'AI_INVALID_REQUEST',
  mapError: (error) => {
    if (error instanceof AiSummaryConfigError) {
      return {
        message: error.message,
        status: error.statusCode as ContentfulStatusCode,
        code: `AI_MODEL_${error.code}`,
      }
    }
    if (error instanceof CredentialCryptoError) {
      return { message: error.message, status: 500, code: 'AI_MODEL_CRYPTO_ERROR' }
    }
    return null
  },
})

function createModelRoute() {
  return new Hono().use('*', requireAiAdmin()).onError(handleAiRouteError)
}

const legacySummaryRoute = createModelRoute()
  .get('/', async (c) => jsonSuccess(c, await getAiSummaryConfig()))
  .put('/', async (c) => {
    const input = parseInput(summaryInputSchema, await readJsonBody(c, MAX_MODEL_CONFIG_REQUEST_BYTES))
    return jsonSuccess(c, await saveAiSummaryConfig(input))
  })
  .post('/check', async (c) => jsonSuccess(c, await checkAndEnableAiSummaryConfig()))
  .delete('/credential', async (c) => jsonSuccess(c, await clearAiSummaryCredential()))
  .post('/models', async (c) => {
    const body = await readJsonBody(c, MAX_MODEL_CONFIG_REQUEST_BYTES)
    const input = parseInput(upstreamInputSchema, body ?? {})
    return jsonSuccess(c, await getAvailableSummaryModels(input))
  })

const textModelRoute = createModelRoute()
  .get('/', async (c) => jsonSuccess(c, await listAiTextModels()))
  .post('/', async (c) => {
    const input = parseInput(modelInputSchema, await readJsonBody(c, MAX_MODEL_CONFIG_REQUEST_BYTES))
    return jsonSuccess(c, await createAiTextModel(input), 201)
  })
  .post('/upstream-models', async (c) => {
    const input = parseInput(upstreamModelSchema, await readJsonBody(c, MAX_MODEL_CONFIG_REQUEST_BYTES))
    return jsonSuccess(c, await getAvailableTextModels(input))
  })
  .put('/:id', async (c) => {
    const input = parseInput(editModelSchema, await readJsonBody(c, MAX_MODEL_CONFIG_REQUEST_BYTES))
    return jsonSuccess(c, await updateAiTextModel(c.req.param('id'), input))
  })
  .post('/:id/check', async (c) => {
    const { revision } = parseInput(revisionSchema, await readJsonBody(c, MAX_MODEL_CONFIG_REQUEST_BYTES))
    return jsonSuccess(c, await checkAiTextModel(c.req.param('id'), revision))
  })
  .delete('/:id/credential', async (c) => {
    const { revision } = parseInput(revisionSchema, await readJsonBody(c, MAX_MODEL_CONFIG_REQUEST_BYTES))
    return jsonSuccess(c, await clearAiTextModelCredential(c.req.param('id'), revision))
  })
  .put('/:id/default', async (c) => {
    const input = parseInput(defaultModelSchema, await readJsonBody(c, MAX_MODEL_CONFIG_REQUEST_BYTES))
    return jsonSuccess(c, await setAiTextModelDefault(c.req.param('id'), input))
  })
  .delete('/:id', async (c) => {
    const input = parseInput(deleteModelSchema, await readJsonBody(c, MAX_MODEL_CONFIG_REQUEST_BYTES))
    return jsonSuccess(c, await deleteAiTextModel(c.req.param('id'), input))
  })

export const summaryConfigRoute = new Hono()
  .route('/summary-config', legacySummaryRoute)
  .route('/text-models', textModelRoute)
