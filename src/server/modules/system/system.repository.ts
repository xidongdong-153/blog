import type { SystemLogCursor } from './system-log.service'
import type { SystemLogFilters, SystemLogReason } from '@/lib/system-logs'
import type { AppDatabase, DbExecutor } from '@/server/infra/db/client'
import type { HealthCheckRecord, NewHealthCheckRecord } from '@/server/infra/db/schema/system'
import { createClient } from '@libsql/client'
import { and, desc, eq, gte, inArray, lt, lte, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/libsql'
import { SYSTEM_LOG_REASON_LABELS } from '@/lib/system-logs'
import { databaseConfig, db as defaultDb } from '@/server/infra/db/client'
import { schema } from '@/server/infra/db/schema'
import { healthChecks, systemLogEvents } from '@/server/infra/db/schema/system'

const REMOTE_WRITE_TIMEOUT_MS = 2_000
const SQLITE_LOCK_TIMEOUT_MS = 25

export const systemLogWriteTimeoutError = new Error('System log write timed out')

export type SystemLogEventRecord = typeof systemLogEvents.$inferSelect
export type NewSystemLogEventRecord = typeof systemLogEvents.$inferInsert

export interface ListSystemLogEventsInput {
  windowStart: string
  windowEnd: string
  level: SystemLogFilters['level']
  source: SystemLogFilters['source']
  terms: string[]
  cursor?: SystemLogCursor
  limit: number
}

export interface SystemLogTimeWindow {
  start: string
  end: string
}

export interface DeleteExpiredSystemLogsInput {
  cutoff: string
  limit: number
}

export function pingDatabase(db: Pick<AppDatabase, 'run'> = defaultDb) {
  return db.run(sql`SELECT 1 as ping`)
}

export async function insertHealthCheckRecord(
  record: NewHealthCheckRecord,
  db: DbExecutor = defaultDb,
): Promise<HealthCheckRecord> {
  const [inserted] = await db.insert(healthChecks).values(record).returning()
  if (!inserted) {
    throw new Error('Failed to insert health check record: no row returned')
  }
  return inserted
}

export function listHealthChecksSince(windowStart: Date, db: DbExecutor = defaultDb): Promise<HealthCheckRecord[]> {
  return db
    .select()
    .from(healthChecks)
    .where(gte(healthChecks.checkedAt, windowStart))
    .orderBy(desc(healthChecks.checkedAt), desc(healthChecks.id))
}

export async function deleteHealthChecksBefore(cutoff: Date, db: DbExecutor = defaultDb): Promise<number> {
  const deleted = await db
    .delete(healthChecks)
    .where(lt(healthChecks.checkedAt, cutoff))
    .returning({ id: healthChecks.id })
  return deleted.length
}

export async function withSystemLogWriteConnection<T>(
  operation: (writer: DbExecutor) => PromiseLike<T>,
  database: AppDatabase = defaultDb,
): Promise<T> {
  const { url, authToken, provider, isLocalFile } = databaseConfig
  // 保留调用方指定的数据库及仅存在于当前连接中的内存数据库。
  if (database !== defaultDb || (provider === 'sqlite' && !isLocalFile)) return operation(database)

  const deadline = isLocalFile ? null : new AbortController()
  const client = createClient({
    url,
    authToken,
    concurrency: 1,
    timeout: SQLITE_LOCK_TIMEOUT_MS,
    fetch: deadline ? (request: Request) => fetch(request, { signal: deadline.signal }) : undefined,
  })
  function expire() {
    deadline?.abort(systemLogWriteTimeoutError)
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

export async function insertSystemLogEvent(event: NewSystemLogEventRecord, db: DbExecutor = defaultDb): Promise<void> {
  await db.insert(systemLogEvents).values(event)
}

function matchesSystemLogKeyword(word: string) {
  const { summary, code, id, applicationId, reason } = systemLogEvents
  if (/^#\d+$/.test(word)) return sql`cast(${applicationId} as text) = ${word.slice(1)}`

  const matchingReasons = (Object.keys(SYSTEM_LOG_REASON_LABELS) as SystemLogReason[]).filter((key) =>
    SYSTEM_LOG_REASON_LABELS[key].includes(word),
  )
  const matchesText = sql`instr(lower(${summary} || ' ' || ${code} || ' ' || ${id} || ' ' || coalesce(cast(${applicationId} as text), '')), ${word}) > 0`
  return matchingReasons.length ? or(matchesText, inArray(reason, matchingReasons)) : matchesText
}

export function listSystemLogEvents(
  query: ListSystemLogEventsInput,
  db: DbExecutor = defaultDb,
): Promise<SystemLogEventRecord[]> {
  const events = systemLogEvents
  const levelFilter =
    query.level === 'attention'
      ? inArray(events.level, ['error', 'warn'])
      : query.level !== 'all'
        ? eq(events.level, query.level)
        : undefined
  const before = query.cursor
    ? or(
        lt(events.occurredAt, query.cursor[0]),
        and(eq(events.occurredAt, query.cursor[0]), lt(events.id, query.cursor[1])),
      )
    : undefined

  return db
    .select()
    .from(events)
    .where(
      and(
        gte(events.occurredAt, query.windowStart),
        lte(events.occurredAt, query.windowEnd),
        levelFilter,
        query.source !== 'all' ? eq(events.source, query.source) : undefined,
        before,
        ...query.terms.map(matchesSystemLogKeyword),
      ),
    )
    .orderBy(desc(events.occurredAt), desc(events.id))
    .limit(query.limit)
}

export async function hasSystemLogEventInWindow(
  window: SystemLogTimeWindow,
  db: DbExecutor = defaultDb,
): Promise<boolean> {
  const [row] = await db
    .select({ id: systemLogEvents.id })
    .from(systemLogEvents)
    .where(and(gte(systemLogEvents.occurredAt, window.start), lte(systemLogEvents.occurredAt, window.end)))
    .limit(1)
  return Boolean(row)
}

export async function hasSystemLogEventsTable(db: Pick<AppDatabase, 'all'> = defaultDb): Promise<boolean> {
  const tables = await db.all(sql`select 1 from sqlite_schema where type = 'table' and name = 'system_log_events'`)
  return tables.length > 0
}

export async function deleteExpiredSystemLogBatch(
  input: DeleteExpiredSystemLogsInput,
  db: DbExecutor = defaultDb,
): Promise<number> {
  const events = systemLogEvents
  const expired = db
    .select({ id: events.id })
    .from(events)
    .where(lt(events.occurredAt, input.cutoff))
    .orderBy(events.occurredAt, events.id)
    .limit(input.limit)
  const deleted = await db.delete(events).where(inArray(events.id, expired)).returning({ id: events.id })
  return deleted.length
}
