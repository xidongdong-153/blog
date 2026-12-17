import type { DbExecutor } from '@/server/infra/db/client'
import type { AiSummaryConfigRecord, NewAiSummaryConfigRecord } from '@/server/infra/db/schema/ai'
import { and, asc, eq } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiSummaryConfig } from '@/server/infra/db/schema/ai'

export type TextModelUpdatePatch = Partial<Omit<NewAiSummaryConfigRecord, 'id' | 'createdAt'>> & {
  updatedAt: Date
}

export function listTextModelRecords(db: DbExecutor = defaultDb) {
  return db.select().from(aiSummaryConfig).orderBy(asc(aiSummaryConfig.createdAt), asc(aiSummaryConfig.id))
}

export async function findTextModelRecordByIdOrDefault(
  id: string | null,
  db: DbExecutor = defaultDb,
): Promise<AiSummaryConfigRecord | undefined> {
  const [record] = await db
    .select()
    .from(aiSummaryConfig)
    .where(id === null ? eq(aiSummaryConfig.isDefault, true) : eq(aiSummaryConfig.id, id))
    .limit(1)
  return record
}

export async function findTextModelIdById(id: string, db: DbExecutor = defaultDb): Promise<string | undefined> {
  const [record] = await db
    .select({ id: aiSummaryConfig.id })
    .from(aiSummaryConfig)
    .where(eq(aiSummaryConfig.id, id))
    .limit(1)
  return record?.id
}

export async function hasAnyTextModelRecord(db: DbExecutor = defaultDb): Promise<boolean> {
  const [first] = await db.select({ id: aiSummaryConfig.id }).from(aiSummaryConfig).limit(1)
  return Boolean(first)
}

export async function insertTextModelRecord(
  record: NewAiSummaryConfigRecord,
  db: DbExecutor = defaultDb,
): Promise<AiSummaryConfigRecord> {
  const [saved] = await db.insert(aiSummaryConfig).values(record).returning()
  if (!saved) {
    throw new Error('Failed to insert text model config record: no row returned')
  }
  return saved
}

export async function updateTextModelRecordByRevision(
  input: { id: string; revision: number; patch: TextModelUpdatePatch },
  db: DbExecutor = defaultDb,
): Promise<AiSummaryConfigRecord | undefined> {
  const [saved] = await db
    .update(aiSummaryConfig)
    .set(input.patch)
    .where(and(eq(aiSummaryConfig.id, input.id), eq(aiSummaryConfig.revision, input.revision)))
    .returning()
  return saved
}

export async function deleteTextModelRecordById(
  id: string,
  db: DbExecutor = defaultDb,
): Promise<{ id: string } | undefined> {
  const [deleted] = await db
    .delete(aiSummaryConfig)
    .where(eq(aiSummaryConfig.id, id))
    .returning({ id: aiSummaryConfig.id })
  return deleted
}
