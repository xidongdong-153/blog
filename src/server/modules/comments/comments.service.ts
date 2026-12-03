import type { SQL } from 'drizzle-orm'
import type {
  AdminCommentItem,
  AdminCommentList,
  AdminCommentListQuery,
  AdminCommentPostOption,
  AdminCommentStatus,
  AdminCommentStatusCounts,
  AdminCommentThread,
  AdminReplyInput,
  AdminReplyResult,
  BatchDeleteCommentsResult,
  CommentAuthor,
  CommentDeletePreview,
  CommentItemView,
  CommentReplyView,
  CommentSortOrder,
  CommentsResult,
  CreateCommentInput,
  CreateCommentResult,
  DeleteCommentResult,
  HardDeleteCommentResult,
  RestoreCommentResult,
  TogglePinResult,
} from './comments.types'
import crypto from 'node:crypto'
import { and, asc, desc, eq, inArray, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm'
import { getAllBlogPostMetadata, resolvePostCommentKey } from '@/lib/content'
import { db } from '@/server/infra/db/client'
import { account, user } from '@/server/infra/db/schema/auth'
import { comments } from '@/server/infra/db/schema/comments'
import { sendCommentNotifyEmail } from '@/server/infra/email'
import { isSiteAdmin } from '@/server/modules/auth/auth.service'
import { findPublishedPostId, findPublishedPostReference } from '@/server/modules/posts/posts.service'
import { ADMIN_COMMENT_BATCH_LIMIT, ADMIN_COMMENT_PAGE_SIZE } from './comments.types'

export class CommentServiceError extends Error {
  statusCode: 400 | 401 | 403 | 404 | 500

  constructor(statusCode: 400 | 401 | 403 | 404 | 500, message: string) {
    super(message)
    this.name = 'CommentServiceError'
    this.statusCode = statusCode
  }
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex')
}

/** 软删除只打删除标记并失效凭证，保留原正文以便站长恢复；前台按 deletedAt 脱敏。 */
function buildSoftDeletePatch() {
  const now = new Date()
  return {
    isPinned: false,
    deleteTokenHash: null,
    tokenExpiresAt: null,
    deletedAt: now,
    updatedAt: now,
  }
}

/**
 * 根据文章 slug 与排序规则查询评论树。
 */
export async function getCommentsBySlug(
  slug: string,
  sort: CommentSortOrder = 'default',
  currentUserEmail?: string | null,
): Promise<CommentsResult> {
  const postId = await findPublishedPostId(slug)
  if (postId === undefined) {
    throw new CommentServiceError(404, `文章不存在: ${slug}`)
  }

  const targetKey = resolvePostCommentKey({ commentKey: postId, slug })
  const isOwner = isSiteAdmin(currentUserEmail)

  // 1. 获取该文章下的所有评论
  const allComments = await db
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

  // 2. 获取涉及的所有用户的 OAuth Providers
  const userIds = Array.from(new Set(allComments.map((c) => c.userId)))
  const userProvidersMap = new Map<string, string[]>()

  if (userIds.length > 0) {
    const accounts = await db
      .select({
        userId: account.userId,
        providerId: account.providerId,
      })
      .from(account)
      .where(inArray(account.userId, userIds))

    for (const acc of accounts) {
      const list = userProvidersMap.get(acc.userId) || []
      list.push(acc.providerId)
      userProvidersMap.set(acc.userId, list)
    }
  }

  // 构建作者视图对象工具函数
  const toAuthorView = (c: (typeof allComments)[0]): CommentAuthor => {
    const rawProviders = userProvidersMap.get(c.userId) || []
    return {
      id: c.authorId,
      name: c.authorName,
      image: c.authorImage,
      providers: Array.from(new Set(rawProviders)).sort(),
      isOwner: isSiteAdmin({ email: c.authorEmail, emailVerified: c.authorEmailVerified }),
    }
  }

  // 3. 评论统计与树形组装
  const topLevelComments: typeof allComments = []
  const repliesByParentId = new Map<number, typeof allComments>()

  let validCommentCount = 0

  for (const c of allComments) {
    if (!c.deletedAt) {
      validCommentCount++
    }

    if (c.parentId === null) {
      topLevelComments.push(c)
    } else {
      const list = repliesByParentId.get(c.parentId) || []
      list.push(c)
      repliesByParentId.set(c.parentId, list)
    }
  }

  // 4. 顶级评论排序
  topLevelComments.sort((a, b) => {
    // 仅 default 模式下置顶优先
    if (sort === 'default') {
      if (a.isPinned && !b.isPinned) return -1
      if (!a.isPinned && b.isPinned) return 1
    }

    // 默认或最新：按创建时间倒序（最新在前）
    if (sort === 'default' || sort === 'newest') {
      return b.createdAt.getTime() - a.createdAt.getTime()
    }
    // 最早：按创建时间正序
    return a.createdAt.getTime() - b.createdAt.getTime()
  })

  // 5. 组装最终嵌套视图
  const commentsResult: CommentItemView[] = []

  // 建立 ID 到单条评论的快速映射用于解析 replyToAuthorName
  const allCommentsById = new Map<number, (typeof allComments)[0]>()
  for (const c of allComments) {
    allCommentsById.set(c.id, c)
  }

  for (const top of topLevelComments) {
    const isDeleted = Boolean(top.deletedAt)
    const replies = repliesByParentId.get(top.id) || []

    // 回复列表按时间正序排列（最旧在先，按对话脉络递进）
    replies.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())

    const formattedReplies: CommentReplyView[] = replies.map((r) => {
      const replyIsDeleted = Boolean(r.deletedAt)
      let replyToUser: { id: string; name: string } | null = null

      if (r.replyToId) {
        const targetComment = allCommentsById.get(r.replyToId)
        if (targetComment) {
          replyToUser = {
            id: targetComment.authorId,
            name: targetComment.authorName,
          }
        }
      }

      return {
        id: r.id,
        parentId: r.parentId!,
        replyToId: r.replyToId,
        replyToUser,
        author: toAuthorView(r),
        content: replyIsDeleted ? '' : r.content,
        isPinned: false,
        deleted: replyIsDeleted,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }
    })

    // 如果顶级评论已删除且没有任何回复，仍然保留删除占位卡片让读者知晓上下文
    commentsResult.push({
      id: top.id,
      parentId: null,
      replyToId: null,
      author: toAuthorView(top),
      content: isDeleted ? '' : top.content,
      isPinned: isDeleted ? false : top.isPinned,
      deleted: isDeleted,
      createdAt: top.createdAt.toISOString(),
      updatedAt: top.updatedAt.toISOString(),
      replies: formattedReplies,
    })
  }

  return {
    targetKey,
    totalCount: validCommentCount,
    comments: commentsResult,
    isOwner,
  }
}

