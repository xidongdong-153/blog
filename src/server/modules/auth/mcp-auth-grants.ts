import type { McpAuthorization, McpScope } from '@/lib/mcp-auth'
import { randomUUID } from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/server/infra/db/client'
import { user } from '@/server/infra/db/schema/auth'
import {
  mcpGrant,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from '@/server/infra/db/schema/mcp-auth'
import { MCP_RESOURCE, MCP_SCOPES } from './mcp-auth-settings'
import { isSiteAdmin } from './site-admin'

const knownScopes = new Set<string>(MCP_SCOPES)
const currentConsent = and(
  eq(oauthConsent.clientId, mcpGrant.clientId),
  eq(oauthConsent.userId, mcpGrant.userId),
  eq(oauthConsent.referenceId, mcpGrant.generation),
)

export function parseStoredStrings(value: string | null): string[] {
  if (value === null) return []
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed)) return []
  return parsed.filter((item): item is string => typeof item === 'string')
}

export function isMcpScope(value: string): value is McpScope {
  return knownScopes.has(value)
}

export async function isCurrentMcpOwner(userId: string): Promise<boolean> {
  const [account] = await db
    .select({ email: user.email, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
  return isSiteAdmin(account)
}

export async function getMcpGrant(userId: string, clientId: string) {
  const [grant] = await db
    .select({ generation: mcpGrant.generation, revokedAt: mcpGrant.revokedAt })
    .from(mcpGrant)
    .where(and(eq(mcpGrant.userId, userId), eq(mcpGrant.clientId, clientId)))
    .limit(1)
  return grant
}

export async function getOrCreateMcpGrant(userId: string, clientId: string) {
  const existing = await getMcpGrant(userId, clientId)
  if (existing) return existing
  await db.insert(mcpGrant).values({ userId, clientId, generation: randomUUID() }).onConflictDoNothing()
  return await getMcpGrant(userId, clientId)
}

export async function mcpGrantAllows(userId: string, clientId: string, generation: string, scopes: readonly string[]) {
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
    .where(and(eq(mcpGrant.userId, userId), eq(mcpGrant.clientId, clientId), eq(mcpGrant.generation, generation)))
    .limit(1)

  if (!grant || grant.disabled || !isSiteAdmin(grant)) return false
  const allowedScopes = new Set(parseStoredStrings(grant.scopes))
  return (
    parseStoredStrings(grant.resources).includes(MCP_RESOURCE) &&
    scopes.length > 0 &&
    scopes.every((scope) => isMcpScope(scope) && allowedScopes.has(scope))
  )
}

export async function listMcpClientGrants(userId: string): Promise<McpAuthorization[]> {
  const grants = await db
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

  return grants.map(({ name, redirectUris, scopes, ...grant }) => ({
    ...grant,
    clientName: name?.trim() || grant.clientId,
    redirectUris: parseStoredStrings(redirectUris),
    scopes: parseStoredStrings(scopes).filter(isMcpScope),
  }))
}

export async function revokeMcpClientGrant(userId: string, clientId: string) {
  await db.transaction(async (tx) => {
    await tx
      .update(mcpGrant)
      .set({ generation: randomUUID(), revokedAt: new Date().toISOString() })
      .where(and(eq(mcpGrant.userId, userId), eq(mcpGrant.clientId, clientId)))
    await tx
      .delete(oauthAccessToken)
      .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId)))
    await tx
      .delete(oauthRefreshToken)
      .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId)))
    await tx.delete(oauthConsent).where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
  })
}
