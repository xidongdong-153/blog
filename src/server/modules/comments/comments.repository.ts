import type { SQL } from 'drizzle-orm'
import type { AdminCommentListQuery, AdminCommentStatus, AdminCommentStatusCounts } from './comments.types'
import type { DbExecutor } from '@/server/infra/db/client'
import type { CommentRecord, NewCommentRecord } from '@/server/infra/db/schema/comments'
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { account, user } from '@/server/infra/db/schema/auth'
import { comments } from '@/server/infra/db/schema/comments'

export interface PublicCommentRow {
  id: number
  targetKey: string
  parentId: number | null
  replyToId: number | null
  userId: string
  content: string
  isPinned: boolean
  deletedAt: Date | null
  createdAt: Date
  updatedAt: Date
  authorId: string
  authorName: string
  authorImage: string | null
  authorEmail: string
  authorEmailVerified: boolean
}

export interface AdminCommentRow {
  id: number
  targetKey: string
  parentId: number | null
  replyToId: number | null
  content: string
  isPinned: boolean
  deletedAt: Date | null
  createdAt: Date
  updatedAt: Date
  authorId: string
  authorName: string
  authorEmail: string
  authorEmailVerified: boolean
  authorImage: string | null
}

export type CommentSummaryRow = Pick<
  CommentRecord,
  'id' | 'targetKey' | 'parentId' | 'content' | 'isPinned' | 'deletedAt'
>

export type CommentUpdatePatch = Partial<Omit<NewCommentRecord, 'id' | 'createdAt'>>

export type AdminCommentFilterInput = Omit<AdminCommentListQuery, 'status' | 'page'>

export interface ListAdminCommentsInput extends AdminCommentFilterInput {
  status: AdminCommentStatus
  limit: number
  offset: number
}

export interface DeleteCascadedRepliesInput {
  parentIds: number[]
  excludeIds: number[]
}

const adminCommentSelection = {
  id: comments.id,
  targetKey: comments.targetKey,
  parentId: comments.parentId,
  replyToId: comments.replyToId,
  content: comments.content,
  isPinned: comments.isPinned,
  deletedAt: comments.deletedAt,
  createdAt: comments.createdAt,
  updatedAt: comments.updatedAt,
  authorId: user.id,
  authorName: user.name,
  authorEmail: user.email,
  authorEmailVerified: user.emailVerified,
  authorImage: user.image,
}

function buildAdminFilterConditions(query: AdminCommentFilterInput): SQL[] {
  const conditions: SQL[] = []
  if (query.targetKey) conditions.push(eq(comments.targetKey, query.targetKey))
  if (query.type === 'top') conditions.push(isNull(comments.parentId))
  if (query.type === 'reply') conditions.push(isNotNull(comments.parentId))
  const needle = query.q?.trim().toLowerCase()
  if (needle) {
    const keyword = or(
      sql`instr(lower(${comments.content}), ${needle}) > 0`,
      sql`instr(lower(${user.name}), ${needle}) > 0`,
      sql`instr(lower(${user.email}), ${needle}) > 0`,
    )
    if (keyword) conditions.push(keyword)
  }
  return conditions
}

function buildAdminStatusCondition(status: AdminCommentStatus): SQL | undefined {
  switch (status) {
    case 'active':
      return isNull(comments.deletedAt)
    case 'pinned':
      return and(isNull(comments.deletedAt), isNull(comments.parentId), eq(comments.isPinned, true))
    case 'deleted':
      return isNotNull(comments.deletedAt)
    default:
      return undefined
  }
}

export function listPublicCommentsByTargetKey(
  targetKey: string,
  db: DbExecutor = defaultDb,
): Promise<PublicCommentRow[]> {
  return db
    .select({
      id: comments.id,
      targetKey: comments.targetKey,
      parentId: comments.parentId,
      replyToId: comments.replyToId,
      userId: comments.userId,
      content: comments.content,
      isPinned: comments.isPinned,
      deletedAt: comments.deletedAt,
      createdAt: comments.createdAt,
      updatedAt: comments.updatedAt,
      authorId: user.id,
      authorName: user.name,
      authorImage: user.image,
      authorEmail: user.email,
      authorEmailVerified: user.emailVerified,
    })
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(eq(comments.targetKey, targetKey))
}

export function listAccountProvidersByUserIds(
  userIds: string[],
  db: DbExecutor = defaultDb,
): Promise<Array<{ userId: string; providerId: string }>> {
  if (userIds.length === 0) return Promise.resolve([])
  return db
    .select({
      userId: account.userId,
      providerId: account.providerId,
    })
    .from(account)
    .where(inArray(account.userId, userIds))
}

export async function findReplyTargetById(
  id: number,
  db: DbExecutor = defaultDb,
): Promise<
  | {
      id: number
      targetKey: string
      parentId: number | null
      deletedAt: Date | null
      authorName: string
    }
  | undefined
