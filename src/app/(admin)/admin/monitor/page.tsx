import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { AdminMonitorView } from '@/app/(site)/_components/admin/overview/admin-monitor-view'
import { getAdminTelemetrySnapshot } from '@/server/modules/admin/admin.service'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { getAdminPresenceMonitorData } from '@/server/modules/monitor/monitor.admin.route'
import { getHealthCheckHistory } from '@/server/modules/system/system-history.service'
import { getVisitorDailyTrends } from '@/server/modules/visitors/visitors-analytics.service'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '实时监控' }

type MonitorTab = 'realtime' | 'presence' | 'visitors' | 'health'

function parseInitialTab(value: string | string[] | undefined): MonitorTab {
  const raw = Array.isArray(value) ? value[0] : value
  if (raw === 'presence' || raw === 'visitors' || raw === 'health') return raw
  return 'realtime'
}

export default async function AdminMonitorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireSiteAdmin()
  const [reqHeaders, resolvedSearchParams] = await Promise.all([headers(), searchParams])

  const [telemetry, presence, visitorTrends, healthHistory] = await Promise.all([
    getAdminTelemetrySnapshot({ reqHeaders }),
    getAdminPresenceMonitorData(),
    getVisitorDailyTrends(7),
    getHealthCheckHistory({ days: 7, limit: 50 }),
  ])

  return (
    <AdminMonitorView
      initialTelemetry={telemetry}
      initialPresence={presence}
      initialVisitorTrends={visitorTrends}
      initialHealthHistory={healthHistory}
      initialTab={parseInitialTab(resolvedSearchParams.tab)}
    />
  )
}
