import type { McpScope } from '@/lib/mcp-auth'
import { getServerPort } from '@/lib/server-port'
import { siteConfig } from '@/site.config'

export const AUTH_BASE_PATH = '/api/auth'
export const AUTH_ORIGIN = new URL(
  process.env.BETTER_AUTH_URL?.trim() ||
    (process.env.NODE_ENV === 'production' ? siteConfig.url : `http://localhost:${getServerPort(true)}`),
).origin
export const MCP_ISSUER = new URL(AUTH_BASE_PATH, AUTH_ORIGIN).href
export const MCP_RESOURCE = new URL('/api/mcp', AUTH_ORIGIN).href
export const MCP_LOGIN_PAGE = '/oauth/mcp/login'
export const MCP_CONSENT_PAGE = '/oauth/mcp/consent'
export const MCP_SCOPES: McpScope[] = ['posts:read', 'posts:write', 'posts:publish', 'posts:delete', 'offline_access']
