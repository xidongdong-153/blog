import type { AppDatabase } from '@/server/infra/db/client'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { getSession, isSiteAdmin } from '@/server/modules/auth/auth.service'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import { getAdminTelemetrySnapshot } from './admin.service'

export function createAdminRoute(
  options: { database?: AppDatabase; session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const route = new Hono()

  route.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store, max-age=0')
    c.header('X-Robots-Tag', 'noindex, nofollow')
    const session = await (options.session ?? getSession)(c.req.raw.headers)
    if (!session?.user?.id) {
      return c.json(createFailureResponse('请先登录'), 401)
    }
    if (!isSiteAdmin(session.user)) {
      return c.json(createFailureResponse('仅站长可访问后台遥测'), 403)
    }
    await next()
  })

  route.onError((error, c) => {
    console.error('[Admin] 操作失败:', error instanceof Error ? error.name : error)
    return c.json(createFailureResponse('获取后台遥测失败，请稍后重试'), 500)
  })

  route.get('/telemetry', async (c) => {
    const telemetry = await getAdminTelemetrySnapshot({
      customDb: options.database,
      reqHeaders: c.req.raw.headers,
    })
    return c.json(createSuccessResponse(telemetry))
  })

  return route
}

export const adminRoute = createAdminRoute()
