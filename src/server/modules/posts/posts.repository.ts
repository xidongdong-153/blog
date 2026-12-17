import type { SQL } from 'drizzle-orm'
import type { ManagedPostListCounts, PostDocument } from '@/lib/posts'
import type { DbExecutor } from '@/server/infra/db/client'
import type { PostRecord } from '@/server/infra/db/schema/posts'
import { and, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { posts } from '@/server/infra/db/schema/posts'

export type NewPostRecord = typeof posts.$inferInsert
export type PublishedPostRecord = Pick<PostRecord, 'id' | 'slug' | 'published'>
export type PostLockStateRow = Pick<PostRecord, 'id' | 'revision' | 'slug' | 'slugLocked'>

export type PostUpdatePatch = Partial<Omit<NewPostRecord, 'id' | 'createdAt'>> & {
  updatedAt: string
}

export type ManagedPostListStatus = 'all' | 'draft' | 'published' | 'unpublished_changes'

export interface ManagedPostQueryFilter {
  status?: string
  category?: string
}

export interface ManagedPostByIdsQuery extends ManagedPostQueryFilter {
  ids: string[]
}

export interface ManagedPostPageQuery extends ManagedPostQueryFilter {
  limit: number
  offset: number
}

export interface ManagedPostMetaRow {
  id: string
  slug: string
  title: string
  publishedTitle: string | null
  category: string
  published: number
  hasUnpublishedChanges: number
  revision: number
  updatedAt: string
}

export interface ManagedPostMetadataRow {
  id: string
  slug: string
  title: string
  revision: number
  publishedRevision: number | null
  slugLocked: boolean
  status: 'draft' | 'published'
  hasUnpublishedChanges: boolean
  createdAt: string
  updatedAt: string
}

export interface ManagedPostMetadataFilter {
  query?: string
  status?: ManagedPostListStatus
}

export interface ManagedPostMetadataPageQuery extends ManagedPostMetadataFilter {
  limit: number
  offset: number
}

const publishedPostSelection = { id: posts.id, slug: posts.slug, published: posts.published }
const managedPostOrder = [desc(posts.updatedAt), desc(posts.id)] as const
const managedPostTitle = sql<string>`coalesce(json_extract(${posts.document}, '$.title'), '')`
const managedPostUnpublished = sql`case
  when ${posts.published} is null then 1
  when ${posts.document} is ${posts.published} then 0
  else json_remove(${posts.document}, '$.series') is not json_remove(${posts.published}, '$.series')
end`

const VALID_POST_CATEGORIES = new Set(['tech', 'tinkering', 'thoughts'])

function getManagedPostStatusFilter(status?: string): SQL | undefined {
  if (status === 'draft') return isNull(posts.published)
  if (status === 'published') return isNotNull(posts.published)
  if (status === 'unpublished_changes') return and(isNotNull(posts.published), managedPostUnpublished)
}

function getManagedPostCategoryFilter(category?: string): SQL | undefined {
  if (!category || !VALID_POST_CATEGORIES.has(category)) return undefined
  return sql`json_extract(${posts.document}, '$.category') = ${category}`
}

function buildManagedPostWhere(filter: ManagedPostQueryFilter = {}): SQL | undefined {
  return and(getManagedPostStatusFilter(filter.status), getManagedPostCategoryFilter(filter.category))
}

function buildManagedPostMetadataWhere(filter: ManagedPostMetadataFilter = {}): SQL | undefined {
  const query = filter.query?.trim()
  return and(
    getManagedPostStatusFilter(filter.status),
    query ? sql`instr(lower(${managedPostTitle} || ' ' || ${posts.slug}), lower(${query})) > 0` : undefined,
  )
}

export async function listPublishedSlugsBySlugs(slugs: string[], db: DbExecutor = defaultDb): Promise<string[]> {
  if (slugs.length === 0) return []
  const rows = await db
    .select({ slug: posts.slug })
    .from(posts)
    .where(and(inArray(posts.slug, slugs), isNotNull(posts.published)))
  return rows.map((row) => row.slug)
}

export function listPublishedPostRecords(db: DbExecutor = defaultDb): Promise<PublishedPostRecord[]> {
  return db.select(publishedPostSelection).from(posts).where(isNotNull(posts.published))
}

export function listPublishedPostMetadataRows(
  db: DbExecutor = defaultDb,
): Promise<Array<{ id: string; slug: string; metadata: Omit<PostDocument, 'content'> | null }>> {
  return db
    .select({
      id: posts.id,
      slug: posts.slug,
      metadata: sql`json_remove(${posts.published}, '$.content', '$.series')`.mapWith(
        (value: string) => JSON.parse(value) as Omit<PostDocument, 'content'> | null,
      ),
    })
    .from(posts)
    .where(isNotNull(posts.published))
}

export async function findPublishedPostRecordBySlug(
  slug: string,
  db: DbExecutor = defaultDb,
): Promise<PublishedPostRecord | undefined> {
  const [row] = await db
    .select(publishedPostSelection)
    .from(posts)
    .where(and(eq(posts.slug, slug), isNotNull(posts.published)))
    .limit(1)
  return row
}

export async function findPublishedPostIdBySlug(slug: string, db: DbExecutor = defaultDb): Promise<string | undefined> {
  const [row] = await db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.slug, slug), isNotNull(posts.published)))
    .limit(1)
  return row?.id
}

