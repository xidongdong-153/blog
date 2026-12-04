export const SYSTEM_LOG_LEVEL_LABELS = { error: '错误', warn: '警告', info: '信息' } as const
export const SYSTEM_LOG_SOURCE_LABELS = { application: '应用服务', links: '友链', summaries: 'AI 摘要' } as const
export const SYSTEM_LOG_PERIOD_LABELS = { '24h': '最近 24 小时', '7d': '最近 7 天' } as const
export const SYSTEM_LOG_LEVEL_FILTER_LABELS = {
  attention: '错误与警告',
  ...SYSTEM_LOG_LEVEL_LABELS,
  all: '全部级别（含信息）',
} as const
export const SYSTEM_LOG_SOURCE_FILTER_LABELS = { all: '全部来源', ...SYSTEM_LOG_SOURCE_LABELS } as const
export const SYSTEM_LOG_REASON_LABELS = {
  storage_error: '数据库写入异常',
  mail_not_configured: '邮件服务未配置',
  mail_delivery_failed: '邮件投递失败',
  model_not_ready: '文本模型未就绪',
  request_cancelled: '请求已取消',
} as const

export type SystemLogLevel = keyof typeof SYSTEM_LOG_LEVEL_LABELS
export type SystemLogSource = keyof typeof SYSTEM_LOG_SOURCE_LABELS
export type SystemLogReason = keyof typeof SYSTEM_LOG_REASON_LABELS

export interface SystemLogFilters {
  period: keyof typeof SYSTEM_LOG_PERIOD_LABELS
  level: keyof typeof SYSTEM_LOG_LEVEL_FILTER_LABELS
  source: keyof typeof SYSTEM_LOG_SOURCE_FILTER_LABELS
  q: string
}

export const DEFAULT_SYSTEM_LOG_FILTERS: SystemLogFilters = {
  period: '24h',
  level: 'attention',
  source: 'all',
  q: '',
}

export const MAX_SYSTEM_LOG_QUERY_LENGTH = 100

export interface SystemLogCounts {
  total: number
  generated: number
  skipped: number
  disabled: number
  failed: number
}

export interface SystemLogItem {
  id: string
  occurredAt: string
  level: SystemLogLevel
  source: SystemLogSource
  code: string
  summary: string
  outcome: string
  reason: SystemLogReason | null
  method: string | null
  applicationId: number | null
  counts: SystemLogCounts | null
}

export type SystemLogPage =
  | { status: 'not-ready' }
  | {
      status: 'ready'
      items: SystemLogItem[]
      windowStart: string
      windowEnd: string
      hasEvents: boolean
      nextCursor: string | null
    }

export function normalizeSystemLogQuery(value: string): string {
  return value.normalize('NFKC').trim().slice(0, MAX_SYSTEM_LOG_QUERY_LENGTH)
}
