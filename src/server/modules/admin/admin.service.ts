import type {
  AdminActiveArticleViewer,
  AdminAiServiceStatus,
  AdminContentStats,
  AdminDashboardData,
  AdminEngagementStats,
  AdminPendingFriendLink,
  AdminRecentComment,
  AdminRecentPostItem,
  AdminShellData,
  AdminSystemStatus,
  AdminTelemetrySnapshot,
  AdminUserSummary,
} from './admin.types'
import type { BlogPost } from '@/lib/content'
import type { ManagedPost } from '@/lib/posts'
import type { AppDatabase } from '@/server/infra/db/client'
import { and, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { resolvePostCommentKey } from '@/lib/content'
import { databaseConfig, db as defaultDb } from '@/server/infra/db/client'
import { articleSummaries, comments, friendLinks, notes, projects, user } from '@/server/infra/db/schema'
import { mcpGrant, oauthClient, oauthConsent } from '@/server/infra/db/schema/mcp-auth'
import { posts } from '@/server/infra/db/schema/posts'
import { getAiImageConfig } from '@/server/modules/ai/images/images.service'
import { getAiSummaryConfig, isAiMasterKeyAvailable } from '@/server/modules/ai/text-model/summary-config.service'
import { listMcpAuthorizations } from '@/server/modules/auth/mcp-auth-ui'
import { isSiteAdmin } from '@/server/modules/auth/site-admin'
import { computeArticleContentHash } from '@/server/modules/posts/posts-summary-cache'
import { listManagedPosts } from '@/server/modules/posts/posts.service'
import { checkPresenceHealth } from '@/server/modules/presence/presence.service'
import { recordHealthCheck } from '@/server/modules/system/system-history.service'
import { checkDatabase, checkEmailStatus, getSystemProcessHealth } from '@/server/modules/system/system.service'
import { visitorsService } from '@/server/modules/visitors/visitors.service'

const TELEMETRY_RECORD_INTERVAL_MS = 5 * 60_000
let lastTelemetryHealthRecordedAt = 0

/**
 * 格式化时间为 ISO 字符串
 */
function toIsoString(dateValue: unknown): string {
  if (dateValue instanceof Date) {
    return dateValue.toISOString()
  }
  if (typeof dateValue === 'number' || typeof dateValue === 'string') {
    const d = new Date(dateValue)
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString()
    }
  }
  return new Date().toISOString()
}

function toAdminUserSummary(currentUser?: {
  name?: string | null
  email?: string | null
  image?: string | null
}): AdminUserSummary {
  return {
    name: currentUser?.name?.trim() || '站长',
    email: currentUser?.email?.trim() || '',
    image: currentUser?.image || null,
  }
}

async function readAiImagePipeline(targetDb: AppDatabase) {
  const config = await getAiImageConfig(targetDb).catch(() => null)
  return {
    configured: Boolean(config?.hasCredential),
    modelId: config?.modelId ?? '',
    baseUrl: config?.baseUrl ?? '',
  }
}

async function countAuthorizedMcpClients(
  targetDb: AppDatabase,
  reqHeaders?: Headers,
  useDefaultDb = true,
): Promise<number> {
  if (reqHeaders && useDefaultDb) {
    const authorizations = await listMcpAuthorizations(reqHeaders).catch(() => null)
    if (authorizations !== null) {
      return authorizations.length
    }
  }

  try {
    const rows = await targetDb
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

    return rows.filter((row) => isSiteAdmin(row)).length
  } catch (err) {
    console.error('[AdminService] 查询 MCP 授权客户端数失败:', err)
    return 0
  }
}

