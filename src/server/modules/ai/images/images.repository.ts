import type { DbExecutor } from '@/server/infra/db/client'
import { and, eq } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiImageConfig } from '@/server/infra/db/schema/ai'

export type AiImageConfigRecord = typeof aiImageConfig.$inferSelect
export type NewAiImageConfigRecord = typeof aiImageConfig.$inferInsert
export type AiImageConfigUpdatePatch = Partial<Omit<NewAiImageConfigRecord, 'id' | 'createdAt'>> & {
  updatedAt: string
}

export async function findImageConfigById(
  id: string,
  db: DbExecutor = defaultDb,
): Promise<AiImageConfigRecord | undefined> {
  const [record] = await db.select().from(aiImageConfig).where(eq(aiImageConfig.id, id)).limit(1)
  return record
}

export async function insertImageConfigIfAvailable(
  record: NewAiImageConfigRecord,
  db: DbExecutor = defaultDb,
): Promise<AiImageConfigRecord | undefined> {
  const [saved] = await db.insert(aiImageConfig).values(record).onConflictDoNothing().returning()
  return saved
}

export async function updateImageConfigByRevision(
  input: { id: string; revision: number; patch: AiImageConfigUpdatePatch },
  db: DbExecutor = defaultDb,
): Promise<AiImageConfigRecord | undefined> {
  const [saved] = await db
    .update(aiImageConfig)
    .set(input.patch)
    .where(and(eq(aiImageConfig.id, input.id), eq(aiImageConfig.revision, input.revision)))
    .returning()
  return saved
}
