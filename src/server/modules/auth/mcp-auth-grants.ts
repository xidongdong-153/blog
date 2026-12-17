import type { McpAuthorization, McpScope } from '@/lib/mcp-auth'
import type { AppDatabase, DbExecutor } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { db as defaultDb } from '@/server/infra/db/client'
import {
  deleteOAuthAccessTokensByUserAndClient,
  deleteOAuthConsentsByUserAndClient,
  deleteOAuthRefreshTokensByUserAndClient,
  findAuthUserIdentityById,
  findMcpGrantByUserAndClient,
  findMcpGrantVerificationRow,
  insertMcpGrantIfAbsent,
  listMcpClientGrantRows,
  rotateMcpGrantRevocation,
} from './auth.repository'
import { MCP_RESOURCE, MCP_SCOPES } from './mcp-auth-settings'
import { isSiteAdmin } from './site-admin'

const knownScopes = new Set<string>(MCP_SCOPES)

export function parseStoredStrings(value: string | null): string[] {
  if (value === null) return []
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed)) return []
  return parsed.filter((item): item is string => typeof item === 'string')
}

export function isMcpScope(value: string): value is McpScope {
  return knownScopes.has(value)
}

export async function isCurrentMcpOwner(userId: string, database: DbExecutor = defaultDb): Promise<boolean> {
  const account = await findAuthUserIdentityById(userId, database)
  return isSiteAdmin(account)
}

export function getMcpGrant(userId: string, clientId: string, database: DbExecutor = defaultDb) {
  return findMcpGrantByUserAndClient(userId, clientId, database)
}

export async function getOrCreateMcpGrant(userId: string, clientId: string, database: DbExecutor = defaultDb) {
  const existing = await getMcpGrant(userId, clientId, database)
  if (existing) return existing
  await insertMcpGrantIfAbsent({ userId, clientId, generation: randomUUID() }, database)
  return await getMcpGrant(userId, clientId, database)
}

export async function mcpGrantAllows(
  userId: string,
  clientId: string,
  generation: string,
  scopes: readonly string[],
  database: DbExecutor = defaultDb,
) {
  const grant = await findMcpGrantVerificationRow({ userId, clientId, generation }, database)

  if (!grant || grant.disabled || !isSiteAdmin(grant)) return false
  const allowedScopes = new Set(parseStoredStrings(grant.scopes))
  return (
    parseStoredStrings(grant.resources).includes(MCP_RESOURCE) &&
    scopes.length > 0 &&
    scopes.every((scope) => isMcpScope(scope) && allowedScopes.has(scope))
  )
}

export async function listMcpClientGrants(
  userId: string,
  database: DbExecutor = defaultDb,
): Promise<McpAuthorization[]> {
  const grants = await listMcpClientGrantRows(userId, database)

  return grants.map(({ name, redirectUris, scopes, ...grant }) => ({
    ...grant,
    clientName: name?.trim() || grant.clientId,
    redirectUris: parseStoredStrings(redirectUris),
    scopes: parseStoredStrings(scopes).filter(isMcpScope),
  }))
}

export async function revokeMcpClientGrant(userId: string, clientId: string, database: AppDatabase = defaultDb) {
  await database.transaction(async (tx) => {
    await rotateMcpGrantRevocation(
      { userId, clientId, generation: randomUUID(), revokedAt: new Date().toISOString() },
      tx,
    )
    await deleteOAuthAccessTokensByUserAndClient(userId, clientId, tx)
    await deleteOAuthRefreshTokensByUserAndClient(userId, clientId, tx)
    await deleteOAuthConsentsByUserAndClient(userId, clientId, tx)
  })
}
