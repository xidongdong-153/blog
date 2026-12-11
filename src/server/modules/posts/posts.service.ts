import type { BlogPost } from '@/lib/content'
import type { ManagedPost, ManagedPostList, ManagedPostListCounts, PostDocument, PostInput } from '@/lib/posts'
import type { AppDatabase } from '@/server/infra/db/client'
import type { PostRecord } from '@/server/infra/db/schema/posts'
import { randomUUID } from 'node:crypto'
import { and, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { referencedImageAssetId } from '@/lib/assets'
import { postInputSchema } from '@/lib/posts'
import { db as defaultDb } from '@/server/infra/db/client'
import { comments } from '@/server/infra/db/schema/comments'
import { articleSummaries, posts } from '@/server/infra/db/schema/posts'
import { shareImageAssets } from '@/server/modules/assets/assets.service'
import { siteConfig } from '@/site.config'
import { unfurlPostLinkPreviews } from './link-preview.service'

export type PostWriteTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0]
type PostDatabase = Pick<AppDatabase, 'select' | 'insert' | 'update' | 'delete'>

type PostErrorStatus = 400 | 404 | 409 | 413
const defaultErrorCodes = {
  400: 'POST_INVALID_INPUT',
  404: 'POST_NOT_FOUND',
  409: 'POST_VERSION_CONFLICT',
  413: 'POST_TOO_LARGE',
} as const

export type PostServiceErrorCode =
  | (typeof defaultErrorCodes)[PostErrorStatus]
  | 'POST_SLUG_TAKEN'
  | 'POST_SLUG_LOCKED'
  | 'POST_PUBLISH_MISSING_FIELDS'
  | 'POST_INVALID_MDX'
  | 'POST_IMAGE_NOT_FOUND'
  | 'POST_WRITE_BUSY'

export class PostServiceError extends Error {
  readonly statusCode: PostErrorStatus
  readonly code: PostServiceErrorCode
  readonly currentRevision?: number

  constructor(
    statusCode: PostErrorStatus,
    message: string,
    code: PostServiceErrorCode = defaultErrorCodes[statusCode],
    currentRevision?: number,
  ) {
    super(message)
    this.statusCode = statusCode
    this.code = code
    this.currentRevision = currentRevision
    this.name = 'PostServiceError'
  }
}

/**
 * 专栏功能已移除，旧快照里可能还留着 series 字段。
 * 读取时先剔除，避免严格的文章 Schema 在保存旧文章时拒绝这个多余字段。
 */
function withoutLegacySeries(document: PostDocument): PostDocument {
  if (!('series' in document)) return document
  const rest = { ...document }
  delete (rest as PostDocument & { series?: unknown }).series
  return rest
}

function toManagedPost(row: PostRecord): ManagedPost {
  const document = withoutLegacySeries(row.document)
  const published = row.published ? withoutLegacySeries(row.published) : null
  return {
    ...row,
    document,
    published,
    hasUnpublishedChanges: !published || JSON.stringify(document) !== JSON.stringify(published),
  }
}

export type PublishedPost = BlogPost & { commentKey: string }
type PublishedPostRecord = Pick<PostRecord, 'id' | 'slug' | 'published'>

const publishedPostSelection = { id: posts.id, slug: posts.slug, published: posts.published }

export function toPublicPost(row: PublishedPostRecord): PublishedPost | undefined {
  if (!row.published) return undefined
  return { ...withoutLegacySeries(row.published), slug: row.slug, commentKey: row.id, draft: false }
}

function parseInput(input: unknown): PostInput {
  const parsed = postInputSchema.safeParse(input)
  if (!parsed.success) {
    throw new PostServiceError(
      400,
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
    )
  }
  return parsed.data
}

export function isPostWriteBusy(error: unknown): boolean {
  return error instanceof PostServiceError
    ? error.code === 'POST_WRITE_BUSY'
    : error instanceof Error && /SQLITE_BUSY|TRANSACTION_ACTIVE|SQLITE_LOCKED/i.test(`${error.message} ${error.cause}`)
}

function mapWriteError(error: unknown): never {
  if (isPostWriteBusy(error)) {
    throw new PostServiceError(409, '文章正在被其他请求修改，请稍后重试', 'POST_WRITE_BUSY')
  }
  if (error instanceof Error && /unique constraint|SQLITE_CONSTRAINT_UNIQUE/i.test(`${error.message} ${error.cause}`)) {
    throw new PostServiceError(409, '文章地址已被使用', 'POST_SLUG_TAKEN')
  }
  throw error
}

