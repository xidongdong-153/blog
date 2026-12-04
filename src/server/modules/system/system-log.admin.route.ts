import { Hono } from 'hono'
import { z } from 'zod/v3'
import { DEFAULT_SYSTEM_LOG_FILTERS, MAX_SYSTEM_LOG_QUERY_LENGTH } from '@/lib/system-logs'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { jsonFailure, jsonSuccess } from '@/server/shared/http'
import { listSystemLogs } from './system-log.service'

const isoTimestamp = z.string().datetime({ precision: 3 })
const logQuerySchema = z.object({
  period: z.enum(['24h', '7d']).default(DEFAULT_SYSTEM_LOG_FILTERS.period),
  level: z.enum(['attention', 'error', 'warn', 'info', 'all']).default(DEFAULT_SYSTEM_LOG_FILTERS.level),
  source: z.enum(['all', 'application', 'links', 'summaries']).default(DEFAULT_SYSTEM_LOG_FILTERS.source),
  q: z.string().max(MAX_SYSTEM_LOG_QUERY_LENGTH).default(''),
  before: z
    .string()
    .max(100)
    .transform((value) => value.split('|'))
    .pipe(z.tuple([isoTimestamp, z.string().uuid(), isoTimestamp]))
    .optional(),
})

export const adminSystemLogRoute = new Hono()

adminSystemLogRoute.use('*', requireSiteAdmin({ forbiddenMessage: '仅站长可查阅系统日志' }))
adminSystemLogRoute.get('/', async (c) => {
  const parsed = logQuerySchema.safeParse(c.req.query())
  if (!parsed.success) return jsonFailure(c, '日志筛选参数无效', 400, 'INVALID_LOG_FILTERS')
  const { before, ...filters } = parsed.data

  try {
    return jsonSuccess(c, await listSystemLogs(filters, before))
  } catch {
    return jsonFailure(c, '暂时无法读取日志', 503, 'LOG_READ_FAILED')
  }
})
