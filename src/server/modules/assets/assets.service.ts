import type { SQL } from 'drizzle-orm'
import type { AiAssetLibraryItem, AiAssetLibraryPage, AiAssetType, AiAssetVisibility, AiImageAsset } from '@/lib/assets'
import type { AiImageMediaType } from '@/lib/image-media'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { openAsBlob } from 'node:fs'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, notExists, sql } from 'drizzle-orm'
import { AI_ASSET_PAGE_SIZE, aiImageAssetIdSchema, imagePreviewUrl, publicImageUrl } from '@/lib/assets'
import { AI_IMAGE_FILE_EXTENSIONS, aiImageMediaTypeSchema } from '@/lib/image-media'
import { db } from '@/server/infra/db/client'
import { aiAssets } from '@/server/infra/db/schema/assets'
import { posts } from '@/server/infra/db/schema/posts'

type AssetRecord = typeof aiAssets.$inferSelect

interface AssetLibraryQuery {
  before?: number
  query?: string
  type?: AiAssetType
  visibility?: AiAssetVisibility
}

function assetPath(assetId: string, mediaType: string) {
  const root = process.env.AI_IMAGE_STORAGE_DIR?.trim() || 'data/ai-images'
  const extension = AI_IMAGE_FILE_EXTENSIONS.get(mediaType)
  if (!extension) throw new Error('不支持的素材格式')
  return resolve(root, assetId.slice(0, 2), `${assetId}.${extension}`)
}

function toImage({ assetId, mediaType, alt }: AssetRecord): AiImageAsset {
  return { assetId, previewUrl: imagePreviewUrl(assetId), mediaType: aiImageMediaTypeSchema.parse(mediaType), alt }
}

function toLibraryItem(record: AssetRecord): AiAssetLibraryItem {
  return { ...toImage(record), type: record.type, createdAt: record.createdAt, shared: record.shared }
}

/** 文件写完后才登记元数据，读取端不会看见写了一半的图片。 */
export async function saveImageAsset(
  image: { bytes: Uint8Array; mediaType: AiImageMediaType },
  alt: string,
  database: AppDatabase,
  signal: AbortSignal,
): Promise<AiAssetLibraryItem> {
  signal.throwIfAborted()
  const assetId = randomUUID()
  const path = assetPath(assetId, image.mediaType)
  await mkdir(dirname(path), { recursive: true })
  try {
    await writeFile(path, image.bytes, { flag: 'wx', mode: 0o600, signal, flush: true })
    signal.throwIfAborted()
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') throw error
    await rm(path, { force: true })
    throw error
  }
  try {
    const [record] = await database
      .insert(aiAssets)
      .values({ assetId, type: 'image', mediaType: image.mediaType, alt, createdAt: new Date().toISOString() })
      .returning()
    return toLibraryItem(record)
  } catch (error) {
    // 远程数据库可能已提交，仅在能确认无记录时移除文件。
    const [record] = await database.select().from(aiAssets).where(eq(aiAssets.assetId, assetId)).limit(1)
    if (record) return toLibraryItem(record)
    await rm(path, { force: true })
    throw error
  }
}

/** 用 instr 做子串匹配，避免用户输入的 % 与 _ 被当作通配符。 */
function libraryFilter({ before, query, type, visibility }: AssetLibraryQuery) {
  const filters: SQL[] = [isNull(aiAssets.deletedAt)]
  if (type) filters.push(eq(aiAssets.type, type))
  if (before !== undefined) filters.push(lt(aiAssets.sequence, before))
  if (visibility === 'public') filters.push(eq(aiAssets.shared, true))
  if (visibility === 'private') filters.push(eq(aiAssets.shared, false))
  const needle = query?.trim().toLowerCase()
  if (needle) {
    filters.push(
      sql`(instr(lower(${aiAssets.alt}), ${needle}) > 0 or instr(lower(${aiAssets.assetId}), ${needle}) = 1)`,
    )
  }
  return and(...filters)
}

