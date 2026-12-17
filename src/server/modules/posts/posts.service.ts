import type { PostLockStateRow, PublishedPostRecord } from './posts.repository'
import type { BlogPost } from '@/lib/content'
import type { ManagedPost, ManagedPostList, PostDocument, PostInput } from '@/lib/posts'
import type { AppDatabase, AppTransaction, DbExecutor } from '@/server/infra/db/client'
import type { PostRecord } from '@/server/infra/db/schema/posts'
import { randomUUID } from 'node:crypto'
import { referencedImageAssetId } from '@/lib/assets'
import { postInputSchema } from '@/lib/posts'
import { db as defaultDb } from '@/server/infra/db/client'
import { isDatabaseBusyError, isUniqueConstraintError } from '@/server/infra/db/errors'
import { shareImageAssets } from '@/server/modules/assets/assets.service'
import { deleteCommentsByTargetKey } from '@/server/modules/comments/comments.repository'
import { siteConfig } from '@/site.config'
import { unfurlPostLinkPreviews } from './link-preview.service'
import { deleteArticleSummaryBySlug } from './posts-summary.repository'
import {
  countManagedPostMetadata,
  countManagedPosts,
  countManagedPostsByFilter,
  deletePostRecordByRevision,
  findPostLockStateById,
  findPostRecordByKey,
  findPostRevisionById,
  findPublishedPostIdBySlug,
  findPublishedPostRecordBySlug,
  findPublishedPostReferenceBySlug,
  insertPostRecordIfSlugAvailable,
  listAllPostRecords,
  listManagedPostMetadataPageRows,
  listManagedPostMetaRows,
  listManagedPostRecordPage,
  listManagedPostRecordsByIds,
  listManagedPostSearchCandidates,
  listPostDocumentTagRows,
  listPostSlugs,
  listPublishedPostMetadataRows,
  listPublishedPostRecords,
  listPublishedSlugsBySlugs,
  updatePostRecordByRevision,
} from './posts.repository'

export type PostWriteTransaction = AppTransaction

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
  return error instanceof PostServiceError ? error.code === 'POST_WRITE_BUSY' : isDatabaseBusyError(error)
}

function mapWriteError(error: unknown): never {
  if (isPostWriteBusy(error)) {
    throw new PostServiceError(409, '文章正在被其他请求修改，请稍后重试', 'POST_WRITE_BUSY')
  }
  if (isUniqueConstraintError(error)) {
    throw new PostServiceError(409, '文章地址已被使用', 'POST_SLUG_TAKEN')
  }
  throw error
}

export function listPublishedSlugs(slugs: string[], database: DbExecutor = defaultDb): Promise<string[]> {
  return listPublishedSlugsBySlugs(slugs, database)
}

export async function listPublishedPosts(database: DbExecutor = defaultDb): Promise<PublishedPost[]> {
  const rows = await listPublishedPostRecords(database)
  return rows
    .flatMap((row) => {
      const post = toPublicPost(row)
      return post ? [post] : []
    })
    .sort((a, b) => b.date.localeCompare(a.date))
}

export async function listPublishedPostMetadata(
  database: DbExecutor = defaultDb,
): Promise<Omit<PublishedPost, 'content'>[]> {
  const rows = await listPublishedPostMetadataRows(database)
  return rows
    .flatMap(({ id, slug, metadata }) => (metadata ? [{ ...metadata, slug, commentKey: id, draft: false }] : []))
    .sort((a, b) => b.date.localeCompare(a.date))
}

export async function findPublishedPost(slug: string, database: DbExecutor = defaultDb): Promise<BlogPost | undefined> {
  const row = await findPublishedPostRecordBySlug(slug, database)
  return row ? toPublicPost(row) : undefined
}

export function findPublishedPostId(slug: string, database: DbExecutor = defaultDb): Promise<string | undefined> {
  return findPublishedPostIdBySlug(slug, database)
}

export function findPublishedPostReference(
  slug: string,
  database: DbExecutor = defaultDb,
): Promise<{ id: string; title: string } | undefined> {
  return findPublishedPostReferenceBySlug(slug, database)
}

export async function listManagedPosts(database: DbExecutor = defaultDb): Promise<ManagedPost[]> {
  return (await listAllPostRecords(database)).map(toManagedPost)
}

export function listAllPostSlugs(database: DbExecutor = defaultDb): Promise<string[]> {
  return listPostSlugs(database)
}

async function getPostRecord(key: { id: string } | { slug: string }, database: DbExecutor): Promise<PostRecord> {
  const row = await findPostRecordByKey(key, database)
  if (!row) throw new PostServiceError(404, '文章不存在')
  return row
}

export async function getManagedPostByKey(
  key: { id: string } | { slug: string },
  database: DbExecutor = defaultDb,
): Promise<ManagedPost> {
  return toManagedPost(await getPostRecord(key, database))
}

export function getManagedPost(id: string, database: DbExecutor = defaultDb): Promise<ManagedPost> {
  return getManagedPostByKey({ id }, database)
}

const managedPostPageSize = 20

function getPostPage(total: number, requestedPage = 1) {
  const totalPages = Math.max(1, Math.ceil(total / managedPostPageSize))
  const page = Math.min(totalPages, Math.max(1, requestedPage))
  return { total, totalPages, page, offset: (page - 1) * managedPostPageSize }
}

