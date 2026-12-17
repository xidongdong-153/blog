import type { DbExecutor } from '@/server/infra/db/client'
import type { NewVisitorRecord } from '@/server/infra/db/schema/visitors'
import { and, count, gte, lt } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { visitorRecords } from '@/server/infra/db/schema/visitors'

export interface VisitorTimeWindow {
  start: Date
  endExclusive: Date
}

export async function countVisitorRecords(db: DbExecutor = defaultDb): Promise<number> {
  const [row] = await db.select({ total: count() }).from(visitorRecords)
  return Number(row?.total ?? 0)
}

export async function insertVisitorRecordIfAbsent(
  record: NewVisitorRecord,
  db: DbExecutor = defaultDb,
): Promise<boolean> {
  const [inserted] = await db
    .insert(visitorRecords)
    .values(record)
    .onConflictDoNothing()
    .returning({ visitorId: visitorRecords.visitorId })
  return Boolean(inserted)
}

export async function countVisitorRecordsBefore(before: Date, db: DbExecutor = defaultDb): Promise<number> {
  const [row] = await db.select({ total: count() }).from(visitorRecords).where(lt(visitorRecords.firstSeenAt, before))
  return Number(row?.total ?? 0)
}

export function listVisitorFirstSeenInWindow(
  window: VisitorTimeWindow,
  db: DbExecutor = defaultDb,
): Promise<Array<{ firstSeenAt: Date }>> {
  return db
    .select({ firstSeenAt: visitorRecords.firstSeenAt })
    .from(visitorRecords)
    .where(and(gte(visitorRecords.firstSeenAt, window.start), lt(visitorRecords.firstSeenAt, window.endExclusive)))
}
