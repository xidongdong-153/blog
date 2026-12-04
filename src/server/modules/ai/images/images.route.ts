import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { Hono } from 'hono'
import { CredentialCryptoError } from '@/server/infra/ai/credential-crypto'
import { SummaryModelError } from '@/server/infra/ai/summary-model'
import { requireAiAdmin } from '@/server/modules/ai/shared/admin-middleware'
import { createRouteErrorHandler, jsonSuccess, readJsonBody } from '@/server/shared/http'
import {
  AiImageError,
  checkAiImageConfig,
  clearAiImageCredential,
  generateImageWithSavedConfig,
  getAiImageConfig,
  resetAiImageConfig,
  saveAiImageConfig,
} from './images.service'

const MAX_IMAGE_REQUEST_BYTES = 64 * 1024

export const imagesRoute = new Hono()
  .use('*', requireAiAdmin())
  .onError(
    createRouteErrorHandler({
      logTag: 'AI Images',
      defaultMessage: '图片生成操作失败，请稍后重试',
      defaultCode: 'AI_IMAGE_INTERNAL_ERROR',
      tooLargeMessage: '生图请求体过大',
      tooLargeCode: 'AI_REQUEST_TOO_LARGE',
      invalidRequestMessage: '请求格式无效',
      invalidRequestCode: 'AI_INVALID_REQUEST',
      mapError: (error) => {
        if (error instanceof AiImageError || error instanceof SummaryModelError) {
          return {
            message: error.message,
            status: error.statusCode as ContentfulStatusCode,
            code: error.code,
          }
        }
        if (error instanceof CredentialCryptoError) {
          return { message: error.message, status: 500, code: 'AI_IMAGE_CREDENTIAL_ERROR' }
        }
        return null
      },
    }),
  )
  .get('/config', async (c) => jsonSuccess(c, await getAiImageConfig()))
  .put('/config', async (c) => jsonSuccess(c, await saveAiImageConfig(await readJsonBody(c, MAX_IMAGE_REQUEST_BYTES))))
  .delete('/config/credential', async (c) => {
    const config = await clearAiImageCredential(await readJsonBody(c, MAX_IMAGE_REQUEST_BYTES))
    return jsonSuccess(c, config)
  })
  .delete('/config', async (c) => {
    const config = await resetAiImageConfig(await readJsonBody(c, MAX_IMAGE_REQUEST_BYTES))
    return jsonSuccess(c, config)
  })
  .post('/check', async (c) => {
    const config = await checkAiImageConfig(await readJsonBody(c, MAX_IMAGE_REQUEST_BYTES), c.req.raw.signal)
    return jsonSuccess(c, config)
  })
  .post('/generate', async (c) => {
    const image = await generateImageWithSavedConfig(await readJsonBody(c, MAX_IMAGE_REQUEST_BYTES), c.req.raw.signal)
    return c.body(image.bytes.slice(), 200, {
      'Content-Type': image.mediaType,
      'X-Content-Type-Options': 'nosniff',
    })
  })
