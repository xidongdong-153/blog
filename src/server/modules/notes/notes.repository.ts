import type { ManagedNoteListCounts, NoteVisibilityFilter } from './notes.types'
import type { DbExecutor } from '@/server/infra/db/client'
import type { NewNoteRecord, NoteRecord, NoteStatusValue } from '@/server/infra/db/schema/notes'
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { notes } from '@/server/infra/db/schema/notes'

export type NoteListSummaryRow = Pick<
  NoteRecord,
  'id' | 'slug' | 'title' | 'description' | 'tags' | 'date' | 'status' | 'draft' | 'updatedAt'
>

export interface ManagedNoteSummaryFilter {
  status?: NoteStatusValue
  visibility?: NoteVisibilityFilter
}

export type NoteUpdatePatch = Partial<Omit<NewNoteRecord, 'id' | 'createdAt'>> & {
  updatedAt: string
}

export function listPublicNoteRecords(db: DbExecutor = defaultDb): Promise<NoteRecord[]> {
  return db.select().from(notes).where(eq(notes.draft, false)).orderBy(desc(notes.date), desc(notes.updatedAt))
}

export async function findPublicNoteBySlug(slug: string, db: DbExecutor = defaultDb): Promise<NoteRecord | undefined> {
  const [row] = await db
    .select()
    .from(notes)
    .where(and(eq(notes.slug, slug), eq(notes.draft, false)))
    .limit(1)
  return row
}

export function listAllNoteRecords(db: DbExecutor = defaultDb): Promise<NoteRecord[]> {
  return db.select().from(notes).orderBy(desc(notes.date), desc(notes.updatedAt), desc(notes.id))
}

export function listNoteTagRows(db: DbExecutor = defaultDb): Promise<Array<{ tags: string[] }>> {
  return db.select({ tags: notes.tags }).from(notes)
}

export async function findNoteById(id: string, db: DbExecutor = defaultDb): Promise<NoteRecord | undefined> {
  const [row] = await db.select().from(notes).where(eq(notes.id, id)).limit(1)
  return row
}

export async function countManagedNotes(db: DbExecutor = defaultDb): Promise<ManagedNoteListCounts> {
  const [row] = await db
    .select({
      all: count(),
      publicCount: sql<number>`coalesce(sum(case when ${notes.draft} = 0 then 1 else 0 end), 0)`,
      draftCount: sql<number>`coalesce(sum(case when ${notes.draft} = 1 then 1 else 0 end), 0)`,
    })
    .from(notes)

  return {
    all: Number(row?.all ?? 0),
    public: Number(row?.publicCount ?? 0),
    draft: Number(row?.draftCount ?? 0),
  }
}

export function listManagedNoteSummaries(
  filter: ManagedNoteSummaryFilter = {},
  db: DbExecutor = defaultDb,
): Promise<NoteListSummaryRow[]> {
  const conditions = []
  if (filter.status) conditions.push(eq(notes.status, filter.status))
  if (filter.visibility === 'public') conditions.push(eq(notes.draft, false))
  if (filter.visibility === 'draft') conditions.push(eq(notes.draft, true))

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined

  return db
    .select({
      id: notes.id,
      slug: notes.slug,
      title: notes.title,
      description: notes.description,
      tags: notes.tags,
      date: notes.date,
      status: notes.status,
      draft: notes.draft,
      updatedAt: notes.updatedAt,
    })
    .from(notes)
    .where(whereClause)
    .orderBy(desc(notes.date), desc(notes.updatedAt), desc(notes.id))
}

export function listNoteRecordsByIds(ids: string[], db: DbExecutor = defaultDb): Promise<NoteRecord[]> {
  if (ids.length === 0) return Promise.resolve([])
  return db
    .select()
    .from(notes)
    .where(inArray(notes.id, ids))
    .orderBy(desc(notes.date), desc(notes.updatedAt), desc(notes.id))
}

export async function insertNoteRecord(record: NewNoteRecord, db: DbExecutor = defaultDb): Promise<NoteRecord> {
  const [created] = await db.insert(notes).values(record).returning()
  if (!created) {
    throw new Error('Failed to insert note record: no row returned')
  }
  return created
}

export async function updateNoteRecordById(
  id: string,
  patch: NoteUpdatePatch,
  db: DbExecutor = defaultDb,
): Promise<NoteRecord | undefined> {
  const [updated] = await db.update(notes).set(patch).where(eq(notes.id, id)).returning()
  return updated
}

export async function deleteNoteRecordById(
  id: string,
  db: DbExecutor = defaultDb,
): Promise<{ id: string; slug: string } | undefined> {
  const [deleted] = await db.delete(notes).where(eq(notes.id, id)).returning({ id: notes.id, slug: notes.slug })
  return deleted
}