/**
 * 创建新评论或回复。
 */
export async function createComment(params: CreateCommentInput): Promise<CreateCommentResult> {
  const post = await findPublishedPostReference(params.slug)
  if (!post) {
    throw new CommentServiceError(404, `文章不存在: ${params.slug}`)
  }

  const targetKey = resolvePostCommentKey({ commentKey: post.id, slug: params.slug })
  const trimmed = params.content.trim()

  if (trimmed.length < 1 || trimmed.length > 1000) {
    throw new CommentServiceError(400, '评论内容去除首尾空白后长度需在 1 到 1000 字之间')
  }

  let resolvedParentId: number | null = null
  let resolvedReplyToId: number | null = null
  let replyToAuthorName: string | undefined

  if (params.replyToId) {
    const targetComment = await db
      .select({
        id: comments.id,
        targetKey: comments.targetKey,
        parentId: comments.parentId,
        deletedAt: comments.deletedAt,
        authorName: user.name,
      })
      .from(comments)
      .innerJoin(user, eq(comments.userId, user.id))
      .where(eq(comments.id, params.replyToId))
      .get()

    if (!targetComment || targetComment.targetKey !== targetKey) {
      throw new CommentServiceError(400, '回复的目标评论不存在或不属于当前文章')
    }

    if (targetComment.deletedAt) {
      throw new CommentServiceError(400, '不能回复已被删除的评论')
    }

    replyToAuthorName = targetComment.authorName

    // 核心平铺逻辑：所有回复的 parentId 指向顶级评论
    if (targetComment.parentId === null) {
      // 目标是顶级评论：parentId 为该评论 ID，replyToId 置空
      resolvedParentId = targetComment.id
      resolvedReplyToId = null
    } else {
      // 目标本身是回复：parentId 为顶层评论 ID，replyToId 指向被回复的单条评论
      resolvedParentId = targetComment.parentId
      resolvedReplyToId = targetComment.id
    }
  }

  // 生成 32 字节删除 Token 并计算 SHA-256 哈希
  const rawDeleteToken = crypto.randomBytes(32).toString('hex')
  const deleteTokenHash = hashToken(rawDeleteToken)
  const tokenExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 天有效期
  const now = new Date()

  const [inserted] = await db
    .insert(comments)
    .values({
      targetKey,
      parentId: resolvedParentId,
      replyToId: resolvedReplyToId,
      userId: params.userId,
      content: trimmed,
      isPinned: false,
      deleteTokenHash,
      tokenExpiresAt,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: comments.id })

  // 异步发送邮件提醒站长，失败不回滚评论创建
  void sendCommentNotifyEmail({
    articleTitle: post.title,
    articleSlug: params.slug,
    authorName: params.userName,
    authorEmail: params.userEmail,
    content: trimmed,
    createdAt: now,
    isReply: Boolean(resolvedParentId),
    replyToAuthorName,
    deleteToken: rawDeleteToken,
  }).catch((err) => {
    console.error('[CommentNotify Email] 异步发送通知失败:', err instanceof Error ? err.name : 'UnknownError')
  })

  return {
    id: inserted.id,
    parentId: resolvedParentId,
  }
}

