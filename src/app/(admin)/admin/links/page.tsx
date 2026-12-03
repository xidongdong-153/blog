import type { Metadata } from 'next'
import type { AdminFriendLinkFilter } from '@/server/modules/links/links.types'
import { LinksManager } from '@/app/(site)/_components/admin/links/links-manager'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { listAdminFriendLinks } from '@/server/modules/links/links.service'

export const metadata: Metadata = { title: '友链管理' }

const VALID_STATUSES = new Set<AdminFriendLinkFilter>(['all', 'pending', 'approved', 'rejected', 'broken'])

export default async function AdminLinksPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string; action?: string }>
}) {
  await requireSiteAdmin()
  const params = await searchParams
  const status: AdminFriendLinkFilter =
    params.status && VALID_STATUSES.has(params.status as AdminFriendLinkFilter)
      ? (params.status as AdminFriendLinkFilter)
      : 'all'
  const query = (params.q ?? '').trim().slice(0, 100)
  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1)
  const actionNew = params.action === 'new'

  const data = await listAdminFriendLinks({ status, q: query || undefined, page })

  return <LinksManager data={data} status={status} query={query} initialActionNew={actionNew} />
}
