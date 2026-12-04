import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { revalidatePath } from 'next/cache'
import { z } from 'zod/v3'
import { projectInputSchema, projectPatchSchema } from '@/lib/projects'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { createRouteErrorHandler, jsonSuccess, readJsonBody } from '@/server/shared/http'
import {
  createAdminProject,
  deleteAdminProject,
  listAdminProjects,
  ProjectsServiceError,
  seedDefaultProjects,
  updateAdminProject,
} from './projects.service'

const MAX_PROJECT_BODY_BYTES = 64 * 1024
const idParamSchema = z.string().trim().min(1, '无效的项目 ID').max(128)

function refreshProjectsPage() {
  try {
    revalidatePath('/projects')
  } catch {
    // 非 Next 请求上下文下静默忽略
  }
}

export function createAdminProjectsRoute(
  options: { session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const route = new Hono()

  route.use('*', requireSiteAdmin({ resolveSession: options.session, forbiddenMessage: '仅站长可管理项目' }))

  route.onError(
    createRouteErrorHandler({
      logTag: 'AdminProjects',
      defaultMessage: '项目操作失败，请稍后重试',
      mapError: (error) =>
        error instanceof ProjectsServiceError ? { message: error.message, status: error.statusCode } : null,
    }),
  )

  route.get('/', async (c) => {
    return jsonSuccess(c, await listAdminProjects())
  })

  route.post('/', async (c) => {
    const body = projectInputSchema.parse(await readJsonBody(c, MAX_PROJECT_BODY_BYTES))
    const created = await createAdminProject(body)
    refreshProjectsPage()
    return jsonSuccess(c, created, 201)
  })

  // 固定路径必须声明在 /:id 之前
  route.post('/seed', async (c) => {
    const result = await seedDefaultProjects()
    if (!result.skipped) {
      refreshProjectsPage()
    }
    return jsonSuccess(c, result)
  })

  route.patch('/:id', async (c) => {
    const id = idParamSchema.parse(c.req.param('id'))
    const body = projectPatchSchema.parse(await readJsonBody(c, MAX_PROJECT_BODY_BYTES))
    const updated = await updateAdminProject(id, body)
    refreshProjectsPage()
    return jsonSuccess(c, updated)
  })

  route.delete('/:id', async (c) => {
    const id = idParamSchema.parse(c.req.param('id'))
    const deleted = await deleteAdminProject(id)
    refreshProjectsPage()
    return jsonSuccess(c, deleted)
  })

  return route
}

export const adminProjectsRoute = createAdminProjectsRoute()
