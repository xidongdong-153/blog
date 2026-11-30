import type { Metadata } from 'next'
import type { McpOAuthSearchParams } from '../oauth-query'
import { headers } from 'next/headers'
import { McpAuthorizationPanel } from '@/app/(site)/_components/mcp/mcp-authorization-panel'
import { getMcpLoginState } from '@/server/modules/auth/mcp-auth-ui'
import { toMcpOAuthQuery } from '../oauth-query'

export const metadata: Metadata = { title: '登录以授权 MCP' }

export default async function McpLoginPage({ searchParams }: { searchParams: Promise<McpOAuthSearchParams> }) {
  const [requestHeaders, params] = await Promise.all([headers(), searchParams])
  const request = await getMcpLoginState(requestHeaders, toMcpOAuthQuery(params))
  return <McpAuthorizationPanel request={request} step="login" loginFailed={typeof params.error === 'string'} />
}
