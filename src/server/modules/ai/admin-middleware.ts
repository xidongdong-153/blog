import { createMiddleware } from 'hono/factory'
import { getSession, isSiteAdmin } from '@/server/modules/auth/auth.service'
import { createFailureResponse } from '@/server/shared/response'

/** 保护后台 AI 请求，并校验写操作的请求来源。 */
export function requireAiAdmin(resolveSession = getSession) {
  return createMiddleware(async (c, next) => {
    c.header('Cache-Control', 'private, no-store, max-age=0')
    c.header('X-Robots-Tag', 'noindex, nofollow')
    const session = await resolveSession(c.req.raw.headers)
    if (!session?.user?.id) return c.json(createFailureResponse('请先登录', undefined, 'AI_AUTH_REQUIRED'), 401)
    if (!isSiteAdmin(session.user))
      return c.json(createFailureResponse('仅站长可使用 AI', undefined, 'AI_FORBIDDEN'), 403)
    if (!['GET', 'HEAD'].includes(c.req.method)) {
      const expectedOrigin = new URL(process.env.BETTER_AUTH_URL || c.req.url).origin
      const origin = c.req.header('Origin')
      if ((origin && origin !== expectedOrigin) || c.req.header('Sec-Fetch-Site') === 'cross-site')
        return c.json(createFailureResponse('请求来源不受支持', undefined, 'AI_ORIGIN_REJECTED'), 403)
    }
    await next()
  })
}
