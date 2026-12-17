import type { DbExecutor } from '@/server/infra/db/client'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiMcpConnections, aiSkills } from '@/server/infra/db/schema/ai'

export type AiMcpConnectionRecord = typeof aiMcpConnections.$inferSelect
export type NewAiMcpConnectionRecord = typeof aiMcpConnections.$inferInsert
export type AiMcpConnectionUpdatePatch = Partial<Omit<NewAiMcpConnectionRecord, 'id' | 'createdAt'>> & {
  updatedAt: string
}

export type AiSkillRecord = typeof aiSkills.$inferSelect
export type NewAiSkillRecord = typeof aiSkills.$inferInsert
export type AiSkillUpdatePatch = Partial<Omit<NewAiSkillRecord, 'id' | 'createdAt'>> & {
  updatedAt: string
}

export function listMcpConnectionRecords(db: DbExecutor = defaultDb): Promise<AiMcpConnectionRecord[]> {
  return db.select().from(aiMcpConnections).orderBy(asc(aiMcpConnections.createdAt), asc(aiMcpConnections.id))
}

export async function findMcpConnectionById(
  id: string,
  db: DbExecutor = defaultDb,
): Promise<AiMcpConnectionRecord | undefined> {
  const [row] = await db.select().from(aiMcpConnections).where(eq(aiMcpConnections.id, id)).limit(1)
  return row
}

export function listReadyMcpConnectionRecordsByIds(
  ids: readonly string[],
  db: DbExecutor = defaultDb,
): Promise<AiMcpConnectionRecord[]> {
  if (ids.length === 0) return Promise.resolve([])
  return db
    .select()
    .from(aiMcpConnections)
    .where(
      and(
        sql`${aiMcpConnections.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`,
        eq(aiMcpConnections.enabled, true),
        eq(aiMcpConnections.status, 'ready'),
      ),
    )
}

export async function listExistingMcpConnectionIds(
  ids: readonly string[],
  db: DbExecutor = defaultDb,
): Promise<string[]> {
  if (ids.length === 0) return []
  const rows = await db
    .select({ id: aiMcpConnections.id })
    .from(aiMcpConnections)
    .where(sql`${aiMcpConnections.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`)
  return rows.map((row) => row.id)
}

export async function insertMcpConnectionRecord(
  record: NewAiMcpConnectionRecord,
  db: DbExecutor = defaultDb,
): Promise<AiMcpConnectionRecord> {
  const [created] = await db.insert(aiMcpConnections).values(record).returning()
  if (!created) {
    throw new Error('Failed to insert MCP connection record: no row returned')
  }
  return created
}

export async function updateMcpConnectionByRevision(
  input: { id: string; revision: number; patch: AiMcpConnectionUpdatePatch },
  db: DbExecutor = defaultDb,
): Promise<AiMcpConnectionRecord | undefined> {
  const [updated] = await db
    .update(aiMcpConnections)
    .set(input.patch)
    .where(and(eq(aiMcpConnections.id, input.id), eq(aiMcpConnections.revision, input.revision)))
    .returning()
  return updated
}

export async function deleteMcpConnectionByRevision(
  id: string,
  revision: number,
  db: DbExecutor = defaultDb,
): Promise<{ id: string } | undefined> {
  const [deleted] = await db
    .delete(aiMcpConnections)
    .where(and(eq(aiMcpConnections.id, id), eq(aiMcpConnections.revision, revision)))
    .returning({ id: aiMcpConnections.id })
  return deleted
}

export function listSkillRecords(db: DbExecutor = defaultDb): Promise<AiSkillRecord[]> {
  return db.select().from(aiSkills).orderBy(asc(aiSkills.createdAt), asc(aiSkills.id))
}

export async function findSkillRevisionById(id: string, db: DbExecutor = defaultDb): Promise<number | undefined> {
  const [row] = await db.select({ revision: aiSkills.revision }).from(aiSkills).where(eq(aiSkills.id, id)).limit(1)
  return row?.revision
}

export function listEnabledSkillRecordsByIds(
  ids: readonly string[],
  db: DbExecutor = defaultDb,
): Promise<AiSkillRecord[]> {
  if (ids.length === 0) return Promise.resolve([])
  return db
    .select()
    .from(aiSkills)
    .where(and(inArray(aiSkills.id, ids), eq(aiSkills.enabled, true)))
}

export async function listExistingSkillIds(ids: readonly string[], db: DbExecutor = defaultDb): Promise<string[]> {
  if (ids.length === 0) return []
  const rows = await db.select({ id: aiSkills.id }).from(aiSkills).where(inArray(aiSkills.id, ids))
  return rows.map((row) => row.id)
}

export async function insertSkillRecord(record: NewAiSkillRecord, db: DbExecutor = defaultDb): Promise<AiSkillRecord> {
  const [created] = await db.insert(aiSkills).values(record).returning()
  if (!created) {
    throw new Error('Failed to insert skill record: no row returned')
  }
  return created
}

export async function updateSkillByRevision(
  input: { id: string; revision: number; patch: AiSkillUpdatePatch },
  db: DbExecutor = defaultDb,
): Promise<AiSkillRecord | undefined> {
  const [updated] = await db
    .update(aiSkills)
    .set(input.patch)
    .where(and(eq(aiSkills.id, input.id), eq(aiSkills.revision, input.revision)))
    .returning()
  return updated
}

export async function deleteSkillByRevision(
  id: string,
  revision: number,
  db: DbExecutor = defaultDb,
): Promise<{ id: string } | undefined> {
  const [deleted] = await db
    .delete(aiSkills)
    .where(and(eq(aiSkills.id, id), eq(aiSkills.revision, revision)))
    .returning({ id: aiSkills.id })
  return deleted
}
