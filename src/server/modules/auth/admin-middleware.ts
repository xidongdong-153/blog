import { createMiddleware } from 'hono/factory'
import { createFailureResponse } from '@/server/shared/response'
import { getSession, isSiteAdmin } from './auth.service'

interface AdminGuardOptions {
  resolveSession?: typeof getSession
  forbiddenMessage: string
  errorCodes?: { authRequired: string; forbidden: string; originRejected: string }
}

/** 校验站长权限，并限制后台写操作的请求来源。 */
export function requireSiteAdmin({ resolveSession = getSession, forbiddenMessage, errorCodes }: AdminGuardOptions) {
  return createMiddleware(async (c, next) => {
    c.header('Cache-Control', 'private, no-store, max-age=0')
    c.header('X-Robots-Tag', 'noindex, nofollow')
    const session = await resolveSession(c.req.raw.headers)
    if (!session?.user?.id) return c.json(createFailureResponse('请先登录', undefined, errorCodes?.authRequired), 401)
    if (!isSiteAdmin(session.user)) {
      return c.json(createFailureResponse(forbiddenMessage, undefined, errorCodes?.forbidden), 403)
    }
    if (!['GET', 'HEAD'].includes(c.req.method)) {
      const expectedOrigin = new URL(process.env.BETTER_AUTH_URL || c.req.url).origin
      const origin = c.req.header('Origin')
      if ((origin && origin !== expectedOrigin) || c.req.header('Sec-Fetch-Site') === 'cross-site') {
        return c.json(createFailureResponse('请求来源不受支持', undefined, errorCodes?.originRejected), 403)
      }
    }
    await next()
  })
}

/** AI 与旧素材接口共用的站长权限错误契约。 */
export function requireAiAdmin(resolveSession = getSession) {
  return requireSiteAdmin({
    resolveSession,
    forbiddenMessage: '仅站长可使用 AI',
    errorCodes: { authRequired: 'AI_AUTH_REQUIRED', forbidden: 'AI_FORBIDDEN', originRejected: 'AI_ORIGIN_REJECTED' },
  })
}
