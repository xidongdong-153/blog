import type { DbExecutor } from '@/server/infra/db/client'
import { and, count, desc, eq, ne, sql } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { account, session, user } from '@/server/infra/db/schema/auth'

export interface AdminUserRecordRow {
  id: string
  name: string
  email: string
  emailVerified: boolean
  image: string | null
  createdAt: Date
  updatedAt: Date
}

export interface UserAccountRow {
  id: string
  providerId: string
  accountId: string
  scope: string | null
  createdAt: Date
  updatedAt: Date
}

export interface UserSessionRow {
  id: string
  ipAddress: string | null
  userAgent: string | null
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
}

export interface DeleteUserSessionInput {
  userId: string
  sessionId: string
}

export interface DeleteUserSessionsExceptInput {
  userId: string
  excludeSessionId: string
}

export function listAllAdminUsers(db: DbExecutor = defaultDb): Promise<AdminUserRecordRow[]> {
  return db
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
    .orderBy(desc(user.createdAt), desc(user.id))
}

export async function findUserById(
  userId: string,
  db: DbExecutor = defaultDb,
): Promise<AdminUserRecordRow | undefined> {
  const [row] = await db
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
  return row
}

export async function deleteUserById(userId: string, db: DbExecutor = defaultDb): Promise<number> {
  const deleted = await db.delete(user).where(eq(user.id, userId)).returning({ id: user.id })
  return deleted.length
}

export function listDistinctAccountProviders(
  db: DbExecutor = defaultDb,
): Promise<Array<{ userId: string; providerId: string }>> {
  return db
    .select({
      userId: account.userId,
      providerId: account.providerId,
    })
    .from(account)
    .groupBy(account.userId, account.providerId)
}

export function listUserAccountsByUserId(userId: string, db: DbExecutor = defaultDb): Promise<UserAccountRow[]> {
  return db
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
    .orderBy(desc(account.createdAt))
}

export async function deleteAccountsByUserId(userId: string, db: DbExecutor = defaultDb): Promise<number> {
  const deleted = await db.delete(account).where(eq(account.userId, userId)).returning({ id: account.id })
  return deleted.length
}

export function listUserSessionStats(
  nowMs: number,
  db: DbExecutor = defaultDb,
): Promise<Array<{ userId: string; total: number; active: number }>> {
  return db
    .select({
      userId: session.userId,
      total: count(),
      active: sql<number>`coalesce(sum(case when ${session.expiresAt} > ${nowMs} then 1 else 0 end), 0)`,
    })
    .from(session)
    .groupBy(session.userId)
}

export function listUserSessionsByUserId(userId: string, db: DbExecutor = defaultDb): Promise<UserSessionRow[]> {
  return db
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
    .orderBy(desc(session.createdAt))
}

export async function deleteUserSessionById(
  input: DeleteUserSessionInput,
  db: DbExecutor = defaultDb,
): Promise<number> {
  const deleted = await db
    .delete(session)
    .where(and(eq(session.id, input.sessionId), eq(session.userId, input.userId)))
    .returning({ id: session.id })
  return deleted.length
}

export async function deleteUserSessionsExcept(
  input: DeleteUserSessionsExceptInput,
  db: DbExecutor = defaultDb,
): Promise<number> {
  const deleted = await db
    .delete(session)
    .where(and(eq(session.userId, input.userId), ne(session.id, input.excludeSessionId)))
    .returning({ id: session.id })
  return deleted.length
}

export async function deleteSessionsByUserId(userId: string, db: DbExecutor = defaultDb): Promise<number> {
  const deleted = await db.delete(session).where(eq(session.userId, userId)).returning({ id: session.id })
  return deleted.length
}