> {
  const [row] = await db
    .select({
      id: comments.id,
      targetKey: comments.targetKey,
      parentId: comments.parentId,
      deletedAt: comments.deletedAt,
      authorName: user.name,
    })
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(eq(comments.id, id))
    .limit(1)
  return row
}

export async function insertCommentRecord(
  record: NewCommentRecord,
  db: DbExecutor = defaultDb,
): Promise<{ id: number }> {
  const [inserted] = await db.insert(comments).values(record).returning({ id: comments.id })
  if (!inserted) {
    throw new Error('Failed to insert comment record: no row returned')
  }
  return inserted
}

export async function findCommentById(id: number, db: DbExecutor = defaultDb): Promise<CommentSummaryRow | undefined> {
  const [row] = await db
    .select({
      id: comments.id,
      targetKey: comments.targetKey,
      parentId: comments.parentId,
      content: comments.content,
      isPinned: comments.isPinned,
      deletedAt: comments.deletedAt,
    })
    .from(comments)
    .where(eq(comments.id, id))
    .limit(1)
  return row
}

export async function updateCommentById(
  id: number,
  patch: CommentUpdatePatch,
  db: DbExecutor = defaultDb,
): Promise<void> {
  await db.update(comments).set(patch).where(eq(comments.id, id))
}

export async function findActiveCommentPreviewByDeleteTokenHash(
  deleteTokenHash: string,
  db: DbExecutor = defaultDb,
): Promise<
  | {
      id: number
      targetKey: string
      content: string
      tokenExpiresAt: Date | null
      deletedAt: Date | null
      createdAt: Date
      authorName: string
    }
  | undefined
> {
  const [row] = await db
    .select({
      id: comments.id,
      targetKey: comments.targetKey,
      content: comments.content,
      tokenExpiresAt: comments.tokenExpiresAt,
      deletedAt: comments.deletedAt,
      createdAt: comments.createdAt,
      authorName: user.name,
    })
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(and(eq(comments.deleteTokenHash, deleteTokenHash), isNull(comments.deletedAt)))
    .limit(1)
  return row
}

export async function findActiveCommentTokenByDeleteTokenHash(
  deleteTokenHash: string,
  db: DbExecutor = defaultDb,
): Promise<
  | {
      id: number
      tokenExpiresAt: Date | null
      deletedAt: Date | null
    }
  | undefined
> {
  const [row] = await db
    .select({
      id: comments.id,
      tokenExpiresAt: comments.tokenExpiresAt,
      deletedAt: comments.deletedAt,
    })
    .from(comments)
    .where(and(eq(comments.deleteTokenHash, deleteTokenHash), isNull(comments.deletedAt)))
    .limit(1)
  return row
}

export function countRepliesByParentIds(
  parentIds: number[],
  db: DbExecutor = defaultDb,
): Promise<Array<{ parentId: number | null; count: number }>> {
  if (parentIds.length === 0) return Promise.resolve([])
  return db
    .select({ parentId: comments.parentId, count: sql<number>`count(*)` })
    .from(comments)
    .where(inArray(comments.parentId, parentIds))
    .groupBy(comments.parentId)
}

export function listCommentAuthorsByIds(
  ids: number[],
  db: DbExecutor = defaultDb,
): Promise<Array<{ id: number; authorId: string; authorName: string }>> {
  if (ids.length === 0) return Promise.resolve([])
  return db
    .select({ id: comments.id, authorId: user.id, authorName: user.name })
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(inArray(comments.id, ids))
}

export async function countAdminComments(
  filter: AdminCommentFilterInput,
  db: DbExecutor = defaultDb,
): Promise<AdminCommentStatusCounts> {
  const filters = buildAdminFilterConditions(filter)
  const [countRow] = await db
    .select({
      all: sql<number>`count(*)`,
      active: sql<number>`coalesce(sum(case when ${comments.deletedAt} is null then 1 else 0 end), 0)`,
      pinned: sql<number>`coalesce(sum(case when ${comments.deletedAt} is null and ${comments.parentId} is null and ${comments.isPinned} = 1 then 1 else 0 end), 0)`,
      deleted: sql<number>`coalesce(sum(case when ${comments.deletedAt} is not null then 1 else 0 end), 0)`,
    })
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(and(...filters))

  return {
    active: Number(countRow?.active ?? 0),
    pinned: Number(countRow?.pinned ?? 0),
    deleted: Number(countRow?.deleted ?? 0),
    all: Number(countRow?.all ?? 0),
  }
}

