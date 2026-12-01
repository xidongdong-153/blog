import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { AdminOverview } from '@/app/(site)/_components/admin/overview/admin-overview'
import { getAdminDashboardData } from '@/server/modules/admin/admin.service'
import { getSession, isSiteAdmin } from '@/server/modules/auth/auth.service'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '总览',
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
}

/**
 * 站长管理后台总览分诊页（Server Component）。
 * 未登录或非站长访问返回 404。
 */
export default async function AdminDashboardPage() {
  const reqHeaders = await headers()
  const session = await getSession(reqHeaders)

  if (!session?.user?.id || !isSiteAdmin(session.user)) {
    notFound()
  }

  const dashboardData = await getAdminDashboardData(session.user)

  return <AdminOverview data={dashboardData} />
}
