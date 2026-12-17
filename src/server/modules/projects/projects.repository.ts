import type { DbExecutor } from '@/server/infra/db/client'
import type { NewProjectRecord, ProjectRecord } from '@/server/infra/db/schema/projects'
import { desc, eq } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { projects } from '@/server/infra/db/schema/projects'

export type ProjectUpdatePatch = Partial<Omit<NewProjectRecord, 'id' | 'createdAt'>> & {
  updatedAt: string
}

export function listAllProjectRecords(db: DbExecutor = defaultDb): Promise<ProjectRecord[]> {
  return db.select().from(projects).orderBy(desc(projects.sortOrder), desc(projects.updatedAt))
}

export async function findProjectById(id: string, db: DbExecutor = defaultDb): Promise<ProjectRecord | undefined> {
  const [row] = await db.select().from(projects).where(eq(projects.id, id)).limit(1)
  return row
}

export async function hasAnyProjectRecord(db: DbExecutor = defaultDb): Promise<boolean> {
  const [row] = await db.select({ id: projects.id }).from(projects).limit(1)
  return Boolean(row)
}

export async function insertProjectRecord(
  record: NewProjectRecord,
  db: DbExecutor = defaultDb,
): Promise<ProjectRecord> {
  const [created] = await db.insert(projects).values(record).returning()
  if (!created) {
    throw new Error('Failed to insert project record: no row returned')
  }
  return created
}

export async function insertProjectRecords(records: NewProjectRecord[], db: DbExecutor = defaultDb): Promise<void> {
  if (records.length === 0) return
  await db.insert(projects).values(records)
}

export async function updateProjectRecordById(
  id: string,
  patch: ProjectUpdatePatch,
  db: DbExecutor = defaultDb,
): Promise<ProjectRecord | undefined> {
  const [updated] = await db.update(projects).set(patch).where(eq(projects.id, id)).returning()
  return updated
}

export async function deleteProjectRecordById(
  id: string,
  db: DbExecutor = defaultDb,
): Promise<{ id: string } | undefined> {
  const [deleted] = await db.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id })
  return deleted
}