export async function listAssetLibrary(options: AssetLibraryQuery = {}): Promise<AiAssetLibraryPage> {
  const [records, [[total], [shared]]] = await Promise.all([
    db
      .select()
      .from(aiAssets)
      .where(libraryFilter(options))
      .orderBy(desc(aiAssets.sequence))
      .limit(AI_ASSET_PAGE_SIZE + 1),
    Promise.all([
      db
        .select({ value: count() })
        .from(aiAssets)
        .where(libraryFilter({ type: options.type })),
      db
        .select({ value: count() })
        .from(aiAssets)
        .where(libraryFilter({ type: options.type, visibility: 'public' })),
    ]),
  ])
  const page = records.slice(0, AI_ASSET_PAGE_SIZE)
  return {
    items: page.map(toLibraryItem),
    nextCursor: records.length > AI_ASSET_PAGE_SIZE ? page[page.length - 1].sequence : null,
    counts: { total: total.value, shared: shared.value },
  }
}

function activeAsset(assetId: string) {
  return and(eq(aiAssets.assetId, assetId.toLowerCase()), isNull(aiAssets.deletedAt))
}

export async function getAssetDetails(assetId: string) {
  const [record] = await db.select().from(aiAssets).where(activeAsset(assetId)).limit(1)
  return record ? toLibraryItem(record) : null
}

export async function updateAssetDescription(assetId: string, alt: string) {
  const [record] = await db.update(aiAssets).set({ alt }).where(activeAsset(assetId)).returning()
  return record ? toLibraryItem(record) : null
}

export async function shareAsset(assetId: string) {
  const [record] = await db
    .update(aiAssets)
    .set({ shared: true })
    .where(activeAsset(assetId))
    .returning({ assetId: aiAssets.assetId })
  return record ? { url: publicImageUrl(record.assetId) } : null
}

/** 使用发布事务开放封面和正文引用的全部图片。图片缺失时由发布方回滚。 */
export async function shareImageAssets(imageIds: string[], database: Pick<AppDatabase, 'update'>): Promise<boolean> {
  for (let start = 0; start < imageIds.length; start += 250) {
    const ids = imageIds.slice(start, start + 250)
    const shared = await database
      .update(aiAssets)
      .set({ shared: true })
      .where(and(inArray(aiAssets.assetId, ids), eq(aiAssets.type, 'image'), isNull(aiAssets.deletedAt)))
      .returning({ id: aiAssets.assetId })
    if (shared.length !== ids.length) return false
  }
  return true
}

export async function deleteAsset(assetId: string): Promise<'deleted' | 'referenced' | 'missing'> {
  const id = assetId.toLowerCase()
  // 在同一条写语句中检查工作稿和公开快照，避免与文章发布交错。
  const references = db.select({ id: posts.id }).from(posts).where(sql`
    instr(lower(json_extract(${posts.document}, '$.heroImage')), ${id}) > 0
    or instr(lower(json_extract(${posts.document}, '$.content')), ${id}) > 0
    or instr(lower(json_extract(${posts.published}, '$.heroImage')), ${id}) > 0
    or instr(lower(json_extract(${posts.published}, '$.content')), ${id}) > 0
  `)
  let [record] = await db
    .update(aiAssets)
    .set({ deletedAt: new Date().toISOString() })
    .where(and(activeAsset(id), notExists(references)))
    .returning()
  if (!record) {
    ;[record] = await db.select().from(aiAssets).where(eq(aiAssets.assetId, id)).limit(1)
    if (!record) return 'missing'
    if (!record.deletedAt) return 'referenced'
  }
  // 先停止对外提供资源。文件或数据库清理失败时，可从删除记录重试。
  await rm(assetPath(record.assetId, record.mediaType), { force: true })
  await db.delete(aiAssets).where(and(eq(aiAssets.assetId, id), isNotNull(aiAssets.deletedAt)))
  return 'deleted'
}

export async function readAsset(
  assetId: string,
  canReadPrivate: () => boolean | Promise<boolean>,
  database: Pick<AppDatabase, 'select'> = db,
) {
  if (!aiImageAssetIdSchema.safeParse(assetId).success) return null
  const [record] = await database.select().from(aiAssets).where(activeAsset(assetId)).limit(1)
  if (!record || (!record.shared && !(await canReadPrivate()))) return null
  const path = assetPath(record.assetId, record.mediaType)
  try {
    const blob = await openAsBlob(path, { type: record.mediaType })
    return { blob, item: toLibraryItem(record) }
  } catch (error) {
    // openAsBlob 会把文件缺失包装成参数错误，用 stat 区分缺失和其他读取失败。
    const missing = await stat(path).then(
      (file) => !file.isFile(),
      (cause: unknown) => cause instanceof Error && 'code' in cause && cause.code === 'ENOENT',
    )
    if (missing) return null
    throw error
  }
}
