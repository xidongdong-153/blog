import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AppDatabase } from '@/server/infra/db/client'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { z } from 'zod/v3'
import { SummaryModelError } from '@/server/modules/ai/text-model/text-model.service'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { recordSystemLog } from '@/server/modules/system/system-log.service'
import { PayloadTooLargeError } from '@/server/shared/http'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import {
  deleteSummaryCacheBySlug,
  generateSinglePostSummary,
  getAdminSummaryOverview,
  SummaryAdminServiceError,
  syncAdminSummaries,
} from './posts-summaries-admin.service'
import { PostServiceError } from './posts.service'

const listQuerySchema = z.object({
  status: z.enum(['all', 'fresh', 'stale', 'missing', 'disabled', 'orphaned']).catch('all'),
  q: z.string().trim().max(240).optional(),
})

const paramSchema = z.string().trim().min(1, '参数不能为空').max(240, '参数过长')

export function createAdminSummariesRoute(
  options: { database?: AppDatabase; session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const database = options.database
  const route = new Hono()

  route.use('*', requireSiteAdmin({ resolveSession: options.session, forbiddenMessage: '仅站长可管理文章摘要缓存' }))
  route.onError((error, c) => {
    if (error instanceof SummaryAdminServiceError) {
      return c.json(createFailureResponse(error.message, undefined, error.code), error.statusCode)
    }
    if (error instanceof PostServiceError) {
      return c.json(createFailureResponse(error.message, undefined, error.code), error.statusCode)
    }
    if (error instanceof SummaryModelError) {
      return c.json(
        createFailureResponse(error.message, undefined, error.code),
        error.statusCode as ContentfulStatusCode,
      )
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
    console.error('[AdminSummaries] 操作失败:', error.name)
    return c.json(createFailureResponse('摘要缓存操作失败，请稍后重试'), 500)
  })

  route.get('/', async (c) => {
    const query = listQuerySchema.parse(c.req.query())
    return c.json(
      createSuccessResponse(
        await getAdminSummaryOverview(
          {
            status: query.status,
            q: query.q || undefined,
          },
          database,
        ),
      ),
    )
  })

  route.post('/sync', async (c) => {
    try {
      return c.json(createSuccessResponse(await syncAdminSummaries({ database, signal: c.req.raw.signal })))
    } catch (error) {
      recordSystemLog({ kind: 'summary-sync-error' }, database)
      throw error
    }
  })

  route.post('/:postId/generate', async (c) => {
    const postId = paramSchema.parse(c.req.param('postId'))
    return c.json(
      createSuccessResponse(await generateSinglePostSummary(postId, { database, signal: c.req.raw.signal })),
    )
  })

  route.delete('/:slug', async (c) => {
    const slug = paramSchema.parse(c.req.param('slug'))
    return c.json(createSuccessResponse(await deleteSummaryCacheBySlug(slug, database)))
  })

  return route
}

export const adminSummariesRoute = createAdminSummariesRoute()
