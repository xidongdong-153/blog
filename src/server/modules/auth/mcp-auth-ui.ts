import type { McpAuthorization, McpInteraction } from '@/lib/mcp-auth'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { eq } from 'drizzle-orm'
import { db } from '@/server/infra/db/client'
import { oauthClient } from '@/server/infra/db/schema/mcp-auth'
import { auth, getAuthSecret } from './auth.config'
import { getSession, isSiteAdmin } from './auth.service'
import {
  getMcpGrant,
  isMcpScope,
  listMcpClientGrants,
  parseStoredStrings,
  revokeMcpClientGrant,
} from './mcp-auth-grants'
import { AUTH_ORIGIN, MCP_ISSUER, MCP_RESOURCE } from './mcp-auth-settings'

function withoutLoopbackPort(uri: string) {
  if (!URL.canParse(uri)) return null
  const url = new URL(uri)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'http:' || !loopback || url.username || url.password || uri.includes('#')) return null
  url.port = ''
  return url.href
}

function hasRegisteredRedirect(uris: string[], uri: string, applicationType: string | null) {
  if (uris.includes(uri)) return true
  if (applicationType === 'web') return false
  const loopback = withoutLoopbackPort(uri)
  return loopback !== null && uris.some((registered) => withoutLoopbackPort(registered) === loopback)
}

async function readSignedRequest(oauthQuery: string) {
  if (!oauthQuery || oauthQuery.length > 32_768 || !(await verifyOAuthQueryParams(oauthQuery, getAuthSecret()))) {
    return null
  }
  const query = new URLSearchParams(oauthQuery)
  const clientId = query.get('client_id')
  const redirectUri = query.get('redirect_uri')
  const scopes = [...new Set(query.get('scope')?.split(' ').filter(Boolean))].filter(isMcpScope)
  const issuedAt = Number(query.get('ba_iat'))
  if (!clientId || !redirectUri || !scopes.length || !Number.isSafeInteger(issuedAt) || issuedAt <= 0) return null
  if (query.getAll('resource').length !== 1 || query.get('resource') !== MCP_RESOURCE) return null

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
  if (
    !client ||
    client.disabled ||
    !hasRegisteredRedirect(parseStoredStrings(client.redirectUris), redirectUri, client.applicationType)
  ) {
    return null
  }
  return {
    oauthQuery,
    clientId,
    clientName: client.name?.trim() || clientId,
    redirectUri,
    scopes,
    issuedAt,
    state: query.get('state'),
    sessionId: query.get('ba_pl'),
  }
}

type SignedMcpRequest = NonNullable<Awaited<ReturnType<typeof readSignedRequest>>>

async function describeInteraction(
  headers: Headers,
  request: SignedMcpRequest,
  requireConsentSession = false,
): Promise<McpInteraction> {
  const session = await getSession(headers)
  const status = !session ? 'signed-out' : isSiteAdmin(session.user) ? 'owner' : 'forbidden'
  if (requireConsentSession && status === 'owner' && request.sessionId !== session?.session.id)
    return { status: 'invalid' }
  return {
    status,
    oauthQuery: request.oauthQuery,
    clientId: request.clientId,
    clientName: request.clientName,
    redirectUri: request.redirectUri,
    scopes: request.scopes,
    email: session?.user.email ?? null,
    providers: {
      github: Boolean(auth.options.socialProviders.github),
      google: Boolean(auth.options.socialProviders.google),
    },
  }
}

export async function getMcpLoginState(headers: Headers, oauthQuery: string): Promise<McpInteraction> {
  const request = await readSignedRequest(oauthQuery)
  return request ? describeInteraction(headers, request) : { status: 'invalid' }
}

export async function getMcpConsentRequest(headers: Headers, oauthQuery: string): Promise<McpInteraction> {
  const request = await readSignedRequest(oauthQuery)
  if (!request?.sessionId) return { status: 'invalid' }
  return describeInteraction(headers, request, true)
}

function isSiteAction(headers: Headers) {
  const origin = headers.get('origin')
  return headers.get('sec-fetch-site') !== 'cross-site' && (!origin || origin === AUTH_ORIGIN)
}

function oauthCallback(uri: string) {
  const url = new URL(uri)
  for (const param of ['code', 'state', 'iss', 'error', 'error_description']) url.searchParams.delete(param)
  return url
}

export async function decideMcpConsent(headers: Headers, oauthQuery: string, accept: boolean): Promise<string | null> {
  if (!isSiteAction(headers)) return null
  const request = await readSignedRequest(oauthQuery)
  if (!request) return null
  if (!accept) {
    const callback = oauthCallback(request.redirectUri)
    callback.searchParams.set('error', 'access_denied')
    callback.searchParams.set('iss', MCP_ISSUER)
    if (request.state) callback.searchParams.set('state', request.state)
    return callback.href
  }

  const session = await getSession(headers)
  if (!session || !isSiteAdmin(session.user) || request.sessionId !== session.session.id) return null
  const grant = await getMcpGrant(session.user.id, request.clientId)
  if (grant?.revokedAt && request.issuedAt <= Date.parse(grant.revokedAt)) return null
  try {
    const result = await auth.api.oauth2Consent({ headers, body: { accept: true, oauth_query: request.oauthQuery } })
    if (result?.url && oauthCallback(result.url).href === oauthCallback(request.redirectUri).href) return result.url
  } catch {
    return null
  }
  return null
}

export async function listMcpAuthorizations(headers: Headers): Promise<McpAuthorization[] | null> {
  const session = await getSession(headers)
  if (!session || !isSiteAdmin(session.user)) return null
  return listMcpClientGrants(session.user.id)
}

export async function revokeMcpAuthorization(headers: Headers, clientId: string): Promise<boolean> {
  if (!clientId || clientId.length > 2048 || !isSiteAction(headers)) return false
  const session = await getSession(headers)
  if (!session || !isSiteAdmin(session.user)) return false
  await revokeMcpClientGrant(session.user.id, clientId)
  return true
}