/**
 * 站长切换置顶状态（仅限顶级评论）。
 */
export async function togglePinComment(commentId: number, isOwner: boolean): Promise<TogglePinResult> {
  if (!isOwner) {
    throw new CommentServiceError(403, '无权进行此操作，仅站长可置顶评论')
  }

  const comment = await db
    .select({
      id: comments.id,
      parentId: comments.parentId,
      isPinned: comments.isPinned,
      deletedAt: comments.deletedAt,
    })
    .from(comments)
    .where(eq(comments.id, commentId))
    .get()

  if (!comment) {
    throw new CommentServiceError(404, '评论不存在')
  }

  if (comment.deletedAt) {
    throw new CommentServiceError(400, '已被删除的评论无法置顶')
  }

  if (comment.parentId !== null) {
    throw new CommentServiceError(400, '只有顶级评论可以置顶')
  }

  const nextPinned = !comment.isPinned
  await db
    .update(comments)
    .set({
      isPinned: nextPinned,
      updatedAt: new Date(),
    })
    .where(eq(comments.id, commentId))

  return { id: comment.id, isPinned: nextPinned }
}

/**
 * 站长软删除评论。
 */
export async function softDeleteCommentByOwner(commentId: number, isOwner: boolean): Promise<DeleteCommentResult> {
  if (!isOwner) {
    throw new CommentServiceError(403, '无权进行此操作，仅站长可删除评论')
  }

  const comment = await db
    .select({
      id: comments.id,
      deletedAt: comments.deletedAt,
    })
    .from(comments)
    .where(eq(comments.id, commentId))
    .get()

  if (!comment) {
    throw new CommentServiceError(404, '评论不存在')
  }

  if (comment.deletedAt) {
    return { success: true }
  }

  await db.update(comments).set(buildSoftDeletePatch()).where(eq(comments.id, commentId))

  return { success: true }
}

/**
 * 使用邮件删除 Token 查询确认信息（GET 只读接口，不执行任何写操作）。
 */
export async function getCommentDeletePreviewByToken(token: string): Promise<CommentDeletePreview> {
  if (!token || token.trim() === '') {
    throw new CommentServiceError(400, '缺少删除凭证')
  }

  const hashed = hashToken(token)
  const comment = await db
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
    .where(and(eq(comments.deleteTokenHash, hashed), isNull(comments.deletedAt)))
    .get()

  if (!comment) {
    throw new CommentServiceError(404, '删除凭证无效、已使用或评论已被删除')
  }

  if (
    !comment.tokenExpiresAt ||
    Number.isNaN(comment.tokenExpiresAt.getTime()) ||
    comment.tokenExpiresAt < new Date()
  ) {
    throw new CommentServiceError(400, '删除凭证已过期或无效')
  }

  // 根据 targetKey 查找文章标题和 slug
  const allPosts = await getAllBlogPostMetadata()
  const matchedPost = allPosts.find((p) => resolvePostCommentKey(p) === comment.targetKey)

  const snippet = comment.content.length > 80 ? `${comment.content.slice(0, 80)}...` : comment.content

  return {
    id: comment.id,
    articleTitle: matchedPost?.title || '未知文章',
    articleSlug: matchedPost?.slug || '',
    authorName: comment.authorName,
    contentSnippet: snippet,
    createdAt: comment.createdAt.toISOString(),
  }
}

