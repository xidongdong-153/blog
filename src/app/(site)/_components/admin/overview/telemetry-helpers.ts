import type { StatusPillTone } from '@/app/(site)/_components/admin/ui/status-pill'
import type { AdminTelemetrySnapshot } from '@/server/modules/admin/admin.types'
import type { ApiResponse } from '@/server/shared/response'

export interface RttSample {
  latencyMs: number
  checkedAt: string
  status: 'connected' | 'error'
}

export function getTelemetryOverall(snapshot: AdminTelemetrySnapshot): { tone: StatusPillTone; label: string } {
  if (snapshot.db.status !== 'connected') {
    return { tone: 'error', label: '异常降级' }
  }
  if (
    snapshot.db.latencyMs >= 500 ||
    snapshot.pipelines.aiText.status === 'needs_check' ||
    !snapshot.pipelines.aiText.masterKeyConfigured
  ) {
    return { tone: 'warn', label: '需要留意' }
  }
  return { tone: 'ok', label: '运行正常' }
}

export function getDbRttBadge(db: AdminTelemetrySnapshot['db']): { tone: StatusPillTone; label: string } {
  if (db.status !== 'connected' || db.latencyMs < 0) {
    return { tone: 'error', label: '连接异常' }
  }
  if (db.latencyMs >= 500) {
    return { tone: 'warn', label: '延迟偏高' }
  }
  if (db.latencyMs >= 150) {
    return { tone: 'warn', label: '响应较慢' }
  }
  return { tone: 'ok', label: '连接正常' }
}

export function getAiTextStatusMeta(aiText: AdminTelemetrySnapshot['pipelines']['aiText']): {
  tone: StatusPillTone
  label: string
} {
  if (aiText.status === 'ready') {
    return { tone: 'ok', label: '模型就绪' }
  }
  if (aiText.status === 'needs_check') {
    return { tone: 'warn', label: '待验活' }
  }
  return { tone: 'muted', label: '未配置密钥' }
}

export function formatUptime(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(seconds))
  const d = Math.floor(safeSeconds / (3600 * 24))
  const h = Math.floor((safeSeconds % (3600 * 24)) / 3600)
  const m = Math.floor((safeSeconds % 3600) / 60)
  const s = safeSeconds % 60

  if (d > 0) return `${d} 天 ${h} 小时 ${m} 分`
  if (h > 0) return `${h} 小时 ${m} 分`
  if (m > 0) return `${m} 分`
  return `${s} 秒`
}

export function getMemoryRatioPercent(memory: { heapUsedMb: number; rssMb: number }): number {
  if (memory.rssMb <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((memory.heapUsedMb / memory.rssMb) * 100)))
}

export function extractHostname(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) return '默认端点'
  try {
    return new URL(trimmed).host || trimmed
  } catch {
    return trimmed
  }
}

export async function fetchTelemetrySnapshot(): Promise<AdminTelemetrySnapshot> {
  const response = await fetch('/api/admin/telemetry', { cache: 'no-store' })
  const payload = (await response.json().catch(() => null)) as ApiResponse<AdminTelemetrySnapshot> | null

  if (!response.ok || !payload?.success || !payload.data) {
    throw new Error(payload?.error || `遥测探活失败（HTTP ${response.status}）`)
  }

  return payload.data
}
