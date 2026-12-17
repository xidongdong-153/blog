import type { DbExecutor } from '@/server/infra/db/client'
import { and, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { articleSummaries, comments, friendLinks, notes, projects, user } from '@/server/infra/db/schema'
import { mcpGrant, oauthClient, oauthConsent } from '@/server/infra/db/schema/mcp-auth'
import { posts } from '@/server/infra/db/schema/posts'

export interface AdminShellPostRow {
  id: string
  slug: string
  title: string
  published: boolean
  publishedContent: string | null
  publishedDisableAiSummary: boolean
  hasUnpublishedChanges: boolean
}

export function listAuthorizedMcpClientGrantOwners(
  db: DbExecutor = defaultDb,
): Promise<Array<{ email: string; emailVerified: boolean }>> {
  return db
    .select({ email: user.email, emailVerified: user.emailVerified })
    .from(mcpGrant)
    .innerJoin(
      oauthConsent,
      and(
        eq(oauthConsent.clientId, mcpGrant.clientId),
        eq(oauthConsent.userId, mcpGrant.userId),
        eq(oauthConsent.referenceId, mcpGrant.generation),
      ),
    )
    .innerJoin(oauthClient, eq(oauthClient.clientId, mcpGrant.clientId))
    .innerJoin(user, eq(user.id, mcpGrant.userId))
}

export function listPostTitlesBySlugs(
  slugs: string[],
  db: DbExecutor = defaultDb,
): Promise<Array<{ id: string; slug: string; title: string }>> {
  if (slugs.length === 0) return Promise.resolve([])
  return db
    .select({
      id: posts.id,
      slug: posts.slug,
      title: sql<string>`coalesce(json_extract(${posts.published}, '$.title'), json_extract(${posts.document}, '$.title'), '')`,
    })
    .from(posts)
    .where(inArray(posts.slug, slugs))
}

export async function countFriendLinksByStatus(
  status: 'approved' | 'pending',
  db: DbExecutor = defaultDb,
): Promise<number> {
  const [row] = await db.select({ val: count() }).from(friendLinks).where(eq(friendLinks.status, status))
  return Number(row?.val ?? 0)
}

export function listPendingFriendLinkRows(limit = 10, db: DbExecutor = defaultDb) {
  return db
    .select({
      id: friendLinks.id,
      name: friendLinks.name,
      url: friendLinks.url,
      ownerName: friendLinks.ownerName,
      email: friendLinks.email,
      description: friendLinks.description,
      hasAddedUs: friendLinks.hasAddedUs,
      createdAt: friendLinks.createdAt,
    })
    .from(friendLinks)
    .where(eq(friendLinks.status, 'pending'))
    .orderBy(desc(friendLinks.createdAt))
    .limit(limit)
}

export async function countTotalComments(db: DbExecutor = defaultDb): Promise<number> {
  const [row] = await db.select({ val: count() }).from(comments)
  return Number(row?.val ?? 0)
}

export async function countDeletedComments(db: DbExecutor = defaultDb): Promise<number> {
  const [row] = await db.select({ val: count() }).from(comments).where(isNotNull(comments.deletedAt))
  return Number(row?.val ?? 0)
}

export function listRecentCommentRows(limit = 10, db: DbExecutor = defaultDb) {
  return db
    .select({
      id: comments.id,
      targetKey: comments.targetKey,
      parentId: comments.parentId,
      content: comments.content,
      isPinned: comments.isPinned,
      createdAt: comments.createdAt,
      authorName: user.name,
      authorImage: user.image,
    })
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(isNull(comments.deletedAt))
    .orderBy(desc(comments.createdAt))
    .limit(limit)
}

export async function countNotes(db: DbExecutor = defaultDb): Promise<number> {
  const [row] = await db.select({ val: count() }).from(notes)
  return Number(row?.val ?? 0)
}

export function listNoteDraftFlags(db: DbExecutor = defaultDb): Promise<Array<{ draft: boolean }>> {
  return db.select({ draft: notes.draft }).from(notes)
}

export async function countProjects(db: DbExecutor = defaultDb): Promise<number> {
  const [row] = await db.select({ val: count() }).from(projects)
  return Number(row?.val ?? 0)
}

export async function countUsers(db: DbExecutor = defaultDb): Promise<number> {
  const [row] = await db.select({ val: count() }).from(user)
  return Number(row?.val ?? 0)
}

export function listArticleSummaryHashes(
  db: DbExecutor = defaultDb,
): Promise<Array<{ slug: string; contentHash: string }>> {
  return db.select({ slug: articleSummaries.slug, contentHash: articleSummaries.contentHash }).from(articleSummaries)
}

export function listAdminShellPostRows(db: DbExecutor = defaultDb): Promise<AdminShellPostRow[]> {
  return db
    .select({
      id: posts.id,
      slug: posts.slug,
      title: sql<string>`coalesce(json_extract(${posts.document}, '$.title'), '')`,
      published: sql<boolean>`${posts.published} is not null`.mapWith(Boolean),
      publishedContent: sql<string | null>`json_extract(${posts.published}, '$.content')`,
      publishedDisableAiSummary:
        sql<boolean>`coalesce(json_extract(${posts.published}, '$.disableAiSummary'), 0)`.mapWith(Boolean),
      hasUnpublishedChanges: sql<boolean>`case
        when ${posts.published} is null then 1
        when ${posts.document} is ${posts.published} then 0
        else json_remove(${posts.document}, '$.series') is not json_remove(${posts.published}, '$.series')
      end`.mapWith(Boolean),
    })
    .from(posts)
    .orderBy(desc(posts.updatedAt), desc(posts.id))
}
