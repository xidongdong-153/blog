import type { SystemLogInput } from './system-log-event'
import type { SystemLogFilters, SystemLogPage } from '@/lib/system-logs'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { setImmediate } from 'node:timers/promises'
import { normalizeSystemLogQuery } from '@/lib/system-logs'
import { db } from '@/server/infra/db/client'
import { describeSystemLog } from './system-log-event'
import {
  deleteExpiredSystemLogBatch,
  hasSystemLogEventInWindow,
  hasSystemLogEventsTable,
  insertSystemLogEvent,
  listSystemLogEvents,
  systemLogWriteTimeoutError,
  withSystemLogWriteConnection,
} from './system.repository'

const DAY_MS = 86_400_000
const RETENTION_MS = 7 * DAY_MS
const PAGE_SIZE = 50
const CLEANUP_BATCH_SIZE = 500
const MAX_PENDING_WRITES = 8
const WRITE_WARNING_INTERVAL_MS = 60_000

export type SystemLogCursor = [occurredAt: string, id: string, windowEnd: string]

let pendingWrites = 0
let lastWriteWarningAt = 0

function warnLogWrite(event: { id: string; code: string }, reason: string) {
  const now = Date.now()
  if (now - lastWriteWarningAt < WRITE_WARNING_INTERVAL_MS) return
  lastWriteWarningAt = now
  console.warn('[SystemLog] 事件持久化异常', { id: event.id, code: event.code, reason })
}

/** 从业务事务外发起写入，限制写入数量以避免故障时堆积。 */
export function recordSystemLog(input: SystemLogInput, database: AppDatabase = db): string {
  const event = { ...describeSystemLog(input), id: randomUUID(), occurredAt: new Date().toISOString() }
  if (pendingWrites >= MAX_PENDING_WRITES) {
    warnLogWrite(event, 'write_capacity_reached')
    return event.id
  }

  pendingWrites++
  void setImmediate()
    .then(() => withSystemLogWriteConnection((writer) => insertSystemLogEvent(event, writer), database))
    .catch((error) => warnLogWrite(event, error === systemLogWriteTimeoutError ? 'write_timed_out' : 'write_failed'))
    .finally(() => {
      pendingWrites--
    })
  return event.id
}

export async function listSystemLogs(filters: SystemLogFilters, cursor?: SystemLogCursor): Promise<SystemLogPage> {
  const now = Date.now()
  const retentionStart = now - RETENTION_MS
  const to = cursor ? Math.min(now, Date.parse(cursor[2])) : now
  const duration = filters.period === '7d' ? RETENTION_MS : DAY_MS
  const windowEnd = new Date(to).toISOString()
  const windowStart = new Date(Math.max(retentionStart, to - duration)).toISOString()
  const terms = normalizeSystemLogQuery(filters.q).toLowerCase().split(/\s+/u).filter(Boolean)

  try {
    const rows = await listSystemLogEvents({
      windowStart,
      windowEnd,
      level: filters.level,
      source: filters.source,
      terms,
      cursor,
      limit: PAGE_SIZE + 1,
    })
    const items = rows.slice(0, PAGE_SIZE)
    const last = items.at(-1)
    const hasEvents =
      Boolean(last || cursor) ||
      (await hasSystemLogEventInWindow({
        start: new Date(retentionStart).toISOString(),
        end: windowEnd,
      }))

    return {
      status: 'ready',
      items,
      windowStart,
      windowEnd,
      hasEvents,
      nextCursor: rows.length > PAGE_SIZE && last ? [last.occurredAt, last.id, windowEnd].join('|') : null,
    }
  } catch (error) {
    const tableExists = await hasSystemLogEventsTable().catch(() => {
      throw error
    })
    if (!tableExists) return { status: 'not-ready' }
    throw error
  }
}

async function deleteExpiredSystemLogs() {
  const cutoff = new Date(Date.now() - RETENTION_MS).toISOString()

  for (;;) {
    const deletedCount = await withSystemLogWriteConnection((writer) =>
      deleteExpiredSystemLogBatch({ cutoff, limit: CLEANUP_BATCH_SIZE }, writer),
    )
    if (deletedCount < CLEANUP_BATCH_SIZE) return
    await setImmediate()
  }
}

export function startSystemLogRetention(): () => void {
  let cleaning = false
  function clean() {
    if (cleaning) return
    cleaning = true
    void deleteExpiredSystemLogs()
      .catch(() => console.warn('[SystemLog] 过期日志清理失败'))
      .finally(() => {
        cleaning = false
      })
  }
  const firstRun = globalThis.setImmediate(clean).unref()
  const dailyRun = setInterval(clean, DAY_MS).unref()
  return () => {
    clearImmediate(firstRun)
    clearInterval(dailyRun)
  }
}
