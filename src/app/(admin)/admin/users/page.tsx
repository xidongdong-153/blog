import type { Metadata } from 'next'
import type { AdminUserRoleFilter } from '@/server/modules/users/users.types'
import { headers } from 'next/headers'
import { AdminUserListView } from '@/app/(site)/_components/admin/users/user-list'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { getSession } from '@/server/modules/auth/auth.service'
import { getAdminUserList } from '@/server/modules/users/users.service'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '用户管理' }

const VALID_ROLES = new Set<AdminUserRoleFilter>(['all', 'admin', 'member'])

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; role?: string; provider?: string; page?: string }>
}) {
  await requireSiteAdmin()
  const [params, currentSession] = await Promise.all([searchParams, getSession(await headers())])

  const role: AdminUserRoleFilter =
    params.role && VALID_ROLES.has(params.role as AdminUserRoleFilter) ? (params.role as AdminUserRoleFilter) : 'all'
  const provider = (params.provider ?? 'all').trim().slice(0, 64) || 'all'
  const query = (params.q ?? '').trim().slice(0, 240)
  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1)

  const data = await getAdminUserList({
    q: query || undefined,
    role,
    provider: provider === 'all' ? undefined : provider,
    page,
    currentUserId: currentSession?.user?.id,
  })

  return <AdminUserListView data={data} role={role} provider={provider} query={query} />
}
