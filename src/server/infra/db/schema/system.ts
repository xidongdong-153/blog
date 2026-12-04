import type { SystemLogCounts, SystemLogLevel, SystemLogReason, SystemLogSource } from '@/lib/system-logs'
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const healthChecks = sqliteTable(
  'system_health_checks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    service: text('service').notNull().default('turso'),
    status: text('status').notNull(),
    latencyMs: integer('latency_ms').notNull(),
    message: text('message'),
    checkedAt: integer('checked_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('health_checks_checked_at_idx').on(table.checkedAt)],
)

export type HealthCheckRecord = typeof healthChecks.$inferSelect
export type NewHealthCheckRecord = typeof healthChecks.$inferInsert

export const systemLogEvents = sqliteTable(
  'system_log_events',
  {
    id: text('id').primaryKey(),
    occurredAt: text('occurred_at').notNull(),
    level: text('level').$type<SystemLogLevel>().notNull(),
    source: text('source').$type<SystemLogSource>().notNull(),
    code: text('code').notNull(),
    summary: text('summary').notNull(),
    outcome: text('outcome').notNull(),
    reason: text('reason').$type<SystemLogReason>(),
    method: text('method'),
    applicationId: integer('application_id'),
    counts: text('counts', { mode: 'json' }).$type<SystemLogCounts>(),
  },
  (table) => [index('system_log_events_time_idx').on(table.occurredAt, table.id)],
)
