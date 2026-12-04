import type { SystemLogInput } from './system-log-event'
import type { SystemLogFilters, SystemLogPage, SystemLogReason } from '@/lib/system-logs'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { setImmediate } from 'node:timers/promises'
import { createClient } from '@libsql/client'
import { and, desc, eq, gte, inArray, lt, lte, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import { normalizeSystemLogQuery, SYSTEM_LOG_REASON_LABELS } from '@/lib/system-logs'
import { databaseConfig, db } from '@/server/infra/db/client'
import { schema } from '@/server/infra/db/schema'
import { systemLogEvents } from '@/server/infra/db/schema/system'
import { describeSystemLog } from './system-log-event'

const DAY_MS = 86_400_000
const RETENTION_MS = 7 * DAY_MS
const PAGE_SIZE = 50
const CLEANUP_BATCH_SIZE = 500
const REMOTE_WRITE_TIMEOUT_MS = 2_000
const SQLITE_LOCK_TIMEOUT_MS = 25
const MAX_PENDING_WRITES = 8
const WRITE_WARNING_INTERVAL_MS = 60_000
const writeTimeout = new Error('System log write timed out')

export type SystemLogCursor = [occurredAt: string, id: string, windowEnd: string]

let pendingWrites = 0
let lastWriteWarningAt = 0

function warnLogWrite(event: { id: string; code: string }, reason: string) {
  const now = Date.now()
  if (now - lastWriteWarningAt < WRITE_WARNING_INTERVAL_MS) return
  lastWriteWarningAt = now
  console.warn('[SystemLog] 事件持久化异常', { id: event.id, code: event.code, reason })
}

async function withLogWriteConnection<T>(
  operation: (writer: AppDatabase) => PromiseLike<T>,
  database: AppDatabase = db,
): Promise<T> {
  const { url, authToken, provider, isLocalFile } = databaseConfig
  // 保留调用方指定的数据库及仅存在于当前连接中的内存数据库。
  if (database !== db || (provider === 'sqlite' && !isLocalFile)) return operation(database)

  const deadline = isLocalFile ? null : new AbortController()
  const client = createClient({
    url,
    authToken,
    concurrency: 1,
    timeout: SQLITE_LOCK_TIMEOUT_MS,
    fetch: deadline ? (request: Request) => fetch(request, { signal: deadline.signal }) : undefined,
  })
  function expire() {
    deadline?.abort(writeTimeout)
    client.close()
  }
  const timer = deadline ? setTimeout(expire, REMOTE_WRITE_TIMEOUT_MS).unref() : undefined

  try {
    return await operation(drizzle(client, { schema }))
  } catch (error) {
    deadline?.signal.throwIfAborted()
    throw error
  } finally {
    clearTimeout(timer)
    if (!client.closed) client.close()
  }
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
    .then(() => withLogWriteConnection((writer) => writer.insert(systemLogEvents).values(event).run(), database))
    .catch((error) => warnLogWrite(event, error === writeTimeout ? 'write_timed_out' : 'write_failed'))
    .finally(() => {
      pendingWrites--
    })
  return event.id
}

function matchesKeyword(word: string) {
  const { summary, code, id, applicationId, reason } = systemLogEvents
  if (/^#\d+$/.test(word)) return sql`cast(${applicationId} as text) = ${word.slice(1)}`

  const matchingReasons = (Object.keys(SYSTEM_LOG_REASON_LABELS) as SystemLogReason[]).filter((key) =>
    SYSTEM_LOG_REASON_LABELS[key].includes(word),
  )
  const matchesText = sql`instr(lower(${summary} || ' ' || ${code} || ' ' || ${id} || ' ' || coalesce(cast(${applicationId} as text), '')), ${word}) > 0`
  return matchingReasons.length ? or(matchesText, inArray(reason, matchingReasons)) : matchesText
}

export async function listSystemLogs(filters: SystemLogFilters, cursor?: SystemLogCursor): Promise<SystemLogPage> {
  const now = Date.now()
  const retentionStart = now - RETENTION_MS
  const to = cursor ? Math.min(now, Date.parse(cursor[2])) : now
  const duration = filters.period === '7d' ? RETENTION_MS : DAY_MS
  const windowEnd = new Date(to).toISOString()
  const windowStart = new Date(Math.max(retentionStart, to - duration)).toISOString()
  const terms = normalizeSystemLogQuery(filters.q).toLowerCase().split(/\s+/u).filter(Boolean)
  const events = systemLogEvents
  const levelFilter =
    filters.level === 'attention'
      ? inArray(events.level, ['error', 'warn'])
      : filters.level !== 'all'
        ? eq(events.level, filters.level)
        : undefined
  const before = cursor
    ? or(lt(events.occurredAt, cursor[0]), and(eq(events.occurredAt, cursor[0]), lt(events.id, cursor[1])))
    : undefined

  try {
    const rows = await db
      .select()
      .from(events)
      .where(
        and(
          gte(events.occurredAt, windowStart),
          lte(events.occurredAt, windowEnd),
          levelFilter,
          filters.source !== 'all' ? eq(events.source, filters.source) : undefined,
          before,
          ...terms.map(matchesKeyword),
        ),
      )
      .orderBy(desc(events.occurredAt), desc(events.id))
      .limit(PAGE_SIZE + 1)
    const items = rows.slice(0, PAGE_SIZE)
    const last = items.at(-1)
    const hasEvents =
      Boolean(last || cursor) ||
      Boolean(
        await db
          .select({ id: events.id })
          .from(events)
          .where(and(gte(events.occurredAt, new Date(retentionStart).toISOString()), lte(events.occurredAt, windowEnd)))
          .get(),
      )

    return {
      status: 'ready',
      items,
      windowStart,
      windowEnd,
      hasEvents,
      nextCursor: rows.length > PAGE_SIZE && last ? [last.occurredAt, last.id, windowEnd].join('|') : null,
    }
  } catch (error) {
    const tables = await db
      .all(sql`select 1 from sqlite_schema where type = 'table' and name = 'system_log_events'`)
      .catch(() => {
        throw error
      })
    if (!tables.length) return { status: 'not-ready' }
    throw error
  }
}

async function deleteExpiredSystemLogs() {
  const cutoff = new Date(Date.now() - RETENTION_MS).toISOString()
  const events = systemLogEvents

  for (;;) {
    const deleted = await withLogWriteConnection((writer) => {
      const expired = writer
        .select({ id: events.id })
        .from(events)
        .where(lt(events.occurredAt, cutoff))
        .orderBy(events.occurredAt, events.id)
        .limit(CLEANUP_BATCH_SIZE)
      return writer.delete(events).where(inArray(events.id, expired)).returning({ id: events.id })
    })
    if (deleted.length < CLEANUP_BATCH_SIZE) return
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
