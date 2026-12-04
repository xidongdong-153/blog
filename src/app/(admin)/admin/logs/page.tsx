import type { Metadata } from 'next'
import type { SystemLogPage } from '@/lib/system-logs'
import { SystemLogsView } from '@/app/(site)/_components/admin/logs/system-logs-view'
import { DEFAULT_SYSTEM_LOG_FILTERS } from '@/lib/system-logs'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { listSystemLogs } from '@/server/modules/system/system-log.service'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '系统日志' }

export default async function AdminLogsPage() {
  await requireSiteAdmin()
  let initialPage: SystemLogPage | null = null
  try {
    initialPage = await listSystemLogs(DEFAULT_SYSTEM_LOG_FILTERS)
  } catch {
    console.warn('[SystemLog] 后台日志读取失败')
  }

  return <SystemLogsView initialPage={initialPage} />
}
