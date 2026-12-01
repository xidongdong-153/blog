import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { AdminMonitorView } from '@/app/(site)/_components/admin/overview/admin-monitor-view'
import { getAdminTelemetrySnapshot } from '@/server/modules/admin/admin.service'
import { requirePostAdmin } from '@/server/modules/posts/posts-admin'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '实时监控' }

export default async function AdminMonitorPage() {
  await requirePostAdmin()
  const reqHeaders = await headers()
  const telemetry = await getAdminTelemetrySnapshot({ reqHeaders })

  return <AdminMonitorView initialTelemetry={telemetry} />
}
