import type { DbExecutor } from '@/server/infra/db/client'
import { and, desc, eq } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { account, user } from '@/server/infra/db/schema/auth'
import {
  mcpGrant,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from '@/server/infra/db/schema/mcp-auth'

const currentConsent = and(
  eq(oauthConsent.clientId, mcpGrant.clientId),
  eq(oauthConsent.userId, mcpGrant.userId),
  eq(oauthConsent.referenceId, mcpGrant.generation),
)

export interface McpGrantVerificationRow {
  email: string
  emailVerified: boolean
  disabled: boolean | null
  scopes: string
  resources: string | null
}

export interface McpClientGrantRow {
  clientId: string
  name: string | null
  redirectUris: string
  scopes: string
  createdAt: string
  updatedAt: string
}

export interface OAuthClientSummary {
  name: string | null
  disabled: boolean | null
  redirectUris: string
  applicationType: string | null
}

export function listAccountProviderIdsByUserId(
  userId: string,
  db: DbExecutor = defaultDb,
): Promise<Array<{ providerId: string }>> {
  return db.select({ providerId: account.providerId }).from(account).where(eq(account.userId, userId))
}

export async function findAuthUserIdentityById(
  userId: string,
  db: DbExecutor = defaultDb,
): Promise<{ email: string; emailVerified: boolean } | undefined> {
  const [row] = await db
    .select({ email: user.email, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
  return row
}

export async function findMcpGrantByUserAndClient(
  userId: string,
  clientId: string,
  db: DbExecutor = defaultDb,
): Promise<{ generation: string; revokedAt: string | null } | undefined> {
  const [grant] = await db
    .select({ generation: mcpGrant.generation, revokedAt: mcpGrant.revokedAt })
    .from(mcpGrant)
    .where(and(eq(mcpGrant.userId, userId), eq(mcpGrant.clientId, clientId)))
    .limit(1)
  return grant
}

export async function insertMcpGrantIfAbsent(
  input: { userId: string; clientId: string; generation: string },
  db: DbExecutor = defaultDb,
): Promise<void> {
  await db.insert(mcpGrant).values(input).onConflictDoNothing()
}

export async function findMcpGrantVerificationRow(
  input: { userId: string; clientId: string; generation: string },
  db: DbExecutor = defaultDb,
): Promise<McpGrantVerificationRow | undefined> {
  const [grant] = await db
    .select({
      email: user.email,
      emailVerified: user.emailVerified,
      disabled: oauthClient.disabled,
      scopes: oauthConsent.scopes,
      resources: oauthConsent.resources,
    })
    .from(mcpGrant)
    .innerJoin(oauthConsent, currentConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, mcpGrant.clientId))
    .innerJoin(user, eq(user.id, mcpGrant.userId))
    .where(
      and(
        eq(mcpGrant.userId, input.userId),
        eq(mcpGrant.clientId, input.clientId),
        eq(mcpGrant.generation, input.generation),
      ),
    )
    .limit(1)
  return grant
}

export function listMcpClientGrantRows(userId: string, db: DbExecutor = defaultDb): Promise<McpClientGrantRow[]> {
  return db
    .select({
      clientId: mcpGrant.clientId,
      name: oauthClient.name,
      redirectUris: oauthClient.redirectUris,
      scopes: oauthConsent.scopes,
      createdAt: oauthConsent.createdAt,
      updatedAt: oauthConsent.updatedAt,
    })
    .from(mcpGrant)
    .innerJoin(oauthConsent, currentConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, mcpGrant.clientId))
    .where(eq(mcpGrant.userId, userId))
    .orderBy(desc(oauthConsent.updatedAt))
}

export async function rotateMcpGrantRevocation(
  input: { userId: string; clientId: string; generation: string; revokedAt: string },
  db: DbExecutor = defaultDb,
): Promise<void> {
  await db
    .update(mcpGrant)
    .set({ generation: input.generation, revokedAt: input.revokedAt })
    .where(and(eq(mcpGrant.userId, input.userId), eq(mcpGrant.clientId, input.clientId)))
}

export async function deleteOAuthAccessTokensByUserAndClient(
  userId: string,
  clientId: string,
  db: DbExecutor = defaultDb,
): Promise<void> {
  await db
    .delete(oauthAccessToken)
    .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId)))
}

export async function deleteOAuthRefreshTokensByUserAndClient(
  userId: string,
  clientId: string,
  db: DbExecutor = defaultDb,
): Promise<void> {
  await db
    .delete(oauthRefreshToken)
    .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId)))
}

export async function deleteOAuthConsentsByUserAndClient(
  userId: string,
  clientId: string,
  db: DbExecutor = defaultDb,
): Promise<void> {
  await db.delete(oauthConsent).where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
}

export async function findOAuthClientByClientId(
  clientId: string,
  db: DbExecutor = defaultDb,
): Promise<OAuthClientSummary | undefined> {
  const [client] = await db
    .select({
      name: oauthClient.name,
      disabled: oauthClient.disabled,
      redirectUris: oauthClient.redirectUris,
      applicationType: oauthClient.applicationType,
    })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1)
  return client
}