async function resolveActiveArticles(
  targetDb: AppDatabase,
  articleViewerCounts: Record<string, number>,
  managedPosts?: ManagedPost[],
): Promise<AdminActiveArticleViewer[]> {
  const entries = Object.entries(articleViewerCounts).filter(([, viewers]) => viewers > 0)
  if (entries.length === 0) return []

  const metaBySlug = new Map<string, { id: string; title: string }>()
  if (managedPosts) {
    for (const post of managedPosts) {
      metaBySlug.set(post.slug, {
        id: post.id,
        title: post.published?.title || post.document.title || post.slug,
      })
    }
  } else {
    const slugs = entries.map(([slug]) => slug)
    const rows = await targetDb
      .select({
        id: posts.id,
        slug: posts.slug,
        title: sql<string>`coalesce(json_extract(${posts.published}, '$.title'), json_extract(${posts.document}, '$.title'), '')`,
      })
      .from(posts)
      .where(inArray(posts.slug, slugs))
      .catch(() => [])

    for (const row of rows) {
      metaBySlug.set(row.slug, {
        id: row.id,
        title: row.title?.trim() || row.slug,
      })
    }
  }

  return entries
    .map(([slug, viewers]) => {
      const matched = metaBySlug.get(slug)
      return {
        slug,
        title: matched?.title || slug,
        postId: matched?.id ?? '',
        viewers,
      }
    })
    .sort((a, b) => b.viewers - a.viewers || a.slug.localeCompare(b.slug))
}

async function buildTelemetrySnapshot(options?: {
  customDb?: AppDatabase
  reqHeaders?: Headers
  managedPosts?: ManagedPost[]
}): Promise<AdminTelemetrySnapshot> {
  const targetDb = options?.customDb ?? defaultDb
  const useDefaultDb = !options?.customDb

  const [dbResult, aiConfigResult, aiImageResult, presenceResult, authorizedClientsCount, visitorStats] =
    await Promise.all([
      checkDatabase({ customDb: targetDb }).catch(() => ({
        status: 'error' as const,
        operationalStatus: 'degraded' as const,
        latencyMs: -1,
        provider: databaseConfig.provider,
        message: '连接失败',
      })),
      getAiSummaryConfig({ database: targetDb }).catch(() => null),
      readAiImagePipeline(targetDb),
      checkPresenceHealth().catch(() => ({
        status: 'standby' as const,
        label: '待机离线',
      })),
      countAuthorizedMcpClients(targetDb, options?.reqHeaders, useDefaultDb),
      visitorsService.getStats().catch(() => ({
        status: 'degraded' as const,
        uniqueVisitorCount: null,
        onlineVisitorCount: 0,
        articleViewerCounts: {},
      })),
    ])

  const processHealth = getSystemProcessHealth()
  const emailResult = checkEmailStatus()
  const activeArticles = await resolveActiveArticles(targetDb, visitorStats.articleViewerCounts, options?.managedPosts)

  if (useDefaultDb && Date.now() - lastTelemetryHealthRecordedAt >= TELEMETRY_RECORD_INTERVAL_MS) {
    lastTelemetryHealthRecordedAt = Date.now()
    void recordHealthCheck(
      {
        service: dbResult.provider,
        status: dbResult.status === 'connected' ? 'connected' : 'error',
        latencyMs: Math.max(0, dbResult.latencyMs),
        message: dbResult.status === 'connected' ? null : dbResult.message,
      },
      targetDb,
    ).catch(() => {})
  }

  return {
    process: {
      nodeVersion: processHealth.nodeVersion,
      platform: processHealth.platform,
      arch: processHealth.arch,
      uptimeSeconds: processHealth.uptime,
      memory: processHealth.memory,
    },
    db: {
      status: dbResult.status === 'connected' ? 'connected' : 'error',
      latencyMs: dbResult.latencyMs,
      provider: dbResult.provider,
      message: dbResult.message,
    },
    pipelines: {
      aiText: {
        masterKeyConfigured: aiConfigResult?.masterKeyAvailable ?? isAiMasterKeyAvailable(),
        status: !aiConfigResult?.hasCredential
          ? 'no_credential'
          : aiConfigResult.status === 'ready'
            ? 'ready'
            : 'needs_check',
        modelId: aiConfigResult?.modelId || '',
        protocol: aiConfigResult?.protocol || 'openai-completions',
        baseUrl: aiConfigResult?.baseUrl || '',
        checkedAt: aiConfigResult?.checkedAt ? toIsoString(aiConfigResult.checkedAt) : null,
      },
      aiImage: aiImageResult,
      email: emailResult,
      presence: presenceResult,
      mcp: {
        authorizedClientsCount,
      },
    },
    visitors: {
      onlineVisitorsCount: visitorStats.onlineVisitorCount,
      uniqueVisitorsCount: visitorStats.uniqueVisitorCount,
      activeArticles,
    },
    checkedAt: new Date().toISOString(),
  }
}