export async function findPublishedPostReferenceBySlug(
  slug: string,
  db: DbExecutor = defaultDb,
): Promise<{ id: string; title: string } | undefined> {
  const [row] = await db
    .select({ id: posts.id, title: sql<string>`json_extract(${posts.published}, '$.title')` })
    .from(posts)
    .where(and(eq(posts.slug, slug), isNotNull(posts.published)))
    .limit(1)
  return row
}

export function listAllPostRecords(db: DbExecutor = defaultDb): Promise<PostRecord[]> {
  return db.select().from(posts).orderBy(desc(posts.updatedAt))
}

export async function listPostSlugs(db: DbExecutor = defaultDb): Promise<string[]> {
  const rows = await db.select({ slug: posts.slug }).from(posts)
  return rows.map((row) => row.slug)
}

export async function findPostRecordByKey(
  key: { id: string } | { slug: string },
  db: DbExecutor = defaultDb,
): Promise<PostRecord | undefined> {
  const match = 'id' in key ? eq(posts.id, key.id) : eq(posts.slug, key.slug)
  const [row] = await db.select().from(posts).where(match).limit(1)
  return row
}

export async function findPostIdBySlug(slug: string, db: DbExecutor = defaultDb): Promise<string | undefined> {
  const [row] = await db.select({ id: posts.id }).from(posts).where(eq(posts.slug, slug)).limit(1)
  return row?.id
}

export async function findPostRevisionById(id: string, db: DbExecutor = defaultDb): Promise<number | undefined> {
  const [row] = await db.select({ revision: posts.revision }).from(posts).where(eq(posts.id, id)).limit(1)
  return row?.revision
}

export async function findPostLockStateById(
  id: string,
  db: DbExecutor = defaultDb,
): Promise<PostLockStateRow | undefined> {
  const [row] = await db
    .select({ id: posts.id, revision: posts.revision, slug: posts.slug, slugLocked: posts.slugLocked })
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1)
  return row
}

export async function countManagedPosts(db: DbExecutor = defaultDb): Promise<ManagedPostListCounts> {
  const [row] = await db
    .select({
      all: count(),
      published: sql<number>`coalesce(sum(case when ${posts.published} is not null then 1 else 0 end), 0)`,
      draft: sql<number>`coalesce(sum(case when ${posts.published} is null then 1 else 0 end), 0)`,
      unpublishedChanges: sql<number>`coalesce(sum(case when ${posts.published} is not null and ${managedPostUnpublished} then 1 else 0 end), 0)`,
    })
    .from(posts)

  return {
    all: Number(row?.all ?? 0),
    published: Number(row?.published ?? 0),
    draft: Number(row?.draft ?? 0),
    unpublishedChanges: Number(row?.unpublishedChanges ?? 0),
  }
}

export function listManagedPostSearchCandidates(
  filter: ManagedPostQueryFilter = {},
  db: DbExecutor = defaultDb,
): Promise<Array<{ id: string; slug: string; title: string }>> {
  return db
    .select({ id: posts.id, slug: posts.slug, title: managedPostTitle })
    .from(posts)
    .where(buildManagedPostWhere(filter))
    .orderBy(...managedPostOrder)
}

export async function countManagedPostsByFilter(
  filter: ManagedPostQueryFilter = {},
  db: DbExecutor = defaultDb,
): Promise<number> {
  const [row] = await db.select({ total: count() }).from(posts).where(buildManagedPostWhere(filter))
  return Number(row?.total ?? 0)
}

export function listManagedPostRecordsByIds(
  options: ManagedPostByIdsQuery,
  db: DbExecutor = defaultDb,
): Promise<PostRecord[]> {
  if (options.ids.length === 0) return Promise.resolve([])
  return db
    .select()
    .from(posts)
    .where(and(buildManagedPostWhere(options), inArray(posts.id, options.ids)))
    .orderBy(...managedPostOrder)
}

