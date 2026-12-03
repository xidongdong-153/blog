import type { AppDatabase } from '@/server/infra/db/client'
import type { HealthCheckRecord } from '@/server/infra/db/schema/system'
import { desc, gte, lt } from 'drizzle-orm'
import { db } from '@/server/infra/db/client'
import { healthChecks } from '@/server/infra/db/schema/system'
import { checkDatabase } from './system.service'

export type HealthHistoryDays = 7 | 30

export interface HealthCheckHistoryItem {
  id: number
  service: string
  status: string
  latencyMs: number
  message: string | null
  checkedAt: string
}

export interface HealthCheckHistorySummary {
  days: HealthHistoryDays
  totalChecks: number
  healthyChecks: number
  failedChecks: number
  uptimePercent: number | null
  avgLatencyMs: number | null
  p95LatencyMs: number | null
  maxLatencyMs: number | null
  latestCheckedAt: string | null
}

export interface HealthCheckHistoryData {
  summary: HealthCheckHistorySummary
  records: HealthCheckHistoryItem[]
}

export interface HealthCheckPurgeResult {
  deletedCount: number
  olderThanDays: number
  cutoffAt: string
}

export interface RecordHealthCheckInput {
  service?: string
  status: string
  latencyMs: number
  message?: string | null
  checkedAt?: Date
}

const DAY_MS = 86_400_000
const HEALTHY_STATUSES = new Set(['connected', 'ok', 'operational'])

function toHistoryItem(row: HealthCheckRecord): HealthCheckHistoryItem {
  return {
    id: row.id,
    service: row.service,
    status: row.status,
    latencyMs: row.latencyMs,
    message: row.message ?? null,
    checkedAt: row.checkedAt.toISOString(),
  }
}

/**
 * 写入一条系统健康检查记录到 system_health_checks。
 */
export async function recordHealthCheck(
  input: RecordHealthCheckInput,
  customDb: AppDatabase = db,
): Promise<HealthCheckHistoryItem> {
  const checkedAt = input.checkedAt ?? new Date()
  const [inserted] = await customDb
    .insert(healthChecks)
    .values({
      service: input.service?.trim() || 'turso',
      status: input.status,
      latencyMs: Math.max(-1, Math.round(input.latencyMs)),
      message: input.message ?? null,
      checkedAt,
    })
    .returning()

  return toHistoryItem(inserted)
}

/**
 * 立即探测数据库连通性并将结果落库。
 */
export async function runAndRecordDatabaseHealthCheck(customDb: AppDatabase = db): Promise<HealthCheckHistoryItem> {
  const result = await checkDatabase({ customDb })
  return recordHealthCheck(
    {
      service: result.provider,
      status: result.status,
      latencyMs: result.latencyMs,
      message: result.message,
    },
    customDb,
  )
}

/**
 * 查询近 7 / 30 天健康检查历史记录与汇总指标（可用率、平均/P95/最大延迟）。
 */
export async function getHealthCheckHistory(options?: {
  days?: HealthHistoryDays
  limit?: number
  customDb?: AppDatabase
  now?: Date
}): Promise<HealthCheckHistoryData> {
  const days: HealthHistoryDays = options?.days === 30 ? 30 : 7
  const limit = Math.min(200, Math.max(1, Math.floor(options?.limit ?? 50)))
  const targetDb = options?.customDb ?? db
  const now = options?.now ?? new Date()
  const windowStart = new Date(now.getTime() - days * DAY_MS)

  const rows = await targetDb
    .select()
    .from(healthChecks)
    .where(gte(healthChecks.checkedAt, windowStart))
    .orderBy(desc(healthChecks.checkedAt), desc(healthChecks.id))

  const totalChecks = rows.length
  let healthyChecks = 0
  const validLatencies: number[] = []

  for (const row of rows) {
    if (HEALTHY_STATUSES.has(row.status)) {
      healthyChecks += 1
    }
    if (row.latencyMs >= 0) {
      validLatencies.push(row.latencyMs)
    }
  }

  validLatencies.sort((a, b) => a - b)

  const failedChecks = totalChecks - healthyChecks
  const uptimePercent = totalChecks > 0 ? Math.round((healthyChecks / totalChecks) * 1000) / 10 : null
  const avgLatencyMs =
    validLatencies.length > 0
      ? Math.round(validLatencies.reduce((sum, ms) => sum + ms, 0) / validLatencies.length)
      : null
  const p95LatencyMs =
    validLatencies.length > 0
      ? validLatencies[Math.min(validLatencies.length - 1, Math.ceil(validLatencies.length * 0.95) - 1)]
      : null
  const maxLatencyMs = validLatencies.length > 0 ? validLatencies[validLatencies.length - 1] : null
  const latestCheckedAt = rows[0]?.checkedAt.toISOString() ?? null

  return {
    summary: {
      days,
      totalChecks,
      healthyChecks,
      failedChecks,
      uptimePercent,
      avgLatencyMs,
      p95LatencyMs,
      maxLatencyMs,
      latestCheckedAt,
    },
    records: rows.slice(0, limit).map(toHistoryItem),
  }
}

/**
 * 清理指定天数之前的历史健康检查记录。
 */
export async function purgeHealthChecksOlderThan(
  olderThanDays: number,
  customDb: AppDatabase = db,
  now: Date = new Date(),
): Promise<HealthCheckPurgeResult> {
  const safeDays = Math.floor(olderThanDays)
  if (!Number.isFinite(safeDays) || safeDays < 1 || safeDays > 3650) {
    throw new RangeError('olderThanDays 必须为 1 至 3650 之间的整数')
  }

  const cutoff = new Date(now.getTime() - safeDays * DAY_MS)
  const deleted = await customDb
    .delete(healthChecks)
    .where(lt(healthChecks.checkedAt, cutoff))
    .returning({ id: healthChecks.id })

  return {
    deletedCount: deleted.length,
    olderThanDays: safeDays,
    cutoffAt: cutoff.toISOString(),
  }
}