export async function listPublishedSlugs(slugs: string[], database: AppDatabase = defaultDb): Promise<string[]> {
  if (slugs.length === 0) return []
  const rows = await database
    .select({ slug: posts.slug })
    .from(posts)
    .where(and(inArray(posts.slug, slugs), isNotNull(posts.published)))
  return rows.map((row) => row.slug)
}

export async function listPublishedPosts(database: AppDatabase = defaultDb): Promise<PublishedPost[]> {
  const rows = await database.select(publishedPostSelection).from(posts).where(isNotNull(posts.published))
  return rows
    .flatMap((row) => {
      const post = toPublicPost(row)
      return post ? [post] : []
    })
    .sort((a, b) => b.date.localeCompare(a.date))
}

export async function listPublishedPostMetadata(
  database: AppDatabase = defaultDb,
): Promise<Omit<PublishedPost, 'content'>[]> {
  const rows = await database
    .select({
      id: posts.id,
      slug: posts.slug,
      metadata: sql`json_remove(${posts.published}, '$.content', '$.series')`.mapWith(
        (value: string) => JSON.parse(value) as Omit<PostDocument, 'content'> | null,
      ),
    })
    .from(posts)
    .where(isNotNull(posts.published))
  return rows
    .flatMap(({ id, slug, metadata }) => (metadata ? [{ ...metadata, slug, commentKey: id, draft: false }] : []))
    .sort((a, b) => b.date.localeCompare(a.date))
}

export async function findPublishedPost(
  slug: string,
  database: AppDatabase = defaultDb,
): Promise<BlogPost | undefined> {
  const [row] = await database
    .select(publishedPostSelection)
    .from(posts)
    .where(and(eq(posts.slug, slug), isNotNull(posts.published)))
    .limit(1)
  return row ? toPublicPost(row) : undefined
}

export async function findPublishedPostId(
  slug: string,
  database: AppDatabase = defaultDb,
): Promise<string | undefined> {
  const [row] = await database
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.slug, slug), isNotNull(posts.published)))
    .limit(1)
  return row?.id
}

export async function findPublishedPostReference(
  slug: string,
  database: AppDatabase = defaultDb,
): Promise<{ id: string; title: string } | undefined> {
  const [row] = await database
    .select({ id: posts.id, title: sql<string>`json_extract(${posts.published}, '$.title')` })
    .from(posts)
    .where(and(eq(posts.slug, slug), isNotNull(posts.published)))
    .limit(1)
  return row
}

export async function listManagedPosts(database: AppDatabase = defaultDb): Promise<ManagedPost[]> {
  return (await database.select().from(posts).orderBy(desc(posts.updatedAt))).map(toManagedPost)
}

export async function listAllPostSlugs(database: PostDatabase = defaultDb): Promise<string[]> {
  const rows = await database.select({ slug: posts.slug }).from(posts)
  return rows.map((row) => row.slug)
}

async function getPostRecord(key: { id: string } | { slug: string }, database: PostDatabase): Promise<PostRecord> {
  const match = 'id' in key ? eq(posts.id, key.id) : eq(posts.slug, key.slug)
  const [row] = await database.select().from(posts).where(match).limit(1)
  if (!row) throw new PostServiceError(404, '文章不存在')
  return row
}

export async function getManagedPostByKey(
  key: { id: string } | { slug: string },
  database: PostDatabase = defaultDb,
): Promise<ManagedPost> {
  return toManagedPost(await getPostRecord(key, database))
}

export function getManagedPost(id: string, database: PostDatabase = defaultDb): Promise<ManagedPost> {
  return getManagedPostByKey({ id }, database)
}

const managedPostPageSize = 20
const managedPostOrder = [desc(posts.updatedAt), desc(posts.id)] as const
const managedPostTitle = sql<string>`coalesce(json_extract(${posts.document}, '$.title'), '')`
const managedPostUnpublished = sql`case
  when ${posts.published} is null then 1
  when ${posts.document} is ${posts.published} then 0
  else json_remove(${posts.document}, '$.series') is not json_remove(${posts.published}, '$.series')
end`