export function listManagedPostRecordPage(
  options: ManagedPostPageQuery,
  db: DbExecutor = defaultDb,
): Promise<PostRecord[]> {
  return db
    .select()
    .from(posts)
    .where(buildManagedPostWhere(options))
    .orderBy(...managedPostOrder)
    .limit(options.limit)
    .offset(options.offset)
}

export function listPostDocumentTagRows(db: DbExecutor = defaultDb): Promise<Array<{ tags: unknown }>> {
  return db
    .select({
      tags: sql<unknown>`json_extract(${posts.document}, '$.tags')`,
    })
    .from(posts)
}

export function listManagedPostMetaRows(db: DbExecutor = defaultDb): Promise<ManagedPostMetaRow[]> {
  return db
    .select({
      id: posts.id,
      slug: posts.slug,
      title: managedPostTitle,
      publishedTitle: sql<string | null>`json_extract(${posts.published}, '$.title')`,
      category: sql<string>`coalesce(json_extract(${posts.document}, '$.category'), '')`,
      published: sql<number>`case when ${posts.published} is not null then 1 else 0 end`,
      hasUnpublishedChanges: sql<number>`${managedPostUnpublished}`,
      revision: posts.revision,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .orderBy(...managedPostOrder)
}

export async function countManagedPostMetadata(
  filter: ManagedPostMetadataFilter = {},
  db: DbExecutor = defaultDb,
): Promise<number> {
  const [row] = await db.select({ total: count() }).from(posts).where(buildManagedPostMetadataWhere(filter))
  return Number(row?.total ?? 0)
}

export function listManagedPostMetadataPageRows(
  options: ManagedPostMetadataPageQuery,
  db: DbExecutor = defaultDb,
): Promise<ManagedPostMetadataRow[]> {
  return db
    .select({
      id: posts.id,
      slug: posts.slug,
      title: managedPostTitle,
      revision: posts.revision,
      publishedRevision: posts.publishedRevision,
      slugLocked: posts.slugLocked,
      status: sql<'draft' | 'published'>`case when ${posts.published} is null then 'draft' else 'published' end`,
      hasUnpublishedChanges: managedPostUnpublished.mapWith(Boolean),
      createdAt: posts.createdAt,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .where(buildManagedPostMetadataWhere(options))
    .orderBy(...managedPostOrder)
    .limit(options.limit)
    .offset(options.offset)
}

export async function insertPostRecordIfSlugAvailable(
  record: NewPostRecord,
  db: DbExecutor = defaultDb,
): Promise<PostRecord | undefined> {
  const [created] = await db.insert(posts).values(record).onConflictDoNothing({ target: posts.slug }).returning()
  return created
}

export async function insertPostRecord(record: NewPostRecord, db: DbExecutor = defaultDb): Promise<PostRecord> {
  const [created] = await db.insert(posts).values(record).returning()
  if (!created) {
    throw new Error('Failed to insert post record: no row returned')
  }
  return created
}

export async function updatePostRecordByRevision(
  input: { id: string; revision: number; patch: PostUpdatePatch },
  db: DbExecutor = defaultDb,
): Promise<PostRecord | undefined> {
  const [updated] = await db
    .update(posts)
    .set(input.patch)
    .where(and(eq(posts.id, input.id), eq(posts.revision, input.revision)))
    .returning()
  return updated
}

export async function deletePostRecordByRevision(
  id: string,
  revision: number,
  db: DbExecutor = defaultDb,
): Promise<{ id: string; slug: string; revision: number } | undefined> {
  const [deleted] = await db
    .delete(posts)
    .where(and(eq(posts.id, id), eq(posts.revision, revision)))
    .returning({ id: posts.id, slug: posts.slug, revision: posts.revision })
  return deleted
}

export function buildPostAssetReferenceQuery(assetId: string, db: DbExecutor = defaultDb) {
  const normalizedId = assetId.toLowerCase()
  return db
    .select({ id: posts.id })
    .from(posts)
    .where(
      sql`
        instr(lower(json_extract(${posts.document}, '$.heroImage')), ${normalizedId}) > 0
        or instr(lower(json_extract(${posts.document}, '$.content')), ${normalizedId}) > 0
        or instr(lower(json_extract(${posts.published}, '$.heroImage')), ${normalizedId}) > 0
        or instr(lower(json_extract(${posts.published}, '$.content')), ${normalizedId}) > 0
      `,
    )
}

export async function hasPostAssetReference(assetId: string, db: DbExecutor = defaultDb): Promise<boolean> {
  const [row] = await buildPostAssetReferenceQuery(assetId, db).limit(1)
  return Boolean(row)
}
