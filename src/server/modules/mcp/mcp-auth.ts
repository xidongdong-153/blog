import { requireMcpAuth } from '@better-auth/mcp'
import { createResourceServerChallenge } from '@better-auth/oauth-provider'
import { APIError } from 'better-auth/api'
import { auth } from '@/server/modules/auth/auth.config'
import { mcpGrantAllows } from '@/server/modules/auth/mcp-auth-grants'
import { MCP_ISSUER, MCP_RESOURCE, MCP_SCOPES } from '@/server/modules/auth/mcp-auth-settings'

export { MCP_RESOURCE } from '@/server/modules/auth/mcp-auth-settings'

export interface McpPrincipal {
  userId: string
  clientId: string
  scopes: ReadonlySet<string>
  token: string
  expiresAt: number
}

function invalidMcpToken(request: Request) {
  const error = new APIError('UNAUTHORIZED', {
    error: 'invalid_token',
    error_description: 'This MCP authorization is invalid or has been revoked.',
  })
  const challenge = createResourceServerChallenge(error, MCP_RESOURCE, { request, challengeScopes: MCP_SCOPES })
  const headers = new Headers(challenge?.headers)
  headers.set('Cache-Control', 'no-store')
  return Response.json(
    { jsonrpc: '2.0', error: { code: -32000, message: error.message }, id: null },
    { status: 401, headers },
  )
}

export function withMcpAuth(
  request: Request,
  handle: (request: Request, principal: McpPrincipal) => Promise<Response>,
): Promise<Response> {
  return requireMcpAuth(
    auth,
    async (verifiedRequest, claims) => {
      const userId = claims.sub
      const clientId = claims.azp
      const generation = claims.mcp_grant
      const expiresAt = claims.exp
      const token = verifiedRequest.headers.get('authorization')?.trim().split(/\s+/u)[1]
      const scopes = typeof claims.scope === 'string' ? claims.scope.split(' ').filter(Boolean) : []
      if (
        !userId ||
        !token ||
        typeof clientId !== 'string' ||
        claims.client_id !== clientId ||
        typeof generation !== 'string' ||
        typeof expiresAt !== 'number' ||
        claims.aud !== MCP_RESOURCE ||
        !(await mcpGrantAllows(userId, clientId, generation, scopes))
      ) {
        return invalidMcpToken(verifiedRequest)
      }
      return handle(verifiedRequest, { userId, clientId, scopes: new Set(scopes), token, expiresAt })
    },
    { issuer: MCP_ISSUER, resource: MCP_RESOURCE, challengeScopes: MCP_SCOPES },
  )(request)
}
