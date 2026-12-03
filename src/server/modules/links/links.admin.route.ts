import type { Context } from 'hono'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { revalidatePath } from 'next/cache'
import { z } from 'zod/v3'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import {
  checkAdminFriendLink,
  checkAdminFriendLinksBatch,
  createAdminFriendLink,
  deleteAdminFriendLink,
  LinksServiceError,
  listAdminFriendLinks,
  reviewAdminFriendLink,
  updateAdminFriendLink,
} from './links.service'

const MAX_BODY_BYTES = 64 * 1024

class PayloadTooLargeError extends Error {}

const statusSchema = z.enum(['pending', 'approved', 'rejected'])
const optionalText = (max: number) => z.string().max(max).optional()

const fieldsShape = {
  name: z.string().max(200),
  url: z.string().max(500),
  description: z.string().max(1000),
  avatarUrl: z.string().max(1000).nullable().optional(),
  ownerName: optionalText(200),
  email: optionalText(300),
  hasAddedUs: z.boolean().optional(),
  status: statusSchema.optional(),
  sortOrder: z.number().int().optional(),
  isBroken: z.boolean().optional(),
}

const createSchema = z.object(fieldsShape)
const patchSchema = z.object(fieldsShape).partial()
const idSchema = z.coerce.number().int().positive()
const reviewSchema = z.object({
  action: z.enum(['approve', 'reject']),
  notifyEmail: z.boolean().optional(),
  reason: z.string().max(500).optional(),
})
const checkSchema = z.object({ autoUpdateBroken: z.boolean().optional() })
const batchSchema = z.object({
  ids: z.array(z.number().int().positive()).max(50, '单次最多检测 50 条').optional(),
  scope: z.enum(['approved', 'all']).optional(),
  autoUpdateBroken: z.boolean().optional(),
})

/** 读取并限制 JSON 请求体大小；避免在 NextRequest 上调用 hono/body-limit 克隆请求触发 Node 24 #state 异常。 */
async function readJson(c: Context): Promise<unknown> {
  const contentLength = c.req.header('content-length')
  if (contentLength && !c.req.header('transfer-encoding')) {
    const parsedLength = Number.parseInt(contentLength, 10)
    if (Number.isFinite(parsedLength) && parsedLength > MAX_BODY_BYTES) {
      throw new PayloadTooLargeError()
    }
  }

  const body = c.req.raw.body
  if (!body) return {}

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {})
      throw new PayloadTooLargeError()
    }
    chunks.push(value)
  }

  if (total === 0) return {}
  const buffer = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    buffer.set(chunk, offset)
    offset += chunk.byteLength
  }
  const text = new TextDecoder().decode(buffer)
  return text.trim() ? JSON.parse(text) : {}
}

function refreshLinksPage() {
  try {
    revalidatePath('/links')
  } catch {}
}

export function createAdminLinksRoute(options: { session?: (headers: Headers) => Promise<AuthSession | null> } = {}) {
  const route = new Hono()
  route.use('*', requireSiteAdmin({ resolveSession: options.session, forbiddenMessage: '仅站长可管理友链' }))
  route.onError((error, c) => {
    if (error instanceof PayloadTooLargeError) return c.json(createFailureResponse('请求内容过大'), 413)
    if (error instanceof LinksServiceError) return c.json(createFailureResponse(error.message), error.statusCode)
    if (error instanceof z.ZodError) {
      return c.json(createFailureResponse(error.issues.map((issue) => issue.message).join('；')), 400)
    }
    if (error instanceof SyntaxError) return c.json(createFailureResponse('请求格式无效'), 400)
    console.error('[AdminLinks] 操作失败:', error)
    return c.json(createFailureResponse('友链操作失败，请稍后重试'), 500)
  })

  route.get('/', async (c) => {
    const query = z
      .object({
        status: z.enum(['all', 'pending', 'approved', 'rejected', 'broken']).default('all'),
        q: z.string().max(100).optional(),
        page: z.coerce.number().int().min(1).default(1),
      })
      .parse(c.req.query())
    return c.json(createSuccessResponse(await listAdminFriendLinks(query)))
  })

  route.post('/', async (c) => {
    const body = createSchema.parse(await readJson(c))
    const created = await createAdminFriendLink(body)
    refreshLinksPage()
    return c.json(createSuccessResponse(created), 201)
  })

  // 固定路径必须声明在 /:id 之前
  route.post('/check-batch', async (c) => {
    const body = batchSchema.parse(await readJson(c))
    const result = await checkAdminFriendLinksBatch(body)
    if (body.autoUpdateBroken) refreshLinksPage()
    return c.json(createSuccessResponse(result))
  })

  route.patch('/:id', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    const body = patchSchema.parse(await readJson(c))
    const updated = await updateAdminFriendLink(id, body)
    refreshLinksPage()
    return c.json(createSuccessResponse(updated))
  })

  route.post('/:id/review', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    const body = reviewSchema.parse(await readJson(c))
    const result = await reviewAdminFriendLink(id, body)
    refreshLinksPage()
    return c.json(createSuccessResponse(result))
  })

  route.post('/:id/check', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    const body = checkSchema.parse(await readJson(c))
    const result = await checkAdminFriendLink(id, body.autoUpdateBroken)
    if (body.autoUpdateBroken) refreshLinksPage()
    return c.json(createSuccessResponse(result))
  })

  route.delete('/:id', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    await deleteAdminFriendLink(id)
    refreshLinksPage()
    return c.json(createSuccessResponse({ id }))
  })

  return route
}

export const adminLinksRoute = createAdminLinksRoute()
