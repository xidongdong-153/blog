import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { headers } from 'next/headers'
import { AdminShell } from '@/app/(site)/_components/admin/shell/admin-shell'
import { getAdminShellData } from '@/server/modules/admin/admin.service'
import { getSession } from '@/server/modules/auth/auth.service'
import { requirePostAdmin } from '@/server/modules/posts/posts-admin'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: false, nocache: true } }

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requirePostAdmin()
  const reqHeaders = await headers()
  const session = await getSession(reqHeaders)
  const shellData = await getAdminShellData(session?.user, reqHeaders)

  return <AdminShell data={shellData}>{children}</AdminShell>
}
