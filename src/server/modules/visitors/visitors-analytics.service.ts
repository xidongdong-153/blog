import type { AppDatabase } from '@/server/infra/db/client'
import { and, count, gte, lt } from 'drizzle-orm'
import { db } from '@/server/infra/db/client'
import { visitorRecords } from '@/server/infra/db/schema/visitors'

export type VisitorTrendDays = 7 | 30

export interface VisitorTrendPoint {
  date: string
  newVisitors: number
  cumulativeVisitors: number
}

export interface VisitorDailyTrends {
  days: VisitorTrendDays
  baselineVisitors: number
  totalNewInWindow: number
  totalVisitors: number
  averageDailyNew: number
  peakDailyNew: number
  peakDate: string | null
  todayNew: number
  generatedAt: string
  points: VisitorTrendPoint[]
}

const DAY_MS = 86_400_000

function toUtcDateKey(date: Date): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * 查询 site_visitor_records，按 UTC 日期桶统计近 7 / 30 天新增与累计独立访客趋势。
 */
export async function getVisitorDailyTrends(
  days: VisitorTrendDays = 7,
  options?: { customDb?: AppDatabase; now?: Date },
): Promise<VisitorDailyTrends> {
  const targetDb = options?.customDb ?? db
  const now = options?.now ?? new Date()

  const endDayStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const windowStartMs = endDayStartMs - (days - 1) * DAY_MS
  const windowEndExclusiveMs = endDayStartMs + DAY_MS

  const windowStartDate = new Date(windowStartMs)
  const windowEndExclusiveDate = new Date(windowEndExclusiveMs)

  const [baselineRows, windowRows] = await Promise.all([
    targetDb.select({ total: count() }).from(visitorRecords).where(lt(visitorRecords.firstSeenAt, windowStartDate)),
    targetDb
      .select({ firstSeenAt: visitorRecords.firstSeenAt })
      .from(visitorRecords)
      .where(
        and(gte(visitorRecords.firstSeenAt, windowStartDate), lt(visitorRecords.firstSeenAt, windowEndExclusiveDate)),
      ),
  ])

  const baselineVisitors = baselineRows[0]?.total ?? 0
  const bucketCounts = new Map<string, number>()

  for (const row of windowRows) {
    const key = toUtcDateKey(row.firstSeenAt)
    bucketCounts.set(key, (bucketCounts.get(key) ?? 0) + 1)
  }

  const points: VisitorTrendPoint[] = []
  let runningCumulative = baselineVisitors
  let totalNewInWindow = 0
  let peakDailyNew = 0
  let peakDate: string | null = null

  for (let i = 0; i < days; i += 1) {
    const dateKey = toUtcDateKey(new Date(windowStartMs + i * DAY_MS))
    const newVisitors = bucketCounts.get(dateKey) ?? 0
    runningCumulative += newVisitors
    totalNewInWindow += newVisitors

    if (newVisitors > peakDailyNew) {
      peakDailyNew = newVisitors
      peakDate = dateKey
    }

    points.push({
      date: dateKey,
      newVisitors,
      cumulativeVisitors: runningCumulative,
    })
  }

  const averageDailyNew = Math.round((totalNewInWindow / days) * 10) / 10
  const todayNew = points[points.length - 1]?.newVisitors ?? 0

  return {
    days,
    baselineVisitors,
    totalNewInWindow,
    totalVisitors: runningCumulative,
    averageDailyNew,
    peakDailyNew,
    peakDate,
    todayNew,
    generatedAt: now.toISOString(),
    points,
  }
}
