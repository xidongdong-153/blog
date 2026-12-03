import type { DesktopAppId, PresenceAvailability, TerminalDetection, TerminalToolId } from '@/lib/presence'
import type {
  HealthCheckHistoryData,
  HealthCheckHistoryItem,
  HealthCheckHistorySummary,
  HealthCheckPurgeResult,
  HealthHistoryDays,
} from '@/server/modules/system/system-history.service'
import type {
  VisitorDailyTrends,
  VisitorTrendDays,
  VisitorTrendPoint,
} from '@/server/modules/visitors/visitors-analytics.service'

export interface AdminPresenceDesktopAppInfo {
  id: DesktopAppId
  label: string
  icon: string
}

export interface AdminPresenceTerminalToolInfo {
  id: TerminalToolId
  label: string
}

export interface AdminPresenceSnapshotDetail {
  generation: number
  seq: number
  availability: PresenceAvailability
  desktopApp: AdminPresenceDesktopAppInfo | null
  foregroundTool: AdminPresenceTerminalToolInfo | null
  backgroundTools: AdminPresenceTerminalToolInfo[]
  terminalDetection: TerminalDetection
  receivedAt: string
  expiresAt: string
}

export interface AdminPresenceMonitorData {
  publicEnabled: boolean
  readMode: string
  hasSnapshot: boolean
  isExpired: boolean
  remainingMs: number
  effectivePublicStatus: 'active' | 'offline'
  snapshot: AdminPresenceSnapshotDetail | null
  checkedAt: string
}

export interface AdminPresenceClearResult {
  cleared: boolean
  presence: AdminPresenceMonitorData
}

export interface AdminHealthCheckRunResult {
  record: HealthCheckHistoryItem
  summary: HealthCheckHistorySummary
}

export type {
  HealthCheckHistoryData,
  HealthCheckHistoryItem,
  HealthCheckHistorySummary,
  HealthCheckPurgeResult,
  HealthHistoryDays,
  VisitorDailyTrends,
  VisitorTrendDays,
  VisitorTrendPoint,
}
