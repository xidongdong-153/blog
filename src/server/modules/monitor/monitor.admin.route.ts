import type {
  AdminHealthCheckRunResult,
  AdminPresenceClearResult,
  AdminPresenceMonitorData,
  AdminPresenceSnapshotDetail,
  HealthHistoryDays,
  VisitorTrendDays,
} from './monitor.types'
import type { AppDatabase } from '@/server/infra/db/client'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { z } from 'zod/v3'
import { DESKTOP_APPS, parsePresenceState, TERMINAL_TOOLS, toPublicPresence } from '@/lib/presence'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { getSession } from '@/server/modules/auth/auth.service'
import { getPresenceReadMode } from '@/server/modules/presence/presence.service'
import { getPresenceSettings, updatePresenceSettings } from '@/server/modules/presence/presence.settings'
import { clearPresenceSnapshot, readRawPresenceRecord } from '@/server/modules/presence/presence.snapshot'
import {
  getHealthCheckHistory,
  purgeHealthChecksOlderThan,
  runAndRecordDatabaseHealthCheck,
} from '@/server/modules/system/system-history.service'
import { getVisitorDailyTrends } from '@/server/modules/visitors/visitors-analytics.service'
import { PayloadTooLargeError, readJsonBody } from '@/server/shared/http'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'

const presenceSettingsSchema = z.object({
  publicEnabled: z.boolean(),
})

const purgeHistoryBodySchema = z.object({
  olderThanDays: z.number().int().min(1).max(3650),
})

function parsePurgeDaysQuery(raw: string): number | null {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const parsed = Number.parseInt(trimmed, 10)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 3650) return null
  return parsed
}

function parseWindowDays(raw: string | undefined): VisitorTrendDays | null {
  if (raw === undefined || raw === '') return 7
  if (raw === '7') return 7
  if (raw === '30') return 30
  return null
}

function parseLimit(raw: string | undefined): number | null {
  if (raw === undefined || raw === '') return 50
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 200 || String(parsed) !== raw.trim()) {
    return null
  }
  return parsed
}

function formatSnapshotDetail(
  raw: NonNullable<Awaited<ReturnType<typeof readRawPresenceRecord>>>,
): AdminPresenceSnapshotDetail {
  const desktopAppId = raw.report.desktopApp
  const desktopApp =
    desktopAppId && desktopAppId in DESKTOP_APPS
      ? {
          id: desktopAppId,
          label: DESKTOP_APPS[desktopAppId].label,
          icon: DESKTOP_APPS[desktopAppId].icon,
        }
      : null

  const foregroundId = raw.report.foregroundTool
  const foregroundTool =
    foregroundId && foregroundId in TERMINAL_TOOLS
      ? {
          id: foregroundId,
          label: TERMINAL_TOOLS[foregroundId].label,
        }
      : null

  const backgroundTools = raw.report.backgroundTools
    .filter((id) => id in TERMINAL_TOOLS)
    .map((id) => ({
      id,
      label: TERMINAL_TOOLS[id].label,
    }))

  return {
    generation: raw.generation,
    seq: raw.seq,
    availability: raw.report.availability,
    desktopApp,
    foregroundTool,
    backgroundTools,
    terminalDetection: raw.report.terminalDetection,
    receivedAt: raw.receivedAt,
    expiresAt: raw.expiresAt,
  }
}

/**
 * 聚合后台 Mac 实时活动控制所需的完整快照元数据、过期状态与公开开关。
 */
export async function getAdminPresenceMonitorData(customDb?: AppDatabase): Promise<AdminPresenceMonitorData> {
  const [settings, raw] = await Promise.all([getPresenceSettings(customDb), readRawPresenceRecord(customDb)])
  const now = Date.now()
  const readMode = getPresenceReadMode()

  if (!raw) {
    return {
      publicEnabled: settings.publicEnabled,
      readMode,
      hasSnapshot: false,
      isExpired: true,
      remainingMs: 0,
      effectivePublicStatus: 'offline',
      snapshot: null,
      checkedAt: new Date(now).toISOString(),
    }
  }

  const expiresAtMs = Date.parse(raw.expiresAt)
  const remainingMs = Number.isFinite(expiresAtMs) ? Math.max(0, expiresAtMs - now) : 0
  const isExpired = remainingMs <= 0
  const parsedState = parsePresenceState({
    ...raw.report,
    receivedAt: raw.receivedAt,
    expiresAt: raw.expiresAt,
  })
  const effectivePublicStatus = settings.publicEnabled ? toPublicPresence(parsedState, now).status : 'offline'

  return {
    publicEnabled: settings.publicEnabled,
    readMode,
    hasSnapshot: true,
    isExpired,
    remainingMs,
    effectivePublicStatus,
    snapshot: formatSnapshotDetail(raw),
    checkedAt: new Date(now).toISOString(),
  }
}

