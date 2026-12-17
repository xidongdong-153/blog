import type { PresenceReport } from '@/lib/presence'
import type { DbExecutor } from '@/server/infra/db/client'
import { and, eq, lt, or } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { presenceLatest } from '@/server/infra/db/schema/presence'

export type PresenceLatestRecord = typeof presenceLatest.$inferSelect

export interface UpsertPresenceSnapshotInput {
  generation: number
  seq: number
  report: PresenceReport
  receivedAt: string
  expiresAt: string
}

export async function findLatestPresenceRecord(db: DbExecutor = defaultDb): Promise<PresenceLatestRecord | undefined> {
  const [row] = await db.select().from(presenceLatest).where(eq(presenceLatest.id, 1))
  return row
}

export async function deleteLatestPresenceRecord(db: DbExecutor = defaultDb): Promise<boolean> {
  const deleted = await db.delete(presenceLatest).where(eq(presenceLatest.id, 1)).returning({ id: presenceLatest.id })
  return deleted.length > 0
}

export async function upsertPresenceSnapshotIfNewer(
  snapshot: UpsertPresenceSnapshotInput,
  db: DbExecutor = defaultDb,
): Promise<boolean> {
  // 数据库在同一次写入中比较序号，重复或迟到的请求不会给旧状态续期。
  const saved = await db
    .insert(presenceLatest)
    .values({ id: 1, ...snapshot })
    .onConflictDoUpdate({
      target: presenceLatest.id,
      set: snapshot,
      setWhere: or(
        lt(presenceLatest.generation, snapshot.generation),
        and(eq(presenceLatest.generation, snapshot.generation), lt(presenceLatest.seq, snapshot.seq)),
      ),
    })
    .returning({ id: presenceLatest.id })
  return saved.length > 0
}
