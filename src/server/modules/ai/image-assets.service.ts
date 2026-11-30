import type { AiImageAsset, AiImageAssetPage, AiImageMediaType } from '@/lib/ai-images'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { openAsBlob } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { desc, eq, lt } from 'drizzle-orm'
import { AI_IMAGE_FILE_EXTENSIONS, aiImageAssetIdSchema, imagePreviewUrl, publicImageUrl } from '@/lib/ai-images'
import { db } from '@/server/infra/db/client'
import { aiImageAssets } from '@/server/infra/db/schema/ai'

type AssetRecord = typeof aiImageAssets.$inferSelect

function assetPath(assetId: string, mediaType: AiImageMediaType) {
  const root = process.env.AI_IMAGE_STORAGE_DIR?.trim() || 'data/ai-images'
  const extension = AI_IMAGE_FILE_EXTENSIONS.get(mediaType)
  if (!extension) throw new Error('不支持的图片格式')
  return resolve(root, assetId.slice(0, 2), `${assetId}.${extension}`)
}

function toAsset({ assetId, mediaType, alt }: AssetRecord): AiImageAsset {
  return { assetId, previewUrl: imagePreviewUrl(assetId), mediaType, alt }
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
  const pageSize = 18
  const records = await db
    .select()
    .from(aiImageAssets)
    .where(before === undefined ? undefined : lt(aiImageAssets.sequence, before))
    .orderBy(desc(aiImageAssets.sequence))
    .limit(pageSize + 1)
  const page = records.slice(0, pageSize)
  return { items: page.map(toAsset), nextCursor: records.length > pageSize ? page[pageSize - 1].sequence : null }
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