/**
 * 使用邮件删除 Token 确认执行软删除（POST 写入操作）。
 */
export async function confirmDeleteCommentByToken(token: string): Promise<DeleteCommentResult> {
  if (!token || token.trim() === '') {
    throw new CommentServiceError(400, '缺少删除凭证')
  }

  const hashed = hashToken(token)
  const comment = await db
    .select({
      id: comments.id,
      tokenExpiresAt: comments.tokenExpiresAt,
      deletedAt: comments.deletedAt,
    })
    .from(comments)
    .where(and(eq(comments.deleteTokenHash, hashed), isNull(comments.deletedAt)))
    .get()

  if (!comment) {
    throw new CommentServiceError(404, '删除凭证无效、已使用或评论已被删除')
  }

  if (
    !comment.tokenExpiresAt ||
    Number.isNaN(comment.tokenExpiresAt.getTime()) ||
    comment.tokenExpiresAt < new Date()
  ) {
    throw new CommentServiceError(400, '删除凭证已过期或无效')
  }

  await db.update(comments).set(buildSoftDeletePatch()).where(eq(comments.id, comment.id))

  return { success: true }
}

// ---------------------------------------------------------------------------
// 站长后台评论管理
// ---------------------------------------------------------------------------

interface AdminCommentRow {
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

type PostLookup = Map<string, { title: string; slug: string }>

async function loadPostLookup(): Promise<PostLookup> {
  const posts = await getAllBlogPostMetadata()
  const lookup: PostLookup = new Map()
  for (const post of posts) {
    lookup.set(resolvePostCommentKey(post), { title: post.title, slug: post.slug })
  }
  return lookup
}

function canRestoreComment(row: { deletedAt: Date | null; content: string }): boolean {
  return Boolean(row.deletedAt && row.content.trim().length > 0)
}

/** 批量补齐回复数与被回复对象，组装后台评论视图。 */
async function hydrateAdminComments(rows: AdminCommentRow[], postLookup: PostLookup): Promise<AdminCommentItem[]> {
  if (rows.length === 0) return []

  const topIds = rows.filter((row) => row.parentId === null).map((row) => row.id)
  const replyCountMap = new Map<number, number>()
  if (topIds.length > 0) {
    const counted = await db
      .select({ parentId: comments.parentId, count: sql<number>`count(*)` })
      .from(comments)
      .where(inArray(comments.parentId, topIds))
      .groupBy(comments.parentId)
    for (const item of counted) {
      if (item.parentId !== null) replyCountMap.set(item.parentId, Number(item.count))
    }
  }

  const replyTargetIds = Array.from(
    new Set(rows.flatMap((row) => (row.parentId === null ? [] : [row.replyToId ?? row.parentId]))),
  )
  const replyTargetMap = new Map<number, { id: string; name: string }>()
  if (replyTargetIds.length > 0) {
    const targets = await db
      .select({ id: comments.id, authorId: user.id, authorName: user.name })
      .from(comments)
      .innerJoin(user, eq(comments.userId, user.id))
      .where(inArray(comments.id, replyTargetIds))
    for (const target of targets) {
      replyTargetMap.set(target.id, { id: target.authorId, name: target.authorName })
    }
  }

  return rows.map((row) => {
    const post = postLookup.get(row.targetKey)
    const isDeleted = Boolean(row.deletedAt)
    return {
      id: row.id,
      targetKey: row.targetKey,
      postTitle: post?.title ?? row.targetKey,
      postSlug: post?.slug ?? '',
      parentId: row.parentId,
      replyToId: row.replyToId,
      replyToUser: row.parentId === null ? null : (replyTargetMap.get(row.replyToId ?? row.parentId) ?? null),
      author: {
        id: row.authorId,
        name: row.authorName,
        email: row.authorEmail,
        image: row.authorImage,
        isOwner: isSiteAdmin({ email: row.authorEmail, emailVerified: row.authorEmailVerified }),
      },
      content: row.content,
      isPinned: !isDeleted && row.parentId === null && row.isPinned,
      deleted: isDeleted,
      deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
      canRestore: canRestoreComment(row),
      replyCount: row.parentId === null ? (replyCountMap.get(row.id) ?? 0) : 0,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }
  })
}

function buildAdminFilterConditions(query: Omit<AdminCommentListQuery, 'status' | 'page'>): SQL[] {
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

/**
 * 后台评论列表：状态计数随文章、层级、关键词筛选联动，分页固定每页 20 条。
 */
export async function getAdminCommentList(query: AdminCommentListQuery): Promise<AdminCommentList> {
  const filters = buildAdminFilterConditions(query)
  const page = Math.max(1, Math.floor(query.page) || 1)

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

  const counts: AdminCommentStatusCounts = {
    active: Number(countRow?.active ?? 0),
    pinned: Number(countRow?.pinned ?? 0),
    deleted: Number(countRow?.deleted ?? 0),
    all: Number(countRow?.all ?? 0),
  }
  const total = counts[query.status]
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_COMMENT_PAGE_SIZE))