export function listAdminCommentRows(
  input: ListAdminCommentsInput,
  db: DbExecutor = defaultDb,
): Promise<AdminCommentRow[]> {
  const filters = buildAdminFilterConditions(input)
  const statusCondition = buildAdminStatusCondition(input.status)
  return db
    .select(adminCommentSelection)
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(and(...filters, ...(statusCondition ? [statusCondition] : [])))
    .orderBy(desc(comments.createdAt), desc(comments.id))
    .limit(input.limit)
    .offset(input.offset)
}

export function listCommentCountsByTargetKey(
  db: DbExecutor = defaultDb,
): Promise<Array<{ targetKey: string; count: number }>> {
  return db
    .select({ targetKey: comments.targetKey, count: sql<number>`count(*)` })
    .from(comments)
    .groupBy(comments.targetKey)
}

export async function findAdminCommentById(
  id: number,
  db: DbExecutor = defaultDb,
): Promise<AdminCommentRow | undefined> {
  const [row] = await db
    .select(adminCommentSelection)
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(eq(comments.id, id))
    .limit(1)
  return row
}

export function listAdminCommentRepliesByParentId(
  parentId: number,
  db: DbExecutor = defaultDb,
): Promise<AdminCommentRow[]> {
  return db
    .select(adminCommentSelection)
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(eq(comments.parentId, parentId))
    .orderBy(asc(comments.createdAt), asc(comments.id))
}

export async function softDeleteActiveCommentsByIds(
  ids: number[],
  patch: CommentUpdatePatch,
  db: DbExecutor = defaultDb,
): Promise<number> {
  if (ids.length === 0) return 0
  const affected = await db
    .update(comments)
    .set(patch)
    .where(and(inArray(comments.id, ids), isNull(comments.deletedAt)))
    .returning({ id: comments.id })
  return affected.length
}

export function listCommentHierarchyByIds(
  ids: number[],
  db: DbExecutor = defaultDb,
): Promise<Array<{ id: number; parentId: number | null }>> {
  if (ids.length === 0) return Promise.resolve([])
  return db.select({ id: comments.id, parentId: comments.parentId }).from(comments).where(inArray(comments.id, ids))
}

export async function deleteRepliesByParentId(parentId: number, db: DbExecutor = defaultDb): Promise<number> {
  const deleted = await db.delete(comments).where(eq(comments.parentId, parentId)).returning({ id: comments.id })
  return deleted.length
}

export async function deleteCascadedRepliesForParents(
  input: DeleteCascadedRepliesInput,
  db: DbExecutor = defaultDb,
): Promise<number> {
  if (input.parentIds.length === 0) return 0
  const where =
    input.excludeIds.length > 0
      ? and(inArray(comments.parentId, input.parentIds), notInArray(comments.id, input.excludeIds))
      : inArray(comments.parentId, input.parentIds)
  const deleted = await db.delete(comments).where(where).returning({ id: comments.id })
  return deleted.length
}

export async function clearReplyToReferencesByTargetIds(
  targetIds: number[],
  db: DbExecutor = defaultDb,
): Promise<void> {
  if (targetIds.length === 0) return
  await db.update(comments).set({ replyToId: null }).where(inArray(comments.replyToId, targetIds))
}

export async function deleteCommentById(id: number, db: DbExecutor = defaultDb): Promise<number> {
  const deleted = await db.delete(comments).where(eq(comments.id, id)).returning({ id: comments.id })
  return deleted.length
}

export async function deleteCommentsByIds(ids: number[], db: DbExecutor = defaultDb): Promise<number> {
  if (ids.length === 0) return 0
  const deleted = await db.delete(comments).where(inArray(comments.id, ids)).returning({ id: comments.id })
  return deleted.length
}

export async function deleteCommentsByTargetKey(targetKey: string, db: DbExecutor = defaultDb): Promise<number> {
  const deleted = await db.delete(comments).where(eq(comments.targetKey, targetKey)).returning({ id: comments.id })
  return deleted.length
}

export async function deleteCommentsByUserId(userId: string, db: DbExecutor = defaultDb): Promise<number> {
  const deleted = await db.delete(comments).where(eq(comments.userId, userId)).returning({ id: comments.id })
  return deleted.length
}

export async function countCommentsByUserId(userId: string, db: DbExecutor = defaultDb): Promise<number> {
  const [row] = await db.select({ total: count() }).from(comments).where(eq(comments.userId, userId))
  return Number(row?.total ?? 0)
}

export function countCommentsByUserIds(
  userIds?: string[],
  db: DbExecutor = defaultDb,
): Promise<Array<{ userId: string; total: number }>> {
  if (userIds !== undefined && userIds.length === 0) return Promise.resolve([])
  const baseQuery = db.select({ userId: comments.userId, total: count() }).from(comments)
  if (userIds !== undefined) {
    return baseQuery.where(inArray(comments.userId, userIds)).groupBy(comments.userId)
  }
  return baseQuery.groupBy(comments.userId)
}
