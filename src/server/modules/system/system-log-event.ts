import type { SystemLogCounts, SystemLogItem, SystemLogLevel } from '@/lib/system-logs'

export type SystemLogInput =
  | { kind: 'request-error'; method?: string; headersSent: boolean }
  | { kind: 'link-write-failed' }
  | { kind: 'link-notification-failed'; applicationId: number; mailConfigured: boolean }
  | { kind: 'summary-sync-error' }
  | { kind: 'summary-sync-result'; result: SystemLogCounts & { modelReady: boolean }; cancelled: boolean }

type EventFields = Pick<SystemLogItem, 'source' | 'level' | 'code' | 'summary' | 'outcome'> &
  Partial<Pick<SystemLogItem, 'reason' | 'method' | 'applicationId' | 'counts'>>

const HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'CONNECT', 'TRACE'])

function count(value: number): number {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function describeSummarySync(result: SystemLogCounts & { modelReady: boolean }, cancelled: boolean): EventFields {
  const counts = {
    total: count(result.total),
    generated: count(result.generated),
    skipped: count(result.skipped),
    disabled: count(result.disabled),
    failed: count(result.failed),
  }
  const base = { source: 'summaries', counts } as const
  if (cancelled) {
    return {
      ...base,
      code: 'summaries.sync_cancelled',
      level: 'warn',
      reason: 'request_cancelled',
      summary: '摘要同步提前结束',
      outcome: '请求已取消。已处理文章的统计见下方。',
    }
  }
  if (!result.modelReady && counts.skipped > 0) {
    return {
      ...base,
      code: 'summaries.sync_model_not_ready',
      level: 'warn',
      reason: 'model_not_ready',
      summary: '摘要同步跳过',
      outcome: '本次未调用模型，未生成摘要。',
    }
  }
  if (counts.failed > 0) {
    const allFailed = counts.generated === 0
    const level: SystemLogLevel = allFailed ? 'error' : 'warn'
    return {
      ...base,
      code: allFailed ? 'summaries.sync_failed' : 'summaries.sync_partially_failed',
      level,
      summary: allFailed ? '批量摘要生成失败' : `批量摘要同步有 ${counts.failed} 篇失败`,
      outcome: allFailed ? '本次未生成任何摘要。' : '已生成的摘要已写入缓存。',
    }
  }
  return {
    ...base,
    code: counts.generated ? 'summaries.sync_completed' : 'summaries.sync_no_updates',
    level: 'info',
    summary: counts.generated ? '批量摘要同步完成' : '无需要更新的摘要',
    outcome: counts.generated ? '新生成的摘要已写入缓存。' : '本次未调用模型。',
  }
}

/** 通过分支模板挑选可记录的字段。任何原始异常或业务对象都不进入存储。 */
export function describeSystemLog(input: SystemLogInput): EventFields {
  switch (input.kind) {
    case 'request-error':
      return {
        source: 'application',
        code: 'http.request_unhandled',
        level: 'error',
        summary: '服务端请求处理异常',
        outcome: input.headersSent ? '异常发生时响应已经开始。' : '服务端返回 HTTP 500。',
        method: input.method && HTTP_METHODS.has(input.method) ? input.method : null,
      }
    case 'link-write-failed':
      return {
        source: 'links',
        code: 'links.application_write_failed',
        level: 'error',
        summary: '友链申请写入失败',
        outcome: '申请未保存，提交者收到稍后重试的提示。',
        reason: 'storage_error',
      }
    case 'link-notification-failed':
      return {
        source: 'links',
        code: 'links.review_notification_not_sent',
        level: 'warn',
        summary: '待审友链通知未发送',
        outcome: '申请已保存，可以从待审核友链继续处理。',
        reason: input.mailConfigured ? 'mail_delivery_failed' : 'mail_not_configured',
        applicationId:
          Number.isSafeInteger(input.applicationId) && input.applicationId > 0 ? input.applicationId : null,
      }
    case 'summary-sync-error':
      return {
        source: 'summaries',
        code: 'summaries.sync_interrupted',
        level: 'error',
        summary: '摘要批量同步异常中断',
        outcome: '本次操作未返回同步结果。',
      }
    case 'summary-sync-result':
      return describeSummarySync(input.result, input.cancelled)
  }
}