  const statusCondition = buildAdminStatusCondition(query.status)
  const rows: AdminCommentRow[] = await db
    .select(adminCommentSelection)
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(and(...filters, ...(statusCondition ? [statusCondition] : [])))
    .orderBy(desc(comments.createdAt), desc(comments.id))
    .limit(ADMIN_COMMENT_PAGE_SIZE)
    .offset((page - 1) * ADMIN_COMMENT_PAGE_SIZE)

  const postLookup = await loadPostLookup()
  const grouped = await db
    .select({ targetKey: comments.targetKey, count: sql<number>`count(*)` })
    .from(comments)
    .groupBy(comments.targetKey)

  const posts: AdminCommentPostOption[] = grouped
    .map((item) => {
      const post = postLookup.get(item.targetKey)
      return {
        targetKey: item.targetKey,
        title: post?.title ?? item.targetKey,
        slug: post?.slug ?? '',
        count: Number(item.count),
      }
    })
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, 'zh-CN'))

  return {
    items: await hydrateAdminComments(rows, postLookup),
    total,
    page,
    pageSize: ADMIN_COMMENT_PAGE_SIZE,
    totalPages,
    counts,
    posts,
  }
}

/**
 * 根据任意评论定位所在楼层，返回顶级评论与全部平铺回复（含软删原正文）。
 */
export async function getAdminCommentThread(commentId: number): Promise<AdminCommentThread> {
  const target = await db
    .select({ id: comments.id, parentId: comments.parentId })
    .from(comments)
    .where(eq(comments.id, commentId))
    .get()
  if (!target) throw new CommentServiceError(404, '评论不存在')

  const rootId = target.parentId ?? target.id
  const rootRow: AdminCommentRow | undefined = await db
    .select(adminCommentSelection)
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(eq(comments.id, rootId))
    .get()
  if (!rootRow) throw new CommentServiceError(404, '所在楼层的顶级评论不存在')

  const replyRows: AdminCommentRow[] = await db
    .select(adminCommentSelection)
    .from(comments)
    .innerJoin(user, eq(comments.userId, user.id))
    .where(eq(comments.parentId, rootId))
    .orderBy(asc(comments.createdAt), asc(comments.id))

  const postLookup = await loadPostLookup()
  const [root, ...replies] = await hydrateAdminComments([rootRow, ...replyRows], postLookup)

  return {
    targetKey: root.targetKey,
    postTitle: root.postTitle,
    postSlug: root.postSlug,
    focusId: commentId,
    root,
    replies,
  }
}

/**
 * 恢复软删除评论（不自动恢复置顶）。历史上已清空正文的记录无法恢复。
 */
export async function restoreComment(commentId: number): Promise<RestoreCommentResult> {
  const comment = await db
    .select({ id: comments.id, content: comments.content, deletedAt: comments.deletedAt })
    .from(comments)
    .where(eq(comments.id, commentId))
    .get()
  if (!comment) throw new CommentServiceError(404, '评论不存在')
  if (!comment.deletedAt) return { id: comment.id, restored: false }
  if (comment.content.trim() === '') {
    throw new CommentServiceError(400, '该评论的正文已在历史删除中清空，无法恢复')
  }

  await db.update(comments).set({ deletedAt: null, updatedAt: new Date() }).where(eq(comments.id, commentId))
  return { id: comment.id, restored: true }
}

/**
 * 彻底删除单条评论：顶级评论级联删除全部回复；回复先解除同楼层对它的 replyToId 引用。
 */
