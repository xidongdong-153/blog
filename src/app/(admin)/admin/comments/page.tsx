import type { Metadata } from 'next'
import type { AdminCommentStatus, AdminCommentType } from '@/server/modules/comments/comments.types'
import { AdminCommentListView } from '@/app/(site)/_components/admin/comments/comment-list'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { getAdminCommentList } from '@/server/modules/comments/comments.service'

export const metadata: Metadata = { title: '评论管理' }

const VALID_STATUSES = new Set<AdminCommentStatus>(['active', 'pinned', 'deleted', 'all'])
const VALID_TYPES = new Set<AdminCommentType>(['all', 'top', 'reply'])

export default async function AdminCommentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; targetKey?: string; type?: string; q?: string; page?: string }>
}) {
  await requireSiteAdmin()
  const params = await searchParams
  const status: AdminCommentStatus =
    params.status && VALID_STATUSES.has(params.status as AdminCommentStatus)
      ? (params.status as AdminCommentStatus)
      : 'active'
  const type: AdminCommentType =
    params.type && VALID_TYPES.has(params.type as AdminCommentType) ? (params.type as AdminCommentType) : 'all'
  const targetKey = (params.targetKey ?? '').trim().slice(0, 240)
  const query = (params.q ?? '').trim().slice(0, 240)
  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1)

  const data = await getAdminCommentList({
    status,
    targetKey: targetKey || undefined,
    type,
    q: query || undefined,
    page,
  })

  return <AdminCommentListView data={data} status={status} targetKey={targetKey} type={type} query={query} />
}
