import type { DbExecutor } from '@/server/infra/db/client'
import { and, asc, eq, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiAgentConfigs } from '@/server/infra/db/schema/ai'

export type AiAgentConfigRecord = typeof aiAgentConfigs.$inferSelect
export type NewAiAgentConfigRecord = typeof aiAgentConfigs.$inferInsert
export type AiAgentConfigUpdatePatch = Partial<Omit<NewAiAgentConfigRecord, 'id' | 'createdAt'>> & {
  updatedAt: string
}

export function listAgentConfigRecords(db: DbExecutor = defaultDb): Promise<AiAgentConfigRecord[]> {
  return db.select().from(aiAgentConfigs).orderBy(asc(aiAgentConfigs.createdAt), asc(aiAgentConfigs.id))
}

export function listAgentModelBindings(db: DbExecutor = defaultDb) {
  return db
    .select({ id: aiAgentConfigs.id, name: aiAgentConfigs.name, modelConfigId: aiAgentConfigs.modelConfigId })
    .from(aiAgentConfigs)
    .orderBy(asc(aiAgentConfigs.name), asc(aiAgentConfigs.id))
}

export async function findAgentConfigById(
  id: string,
  db: DbExecutor = defaultDb,
): Promise<AiAgentConfigRecord | undefined> {
  const [row] = await db.select().from(aiAgentConfigs).where(eq(aiAgentConfigs.id, id)).limit(1)
  return row
}

export async function insertAgentConfigIfAvailable(
  record: NewAiAgentConfigRecord,
  db: DbExecutor = defaultDb,
): Promise<{ id: string } | undefined> {
  const [row] = await db
    .insert(aiAgentConfigs)
    .values(record)
    .onConflictDoNothing()
    .returning({ id: aiAgentConfigs.id })
  return row
}

export async function updateAgentConfigByRevision(
  input: { id: string; revision: number; patch: AiAgentConfigUpdatePatch },
  db: DbExecutor = defaultDb,
): Promise<{ id: string } | undefined> {
  const [row] = await db
    .update(aiAgentConfigs)
    .set(input.patch)
    .where(and(eq(aiAgentConfigs.id, input.id), eq(aiAgentConfigs.revision, input.revision)))
    .returning({ id: aiAgentConfigs.id })
  return row
}

export async function deleteAgentConfigByRevision(
  id: string,
  revision: number,
  db: DbExecutor = defaultDb,
): Promise<{ id: string } | undefined> {
  const [row] = await db
    .delete(aiAgentConfigs)
    .where(and(eq(aiAgentConfigs.id, id), eq(aiAgentConfigs.revision, revision)))
    .returning({ id: aiAgentConfigs.id })
  return row
}

export async function clearAgentModelConfigReferences(
  modelConfigId: string,
  updatedAt: string,
  db: DbExecutor = defaultDb,
): Promise<void> {
  await db
    .update(aiAgentConfigs)
    .set({
      modelConfigId: null,
      revision: sql`${aiAgentConfigs.revision} + 1`,
      updatedAt,
    })
    .where(eq(aiAgentConfigs.modelConfigId, modelConfigId))
}

export async function removeAgentCapabilityBinding(
  input: { field: 'mcpConnectionIds' | 'skillIds'; id: string; updatedAt: string },
  db: DbExecutor = defaultDb,
): Promise<void> {
  const column = aiAgentConfigs[input.field]
  await db
    .update(aiAgentConfigs)
    .set({
      [input.field]: sql`(SELECT json_group_array(binding.value) FROM json_each(${column}) AS binding WHERE binding.value != ${input.id})`,
      revision: sql`${aiAgentConfigs.revision} + 1`,
      updatedAt: input.updatedAt,
    })
    .where(sql`EXISTS (SELECT 1 FROM json_each(${column}) AS binding WHERE binding.value = ${input.id})`)
}
