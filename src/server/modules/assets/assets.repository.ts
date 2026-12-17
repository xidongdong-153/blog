import type { SQL } from 'drizzle-orm'
import type { AiAssetType, AiAssetVisibility } from '@/lib/assets'
import type { DbExecutor } from '@/server/infra/db/client'
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, notExists, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiAssets } from '@/server/infra/db/schema/assets'
import { buildPostAssetReferenceQuery } from '@/server/modules/posts/posts.repository'

export type AssetRecord = typeof aiAssets.$inferSelect
export type NewAssetRecord = typeof aiAssets.$inferInsert

export interface AssetLibraryFilter {
  before?: number
  query?: string
  type?: AiAssetType
  visibility?: AiAssetVisibility
}

export interface ListAssetRecordsQuery extends AssetLibraryFilter {
  limit: number
}

export interface UpdateAssetAltInput {
  assetId: string
  alt: string
}

function activeAssetCondition(assetId: string) {
  return and(eq(aiAssets.assetId, assetId.toLowerCase()), isNull(aiAssets.deletedAt))
}

/** 用 instr 做子串匹配，避免用户输入的 % 与 _ 被当作通配符。 */
function buildAssetLibraryFilter({ before, query, type, visibility }: AssetLibraryFilter) {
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

export async function insertAssetRecord(record: NewAssetRecord, db: DbExecutor = defaultDb): Promise<AssetRecord> {
  const [inserted] = await db.insert(aiAssets).values(record).returning()
  if (!inserted) {
    throw new Error('Failed to insert asset record: no row returned')
  }
  return inserted
}

export async function findAssetById(assetId: string, db: DbExecutor = defaultDb): Promise<AssetRecord | undefined> {
  const [record] = await db.select().from(aiAssets).where(eq(aiAssets.assetId, assetId.toLowerCase())).limit(1)
  return record
}

export async function findActiveAssetById(
  assetId: string,
  db: DbExecutor = defaultDb,
): Promise<AssetRecord | undefined> {
  const [record] = await db.select().from(aiAssets).where(activeAssetCondition(assetId)).limit(1)
  return record
}

export function listAssetRecords(query: ListAssetRecordsQuery, db: DbExecutor = defaultDb): Promise<AssetRecord[]> {
  return db
    .select()
    .from(aiAssets)
    .where(buildAssetLibraryFilter(query))
    .orderBy(desc(aiAssets.sequence))
    .limit(query.limit)
}

export async function countAssetRecords(
  filter: Pick<AssetLibraryFilter, 'type' | 'visibility'> = {},
  db: DbExecutor = defaultDb,
): Promise<number> {
  const [row] = await db.select({ value: count() }).from(aiAssets).where(buildAssetLibraryFilter(filter))
  return Number(row?.value ?? 0)
}

export async function updateActiveAssetAlt(
  input: UpdateAssetAltInput,
  db: DbExecutor = defaultDb,
): Promise<AssetRecord | undefined> {
  const [record] = await db
    .update(aiAssets)
    .set({ alt: input.alt })
    .where(activeAssetCondition(input.assetId))
    .returning()
  return record
}

export async function markAssetShared(
  assetId: string,
  db: DbExecutor = defaultDb,
): Promise<{ assetId: string } | undefined> {
  const [record] = await db
    .update(aiAssets)
    .set({ shared: true })
    .where(activeAssetCondition(assetId))
    .returning({ assetId: aiAssets.assetId })
  return record
}

export async function markImageAssetsSharedByIds(ids: string[], db: DbExecutor = defaultDb): Promise<number> {
  if (ids.length === 0) return 0
  const shared = await db
    .update(aiAssets)
    .set({ shared: true })
    .where(and(inArray(aiAssets.assetId, ids), eq(aiAssets.type, 'image'), isNull(aiAssets.deletedAt)))
    .returning({ id: aiAssets.assetId })
  return shared.length
}

export async function softDeleteUnreferencedAsset(
  assetId: string,
  deletedAt: string,
  db: DbExecutor = defaultDb,
): Promise<AssetRecord | undefined> {
  const id = assetId.toLowerCase()
  // 在同一条写语句中检查工作稿和公开快照，避免与文章发布交错。
  const references = buildPostAssetReferenceQuery(id, db)
  const [record] = await db
    .update(aiAssets)
    .set({ deletedAt })
    .where(and(activeAssetCondition(id), notExists(references)))
    .returning()
  return record
}

export async function deleteSoftDeletedAssetById(assetId: string, db: DbExecutor = defaultDb): Promise<void> {
  await db.delete(aiAssets).where(and(eq(aiAssets.assetId, assetId.toLowerCase()), isNotNull(aiAssets.deletedAt)))
}
