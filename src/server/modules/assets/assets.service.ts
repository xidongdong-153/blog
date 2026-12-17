import type { AssetLibraryFilter, AssetRecord } from './assets.repository'
import type { AiAssetLibraryItem, AiAssetLibraryPage, AiImageAsset } from '@/lib/assets'
import type { AiImageMediaType } from '@/lib/image-media'
import type { DbExecutor } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { openAsBlob } from 'node:fs'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { AI_ASSET_PAGE_SIZE, aiImageAssetIdSchema, imagePreviewUrl, publicImageUrl } from '@/lib/assets'
import { AI_IMAGE_FILE_EXTENSIONS, aiImageMediaTypeSchema } from '@/lib/image-media'
import { db as defaultDb } from '@/server/infra/db/client'
import {
  countAssetRecords,
  deleteSoftDeletedAssetById,
  findActiveAssetById,
  findAssetById,
  insertAssetRecord,
  listAssetRecords,
  markAssetShared,
  markImageAssetsSharedByIds,
  softDeleteUnreferencedAsset,
  updateActiveAssetAlt,
} from './assets.repository'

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
  database: DbExecutor = defaultDb,
  signal?: AbortSignal,
): Promise<AiAssetLibraryItem> {
  signal?.throwIfAborted()
  const assetId = randomUUID()
  const path = assetPath(assetId, image.mediaType)
  await mkdir(dirname(path), { recursive: true })
  try {
    await writeFile(path, image.bytes, { flag: 'wx', mode: 0o600, signal, flush: true })
    signal?.throwIfAborted()
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') throw error
    await rm(path, { force: true })
    throw error
  }
  try {
    const record = await insertAssetRecord(
      { assetId, type: 'image', mediaType: image.mediaType, alt, createdAt: new Date().toISOString() },
      database,
    )
    return toLibraryItem(record)
  } catch (error) {
    // 远程数据库可能已提交，仅在能确认无记录时移除文件。
    const record = await findAssetById(assetId, database)
    if (record) return toLibraryItem(record)
    await rm(path, { force: true })
    throw error
  }
}

export async function listAssetLibrary(
  options: AssetLibraryFilter = {},
  database: DbExecutor = defaultDb,
): Promise<AiAssetLibraryPage> {
  const [records, [total, shared]] = await Promise.all([
    listAssetRecords({ ...options, limit: AI_ASSET_PAGE_SIZE + 1 }, database),
    Promise.all([
      countAssetRecords({ type: options.type }, database),
      countAssetRecords({ type: options.type, visibility: 'public' }, database),
    ]),
  ])
  const page = records.slice(0, AI_ASSET_PAGE_SIZE)
  return {
    items: page.map(toLibraryItem),
    nextCursor: records.length > AI_ASSET_PAGE_SIZE ? page[page.length - 1].sequence : null,
    counts: { total, shared },
  }
}

export async function getAssetDetails(assetId: string, database: DbExecutor = defaultDb) {
  const record = await findActiveAssetById(assetId, database)
  return record ? toLibraryItem(record) : null
}

export async function updateAssetDescription(assetId: string, alt: string, database: DbExecutor = defaultDb) {
  const record = await updateActiveAssetAlt({ assetId, alt }, database)
  return record ? toLibraryItem(record) : null
}

export async function shareAsset(assetId: string, database: DbExecutor = defaultDb) {
  const record = await markAssetShared(assetId, database)
  return record ? { url: publicImageUrl(record.assetId) } : null
}

/** 使用发布事务开放封面和正文引用的全部图片。图片缺失时由发布方回滚。 */
export async function shareImageAssets(imageIds: string[], database: DbExecutor = defaultDb): Promise<boolean> {
  for (let start = 0; start < imageIds.length; start += 250) {
    const ids = imageIds.slice(start, start + 250)
    const sharedCount = await markImageAssetsSharedByIds(ids, database)
    if (sharedCount !== ids.length) return false
  }
  return true
}

export async function deleteAsset(
  assetId: string,
  database: DbExecutor = defaultDb,
): Promise<'deleted' | 'referenced' | 'missing'> {
  const id = assetId.toLowerCase()
  let record = await softDeleteUnreferencedAsset(id, new Date().toISOString(), database)
  if (!record) {
    record = await findAssetById(id, database)
    if (!record) return 'missing'
    if (!record.deletedAt) return 'referenced'
  }
  // 先停止对外提供资源。文件或数据库清理失败时，可从删除记录重试。
  await rm(assetPath(record.assetId, record.mediaType), { force: true })
  await deleteSoftDeletedAssetById(id, database)
  return 'deleted'
}

export async function readAsset(
  assetId: string,
  canReadPrivate: () => boolean | Promise<boolean>,
  database: DbExecutor = defaultDb,
) {
  if (!aiImageAssetIdSchema.safeParse(assetId).success) return null
  const record = await findActiveAssetById(assetId, database)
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
