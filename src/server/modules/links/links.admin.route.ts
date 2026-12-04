import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { revalidatePath } from 'next/cache'
import { z } from 'zod/v3'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { createRouteErrorHandler, jsonSuccess, readJsonBody } from '@/server/shared/http'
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

function refreshLinksPage() {
  try {
    revalidatePath('/links')
  } catch {}
}

export function createAdminLinksRoute(options: { session?: (headers: Headers) => Promise<AuthSession | null> } = {}) {
  const route = new Hono()
  route.use('*', requireSiteAdmin({ resolveSession: options.session, forbiddenMessage: '仅站长可管理友链' }))
  route.onError(
    createRouteErrorHandler({
      logTag: 'AdminLinks',
      defaultMessage: '友链操作失败，请稍后重试',
      mapError: (error) =>
        error instanceof LinksServiceError ? { message: error.message, status: error.statusCode } : null,
    }),
  )

  route.get('/', async (c) => {
    const query = z
      .object({
        status: z.enum(['all', 'pending', 'approved', 'rejected', 'broken']).default('all'),
        q: z.string().max(100).optional(),
        page: z.coerce.number().int().min(1).default(1),
      })
      .parse(c.req.query())
    return jsonSuccess(c, await listAdminFriendLinks(query))
  })

  route.post('/', async (c) => {
    const body = createSchema.parse(await readJsonBody(c, MAX_BODY_BYTES))
    const created = await createAdminFriendLink(body)
    refreshLinksPage()
    return jsonSuccess(c, created, 201)
  })

  // 固定路径必须声明在 /:id 之前
  route.post('/check-batch', async (c) => {
    const body = batchSchema.parse(await readJsonBody(c, MAX_BODY_BYTES))
    const result = await checkAdminFriendLinksBatch(body)
    if (body.autoUpdateBroken) refreshLinksPage()
    return jsonSuccess(c, result)
  })

  route.patch('/:id', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    const body = patchSchema.parse(await readJsonBody(c, MAX_BODY_BYTES))
    const updated = await updateAdminFriendLink(id, body)
    refreshLinksPage()
    return jsonSuccess(c, updated)
  })

  route.post('/:id/review', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    const body = reviewSchema.parse(await readJsonBody(c, MAX_BODY_BYTES))
    const result = await reviewAdminFriendLink(id, body)
    refreshLinksPage()
    return jsonSuccess(c, result)
  })

  route.post('/:id/check', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    const body = checkSchema.parse(await readJsonBody(c, MAX_BODY_BYTES))
    const result = await checkAdminFriendLink(id, body.autoUpdateBroken)
    if (body.autoUpdateBroken) refreshLinksPage()
    return jsonSuccess(c, result)
  })

  route.delete('/:id', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    await deleteAdminFriendLink(id)
    refreshLinksPage()
    return jsonSuccess(c, { id })
  })

  return route
}

export const adminLinksRoute = createAdminLinksRoute()
