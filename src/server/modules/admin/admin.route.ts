import type { AppDatabase } from '@/server/infra/db/client'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { createRouteErrorHandler, jsonSuccess } from '@/server/shared/http'
import { getAdminTelemetrySnapshot } from './admin.service'

export function createAdminRoute(
  options: { database?: AppDatabase; session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const route = new Hono()

  route.use('*', requireSiteAdmin({ resolveSession: options.session, forbiddenMessage: '仅站长可访问后台遥测' }))

  route.onError(
    createRouteErrorHandler({
      logTag: 'Admin',
      defaultMessage: '获取后台遥测失败，请稍后重试',
    }),
  )

  route.get('/telemetry', async (c) => {
    const telemetry = await getAdminTelemetrySnapshot({
      customDb: options.database,
      reqHeaders: c.req.raw.headers,
    })
    return jsonSuccess(c, telemetry)
  })

  return route
}

export const adminRoute = createAdminRoute()
