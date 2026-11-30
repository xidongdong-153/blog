import type { Metadata } from 'next'
import type { McpOAuthSearchParams } from '../oauth-query'
import { headers } from 'next/headers'
import { McpAuthorizationPanel } from '@/app/(site)/_components/mcp/mcp-authorization-panel'
import { getMcpConsentRequest } from '@/server/modules/auth/mcp-auth-ui'
import { toMcpOAuthQuery } from '../oauth-query'

export const metadata: Metadata = { title: '确认 MCP 授权' }

export default async function McpConsentPage({ searchParams }: { searchParams: Promise<McpOAuthSearchParams> }) {
  const [requestHeaders, params] = await Promise.all([headers(), searchParams])
  const request = await getMcpConsentRequest(requestHeaders, toMcpOAuthQuery(params))
  return <McpAuthorizationPanel request={request} step="consent" />
}