export async function hardDeleteComment(commentId: number): Promise<HardDeleteCommentResult> {
  return db.transaction(async (tx) => {
    const comment = await tx
      .select({ id: comments.id, parentId: comments.parentId })
      .from(comments)
      .where(eq(comments.id, commentId))
      .get()
    if (!comment) throw new CommentServiceError(404, '评论不存在')

    if (comment.parentId === null) {
      const cascaded = await tx.delete(comments).where(eq(comments.parentId, comment.id)).returning({ id: comments.id })
      await tx.delete(comments).where(eq(comments.id, comment.id))
      return { deletedCount: cascaded.length + 1, cascadedReplyCount: cascaded.length }
    }

    await tx.update(comments).set({ replyToId: null }).where(eq(comments.replyToId, comment.id))
    await tx.delete(comments).where(eq(comments.id, comment.id))
    return { deletedCount: 1, cascadedReplyCount: 0 }
  })
}

function normalizeBatchIds(ids: number[]): number[] {
  const unique = Array.from(new Set(ids.filter((id) => Number.isInteger(id) && id > 0)))
  if (unique.length === 0) throw new CommentServiceError(400, '请至少选择一条评论')
  if (unique.length > ADMIN_COMMENT_BATCH_LIMIT) {
    throw new CommentServiceError(400, `单次最多处理 ${ADMIN_COMMENT_BATCH_LIMIT} 条评论`)
  }
  return unique
}

/**
 * 批量删除评论。soft 仅标记未删除记录并保留正文；hard 在事务内级联删除所选顶级评论的全部回复。
 */
export async function batchDeleteComments(rawIds: number[], mode: 'soft' | 'hard'): Promise<BatchDeleteCommentsResult> {
  const ids = normalizeBatchIds(rawIds)

  if (mode === 'soft') {
    const affected = await db
      .update(comments)
      .set(buildSoftDeletePatch())
      .where(and(inArray(comments.id, ids), isNull(comments.deletedAt)))
      .returning({ id: comments.id })
    return { mode: 'soft', affectedCount: affected.length }
  }

  const result = await db.transaction(async (tx) => {
    const selected = await tx
      .select({ id: comments.id, parentId: comments.parentId })
      .from(comments)
      .where(inArray(comments.id, ids))
    if (selected.length === 0) throw new CommentServiceError(404, '所选评论不存在或已被删除')

    const selectedIds = selected.map((item) => item.id)
    const topIds = selected.filter((item) => item.parentId === null).map((item) => item.id)
    const replyIds = selected.filter((item) => item.parentId !== null).map((item) => item.id)

    let cascadedReplyCount = 0
    if (topIds.length > 0) {
      const cascaded = await tx
        .delete(comments)
        .where(and(inArray(comments.parentId, topIds), notInArray(comments.id, selectedIds)))
        .returning({ id: comments.id })
      cascadedReplyCount = cascaded.length
    }

    if (replyIds.length > 0) {
      await tx.update(comments).set({ replyToId: null }).where(inArray(comments.replyToId, replyIds))
    }

    const removed = await tx.delete(comments).where(inArray(comments.id, selectedIds)).returning({ id: comments.id })
    return { deletedCount: removed.length + cascadedReplyCount, cascadedReplyCount }
  })

  return { mode: 'hard', ...result }
}

/**
 * 站长在后台直接回复：沿用两层平铺规则，不发送通知邮件，也不经过访客频控。
 */
export async function createAdminReply(input: AdminReplyInput): Promise<AdminReplyResult> {
  const trimmed = input.content.trim()
  if (trimmed.length < 1 || trimmed.length > 1000) {
    throw new CommentServiceError(400, '回复内容去除首尾空白后长度需在 1 到 1000 字之间')
  }

  const target = await db
    .select({
      id: comments.id,
      targetKey: comments.targetKey,
      parentId: comments.parentId,
      deletedAt: comments.deletedAt,
    })
    .from(comments)
    .where(eq(comments.id, input.targetId))
    .get()
  if (!target) throw new CommentServiceError(404, '回复的目标评论不存在')
  if (target.deletedAt) throw new CommentServiceError(400, '不能回复已被删除的评论')

  const parentId = target.parentId ?? target.id
  const replyToId = target.parentId === null ? null : target.id
  const now = new Date()

  const [inserted] = await db
    .insert(comments)
    .values({
      targetKey: target.targetKey,
      parentId,
      replyToId,
      userId: input.userId,
      content: trimmed,
      isPinned: false,
      deleteTokenHash: null,
      tokenExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: comments.id })

  return { id: inserted.id, parentId, replyToId }
}
