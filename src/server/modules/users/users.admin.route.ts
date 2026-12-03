import type { AppDatabase } from '@/server/infra/db/client'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { z } from 'zod/v3'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { getSession } from '@/server/modules/auth/auth.service'
import { PayloadTooLargeError } from '@/server/shared/http'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import {
  deleteAdminUser,
  getAdminUserDetail,
  getAdminUserList,
  revokeAllUserSessions,
  revokeUserSession,
  UserServiceError,
} from './users.service'

const idParamSchema = z.string().trim().min(1, '无效的标识符').max(128, '无效的标识符')

const listQuerySchema = z.object({
  q: z.string().trim().max(240).optional(),
  role: z.enum(['all', 'admin', 'member']).catch('all'),
  provider: z.string().trim().max(64).optional(),
  page: z.coerce.number().int().min(1).catch(1),
})

export function createAdminUsersRoute(
  options: { database?: AppDatabase; session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const database = options.database
  const resolveSession = options.session ?? getSession
  const route = new Hono()

  route.use('*', requireSiteAdmin({ resolveSession, forbiddenMessage: '仅站长可管理用户与会话' }))
  route.onError((error, c) => {
    if (error instanceof UserServiceError) {
      return c.json(createFailureResponse(error.message, undefined, error.code), error.statusCode)
    }
    if (error instanceof PayloadTooLargeError) {
      return c.json(createFailureResponse(error.message), 413)
    }
    if (error instanceof z.ZodError) {
      return c.json(createFailureResponse(error.issues.map((issue) => issue.message).join('；')), 400)
    }
    if (error instanceof SyntaxError) {
      return c.json(createFailureResponse('请求格式无效'), 400)
    }
    console.error('[AdminUsers] 操作失败:', error.name)
    return c.json(createFailureResponse('用户操作失败，请稍后重试'), 500)
  })

  route.get('/', async (c) => {
    const query = listQuerySchema.parse(c.req.query())
    const currentSession = await resolveSession(c.req.raw.headers)
    return c.json(
      createSuccessResponse(
        await getAdminUserList(
          {
            q: query.q || undefined,
            role: query.role,
            provider: query.provider || undefined,
            page: query.page,
            currentUserId: currentSession?.user?.id,
          },
          database,
        ),
      ),
    )
  })

  route.delete('/:id/sessions/:sessionId', async (c) => {
    const userId = idParamSchema.parse(c.req.param('id'))
    const sessionId = idParamSchema.parse(c.req.param('sessionId'))
    const currentSession = await resolveSession(c.req.raw.headers)
    if (!currentSession?.user?.id) return c.json(createFailureResponse('请先登录'), 401)
    return c.json(
      createSuccessResponse(
        await revokeUserSession(userId, sessionId, { currentSessionId: currentSession.session.id }, database),
      ),
    )
  })

  route.delete('/:id/sessions', async (c) => {
    const userId = idParamSchema.parse(c.req.param('id'))
    const currentSession = await resolveSession(c.req.raw.headers)
    if (!currentSession?.user?.id) return c.json(createFailureResponse('请先登录'), 401)
    return c.json(
      createSuccessResponse(
        await revokeAllUserSessions(
          userId,
          { currentUserId: currentSession.user.id, currentSessionId: currentSession.session.id },
          database,
        ),
      ),
    )
  })

  route.get('/:id', async (c) => {
    const userId = idParamSchema.parse(c.req.param('id'))
    const currentSession = await resolveSession(c.req.raw.headers)
    return c.json(
      createSuccessResponse(
        await getAdminUserDetail(
          userId,
          { currentUserId: currentSession?.user?.id, currentSessionId: currentSession?.session?.id },
          database,
        ),
      ),
    )
  })

  route.delete('/:id', async (c) => {
    const userId = idParamSchema.parse(c.req.param('id'))
    const currentSession = await resolveSession(c.req.raw.headers)
    if (!currentSession?.user?.id) return c.json(createFailureResponse('请先登录'), 401)
    return c.json(
      createSuccessResponse(await deleteAdminUser(userId, { currentUserId: currentSession.user.id }, database)),
    )
  })

  return route
}

export const adminUsersRoute = createAdminUsersRoute()
