import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { mcp } from '@better-auth/mcp'
import { getOAuthProviderState } from '@better-auth/oauth-provider'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { jwt } from 'better-auth/plugins'
import { getOrCreateMcpGrant, isCurrentMcpOwner, mcpGrantAllows } from './mcp-auth-grants'
import { MCP_CONSENT_PAGE, MCP_ISSUER, MCP_LOGIN_PAGE, MCP_RESOURCE, MCP_SCOPES } from './mcp-auth-settings'

export const mcpDisabledAuthPaths = [
  '/token',
  '/oauth2/consent',
  '/oauth2/continue',
  '/oauth2/get-consent',
  '/oauth2/get-consents',
  '/oauth2/update-consent',
  '/oauth2/delete-consent',
  '/oauth2/userinfo',
  '/oauth2/end-session',
  '/oauth2/end-session/confirm',
]

export const mcpAuthorizationPolicy = createAuthMiddleware(async (ctx) => {
  if (ctx.path === '/oauth2/register' && ctx.body?.backchannel_logout_uri !== undefined) {
    throw new APIError('BAD_REQUEST', {
      error: 'invalid_client_metadata',
      error_description: 'Remove backchannel_logout_uri before registering this MCP client.',
    })
  }
  if (ctx.path !== '/oauth2/authorize') return
  // 只填服务地址的客户端一次申请文章管理权限。显式请求的较小范围优先。
  const defaults = { scope: MCP_SCOPES.join(' '), resource: MCP_RESOURCE }
  if (ctx.method === 'POST') return { context: { body: { ...defaults, ...ctx.body } } }
  return { context: { query: { ...defaults, ...ctx.query } } }
})

function invalidGrant() {
  return new APIError('BAD_REQUEST', {
    error: 'invalid_grant',
    error_description: 'This MCP authorization is invalid or has been revoked.',
  })
}

export const mcpAuthPlugins = [
  jwt({ jwt: { issuer: MCP_ISSUER }, disableSettingJwtHeader: true }),
  mcp({
    resource: MCP_RESOURCE,
    scopeExpirations: { 'posts:delete': '5m' },
    scopes: MCP_SCOPES,
    codeExpiresIn: 300,
    accessTokenExpiresIn: 900,
    grantTypes: ['authorization_code', 'refresh_token'],
    refreshTokenReuseInterval: 0,
    loginPage: MCP_LOGIN_PAGE,
    consentPage: MCP_CONSENT_PAGE,
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationRequirePKCE: true,
    clientRegistrationDefaultApplicationType: 'infer',
    clientRegistrationDefaultScopes: MCP_SCOPES,
    clientRegistrationAllowedScopes: MCP_SCOPES,
    clientPrivileges: () => false,
    resourcePrivileges: () => false,
    enforcePerClientResources: true,
    postLogin: {
      page: MCP_LOGIN_PAGE,
      shouldRedirect: async ({ user }) => !(await isCurrentMcpOwner(user.id)),
      consentReferenceId: async ({ user }) => {
        const state = await getOAuthProviderState()
        const clientId = new URLSearchParams(state?.query).get('client_id')
        if (!clientId || !user?.id || !(await isCurrentMcpOwner(user.id))) throw invalidGrant()
        const grant = await getOrCreateMcpGrant(user.id, clientId)
        if (
          !grant ||
          (state?.signedQueryIssuedAt && grant.revokedAt && state.signedQueryIssuedAt <= new Date(grant.revokedAt))
        ) {
          throw invalidGrant()
        }
        return grant.generation
      },
    },
    customTokenResponseFields: async ({ user, grantType, verificationValue }) => {
      if (!user?.id || !(await isCurrentMcpOwner(user.id))) throw invalidGrant()
      if (grantType === 'authorization_code' && !verificationValue?.resource?.includes(MCP_RESOURCE))
        throw invalidGrant()
      return {}
    },
    extensions: [
      {
        claims: {
          accessToken: async ({ user, client, referenceId, scopes }) => {
            if (!user?.id || !referenceId || !(await mcpGrantAllows(user.id, client.clientId, referenceId, scopes))) {
              throw invalidGrant()
            }
            return { mcp_grant: referenceId }
          },
        },
      },
    ],
  }),
  cimd({ metadataProfile: 'mcp-2026-07-28', fetchClientMetadataResource }),
]