export async function getManagedPostList(
  options: { query?: string; status?: string; category?: string; page?: number } = {},
  database: DbExecutor = defaultDb,
): Promise<ManagedPostList> {
  const query = options.query?.trim().toLowerCase()
  const filter = { status: options.status, category: options.category }

  if (query) {
    // 后台标题搜索沿用 JavaScript 的 Unicode 大小写规则，只读取标题和 ID 来找当前页。
    const [candidates, counts] = await Promise.all([
      listManagedPostSearchCandidates(filter, database),
      countManagedPosts(database),
    ])
    const matchingIds = candidates
      .filter((post) => `${post.title} ${post.slug}`.toLowerCase().includes(query))
      .map((post) => post.id)
    const { total, totalPages, page, offset } = getPostPage(matchingIds.length, options.page)
    const ids = matchingIds.slice(offset, offset + managedPostPageSize)
    const rows = ids.length ? await listManagedPostRecordsByIds({ ...filter, ids }, database) : []
    return { posts: rows.map(toManagedPost), total, page, totalPages, counts }
  }

  const [total, counts] = await Promise.all([countManagedPostsByFilter(filter, database), countManagedPosts(database)])
  const { page, totalPages, offset } = getPostPage(total, options.page)
  const rows = await listManagedPostRecordPage({ ...filter, limit: managedPostPageSize, offset }, database)
  return { posts: rows.map(toManagedPost), total, page, totalPages, counts }
}

/**
 * 返回全站文章去重并排序后的标签列表。
 */
export async function listAllPostTags(database: DbExecutor = defaultDb): Promise<string[]> {
  const rows = await listPostDocumentTagRows(database)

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

export async function listManagedPostMeta(database: DbExecutor = defaultDb): Promise<ManagedPostMeta[]> {
  const rows = await listManagedPostMetaRows(database)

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
  database: DbExecutor = defaultDb,
) {
  const total = await countManagedPostMetadata({ query: options.query, status: options.status }, database)
  const { page, totalPages, offset } = getPostPage(total, options.page)
  const items: ManagedPostMetadata[] = await listManagedPostMetadataPageRows(
    {
      query: options.query,
      status: options.status,
      limit: managedPostPageSize,
      offset,
    },
    database,
  )
  return { posts: items, total, page, totalPages }
}

export async function createPost(input: unknown, database: DbExecutor = defaultDb): Promise<ManagedPost> {
  const data = parseInput(input)
  const now = new Date().toISOString()
  let row: PostRecord | undefined
  try {
    row = await insertPostRecordIfSlugAvailable({ id: randomUUID(), ...data, createdAt: now, updatedAt: now }, database)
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

async function reportPostConflict(id: string, database: DbExecutor, message: string): Promise<never> {
  const currentRevision = await findPostRevisionById(id, database)
  if (currentRevision === undefined) throw new PostServiceError(404, '文章不存在')
  throw new PostServiceError(409, message, 'POST_VERSION_CONFLICT', currentRevision)
}

async function persistPostUpdate(
  current: PostLockStateRow,
  data: PostInput,
  tx: PostWriteTransaction,
): Promise<ManagedPost> {
  if (current.slugLocked && current.slug !== data.slug) {
    throw new PostServiceError(400, '发布过的文章不能修改地址', 'POST_SLUG_LOCKED')
  }
  try {
    const row = await updatePostRecordByRevision(
      {
        id: current.id,
        revision: current.revision,
        patch: { ...data, revision: current.revision + 1, updatedAt: new Date().toISOString() },
      },
      tx,
    )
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
      const current = await findPostLockStateById(id, tx)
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
  database: DbExecutor = defaultDb,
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
  const row = await updatePostRecordByRevision(
    {
      id,
      revision,
      patch: {
        published: document,
        publishedRevision: revision,
        slugLocked: true,
        revision: revision + 1,
        updatedAt: new Date().toISOString(),
      },
    },
    database,
  )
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
  database: DbExecutor = defaultDb,
): Promise<ManagedPost> {
  try {
    const row = await updatePostRecordByRevision(
      {
        id,
        revision,
        patch: {
          published: null,
          publishedRevision: null,
          revision: revision + 1,
          updatedAt: new Date().toISOString(),
        },
      },
      database,
    )
    if (!row) return reportPostConflict(id, database, '文章版本已变化，请刷新后重试')
    return toManagedPost(row)
  } catch (error) {
    return mapWriteError(error)
  }
}

export async function deletePostInTransaction(id: string, revision: number, tx: PostWriteTransaction) {
  const deleted = await deletePostRecordByRevision(id, revision, tx)
  if (!deleted) return reportPostConflict(id, tx, '文章版本已变化，请刷新后重试')
  await deleteCommentsByTargetKey(id, tx)
  await deleteArticleSummaryBySlug(deleted.slug, tx)
  return deleted
}

export async function deletePost(id: string, revision: number, database: AppDatabase = defaultDb): Promise<void> {
  try {
    await database.transaction((tx) => deletePostInTransaction(id, revision, tx))
  } catch (error) {
    return mapWriteError(error)
  }
}
