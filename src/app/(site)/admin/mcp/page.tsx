import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { McpAuthorizations } from '@/app/(site)/_components/admin/mcp/mcp-authorizations'
import { McpResourceCard } from '@/app/(site)/_components/admin/mcp/mcp-resource-card'
import { PageHeader } from '@/app/(site)/_components/site/page-header'
import { MCP_RESOURCE } from '@/server/modules/auth/mcp-auth-settings'
import { listMcpAuthorizations } from '@/server/modules/auth/mcp-auth-ui'

export const metadata: Metadata = { title: 'MCP 授权' }

export default async function AdminMcpPage() {
  const authorizations = await listMcpAuthorizations(await headers())
  if (!authorizations) notFound()

  return (
    <div className="max-w-4xl space-y-8">
      <PageHeader title="MCP 授权" />
      <McpResourceCard address={MCP_RESOURCE} />
      <McpAuthorizations authorizations={authorizations} />
    </div>
  )
}