export function createAdminMonitorRoute(
  options: { database?: AppDatabase; session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const route = new Hono()

  route.use(
    '*',
    requireSiteAdmin({
      resolveSession: options.session ?? getSession,
      forbiddenMessage: '仅站长可访问系统监控',
    }),
  )

  route.onError((error, c) => {
    if (error instanceof PayloadTooLargeError) {
      return c.json(createFailureResponse(error.message), 413)
    }
    if (error instanceof SyntaxError) {
      return c.json(createFailureResponse('请求体不是合法 JSON'), 400)
    }
    console.error('[AdminMonitor] 操作失败:', error instanceof Error ? error.name : error)
    return c.json(createFailureResponse('监控接口处理失败，请稍后重试'), 500)
  })

  route.get('/presence', async (c) => {
    const data = await getAdminPresenceMonitorData(options.database)
    return c.json(createSuccessResponse(data))
  })

  route.patch('/presence/settings', async (c) => {
    const body = await readJsonBody(c)
    const parsed = presenceSettingsSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(createFailureResponse('请提供合法的 publicEnabled 布尔值'), 400)
    }
    await updatePresenceSettings({ publicEnabled: parsed.data.publicEnabled }, options.database)
    const data = await getAdminPresenceMonitorData(options.database)
    return c.json(createSuccessResponse(data))
  })

  route.delete('/presence/snapshot', async (c) => {
    const cleared = await clearPresenceSnapshot(options.database)
    const presence = await getAdminPresenceMonitorData(options.database)
    const payload: AdminPresenceClearResult = { cleared, presence }
    return c.json(createSuccessResponse(payload))
  })

  route.get('/visitors/trends', async (c) => {
    const days = parseWindowDays(c.req.query('days'))
    if (!days) {
      return c.json(createFailureResponse('days 参数仅支持 7 或 30'), 400)
    }
    const trends = await getVisitorDailyTrends(days, { customDb: options.database })
    return c.json(createSuccessResponse(trends))
  })

  route.get('/health/history', async (c) => {
    const days = parseWindowDays(c.req.query('days')) as HealthHistoryDays | null
    if (!days) {
      return c.json(createFailureResponse('days 参数仅支持 7 或 30'), 400)
    }
    const limit = parseLimit(c.req.query('limit'))
    if (!limit) {
      return c.json(createFailureResponse('limit 参数必须为 1 至 200 的整数'), 400)
    }
    const history = await getHealthCheckHistory({ days, limit, customDb: options.database })
    return c.json(createSuccessResponse(history))
  })

  route.post('/health/check', async (c) => {
    const days = parseWindowDays(c.req.query('days')) as HealthHistoryDays | null
    const record = await runAndRecordDatabaseHealthCheck(options.database)
    const history = await getHealthCheckHistory({
      days: days ?? 7,
      limit: 1,
      customDb: options.database,
    })
    const payload: AdminHealthCheckRunResult = {
      record,
      summary: history.summary,
    }
    return c.json(createSuccessResponse(payload), 201)
  })

  route.delete('/health/history', async (c) => {
    const queryDays = c.req.query('olderThanDays')
    let olderThanDays: number | null

    if (queryDays !== undefined) {
      olderThanDays = parsePurgeDaysQuery(queryDays)
    } else {
      const body = await readJsonBody(c)
      const parsed = purgeHistoryBodySchema.safeParse(body)
      olderThanDays = parsed.success ? parsed.data.olderThanDays : null
    }

    if (olderThanDays === null) {
      return c.json(createFailureResponse('olderThanDays 必须为 1 至 3650 之间的整数'), 400)
    }

    const result = await purgeHealthChecksOlderThan(olderThanDays, options.database)
    return c.json(createSuccessResponse(result))
  })

  return route
}

export const adminMonitorRoute = createAdminMonitorRoute()