/**
 * 获取管理后台实时系统遥测快照
 */
export async function getAdminTelemetrySnapshot(options?: {
  customDb?: AppDatabase
  reqHeaders?: Headers
}): Promise<AdminTelemetrySnapshot> {
  return buildTelemetrySnapshot(options)
}

/**
 * 获取友链状态与待办队列
 */
async function fetchFriendLinksOverview(targetDb: AppDatabase): Promise<{
  totalFriends: number
  pendingFriendsCount: number
  pendingFriendLinks: AdminPendingFriendLink[]
}> {
  try {
    const [approvedRes, pendingRes, pendingRows] = await Promise.all([
      targetDb.select({ val: count() }).from(friendLinks).where(eq(friendLinks.status, 'approved')),
      targetDb.select({ val: count() }).from(friendLinks).where(eq(friendLinks.status, 'pending')),
      targetDb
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
        .limit(10),
    ])

    const totalFriends = approvedRes[0]?.val ?? 0
    const pendingFriendsCount = pendingRes[0]?.val ?? 0

    const pendingFriendLinks: AdminPendingFriendLink[] = pendingRows.map((row) => ({
      id: row.id,
      name: row.name,
      url: row.url,
      ownerName: row.ownerName,
      email: row.email,
      description: row.description,
      hasAddedUs: Boolean(row.hasAddedUs),
      createdAt: toIsoString(row.createdAt),
    }))

    return { totalFriends, pendingFriendsCount, pendingFriendLinks }
  } catch (err) {
    console.error('[AdminService] 获取友链信息失败:', err)
    return { totalFriends: 0, pendingFriendsCount: 0, pendingFriendLinks: [] }
  }
}

/**
 * 获取全站评论统计与最新动态流
 */
async function fetchCommentsOverview(
  targetDb: AppDatabase,
  allPosts: BlogPost[],
): Promise<{
  totalComments: number
  activeComments: number
  deletedComments: number
  recentComments: AdminRecentComment[]
}> {
  try {
    const [totalRes, deletedRes, recentRows] = await Promise.all([
      targetDb.select({ val: count() }).from(comments),
      targetDb.select({ val: count() }).from(comments).where(isNotNull(comments.deletedAt)),
      targetDb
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
        .limit(10),
    ])

    const totalComments = totalRes[0]?.val ?? 0
    const deletedComments = deletedRes[0]?.val ?? 0
    const activeComments = Math.max(0, totalComments - deletedComments)

    const recentComments: AdminRecentComment[] = recentRows.map((row) => {
      const matchedPost = allPosts.find((p) => resolvePostCommentKey(p) === row.targetKey)
      const contentSnippet = row.content.length > 80 ? `${row.content.slice(0, 80)}...` : row.content

      return {
        id: row.id,
        targetKey: row.targetKey,
        postTitle: matchedPost?.title ?? '未知文章',
        postSlug: matchedPost?.slug ?? '',
        authorName: row.authorName?.trim() || '访客',
        authorImage: row.authorImage ?? null,
        contentSnippet,
        createdAt: toIsoString(row.createdAt),
        isPinned: Boolean(row.isPinned),
        isTopLevel: row.parentId === null,
      }
    })

    return { totalComments, activeComments, deletedComments, recentComments }
  } catch (err) {
    console.error('[AdminService] 获取评论信息失败:', err)
    return { totalComments: 0, activeComments: 0, deletedComments: 0, recentComments: [] }
  }
}