function getPostPage(total: number, requestedPage = 1) {
  const totalPages = Math.max(1, Math.ceil(total / managedPostPageSize))
  const page = Math.min(totalPages, Math.max(1, requestedPage))
  return { total, totalPages, page, offset: (page - 1) * managedPostPageSize }
}

const VALID_POST_CATEGORIES = new Set(['tech', 'tinkering', 'thoughts'])

function getManagedPostStatusFilter(status?: string) {
  if (status === 'draft') return isNull(posts.published)
  if (status === 'published') return isNotNull(posts.published)
  if (status === 'unpublished_changes') return and(isNotNull(posts.published), managedPostUnpublished)
}

function getManagedPostCategoryFilter(category?: string) {
  if (!category || !VALID_POST_CATEGORIES.has(category)) return undefined
  return sql`json_extract(${posts.document}, '$.category') = ${category}`
}

async function getManagedPostCounts(database: PostDatabase): Promise<ManagedPostListCounts> {
  const [row] = await database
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

export async function getManagedPostList(
  options: { query?: string; status?: string; category?: string; page?: number } = {},
  database: AppDatabase = defaultDb,
): Promise<ManagedPostList> {
  const query = options.query?.trim().toLowerCase()
  let filter = and(getManagedPostStatusFilter(options.status), getManagedPostCategoryFilter(options.category))

  if (query) {
    // 后台标题搜索沿用 JavaScript 的 Unicode 大小写规则，只读取标题和 ID 来找当前页。
    const [candidates, counts] = await Promise.all([
      database
        .select({ id: posts.id, slug: posts.slug, title: managedPostTitle })
        .from(posts)
        .where(filter)
        .orderBy(...managedPostOrder),
      getManagedPostCounts(database),
    ])
    const matchingIds = candidates
      .filter((post) => `${post.title} ${post.slug}`.toLowerCase().includes(query))
      .map((post) => post.id)
    const { total, totalPages, page, offset } = getPostPage(matchingIds.length, options.page)
    const ids = matchingIds.slice(offset, offset + managedPostPageSize)
    filter = and(filter, inArray(posts.id, ids))
    const rows = ids.length
      ? await database
          .select()
          .from(posts)
          .where(filter)
          .orderBy(...managedPostOrder)
      : []
    return { posts: rows.map(toManagedPost), total, page, totalPages, counts }
  }

  const [[{ total }], counts] = await Promise.all([
    database.select({ total: count() }).from(posts).where(filter),
    getManagedPostCounts(database),
  ])
  const { page, totalPages, offset } = getPostPage(total, options.page)
  const rows = await database
    .select()
    .from(posts)
    .where(filter)
    .orderBy(...managedPostOrder)
    .limit(managedPostPageSize)
    .offset(offset)
  return { posts: rows.map(toManagedPost), total, page, totalPages, counts }
}

/**
 * 返回全站文章去重并排序后的标签列表。
 */
export async function listAllPostTags(database: AppDatabase = defaultDb): Promise<string[]> {
  const rows = await database
    .select({
      tags: sql<unknown>`json_extract(${posts.document}, '$.tags')`,
    })
    .from(posts)

  const tagSet = new Set<string>()
  for (const row of rows) {
    let parsed: unknown = row.tags
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed)
      } catch {
        parsed = []
      }
    }
    if (Array.isArray(parsed)) {
      for (const tag of parsed) {
        if (typeof tag === 'string') {
          const trimmed = tag.trim()
          if (trimmed) tagSet.add(trimmed)
        }
      }
    }
  }

  return [...tagSet].sort((a, b) => a.localeCompare(b))
}

export interface ManagedPostMeta {
  id: string
  slug: string
  title: string
  publishedTitle: string | null
  category: string
  published: boolean
  hasUnpublishedChanges: boolean
  revision: number
  updatedAt: string
}

export async function listManagedPostMeta(database: PostDatabase = defaultDb): Promise<ManagedPostMeta[]> {
  const rows = await database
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

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title ?? '',
    publishedTitle: row.publishedTitle ?? null,
    category: row.category ?? '',
    published: Boolean(row.published),
    hasUnpublishedChanges: Boolean(row.hasUnpublishedChanges),
    revision: row.revision,
    updatedAt: row.updatedAt,
  }))
}

export type ManagedPostListStatus = 'all' | 'draft' | 'published' | 'unpublished_changes'

