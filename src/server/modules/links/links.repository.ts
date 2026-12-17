import type { AnyColumn } from 'drizzle-orm'
import type { AdminFriendLinkCounts, AdminFriendLinkFilter, AdminFriendLinkStatus } from './links.types'
import type { DbExecutor } from '@/server/infra/db/client'
import type { FriendLinkRecord, NewFriendLinkRecord } from '@/server/infra/db/schema'
import { and, asc, desc, eq, gt, inArray, or, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { friendLinks } from '@/server/infra/db/schema'

export interface AdminFriendLinkQueryFilter {
  status?: AdminFriendLinkFilter
  keyword?: string
}

export interface ListFilteredFriendLinksInput extends AdminFriendLinkQueryFilter {
  limit: number
  offset: number
}

export interface ConsumeFriendLinkReviewTokenInput {
  hashedToken: string
  status: AdminFriendLinkStatus
  updatedAt: Date
}

export type FriendLinkUpdatePatch = Partial<Omit<NewFriendLinkRecord, 'id' | 'createdAt'>> & {
  updatedAt: Date
}

export interface UpdateFriendLinkInput {
  id: number
  patch: FriendLinkUpdatePatch
  expectedStatus?: string
}

export interface ListFriendLinksForCheckInput {
  scope: 'approved' | 'all'
  limit: number
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

function filterCondition(status: AdminFriendLinkFilter) {
  if (status === 'broken') return eq(friendLinks.isBroken, 1)
  if (status === 'all') return undefined
  return eq(friendLinks.status, status)
}

function buildAdminFilterWhere(filter: AdminFriendLinkQueryFilter) {
  const conditions = []
  const statusCondition = filterCondition(filter.status ?? 'all')
  if (statusCondition) conditions.push(statusCondition)

  if (filter.keyword) {
    const pattern = `%${escapeLike(filter.keyword)}%`
    const match = (col: AnyColumn) => sql`${col} like ${pattern} escape '\\'`
    conditions.push(
      or(
        match(friendLinks.name),
        match(friendLinks.url),
        match(friendLinks.ownerName),
        match(friendLinks.email),
        match(friendLinks.description),
      ),
    )
  }

  return conditions.length > 0 ? and(...conditions) : undefined
}

export async function insertFriendLink(
  record: NewFriendLinkRecord,
  db: DbExecutor = defaultDb,
): Promise<FriendLinkRecord> {
  const [created] = await db.insert(friendLinks).values(record).returning()
  if (!created) {
    throw new Error('Failed to insert friend link record: no row returned')
  }
  return created
}

export async function findFriendLinkById(
  id: number,
  db: DbExecutor = defaultDb,
): Promise<FriendLinkRecord | undefined> {
  const [row] = await db.select().from(friendLinks).where(eq(friendLinks.id, id)).limit(1)
  return row
}

export async function findPendingFriendLinkByReviewToken(
  hashedToken: string,
  db: DbExecutor = defaultDb,
): Promise<FriendLinkRecord | undefined> {
  const [row] = await db
    .select()
    .from(friendLinks)
    .where(and(eq(friendLinks.reviewToken, hashedToken), eq(friendLinks.status, 'pending')))
    .limit(1)
  return row
}

export async function consumePendingFriendLinkReviewToken(
  input: ConsumeFriendLinkReviewTokenInput,
  db: DbExecutor = defaultDb,
): Promise<FriendLinkRecord | undefined> {
  const [updated] = await db
    .update(friendLinks)
    .set({
      status: input.status,
      reviewToken: null,
      tokenExpiresAt: null,
      updatedAt: input.updatedAt,
    })
    .where(
      and(
        eq(friendLinks.reviewToken, input.hashedToken),
        eq(friendLinks.status, 'pending'),
        gt(friendLinks.tokenExpiresAt, sql`cast(unixepoch('subsecond') * 1000 as integer)`),
      ),
    )
    .returning()
  return updated
}

export function listApprovedFriendLinks(db: DbExecutor = defaultDb): Promise<FriendLinkRecord[]> {
  return db
    .select()
    .from(friendLinks)
    .where(and(eq(friendLinks.status, 'approved'), eq(friendLinks.isBroken, 0)))
    .orderBy(desc(friendLinks.sortOrder), asc(friendLinks.createdAt), asc(friendLinks.id))
}

export async function countAdminFriendLinks(db: DbExecutor = defaultDb): Promise<AdminFriendLinkCounts> {
  const [row] = await db
    .select({
      all: sql<number>`count(*)`,
      pending: sql<number>`coalesce(sum(case when ${friendLinks.status} = 'pending' then 1 else 0 end), 0)`,
      approved: sql<number>`coalesce(sum(case when ${friendLinks.status} = 'approved' then 1 else 0 end), 0)`,
      rejected: sql<number>`coalesce(sum(case when ${friendLinks.status} = 'rejected' then 1 else 0 end), 0)`,
      broken: sql<number>`coalesce(sum(case when ${friendLinks.isBroken} = 1 then 1 else 0 end), 0)`,
    })
    .from(friendLinks)

  return {
    all: Number(row?.all ?? 0),
    pending: Number(row?.pending ?? 0),
    approved: Number(row?.approved ?? 0),
    rejected: Number(row?.rejected ?? 0),
    broken: Number(row?.broken ?? 0),
  }
}

export async function countFilteredFriendLinks(
  filter: AdminFriendLinkQueryFilter = {},
  db: DbExecutor = defaultDb,
): Promise<number> {
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)` })
    .from(friendLinks)
    .where(buildAdminFilterWhere(filter))
  return Number(total)
}

export function listFilteredFriendLinksPage(
  input: ListFilteredFriendLinksInput,
  db: DbExecutor = defaultDb,
): Promise<FriendLinkRecord[]> {
  return db
    .select()
    .from(friendLinks)
    .where(buildAdminFilterWhere(input))
    .orderBy(
      sql`case when ${friendLinks.status} = 'pending' then 0 else 1 end`,
      desc(friendLinks.createdAt),
      desc(friendLinks.id),
    )
    .limit(input.limit)
    .offset(input.offset)
}

export async function updateFriendLinkById(
  input: UpdateFriendLinkInput,
  db: DbExecutor = defaultDb,
): Promise<FriendLinkRecord | undefined> {
  const where =
    input.expectedStatus !== undefined
      ? and(eq(friendLinks.id, input.id), eq(friendLinks.status, input.expectedStatus))
      : eq(friendLinks.id, input.id)
  const [updated] = await db.update(friendLinks).set(input.patch).where(where).returning()
  return updated
}

export async function deleteFriendLinkById(id: number, db: DbExecutor = defaultDb): Promise<void> {
  await db.delete(friendLinks).where(eq(friendLinks.id, id))
}

export function listFriendLinksByIds(ids: number[], db: DbExecutor = defaultDb): Promise<FriendLinkRecord[]> {
  if (ids.length === 0) return Promise.resolve([])
  return db.select().from(friendLinks).where(inArray(friendLinks.id, ids))
}

export function listFriendLinksForHealthCheck(
  input: ListFriendLinksForCheckInput,
  db: DbExecutor = defaultDb,
): Promise<FriendLinkRecord[]> {
  const where = input.scope === 'approved' ? eq(friendLinks.status, 'approved') : undefined
  return db
    .select()
    .from(friendLinks)
    .where(where)
    .orderBy(desc(friendLinks.sortOrder), asc(friendLinks.createdAt), asc(friendLinks.id))
    .limit(input.limit)
}
