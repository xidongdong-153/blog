import type { Context } from 'hono'
import { Hono } from 'hono'
import { z } from 'zod/v3'
import {
  AI_ASSET_TYPES,
  aiAssetTypeSchema,
  aiAssetVisibilitySchema,
  aiImageAltSchema,
  aiImageAssetIdSchema,
  MAX_AI_ASSET_SEARCH_LENGTH,
  MAX_AI_IMAGE_UPLOAD_BYTES,
} from '@/lib/assets'
import { detectImageMediaType } from '@/lib/image-media'
import { db } from '@/server/infra/db/client'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { getSession, isSiteAdmin } from '@/server/modules/auth/auth.service'
import {
  createRouteErrorHandler,
  jsonFailure,
  jsonSuccess,
  PayloadTooLargeError,
  readJsonBody,
  readLimitedFormData,
} from '@/server/shared/http'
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

const descriptionSchema = z.object({ alt: aiImageAltSchema }).strict()
const missingAsset = (c: Context) => jsonFailure(c, '素材不存在', 404, 'AI_ASSET_NOT_FOUND')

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
  .use(
    '*',
    requireSiteAdmin({
      forbiddenMessage: '仅站长可管理素材',
      errorCodes: {
        authRequired: 'AI_ASSET_AUTH_REQUIRED',
        forbidden: 'AI_ASSET_FORBIDDEN',
        originRejected: 'AI_ASSET_ORIGIN_REJECTED',
      },
    }),
  )
  .onError(
    createRouteErrorHandler({
      logTag: 'Assets',
      defaultMessage: '素材操作失败，请稍后重试',
      defaultCode: 'AI_ASSET_INTERNAL_ERROR',
      tooLargeMessage: '素材请求内容过大',
      tooLargeCode: 'AI_ASSET_TOO_LARGE',
      invalidRequestMessage: '请求格式无效',
      invalidRequestCode: 'AI_ASSET_INVALID_REQUEST',
    }),
  )
  .get('/', async (c) => {
    const parsed = listQuerySchema.safeParse(c.req.query())
    if (!parsed.success) {
      return jsonFailure(c, '素材筛选条件无效', 400, 'AI_ASSET_INVALID_REQUEST')
    }
    const { q, ...options } = parsed.data
    return jsonSuccess(c, await listAssetLibrary({ ...options, query: q }))
  })
  .post('/', async (c) => {
    let form: FormData
    try {
      form = await readLimitedFormData(c, MAX_AI_IMAGE_UPLOAD_BYTES + 64 * 1024)
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        return jsonFailure(c, '图片不能超过 12 MiB', 413, 'AI_ASSET_TOO_LARGE')
      }
      return jsonFailure(c, '请选择图片并填写描述（最多 240 字）', 400, 'AI_ASSET_INVALID_REQUEST')
    }
    const type = aiAssetTypeSchema.safeParse(form.get('type'))
    const alt = aiImageAltSchema.safeParse(form.get('alt'))
    const file = form.get('file')
    if (!type.success || !alt.success || !(file instanceof File) || !file.size) {
      return jsonFailure(c, '请选择图片并填写描述（最多 240 字）', 400, 'AI_ASSET_INVALID_REQUEST')
    }
    if (file.size > MAX_AI_IMAGE_UPLOAD_BYTES) {
      return jsonFailure(c, '图片不能超过 12 MiB', 413, 'AI_ASSET_TOO_LARGE')
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const mediaType = detectImageMediaType(bytes)
    if (!mediaType || !AI_ASSET_TYPES[type.data].mediaTypes.includes(mediaType)) {
      return jsonFailure(c, '请选择 PNG、JPEG 或 WebP 图片', 400, 'AI_ASSET_UNSUPPORTED_TYPE')
    }
    const asset = await saveImageAsset({ bytes, mediaType }, alt.data, db, c.req.raw.signal)
    return jsonSuccess(c, asset, 201)
  })
  .use('/:assetId', async (c, next) => {
    if (!aiImageAssetIdSchema.safeParse(c.req.param('assetId')).success) return missingAsset(c)
    await next()
  })
  .get('/:assetId', async (c) => {
    const asset = await getAssetDetails(c.req.param('assetId'))
    return asset ? jsonSuccess(c, asset) : missingAsset(c)
  })
  .get('/:assetId/preview', (c) => assetResponse(c.req.param('assetId')))
  .put('/:assetId/share', async (c) => {
    const result = await shareAsset(c.req.param('assetId'))
    return result ? jsonSuccess(c, result) : missingAsset(c)
  })
  .patch('/:assetId', async (c) => {
    const parsed = descriptionSchema.safeParse(await readJsonBody(c, 4096))
    if (!parsed.success) {
      return jsonFailure(c, '请填写图片描述（最多 240 字）', 400, 'AI_ASSET_INVALID_REQUEST')
    }
    const asset = await updateAssetDescription(c.req.param('assetId'), parsed.data.alt)
    return asset ? jsonSuccess(c, asset) : missingAsset(c)
  })
  .delete('/:assetId', async (c) => {
    const result = await deleteAsset(c.req.param('assetId'))
    if (result === 'missing') return missingAsset(c)
    if (result === 'referenced') {
      return jsonFailure(c, '素材仍被文章工作稿或公开版本使用，请先移除文章中的引用', 409, 'AI_ASSET_IN_USE')
    }
    return jsonSuccess(c, { deleted: true })
  })