export interface ManagedPostMetadata extends Pick<
  ManagedPost,
  'id' | 'slug' | 'createdAt' | 'updatedAt' | 'revision' | 'publishedRevision' | 'slugLocked' | 'hasUnpublishedChanges'
> {
  title: string
  status: 'draft' | 'published'
}

export async function getManagedPostMetadataPage(
  options: { query?: string; status?: ManagedPostListStatus; page?: number } = {},
  database: PostDatabase = defaultDb,
) {
  const query = options.query?.trim()
  const filter = and(
    getManagedPostStatusFilter(options.status),
    query ? sql`instr(lower(${managedPostTitle} || ' ' || ${posts.slug}), lower(${query})) > 0` : undefined,
  )
  const [{ total }] = await database.select({ total: count() }).from(posts).where(filter)
  const { page, totalPages, offset } = getPostPage(total, options.page)
  const items: ManagedPostMetadata[] = await database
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
    .where(filter)
    .orderBy(...managedPostOrder)
    .limit(managedPostPageSize)
    .offset(offset)
  return { posts: items, total, page, totalPages }
}

export async function createPost(input: unknown, database: PostDatabase = defaultDb): Promise<ManagedPost> {
  const data = parseInput(input)
  const now = new Date().toISOString()
  let row: PostRecord | undefined
  try {
    ;[row] = await database
      .insert(posts)
      .values({ id: randomUUID(), ...data, createdAt: now, updatedAt: now })
      .onConflictDoNothing({ target: posts.slug })
      .returning()
    if (!row) throw new PostServiceError(409, '文章地址已被使用', 'POST_SLUG_TAKEN')
  } catch (error) {
    return mapWriteError(error)
  }
  const created = toManagedPost(row)
  if ('transaction' in database) {
    await unfurlPostLinkPreviews(created.document.content, database as AppDatabase)
  }
  return created
}

function checkPostRevision(current: { revision: number }, revision: number, message: string): void {
  if (current.revision !== revision) {
    throw new PostServiceError(409, message, 'POST_VERSION_CONFLICT', current.revision)
  }
}

async function reportPostConflict(id: string, database: PostDatabase, message: string): Promise<never> {
  const [current] = await database.select({ revision: posts.revision }).from(posts).where(eq(posts.id, id)).limit(1)
  if (!current) throw new PostServiceError(404, '文章不存在')
  throw new PostServiceError(409, message, 'POST_VERSION_CONFLICT', current.revision)
}

async function persistPostUpdate(
  current: Pick<PostRecord, 'id' | 'revision' | 'slug' | 'slugLocked'>,
  data: PostInput,
  tx: PostWriteTransaction,
): Promise<ManagedPost> {
  if (current.slugLocked && current.slug !== data.slug) {
    throw new PostServiceError(400, '发布过的文章不能修改地址', 'POST_SLUG_LOCKED')
  }
  try {
    const [row] = await tx
      .update(posts)
      .set({ ...data, revision: current.revision + 1, updatedAt: new Date().toISOString() })
      .where(and(eq(posts.id, current.id), eq(posts.revision, current.revision)))
      .returning()
    if (!row) return reportPostConflict(current.id, tx, '文章版本已变化，请重新打开后合并修改')
    return toManagedPost(row)
  } catch (error) {
    return mapWriteError(error)
  }
}

export async function savePost(
  id: string,
  revision: number,
  input: unknown,
  database: AppDatabase = defaultDb,
): Promise<ManagedPost> {
  const data = parseInput(input)
  let saved: ManagedPost
  try {
    saved = await database.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: posts.id, revision: posts.revision, slug: posts.slug, slugLocked: posts.slugLocked })
        .from(posts)
        .where(eq(posts.id, id))
        .limit(1)
      if (!current) throw new PostServiceError(404, '文章不存在')
      checkPostRevision(current, revision, '文章已在其他页面修改，请重新打开后合并修改')
      return persistPostUpdate(current, data, tx)
    })
  } catch (error) {
    return mapWriteError(error)
  }
  await unfurlPostLinkPreviews(saved.document.content, database)
  return saved
}

