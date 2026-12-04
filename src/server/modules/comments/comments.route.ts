import type { CommentSortOrder } from './comments.types'
import { Hono } from 'hono'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { getSession } from '@/server/modules/auth/auth.service'
import { createRouteErrorHandler, getRateLimitKey, jsonFailure, jsonSuccess, readJsonBody } from '@/server/shared/http'
import { isCommentRateLimited } from './comments.rate-limit'
import {
  CommentServiceError,
  confirmDeleteCommentByToken,
  createComment,
  getCommentDeletePreviewByToken,
  getCommentsBySlug,
  softDeleteCommentByOwner,
  togglePinComment,
} from './comments.service'

const MAX_COMMENT_BODY_BYTES = 32 * 1024

export const commentsRoute = new Hono()

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

commentsRoute.onError(
  createRouteErrorHandler({
    logTag: 'Comments API',
    defaultMessage: '服务器内部错误，请稍后重试',
    mapError: (err) => (err instanceof CommentServiceError ? { message: err.message, status: err.statusCode } : null),
  }),
)

/**
 * GET /api/comments/delete?token=<token>
 * 邮件一次性凭证删除预览（只读，不执行删除）
 */
commentsRoute.get('/delete', async (c) => {
  const token = c.req.query('token')
  if (!token) {
    return jsonFailure(c, '缺少删除凭证 token', 400)
  }

  const preview = await getCommentDeletePreviewByToken(token)
  return jsonSuccess(c, preview)
})

/**
 * POST /api/comments/delete
 * 凭邮件一次性凭证确认软删除评论
 */
commentsRoute.post('/delete', async (c) => {
  const body = asRecord(await readJsonBody(c, MAX_COMMENT_BODY_BYTES))
  const token = typeof body.token === 'string' ? body.token.trim() : ''
  if (!token) {
    return jsonFailure(c, '缺少删除凭证 token', 400)
  }

  const result = await confirmDeleteCommentByToken(token)
  return jsonSuccess(c, result)
})

/**
 * GET /api/comments?slug=<slug>&sort=default|newest|oldest
 * 公开读取指定文章的评论树
 */
commentsRoute.get('/', async (c) => {
  const slug = c.req.query('slug')
  if (!slug) {
    return jsonFailure(c, '缺少文章标识 slug 参数', 400)
  }

  const rawSort = c.req.query('sort')
  const sort: CommentSortOrder =
    rawSort === 'newest' || rawSort === 'oldest' || rawSort === 'default' ? rawSort : 'default'

  const session = await getSession(c.req.raw.headers)
  const result = await getCommentsBySlug(slug, sort, session?.user?.email)

  return jsonSuccess(c, result)
})

/**
 * POST /api/comments
 * 登录用户提交新评论或回复
 */
commentsRoute.post('/', async (c) => {
  const session = await getSession(c.req.raw.headers)
  if (!session?.user?.id) {
    return jsonFailure(c, '请先登录后再发表评论', 401)
  }

  if (isCommentRateLimited(session.user.id, getRateLimitKey(c, 'comment'))) {
    return jsonFailure(c, '发表评论过于频繁，请稍候再试', 429)
  }

  const body = asRecord(await readJsonBody(c, MAX_COMMENT_BODY_BYTES))
  const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
  const content = typeof body.content === 'string' ? body.content : ''
  const replyToId = typeof body.replyToId === 'number' ? body.replyToId : null

  if (!slug) {
    return jsonFailure(c, '缺少文章标识 slug', 400)
  }

  if (!content.trim()) {
    return jsonFailure(c, '评论内容不能为空', 400)
  }

  const result = await createComment({
    slug,
    userId: session.user.id,
    userEmail: session.user.email,
    userName: session.user.name,
    content,
    replyToId,
  })

  return jsonSuccess(c, result, 201)
})

/**
 * PATCH /api/comments/:id/pin
 * 站长置顶或取消置顶顶级评论
 */
commentsRoute.patch(
  '/:id/pin',
  requireSiteAdmin({ forbiddenMessage: '无权进行此操作，仅站长可置顶评论' }),
  async (c) => {
    const id = Number.parseInt(c.req.param('id'), 10)
    if (Number.isNaN(id)) {
      return jsonFailure(c, '无效的评论 ID', 400)
    }

    const result = await togglePinComment(id, true)
    return jsonSuccess(c, result)
  },
)

/**
 * DELETE /api/comments/:id
 * 站长通过 session 软删除评论
 */
commentsRoute.delete('/:id', requireSiteAdmin({ forbiddenMessage: '无权进行此操作，仅站长可删除评论' }), async (c) => {
  const id = Number.parseInt(c.req.param('id'), 10)
  if (Number.isNaN(id)) {
    return jsonFailure(c, '无效的评论 ID', 400)
  }

  const result = await softDeleteCommentByOwner(id, true)
  return jsonSuccess(c, result)
})
