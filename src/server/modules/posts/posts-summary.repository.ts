import type { DbExecutor } from '@/server/infra/db/client'
import type { ArticleSummaryRecord, NewArticleSummaryRecord } from '@/server/infra/db/schema/posts'
import { desc, eq, inArray } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { articleSummaries } from '@/server/infra/db/schema/posts'

export type UpsertArticleSummaryInput = Omit<NewArticleSummaryRecord, 'createdAt' | 'updatedAt'> & {
  now?: Date
}

export async function findArticleSummaryBySlug(
  slug: string,
  db: DbExecutor = defaultDb,
): Promise<ArticleSummaryRecord | undefined> {
  const [record] = await db.select().from(articleSummaries).where(eq(articleSummaries.slug, slug)).limit(1)
  return record
}

export function listArticleSummaryRecords(db: DbExecutor = defaultDb): Promise<ArticleSummaryRecord[]> {
  return db.select().from(articleSummaries).orderBy(desc(articleSummaries.updatedAt))
}

export function listArticleSummaryContentHashes(
  db: DbExecutor = defaultDb,
): Promise<Array<{ slug: string; contentHash: string }>> {
  return db.select({ slug: articleSummaries.slug, contentHash: articleSummaries.contentHash }).from(articleSummaries)
}

export async function upsertArticleSummaryRecord(
  input: UpsertArticleSummaryInput,
  db: DbExecutor = defaultDb,
): Promise<ArticleSummaryRecord> {
  const { now = new Date(), ...data } = input
  const [updated] = await db
    .insert(articleSummaries)
    .values({ ...data, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: articleSummaries.slug, set: { ...data, updatedAt: now } })
    .returning()
  if (!updated) {
    throw new Error('Failed to upsert article summary record: no row returned')
  }
  return updated
}

export async function deleteArticleSummaryBySlug(
  slug: string,
  db: DbExecutor = defaultDb,
): Promise<{ slug: string } | undefined> {
  const [deleted] = await db
    .delete(articleSummaries)
    .where(eq(articleSummaries.slug, slug))
    .returning({ slug: articleSummaries.slug })
  return deleted
}

export async function deleteArticleSummariesBySlugs(slugs: string[], db: DbExecutor = defaultDb): Promise<number> {
  if (slugs.length === 0) return 0
  const deleted = await db
    .delete(articleSummaries)
    .where(inArray(articleSummaries.slug, slugs))
    .returning({ slug: articleSummaries.slug })
  return deleted.length
}