export async function patchPost(
  id: string,
  revision: number,
  patch: { slug?: string; document?: Partial<PostDocument> },
  tx: PostWriteTransaction,
): Promise<ManagedPost> {
  const current = await getPostRecord({ id }, tx)
  checkPostRevision(current, revision, '文章已在其他页面修改，请重新读取后合并修改')
  const fields = Object.fromEntries(Object.entries(patch.document ?? {}).filter(([, value]) => value !== undefined))
  return persistPostUpdate(
    current,
    { slug: patch.slug ?? current.slug, document: { ...withoutLegacySeries(current.document), ...fields } },
    tx,
  )
}

interface PreparedPostPublication {
  id: string
  revision: number
  document: PostDocument
  imageIds: string[]
}

export async function preparePostPublication(
  id: string,
  revision: number,
  database: PostDatabase = defaultDb,
): Promise<PreparedPostPublication> {
  const current = await getPostRecord({ id }, database)
  const document = withoutLegacySeries(current.document)
  checkPostRevision(current, revision, '文章版本已变化，请重新预览')
  if (!document.title.trim() || !document.content.trim()) {
    throw new PostServiceError(400, '发布前请填写标题和正文', 'POST_PUBLISH_MISSING_FIELDS')
  }
  const imageIds = new Set<string>()
  const origin = new URL(process.env.BETTER_AUTH_URL || siteConfig.url).origin
  function collectImage(url: string) {
    const assetId = referencedImageAssetId(url, origin)
    if (assetId) imageIds.add(assetId)
  }
  collectImage(document.heroImage)
  try {
    const { validatePostCompilation } = await import('./posts-compile')
    await validatePostCompilation(document.content, collectImage)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'MDX 校验失败'
    throw new PostServiceError(400, `正文无法发布：${reason}`, 'POST_INVALID_MDX')
  }
  return { id, revision, document, imageIds: [...imageIds] }
}

export async function commitPostPublication(
  { id, revision, document, imageIds }: PreparedPostPublication,
  database: PostWriteTransaction,
): Promise<ManagedPost> {
  const [row] = await database
    .update(posts)
    .set({
      published: document,
      publishedRevision: revision,
      slugLocked: true,
      revision: revision + 1,
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(posts.id, id), eq(posts.revision, revision)))
    .returning()
  if (!row) return reportPostConflict(id, database, '校验期间文章发生变化，请重新预览后发布')
  if (!(await shareImageAssets(imageIds, database)))
    throw new PostServiceError(400, '文章引用的生成图片已不存在，请重新选择图片', 'POST_IMAGE_NOT_FOUND')
  return toManagedPost(row)
}

export async function publishPost(
  id: string,
  revision: number,
  database: AppDatabase = defaultDb,
): Promise<ManagedPost> {
  let published: ManagedPost
  try {
    const prepared = await preparePostPublication(id, revision, database)
    published = await database.transaction((tx) => commitPostPublication(prepared, tx))
  } catch (error) {
    return mapWriteError(error)
  }
  await unfurlPostLinkPreviews(published.published?.content ?? published.document.content, database)
  return published
}

export async function withdrawPost(
  id: string,
  revision: number,
  database: PostDatabase = defaultDb,
): Promise<ManagedPost> {
  try {
    const [row] = await database
      .update(posts)
      .set({ published: null, publishedRevision: null, revision: revision + 1, updatedAt: new Date().toISOString() })
      .where(and(eq(posts.id, id), eq(posts.revision, revision)))
      .returning()
    if (!row) return reportPostConflict(id, database, '文章版本已变化，请刷新后重试')
    return toManagedPost(row)
  } catch (error) {
    return mapWriteError(error)
  }
}

export async function deletePostInTransaction(id: string, revision: number, tx: PostWriteTransaction) {
  const [deleted] = await tx
    .delete(posts)
    .where(and(eq(posts.id, id), eq(posts.revision, revision)))
    .returning({ id: posts.id, slug: posts.slug, revision: posts.revision })
  if (!deleted) return reportPostConflict(id, tx, '文章版本已变化，请刷新后重试')
  await tx.delete(comments).where(eq(comments.targetKey, id))
  await tx.delete(articleSummaries).where(eq(articleSummaries.slug, deleted.slug))
  return deleted
}

export async function deletePost(id: string, revision: number, database: AppDatabase = defaultDb): Promise<void> {
  try {
    await database.transaction((tx) => deletePostInTransaction(id, revision, tx))
  } catch (error) {
    return mapWriteError(error)
  }
}