/**
 * 统计全站 MDX 内容与资产
 */
async function fetchContentOverview(targetDb: AppDatabase, postsList: BlogPost[]): Promise<AdminContentStats> {
  const [notesCountRes] = await targetDb
    .select({ val: count() })
    .from(notes)
    .catch(() => [{ val: 0 }])
  const totalNotes = Number(notesCountRes?.val ?? 0)
  const publishedPosts = postsList.filter((p) => !p.draft).length
  const draftPosts = postsList.filter((p) => Boolean(p.draft)).length

  const categoryDistribution: Record<string, number> = {}
  for (const post of postsList) {
    const category = post.category || 'other'
    categoryDistribution[category] = (categoryDistribution[category] || 0) + 1
  }

  return {
    totalPosts: postsList.length,
    publishedPosts,
    draftPosts,
    totalNotes,
    categoryDistribution,
  }
}

/**
 * 聚合管理面板所需的全部大盘数据
 */
export async function getAdminDashboardData(
  currentUser?: { name?: string | null; email?: string | null; image?: string | null },
  options?: { customDb?: AppDatabase },
): Promise<AdminDashboardData> {
  const targetDb = options?.customDb ?? defaultDb
  const managedPosts = await listManagedPosts(targetDb).catch(() => [])
  const allPosts: BlogPost[] = managedPosts.map((post) => ({
    ...post.document,
    slug: post.slug,
    commentKey: post.id,
    draft: !post.published,
  }))

  const [telemetry, linksOverview, commentsOverview, contentStats] = await Promise.all([
    buildTelemetrySnapshot({ customDb: targetDb, managedPosts }),
    fetchFriendLinksOverview(targetDb),
    fetchCommentsOverview(targetDb, allPosts),
    fetchContentOverview(targetDb, allPosts),
  ])

  const adminUser = toAdminUserSummary(currentUser)

  const system: AdminSystemStatus = {
    nodeVersion: telemetry.process.nodeVersion,
    platform: telemetry.process.platform,
    arch: telemetry.process.arch,
    uptimeSeconds: telemetry.process.uptimeSeconds,
    memory: telemetry.process.memory,
    dbLatencyMs: telemetry.db.latencyMs,
    dbStatus: telemetry.db.status,
    dbProvider: telemetry.db.provider,
    dbMessage: telemetry.db.message,
  }

  const aiService: AdminAiServiceStatus = {
    masterKeyConfigured: telemetry.pipelines.aiText.masterKeyConfigured,
    status: telemetry.pipelines.aiText.status,
    modelId: telemetry.pipelines.aiText.modelId,
    protocol: telemetry.pipelines.aiText.protocol,
  }

  const engagement: AdminEngagementStats = {
    totalComments: commentsOverview.totalComments,
    activeComments: commentsOverview.activeComments,
    deletedComments: commentsOverview.deletedComments,
    totalFriends: linksOverview.totalFriends,
    pendingFriendsCount: linksOverview.pendingFriendsCount,
    onlineVisitorsCount: telemetry.visitors.onlineVisitorsCount,
    uniqueVisitorsCount: telemetry.visitors.uniqueVisitorsCount,
  }

  const recentPosts: AdminRecentPostItem[] = managedPosts.slice(0, 6).map((post) => ({
    id: post.id,
    slug: post.slug,
    title: post.document.title || post.published?.title || post.slug,
    category: post.document.category,
    published: Boolean(post.published),
    hasUnpublishedChanges: post.hasUnpublishedChanges,
    revision: post.revision,
    updatedAt: toIsoString(post.updatedAt),
  }))

  return {
    adminUser,
    system,
    content: contentStats,
    engagement,
    aiService,
    pendingFriendLinks: linksOverview.pendingFriendLinks,
    recentComments: commentsOverview.recentComments,
    telemetry,
    recentPosts,
  }
}

