import type {
  AdminUserDetail,
  AdminUserList,
  AdminUserListItem,
  AdminUserOAuthAccount,
  AdminUserRoleFilter,
  AdminUserSessionItem,
  DeleteUserResult,
  RevokeAllSessionsResult,
  RevokeSessionResult,
} from './users.types'
import type { AppDatabase } from '@/server/infra/db/client'
import { and, count, desc, eq, ne, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { account, session, user } from '@/server/infra/db/schema/auth'
import { comments } from '@/server/infra/db/schema/comments'
import { isSiteAdmin } from '@/server/modules/auth/site-admin'

const ADMIN_USER_PAGE_SIZE = 20

export type UserServiceErrorStatus = 400 | 403 | 404

export class UserServiceError extends Error {
  readonly statusCode: UserServiceErrorStatus
  readonly code: string

  constructor(statusCode: UserServiceErrorStatus, message: string, code = 'USER_OPERATION_FAILED') {
    super(message)
    this.statusCode = statusCode
    this.code = code
    this.name = 'UserServiceError'
  }
}

/** 将 User-Agent 解析为紧凑可读的“客户端 · 系统”标签，避免在后台列表中展示冗长原始串。 */
export function parseUserAgentSummary(userAgent: string | null | undefined): string {
  const ua = userAgent?.trim()
  if (!ua) return '未知客户端'

  let browser = '未知浏览器'
  if (/Edg\//i.test(ua)) browser = 'Edge'
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera'
  else if (/Firefox\//i.test(ua)) browser = 'Firefox'
  else if (/Chrome\/|CriOS\//i.test(ua)) browser = 'Chrome'
  else if (/Safari\//i.test(ua)) browser = 'Safari'
  else if (/curl\//i.test(ua)) browser = 'curl'
  else if (/bot|spider|crawl/i.test(ua)) browser = 'Bot'

  let os = ''
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS'
  else if (/Android/i.test(ua)) os = 'Android'
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS'
  else if (/Windows/i.test(ua)) os = 'Windows'
  else if (/Linux/i.test(ua)) os = 'Linux'

  return os ? `${browser} · ${os}` : browser
}

export interface AdminUserListQuery {
  q?: string
  role?: AdminUserRoleFilter
  provider?: string
  page?: number
  currentUserId?: string
}

export async function getAdminUserList(
  options: AdminUserListQuery = {},
  database: AppDatabase = defaultDb,
): Promise<AdminUserList> {
  const nowMs = Date.now()
  const [userRows, accountRows, sessionRows, commentRows] = await Promise.all([
    database
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        image: user.image,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      })
      .from(user)
      .orderBy(desc(user.createdAt), desc(user.id)),
    database
      .selectDistinct({
        userId: account.userId,
        providerId: account.providerId,
      })
      .from(account),
    database
      .select({
        userId: session.userId,
        total: count(),
        active: sql<number>`coalesce(sum(case when ${session.expiresAt} > ${nowMs} then 1 else 0 end), 0)`,
      })
      .from(session)
      .groupBy(session.userId),
    database
      .select({
        userId: comments.userId,
        total: count(),
      })
      .from(comments)
      .groupBy(comments.userId),
  ])

  const providersByUser = new Map<string, Set<string>>()
  const allProviders = new Set<string>()
  for (const row of accountRows) {
    allProviders.add(row.providerId)
    let set = providersByUser.get(row.userId)
    if (!set) {
      set = new Set<string>()
      providersByUser.set(row.userId, set)
    }
    set.add(row.providerId)
  }

  const sessionStatsByUser = new Map<string, { active: number; total: number }>()
  for (const row of sessionRows) {
    sessionStatsByUser.set(row.userId, {
      active: Number(row.active ?? 0),
      total: Number(row.total ?? 0),
    })
  }

  const commentCountByUser = new Map<string, number>()
  for (const row of commentRows) {
    commentCountByUser.set(row.userId, Number(row.total ?? 0))
  }

  const allItems: AdminUserListItem[] = userRows.map((row) => {
    const isAdmin = isSiteAdmin({ email: row.email, emailVerified: row.emailVerified })
    const sessionStats = sessionStatsByUser.get(row.id) ?? { active: 0, total: 0 }
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      emailVerified: row.emailVerified,
      image: row.image ?? null,
      isAdmin,
      isCurrentUser: Boolean(options.currentUserId && row.id === options.currentUserId),
      providers: Array.from(providersByUser.get(row.id) ?? []).sort(),
      commentCount: commentCountByUser.get(row.id) ?? 0,
      activeSessionCount: sessionStats.active,
      totalSessionCount: sessionStats.total,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }
  })

  const counts = {
    all: allItems.length,
    admin: allItems.filter((item) => item.isAdmin).length,
    member: allItems.filter((item) => !item.isAdmin).length,
  }

  const role = options.role ?? 'all'
  const provider = options.provider?.trim()
  const query = options.q?.trim().toLowerCase()

  const filtered = allItems.filter((item) => {
    if (role === 'admin' && !item.isAdmin) return false
    if (role === 'member' && item.isAdmin) return false
    if (provider && provider !== 'all' && !item.providers.includes(provider)) return false
    if (query) {
      const haystack = `${item.name} ${item.email} ${item.id}`.toLowerCase()
      if (!haystack.includes(query)) return false
    }
    return true
  })

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_USER_PAGE_SIZE))
  const page = Math.min(totalPages, Math.max(1, options.page ?? 1))
  const offset = (page - 1) * ADMIN_USER_PAGE_SIZE

  return {
    items: filtered.slice(offset, offset + ADMIN_USER_PAGE_SIZE),
    total,
    page,
    pageSize: ADMIN_USER_PAGE_SIZE,
    totalPages,
    counts,
    availableProviders: Array.from(allProviders).sort(),
  }
}

export async function getAdminUserDetail(
  userId: string,
  options: { currentUserId?: string; currentSessionId?: string } = {},
  database: AppDatabase = defaultDb,
): Promise<AdminUserDetail> {
  const [target] = await database
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      image: user.image,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)

  if (!target) {
    throw new UserServiceError(404, '用户不存在', 'USER_NOT_FOUND')
  }

  const nowMs = Date.now()
  const [accountRows, sessionRows, commentCountRows] = await Promise.all([
    database
      .select({
        id: account.id,
        providerId: account.providerId,
        accountId: account.accountId,
        scope: account.scope,
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
      })
      .from(account)
      .where(eq(account.userId, userId))
      .orderBy(desc(account.createdAt)),
    database
      .select({
        id: session.id,
        ipAddress: session.ipAddress,
        userAgent: session.userAgent,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        expiresAt: session.expiresAt,
      })
      .from(session)
      .where(eq(session.userId, userId))
      .orderBy(desc(session.createdAt)),
    database.select({ total: count() }).from(comments).where(eq(comments.userId, userId)),
  ])

  const accounts: AdminUserOAuthAccount[] = accountRows.map((row) => ({
    id: row.id,
    providerId: row.providerId,
    accountId: row.accountId,
    scope: row.scope ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))

  const sessions: AdminUserSessionItem[] = sessionRows.map((row) => ({
    id: row.id,
    ipAddress: row.ipAddress ?? null,
    userAgent: row.userAgent ?? null,
    agentSummary: parseUserAgentSummary(row.userAgent),
    isActive: row.expiresAt.getTime() > nowMs,
    isCurrent: Boolean(options.currentSessionId && row.id === options.currentSessionId),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  }))

  const activeSessionCount = sessions.filter((item) => item.isActive).length
  const providers = Array.from(new Set(accounts.map((item) => item.providerId))).sort()
  const isAdmin = isSiteAdmin({ email: target.email, emailVerified: target.emailVerified })

  return {
    user: {
      id: target.id,
      name: target.name,
      email: target.email,
      emailVerified: target.emailVerified,
      image: target.image ?? null,
      isAdmin,
      isCurrentUser: Boolean(options.currentUserId && target.id === options.currentUserId),
      providers,
      commentCount: Number(commentCountRows[0]?.total ?? 0),
      activeSessionCount,
      totalSessionCount: sessions.length,
      createdAt: target.createdAt.toISOString(),
      updatedAt: target.updatedAt.toISOString(),
    },
    accounts,
    sessions,
  }
}

export async function revokeUserSession(
  userId: string,
  sessionId: string,
  actor: { currentSessionId?: string },
  database: AppDatabase = defaultDb,
): Promise<RevokeSessionResult> {
  if (actor.currentSessionId && sessionId === actor.currentSessionId) {
    throw new UserServiceError(400, '不能吊销当前正在使用的站长会话', 'CANNOT_REVOKE_CURRENT_SESSION')
  }

  const [target] = await database.select({ id: user.id }).from(user).where(eq(user.id, userId)).limit(1)
  if (!target) {
    throw new UserServiceError(404, '用户不存在', 'USER_NOT_FOUND')
  }

  const deleted = await database
    .delete(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)))
    .returning({ id: session.id })

  if (deleted.length === 0) {
    throw new UserServiceError(404, '会话不存在或已吊销', 'SESSION_NOT_FOUND')
  }

  return { revoked: true, sessionId, userId }
}

