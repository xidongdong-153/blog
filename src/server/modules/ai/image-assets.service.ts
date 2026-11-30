import type { SQL } from 'drizzle-orm'
import type {
  AiImageAsset,
  AiImageAssetPage,
  AiImageLibraryItem,
  AiImageLibraryPage,
  AiImageMediaType,
  AiImageVisibility,
} from '@/lib/ai-images'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { openAsBlob } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { and, count, desc, eq, lt, sql } from 'drizzle-orm'
import {
  AI_IMAGE_FILE_EXTENSIONS,
  AI_IMAGE_LIBRARY_PAGE_SIZE,
  aiImageAssetIdSchema,
  imagePreviewUrl,
  publicImageUrl,
} from '@/lib/ai-images'
import { db } from '@/server/infra/db/client'
import { aiImageAssets } from '@/server/infra/db/schema/ai'

type AssetRecord = typeof aiImageAssets.$inferSelect

interface ImageLibraryQuery {
  before?: number
  query?: string
  visibility?: AiImageVisibility
}

function assetPath(assetId: string, mediaType: AiImageMediaType) {
  const root = process.env.AI_IMAGE_STORAGE_DIR?.trim() || 'data/ai-images'
  const extension = AI_IMAGE_FILE_EXTENSIONS.get(mediaType)
  if (!extension) throw new Error('不支持的图片格式')
  return resolve(root, assetId.slice(0, 2), `${assetId}.${extension}`)
}

function toAsset({ assetId, mediaType, alt }: AssetRecord): AiImageAsset {
  return { assetId, previewUrl: imagePreviewUrl(assetId), mediaType, alt }
}

function toLibraryItem(record: AssetRecord): AiImageLibraryItem {
  return { ...toAsset(record), createdAt: record.createdAt, shared: record.shared }
}

/** 只有写完并关闭文件才登记元数据，读取端不会看见写了一半的图片。 */
export async function saveImageAsset(
  image: { bytes: Uint8Array; mediaType: AiImageMediaType },
  alt: string,
  database: AppDatabase,
  signal: AbortSignal,
): Promise<AiImageAsset> {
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
      .insert(aiImageAssets)
      .values({ assetId, mediaType: image.mediaType, alt, createdAt: new Date().toISOString() })
      .returning()
    return toAsset(record)
  } catch (error) {
    // 远程数据库可能已提交，仅在能确认无记录时移除文件。
    const [record] = await database.select().from(aiImageAssets).where(eq(aiImageAssets.assetId, assetId)).limit(1)
    if (record) return toAsset(record)
    await rm(path, { force: true })
    throw error
  }
}

export async function listImageAssets(before?: number): Promise<AiImageAssetPage> {
  const { records, nextCursor } = await loadImageAssetPage({ before })
  return { items: records.map(toAsset), nextCursor }
}

/** 用 instr 做子串匹配，避免用户输入的 % 与 _ 被当成 LIKE 通配符。 */
function libraryFilter({ before, query, visibility }: ImageLibraryQuery) {
  const filters: SQL[] = []
  if (before !== undefined) filters.push(lt(aiImageAssets.sequence, before))
  if (visibility === 'public') filters.push(eq(aiImageAssets.shared, true))
  if (visibility === 'private') filters.push(eq(aiImageAssets.shared, false))
  const needle = query?.trim().toLowerCase()
  if (needle) {
    filters.push(
      sql`(instr(lower(${aiImageAssets.alt}), ${needle}) > 0 or instr(lower(${aiImageAssets.assetId}), ${needle}) = 1)`,
    )
  }
  return filters.length === 0 ? undefined : and(...filters)
}

async function loadImageAssetPage(options: ImageLibraryQuery) {
  const records = await db
    .select()
    .from(aiImageAssets)
    .where(libraryFilter(options))
    .orderBy(desc(aiImageAssets.sequence))
    .limit(AI_IMAGE_LIBRARY_PAGE_SIZE + 1)
  const page = records.slice(0, AI_IMAGE_LIBRARY_PAGE_SIZE)
  return {
    records: page,
    nextCursor: records.length > AI_IMAGE_LIBRARY_PAGE_SIZE ? page[page.length - 1].sequence : null,
  }
}

async function countImageAssets() {
  const [[total], [shared]] = await Promise.all([
    db.select({ value: count() }).from(aiImageAssets),
    db.select({ value: count() }).from(aiImageAssets).where(eq(aiImageAssets.shared, true)),
  ])
  return { total: Number(total?.value ?? 0), shared: Number(shared?.value ?? 0) }
}

/** 站长图片库按生成顺序倒序分页，计数不受当页筛选影响，供页头稳定展示。 */
export async function listImageLibrary(options: ImageLibraryQuery = {}): Promise<AiImageLibraryPage> {
  const [{ records, nextCursor }, counts] = await Promise.all([loadImageAssetPage(options), countImageAssets()])
  return { items: records.map(toLibraryItem), nextCursor, counts }
}

export async function shareImageAsset(assetId: string) {
  if (!aiImageAssetIdSchema.safeParse(assetId).success) return null
  const [record] = await db
    .update(aiImageAssets)
    .set({ shared: true })
    .where(eq(aiImageAssets.assetId, assetId))
    .returning({ assetId: aiImageAssets.assetId })
  return record ? { url: publicImageUrl(record.assetId) } : null
}

export async function readImageAsset(assetId: string, canReadPrivate: () => boolean | Promise<boolean>) {
  if (!aiImageAssetIdSchema.safeParse(assetId).success) return null
  const [record] = await db.select().from(aiImageAssets).where(eq(aiImageAssets.assetId, assetId)).limit(1)
  if (!record || (!record.shared && !(await canReadPrivate()))) return null
  const blob = await openAsBlob(assetPath(record.assetId, record.mediaType), { type: record.mediaType })
  return { blob, shared: record.shared }
}