/**
 * 获取管理后台外壳所需的轻量导航徽标、健康状态与命令面板索引
 */
export async function getAdminShellData(
  currentUser?: { name?: string | null; email?: string | null; image?: string | null },
  reqHeaders?: Headers,
): Promise<AdminShellData> {
  const [
    pendingRes,
    postRows,
    noteRows,
    projectsCountRes,
    usersCountRes,
    summaryRows,
    mcpClientsCount,
    dbResult,
    visitorStats,
    aiConfigResult,
  ] = await Promise.all([
    defaultDb
      .select({ val: count() })
      .from(friendLinks)
      .where(eq(friendLinks.status, 'pending'))
      .catch(() => [{ val: 0 }]),
    defaultDb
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
      .catch(() => []),
    defaultDb
      .select({ draft: notes.draft })
      .from(notes)
      .catch(() => []),
    defaultDb
      .select({ val: count() })
      .from(projects)
      .catch(() => [{ val: 0 }]),
    defaultDb
      .select({ val: count() })
      .from(user)
      .catch(() => [{ val: 0 }]),
    defaultDb
      .select({ slug: articleSummaries.slug, contentHash: articleSummaries.contentHash })
      .from(articleSummaries)
      .catch(() => []),
    countAuthorizedMcpClients(defaultDb, reqHeaders, true),
    checkDatabase({ customDb: defaultDb }).catch(() => ({
      status: 'error' as const,
      operationalStatus: 'degraded' as const,
      latencyMs: -1,
      provider: databaseConfig.provider,
      message: '连接失败',
    })),
    visitorsService.getStats().catch(() => ({
      status: 'degraded' as const,
      uniqueVisitorCount: null,
      onlineVisitorCount: 0,
      articleViewerCounts: {},
    })),
    getAiSummaryConfig({ database: defaultDb }).catch(() => null),
  ])

  const pendingFriendsCount = Number(pendingRes[0]?.val ?? 0)
  const totalPostsCount = postRows.length
  const draftPostsCount = postRows.filter((post) => !post.published).length
  const unpublishedChangesCount = postRows.filter((post) => post.published && post.hasUnpublishedChanges).length
  const totalNotesCount = noteRows.length
  const draftNotesCount = noteRows.filter((note) => note.draft).length
  const totalProjectsCount = Number(projectsCountRes[0]?.val ?? 0)
  const totalUsersCount = Number(usersCountRes[0]?.val ?? 0)

  const summaryHashBySlug = new Map(summaryRows.map((row) => [row.slug, row.contentHash]))
  let pendingSummariesCount = 0
  for (const post of postRows) {
    if (!post.published || post.publishedDisableAiSummary) continue
    const cachedHash = summaryHashBySlug.get(post.slug)
    const currentHash = computeArticleContentHash(post.publishedContent ?? '')
    if (!cachedHash || cachedHash !== currentHash) {
      pendingSummariesCount += 1
    }
  }

  let overall: 'ok' | 'warn' | 'error' = 'ok'
  if (dbResult.status !== 'connected') {
    overall = 'error'
  } else if (
    visitorStats.status === 'degraded' ||
    dbResult.latencyMs >= 500 ||
    !aiConfigResult?.hasCredential ||
    aiConfigResult.status !== 'ready'
  ) {
    overall = 'warn'
  }

  return {
    adminUser: toAdminUserSummary(currentUser),
    badges: {
      pendingFriendsCount,
      draftPostsCount,
      unpublishedChangesCount,
      totalPostsCount,
      totalNotesCount,
      draftNotesCount,
      totalProjectsCount,
      totalUsersCount,
      pendingSummariesCount,
      mcpClientsCount,
    },
    initialHealth: {
      overall,
      dbLatencyMs: dbResult.latencyMs,
      onlineVisitorsCount: visitorStats.onlineVisitorCount,
    },
    commandPosts: postRows.map((post) => ({
      id: post.id,
      slug: post.slug,
      title: post.title?.trim() || post.slug,
      published: post.published,
    })),
  }
}