export async function revokeAllUserSessions(
  userId: string,
  actor: { currentUserId?: string; currentSessionId?: string },
  database: AppDatabase = defaultDb,
): Promise<RevokeAllSessionsResult> {
  const [target] = await database
    .select({
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)

  if (!target) {
    throw new UserServiceError(404, '用户不存在', 'USER_NOT_FOUND')
  }

  const isTargetProtectedAdmin =
    isSiteAdmin({ email: target.email, emailVerified: target.emailVerified }) ||
    Boolean(actor.currentUserId && target.id === actor.currentUserId)

  if (isTargetProtectedAdmin && actor.currentSessionId) {
    const deleted = await database
      .delete(session)
      .where(and(eq(session.userId, userId), ne(session.id, actor.currentSessionId)))
      .returning({ id: session.id })

    return {
      userId,
      revokedCount: deleted.length,
      preservedCurrentSession: true,
    }
  }

  const deleted = await database.delete(session).where(eq(session.userId, userId)).returning({ id: session.id })

  return {
    userId,
    revokedCount: deleted.length,
    preservedCurrentSession: false,
  }
}

export async function deleteAdminUser(
  userId: string,
  actor: { currentUserId: string },
  database: AppDatabase = defaultDb,
): Promise<DeleteUserResult> {
  return database.transaction(async (tx) => {
    const [target] = await tx
      .select({
        id: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
      })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1)

    if (!target) {
      throw new UserServiceError(404, '用户不存在', 'USER_NOT_FOUND')
    }

    if (
      isSiteAdmin({ email: target.email, emailVerified: target.emailVerified }) ||
      target.id === actor.currentUserId
    ) {
      throw new UserServiceError(403, '禁止删除站长账号或当前登录账号', 'CANNOT_DELETE_ADMIN')
    }

    const deletedComments = await tx.delete(comments).where(eq(comments.userId, userId)).returning({ id: comments.id })
    const deletedSessions = await tx.delete(session).where(eq(session.userId, userId)).returning({ id: session.id })
    const deletedAccounts = await tx.delete(account).where(eq(account.userId, userId)).returning({ id: account.id })
    await tx.delete(user).where(eq(user.id, userId))

    return {
      deleted: true,
      userId,
      deletedSessions: deletedSessions.length,
      deletedAccounts: deletedAccounts.length,
      deletedComments: deletedComments.length,
    }
  })
}
