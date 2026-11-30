import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { aiImageVisibilitySchema, MAX_AI_IMAGE_SEARCH_LENGTH } from '@/lib/ai-images'
import { CredentialCryptoError } from '@/server/infra/ai/credential-crypto'
import { SummaryModelError } from '@/server/infra/ai/summary-model'
import { getSession, isSiteAdmin } from '@/server/modules/auth/auth.service'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import { requireAiAdmin } from './admin-middleware'
import { listImageLibrary, readImageAsset, shareImageAsset } from './image-assets.service'
import { AiImageError, generateImageWithSavedConfig, getAiImageConfig, saveAiImageConfig } from './images.service'

async function imageResponse(assetId: string, requestHeaders?: Headers) {
  // 预览路由已经过站长鉴权；稳定地址在图片公开前仍须核实当前会话。
  const image = await readImageAsset(
    assetId,
    async () =>
      !requestHeaders || (requestHeaders.has('cookie') && isSiteAdmin((await getSession(requestHeaders))?.user)),
  )
  if (!image) return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } })
  return new Response(image.blob, {
    headers: {
      'Content-Type': image.blob.type,
      'Content-Length': String(image.blob.size),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': requestHeaders && image.shared ? 'public, max-age=31536000, immutable' : 'private, no-store',
    },
  })
}

export const publicAiImagesRoute = new Hono()
  .onError((_error, c) => c.body(null, 503, { 'Cache-Control': 'no-store' }))
  .get('/:assetId', (c) => imageResponse(c.req.param('assetId'), c.req.raw.headers))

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
  .get('/assets', async (c) => {
    const value = c.req.query('before')
    const before = value === undefined ? undefined : Number(value)
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 1)) {
      return c.json(createFailureResponse('图片分页位置无效', undefined, 'AI_IMAGE_INVALID_REQUEST'), 400)
    }
    const query = c.req.query('q')?.trim() ?? ''
    if (query.length > MAX_AI_IMAGE_SEARCH_LENGTH) {
      return c.json(createFailureResponse('图片搜索内容过长', undefined, 'AI_IMAGE_INVALID_REQUEST'), 400)
    }
    const visibility = aiImageVisibilitySchema.safeParse(c.req.query('visibility') ?? 'all')
    if (!visibility.success) {
      return c.json(createFailureResponse('图片筛选条件无效', undefined, 'AI_IMAGE_INVALID_REQUEST'), 400)
    }
    return c.json(createSuccessResponse(await listImageLibrary({ before, query, visibility: visibility.data })))
  })
  .get('/assets/:assetId/preview', (c) => imageResponse(c.req.param('assetId')))
  .put('/assets/:assetId/share', async (c) => {
    const result = await shareImageAsset(c.req.param('assetId'))
    return result
      ? c.json(createSuccessResponse(result))
      : c.json(createFailureResponse('图片不存在', undefined, 'AI_IMAGE_NOT_FOUND'), 404)
  })
  .get('/config', async (c) => c.json(createSuccessResponse(await getAiImageConfig())))
  .put('/config', async (c) => c.json(createSuccessResponse(await saveAiImageConfig(await c.req.json()))))
  .post('/generate', async (c) => {
    const image = await generateImageWithSavedConfig(await c.req.json(), c.req.raw.signal)
    return c.body(image.bytes.slice(), 200, {
      'Content-Type': image.mediaType,
      'X-Content-Type-Options': 'nosniff',
    })
  })
