import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { CredentialCryptoError } from '@/server/infra/ai/credential-crypto'
import { SummaryModelError } from '@/server/infra/ai/summary-model'
import { requireAiAdmin } from '@/server/modules/ai/shared/admin-middleware'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import {
  AiImageError,
  checkAiImageConfig,
  clearAiImageCredential,
  generateImageWithSavedConfig,
  getAiImageConfig,
  resetAiImageConfig,
  saveAiImageConfig,
} from './images.service'

export const imagesRoute = new Hono()
  .use('*', requireAiAdmin())
  .use(
    '*',
    bodyLimit({
      maxSize: 64 * 1024,
      onError: (c) => c.json(createFailureResponse('生图请求体过大', undefined, 'AI_REQUEST_TOO_LARGE'), 413),
    }),
  )
  .onError((error, c) => {
    if (error instanceof AiImageError || error instanceof SummaryModelError) {
      return c.json(
        createFailureResponse(error.message, undefined, error.code),
        error.statusCode as ContentfulStatusCode,
      )
    }
    if (error instanceof CredentialCryptoError) {
      return c.json(createFailureResponse(error.message, undefined, 'AI_IMAGE_CREDENTIAL_ERROR'), 500)
    }
    if (error instanceof SyntaxError) {
      return c.json(createFailureResponse('请求格式无效', undefined, 'AI_INVALID_REQUEST'), 400)
    }
    return c.json(createFailureResponse('图片生成操作失败，请稍后重试', undefined, 'AI_IMAGE_INTERNAL_ERROR'), 500)
  })
  .get('/config', async (c) => c.json(createSuccessResponse(await getAiImageConfig())))
  .put('/config', async (c) => c.json(createSuccessResponse(await saveAiImageConfig(await c.req.json()))))
  .delete('/config/credential', async (c) => {
    const config = await clearAiImageCredential(await c.req.json())
    return c.json(createSuccessResponse(config))
  })
  .delete('/config', async (c) => c.json(createSuccessResponse(await resetAiImageConfig(await c.req.json()))))
  .post('/check', async (c) => {
    const config = await checkAiImageConfig(await c.req.json(), c.req.raw.signal)
    return c.json(createSuccessResponse(config))
  })
  .post('/generate', async (c) => {
    const image = await generateImageWithSavedConfig(await c.req.json(), c.req.raw.signal)
    return c.body(image.bytes.slice(), 200, {
      'Content-Type': image.mediaType,
      'X-Content-Type-Options': 'nosniff',
    })
  })
