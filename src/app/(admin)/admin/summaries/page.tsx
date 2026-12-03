import type { Metadata } from 'next'
import type { AdminSummaryFilter } from '@/server/modules/posts/posts-summaries-admin.service'
import { AdminSummaryListView } from '@/app/(site)/_components/admin/summaries/summary-list'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { getAdminSummaryOverview } from '@/server/modules/posts/posts-summaries-admin.service'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '摘要缓存' }

const VALID_FILTERS = new Set<AdminSummaryFilter>(['all', 'fresh', 'stale', 'missing', 'disabled', 'orphaned'])

export default async function AdminSummariesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>
}) {
  await requireSiteAdmin()
  const params = await searchParams
  const status: AdminSummaryFilter =
    params.status && VALID_FILTERS.has(params.status as AdminSummaryFilter)
      ? (params.status as AdminSummaryFilter)
      : 'all'
  const query = (params.q ?? '').trim().slice(0, 240)

  const data = await getAdminSummaryOverview({
    status,
    q: query || undefined,
  })

  return <AdminSummaryListView data={data} status={status} query={query} />
}
