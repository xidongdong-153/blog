import type { ApplyFriendLinkInput } from './links.types'
import { Hono } from 'hono'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { createRouteErrorHandler, getRateLimitKey, jsonFailure, jsonSuccess, readJsonBody } from '@/server/shared/http'
import { isRateLimited } from './links.rate-limit'
import { applyFriendLink, getFriendReviewDetail, LinksServiceError, reviewFriendLink } from './links.service'

const MAX_LINK_BODY_BYTES = 16 * 1024

export const linksRoute = new Hono()

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

linksRoute.onError(
  createRouteErrorHandler({
    logTag: 'LinksRoute',
    defaultMessage: '服务器内部错误',
    invalidRequestMessage: '请求数据格式不正确',
    mapError: (err) => (err instanceof LinksServiceError ? { message: err.message, status: err.statusCode } : null),
  }),
)

// 访客提交友链互换申请
linksRoute.post('/apply', async (c) => {
  if (isRateLimited(getRateLimitKey(c, 'link-apply'))) {
    return jsonFailure(c, '发送过于频繁，请等待几分钟后再试', 429)
  }

  const body = asRecord(await readJsonBody(c, MAX_LINK_BODY_BYTES)) as Partial<ApplyFriendLinkInput>

  const { notifyOwner } = await applyFriendLink({
    nickname: body.nickname as string,
    siteName: body.siteName as string,
    siteUrl: body.siteUrl as string,
    email: body.email as string,
    avatarUrl: body.avatarUrl as string,
    description: body.description as string,
    hasAddedUs: body.hasAddedUs,
  })

  after(notifyOwner)
  return jsonSuccess(c, { message: '申请已受理' })
})

linksRoute.use('/review', async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  await next()
})

// 查询待审核友链申请详情（供确认落地页展示）。
linksRoute.get('/review', async (c) => {
  const token = c.req.query('token')
  if (!token || typeof token !== 'string') {
    return jsonFailure(c, '缺失审批凭证', 400)
  }

  const record = await getFriendReviewDetail(token)
  return jsonSuccess(c, record)
})

// 站长提交审核操作（通过 / 拒绝）
linksRoute.post('/review', async (c) => {
  const body = asRecord(await readJsonBody(c, MAX_LINK_BODY_BYTES))

  const token = typeof body.token === 'string' ? body.token.trim() : ''
  const action = body.action === 'approve' || body.action === 'reject' ? body.action : ''

  if (!token) {
    return jsonFailure(c, '缺少审批令牌', 400)
  }

  if (!action) {
    return jsonFailure(c, '未知的审批操作', 400)
  }

  const result = await reviewFriendLink(token, action)

  // 审核通过后触发前台友链路由静态缓存重新验证
  if (result.action === 'approve') {
    try {
      revalidatePath('/links')
    } catch {
      // 容错处理
    }
  }

  return jsonSuccess(c, { message: result.message })
})
