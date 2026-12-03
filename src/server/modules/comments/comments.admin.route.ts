import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod/v3'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { getSession } from '@/server/modules/auth/auth.service'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import {
  batchDeleteComments,
  CommentServiceError,
  createAdminReply,
  getAdminCommentList,
  getAdminCommentThread,
  hardDeleteComment,
  restoreComment,
  softDeleteCommentByOwner,
  togglePinComment,
} from './comments.service'
import { ADMIN_COMMENT_BATCH_LIMIT } from './comments.types'

const idParamSchema = z.coerce.number({ invalid_type_error: '无效的评论 ID' }).int().positive('无效的评论 ID')

const listQuerySchema = z.object({
  status: z.enum(['active', 'pinned', 'deleted', 'all']).catch('active'),
  targetKey: z.string().trim().max(240).optional(),
  type: z.enum(['all', 'top', 'reply']).catch('all'),
  q: z.string().trim().max(240).optional(),
  page: z.coerce.number().int().min(1).catch(1),
})

const replyBodySchema = z.object({
  content: z.string({ required_error: '回复内容不能为空' }),
})

const deleteQuerySchema = z.object({
  mode: z.enum(['soft', 'hard']).default('soft'),
})

const batchBodySchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1, '请至少选择一条评论')
    .max(ADMIN_COMMENT_BATCH_LIMIT, `单次最多处理 ${ADMIN_COMMENT_BATCH_LIMIT} 条评论`),
  mode: z.enum(['soft', 'hard']),
})

const jsonBodyLimit = bodyLimit({
  maxSize: 64 * 1024,
  onError: (c) => c.json(createFailureResponse('请求内容过大'), 413),
})

export function createAdminCommentsRoute(
  options: { session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const resolveSession = options.session ?? getSession
  const route = new Hono()
  route.use('*', requireSiteAdmin({ resolveSession: options.session, forbiddenMessage: '仅站长可管理评论' }))
  route.onError((error, c) => {
    if (error instanceof CommentServiceError) return c.json(createFailureResponse(error.message), error.statusCode)
    if (error instanceof z.ZodError)
      return c.json(createFailureResponse(error.issues.map((issue) => issue.message).join('；')), 400)
    if (error instanceof SyntaxError) return c.json(createFailureResponse('请求格式无效'), 400)
    console.error('[AdminComments] 操作失败:', error.name)
    return c.json(createFailureResponse('评论操作失败，请稍后重试'), 500)
  })

  route.get('/', async (c) => {
    const query = listQuerySchema.parse(c.req.query())
    return c.json(
      createSuccessResponse(
        await getAdminCommentList({
          status: query.status,
          targetKey: query.targetKey || undefined,
          type: query.type,
          q: query.q || undefined,
          page: query.page,
        }),
      ),
    )
  })

  route.post('/batch-delete', jsonBodyLimit, async (c) => {
    const body = batchBodySchema.parse(await c.req.json())
    return c.json(createSuccessResponse(await batchDeleteComments(body.ids, body.mode)))
  })

  route.get('/:id/thread', async (c) => {
    const id = idParamSchema.parse(c.req.param('id'))
    return c.json(createSuccessResponse(await getAdminCommentThread(id)))
  })

  route.post('/:id/reply', jsonBodyLimit, async (c) => {
    const id = idParamSchema.parse(c.req.param('id'))
    const body = replyBodySchema.parse(await c.req.json())
    const session = await resolveSession(c.req.raw.headers)
    if (!session?.user?.id) return c.json(createFailureResponse('请先登录'), 401)
    const result = await createAdminReply({ targetId: id, content: body.content, userId: session.user.id })
    return c.json(createSuccessResponse(result), 201)
  })

  route.patch('/:id/pin', async (c) => {
    const id = idParamSchema.parse(c.req.param('id'))
    return c.json(createSuccessResponse(await togglePinComment(id, true)))
  })

  route.patch('/:id/restore', async (c) => {
    const id = idParamSchema.parse(c.req.param('id'))
    return c.json(createSuccessResponse(await restoreComment(id)))
  })

  route.delete('/:id', async (c) => {
    const id = idParamSchema.parse(c.req.param('id'))
    const { mode } = deleteQuerySchema.parse(c.req.query())
    if (mode === 'hard') {
      return c.json(createSuccessResponse({ mode, ...(await hardDeleteComment(id)) }))
    }
    return c.json(createSuccessResponse({ mode, ...(await softDeleteCommentByOwner(id, true)) }))
  })

  return route
}

export const adminCommentsRoute = createAdminCommentsRoute()
