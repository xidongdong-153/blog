import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import {
  AI_ASSET_TYPES,
  aiAssetTypeSchema,
  aiAssetVisibilitySchema,
  MAX_AI_ASSET_SEARCH_LENGTH,
  MAX_AI_IMAGE_UPLOAD_BYTES,
} from '@/lib/ai-assets'
import { aiImageAltSchema, aiImageAssetIdSchema } from '@/lib/ai-images'
import { detectImageMediaType } from '@/server/infra/ai/image-model'
import { db } from '@/server/infra/db/client'
import { requireAiAdmin } from '@/server/modules/ai/shared/admin-middleware'
import { getSession, isSiteAdmin } from '@/server/modules/auth/auth.service'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import {
  deleteAsset,
  getAssetDetails,
  listAssetLibrary,
  readAsset,
  saveImageAsset,
  shareAsset,
  updateAssetDescription,
} from './assets.service'

const listQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  q: z.string().trim().max(MAX_AI_ASSET_SEARCH_LENGTH).optional(),
  type: aiAssetTypeSchema.optional(),
  visibility: aiAssetVisibilitySchema.optional(),
})

const descriptionSchema = z.strictObject({ alt: aiImageAltSchema })
const missingAsset = () => createFailureResponse('素材不存在', undefined, 'AI_ASSET_NOT_FOUND')

async function assetResponse(assetId: string, requestHeaders?: Headers) {
  const asset = await readAsset(
    assetId,
    async () =>
      !requestHeaders || (requestHeaders.has('cookie') && isSiteAdmin((await getSession(requestHeaders))?.user)),
  )
  if (!asset) return new Response(null, { status: 404, headers: { 'Cache-Control': 'private, no-store' } })
  return new Response(asset.blob, {
    headers: {
      'Content-Type': asset.blob.type,
      'Content-Length': String(asset.blob.size),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': requestHeaders && asset.item.shared ? 'public, no-cache' : 'private, no-store',
    },
  })
}

export const publicAiAssetsRoute = new Hono()
  .onError((_error, c) => c.body(null, 503, { 'Cache-Control': 'no-store' }))
  .get('/:assetId', (c) => assetResponse(c.req.param('assetId'), c.req.raw.headers))

export const assetsRoute = new Hono()
  .use('*', requireAiAdmin())
  .onError((error, c) => {
    if (error instanceof SyntaxError) {
      return c.json(createFailureResponse('请求格式无效', undefined, 'AI_ASSET_INVALID_REQUEST'), 400)
    }
    return c.json(createFailureResponse('素材操作失败，请稍后重试', undefined, 'AI_ASSET_INTERNAL_ERROR'), 500)
  })
  .get('/', async (c) => {
    const parsed = listQuerySchema.safeParse(c.req.query())
    if (!parsed.success) {
      return c.json(createFailureResponse('素材筛选条件无效', undefined, 'AI_ASSET_INVALID_REQUEST'), 400)
    }
    const { q, ...options } = parsed.data
    return c.json(createSuccessResponse(await listAssetLibrary({ ...options, query: q })))
  })
  .post(
    '/',
    bodyLimit({
      maxSize: MAX_AI_IMAGE_UPLOAD_BYTES + 16 * 1024,
      onError: (c) => c.json(createFailureResponse('图片不能超过 12 MiB', undefined, 'AI_ASSET_TOO_LARGE'), 413),
    }),
    async (c) => {
      const form = await c.req.formData().catch(() => null)
      const type = aiAssetTypeSchema.safeParse(form?.get('type'))
      const alt = aiImageAltSchema.safeParse(form?.get('alt'))
      const file = form?.get('file')
      if (!type.success || !alt.success || !(file instanceof File) || !file.size) {
        return c.json(
          createFailureResponse('请选择图片并填写描述（最多 240 字）', undefined, 'AI_ASSET_INVALID_REQUEST'),
          400,
        )
      }
      if (file.size > MAX_AI_IMAGE_UPLOAD_BYTES) {
        return c.json(createFailureResponse('图片不能超过 12 MiB', undefined, 'AI_ASSET_TOO_LARGE'), 413)
      }
      const bytes = new Uint8Array(await file.arrayBuffer())
      const mediaType = detectImageMediaType(bytes)
      if (!mediaType || !AI_ASSET_TYPES[type.data].mediaTypes.includes(mediaType)) {
        return c.json(
          createFailureResponse('请选择 PNG、JPEG 或 WebP 图片', undefined, 'AI_ASSET_UNSUPPORTED_TYPE'),
          400,
        )
      }
      const asset = await saveImageAsset({ bytes, mediaType }, alt.data, db, c.req.raw.signal)
      return c.json(createSuccessResponse(asset), 201)
    },
  )
  .use('/:assetId', async (c, next) => {
    if (!aiImageAssetIdSchema.safeParse(c.req.param('assetId')).success) return c.json(missingAsset(), 404)
    await next()
  })
  .get('/:assetId', async (c) => {
    const asset = await getAssetDetails(c.req.param('assetId'))
    return asset ? c.json(createSuccessResponse(asset)) : c.json(missingAsset(), 404)
  })
  .get('/:assetId/preview', (c) => assetResponse(c.req.param('assetId')))
  .put('/:assetId/share', async (c) => {
    const result = await shareAsset(c.req.param('assetId'))
    return result ? c.json(createSuccessResponse(result)) : c.json(missingAsset(), 404)
  })
  .patch(
    '/:assetId',
    bodyLimit({
      maxSize: 4096,
      onError: (c) => c.json(createFailureResponse('素材请求内容过大', undefined, 'AI_ASSET_TOO_LARGE'), 413),
    }),
    async (c) => {
      const parsed = descriptionSchema.safeParse(await c.req.json())
      if (!parsed.success) {
        return c.json(
          createFailureResponse('请填写图片描述（最多 240 字）', undefined, 'AI_ASSET_INVALID_REQUEST'),
          400,
        )
      }
      const asset = await updateAssetDescription(c.req.param('assetId'), parsed.data.alt)
      return asset ? c.json(createSuccessResponse(asset)) : c.json(missingAsset(), 404)
    },
  )
  .delete('/:assetId', async (c) => {
    const result = await deleteAsset(c.req.param('assetId'))
    if (result === 'missing') return c.json(missingAsset(), 404)
    if (result === 'referenced') {
      return c.json(
        createFailureResponse('素材仍被文章工作稿或公开版本使用，请先移除文章中的引用', undefined, 'AI_ASSET_IN_USE'),
        409,
      )
    }
    return c.json(createSuccessResponse({ deleted: true }))
  })
