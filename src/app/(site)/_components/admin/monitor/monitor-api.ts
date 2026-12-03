import type {
  AdminHealthCheckRunResult,
  AdminPresenceClearResult,
  AdminPresenceMonitorData,
  HealthCheckHistoryData,
  HealthCheckPurgeResult,
  HealthHistoryDays,
  VisitorDailyTrends,
  VisitorTrendDays,
} from '@/server/modules/monitor/monitor.types'
import type { ApiResponse } from '@/server/shared/response'

async function parseApiResponse<T>(response: Response, fallbackError: string): Promise<T> {
  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null
  if (!response.ok || !payload?.success || payload.data === undefined) {
    throw new Error(payload?.error || `${fallbackError}（HTTP ${response.status}）`)
  }
  return payload.data
}

export async function fetchAdminPresence(): Promise<AdminPresenceMonitorData> {
  const response = await fetch('/api/admin/monitor/presence', { cache: 'no-store' })
  return parseApiResponse<AdminPresenceMonitorData>(response, '读取 Mac 实时活动失败')
}

export async function patchAdminPresenceSettings(publicEnabled: boolean): Promise<AdminPresenceMonitorData> {
  const response = await fetch('/api/admin/monitor/presence/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ publicEnabled }),
  })
  return parseApiResponse<AdminPresenceMonitorData>(response, '更新活动公开开关失败')
}

export async function deleteAdminPresenceSnapshot(): Promise<AdminPresenceClearResult> {
  const response = await fetch('/api/admin/monitor/presence/snapshot', {
    method: 'DELETE',
  })
  return parseApiResponse<AdminPresenceClearResult>(response, '清除活动快照失败')
}

export async function fetchVisitorTrends(days: VisitorTrendDays): Promise<VisitorDailyTrends> {
  const response = await fetch(`/api/admin/monitor/visitors/trends?days=${days}`, { cache: 'no-store' })
  return parseApiResponse<VisitorDailyTrends>(response, '读取访客趋势失败')
}

export async function fetchHealthHistory(days: HealthHistoryDays, limit = 50): Promise<HealthCheckHistoryData> {
  const response = await fetch(`/api/admin/monitor/health/history?days=${days}&limit=${limit}`, { cache: 'no-store' })
  return parseApiResponse<HealthCheckHistoryData>(response, '读取健康检查历史失败')
}

export async function triggerHealthCheck(days: HealthHistoryDays = 7): Promise<AdminHealthCheckRunResult> {
  const response = await fetch(`/api/admin/monitor/health/check?days=${days}`, {
    method: 'POST',
  })
  return parseApiResponse<AdminHealthCheckRunResult>(response, '执行健康检查落库失败')
}

export async function purgeHealthHistory(olderThanDays: number): Promise<HealthCheckPurgeResult> {
  const response = await fetch('/api/admin/monitor/health/history', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ olderThanDays }),
  })
  return parseApiResponse<HealthCheckPurgeResult>(response, '清理历史健康日志失败')
}
