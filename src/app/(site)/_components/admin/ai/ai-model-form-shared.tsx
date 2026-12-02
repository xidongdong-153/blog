import type { StatusPillTone } from '../ui/status-pill'
import { useRef, useState } from 'react'
import { ApiRequestError } from '@/lib/api-error'
import { formatDate } from '@/lib/date'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { StatusPill } from '../ui/status-pill'

interface ModelStatusConfig {
  modelId: string
  hasCredential: boolean
  status: 'needs_check' | 'ready'
}

export function modelStatus(config: ModelStatusConfig | null, masterKeyAvailable: boolean) {
  if (!config?.modelId) return '未配置'
  if (config.status === 'ready' && config.hasCredential && masterKeyAvailable) return '已就绪'
  return '待验证'
}

const statusTones: Record<ReturnType<typeof modelStatus>, StatusPillTone> = {
  未配置: 'muted',
  待验证: 'warn',
  已就绪: 'ok',
}

export function ModelStatusPill({ status }: { status: ReturnType<typeof modelStatus> }) {
  return (
    <StatusPill tone={statusTones[status]} dot>
      {status}
    </StatusPill>
  )
}

export function ModelCheckedAt({ value }: { value: number | string | null }) {
  if (value === null) return '尚未验证'
  const iso = typeof value === 'number' ? new Date(value).toISOString() : value
  return (
    <>
      上次验证{' '}
      <time dateTime={iso}>
        {formatDate(iso)} {iso.slice(11, 16)} UTC
      </time>
    </>
  )
}

export function modelOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim())
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

export function modelServiceUrlError(value: string) {
  if (!value.trim()) return '请填写服务地址。'
  if (!modelOrigin(value)) return '请填写完整的 HTTP 或 HTTPS 服务地址，去掉凭据、查询参数和片段。'
}

export function modelApiKeyError(value: string) {
  if (value && !/^[\x21-\x7E]+$/.test(value)) return 'API Key 含有空格或无效字符。'
}

export function useModelAction<Operation extends string>() {
  const pending = useRef(false)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [conflict, setConflict] = useState(false)

  function clearFeedback() {
    setError('')
    setMessage('')
    setConflict(false)
  }

  async function run(action: Operation, callback: () => Promise<void>) {
    if (pending.current) return false
    pending.current = true
    setOperation(action)
    clearFeedback()
    try {
      await callback()
      return true
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : '操作失败，请稍后重试。')
      setConflict(
        conflict ||
          (cause instanceof ApiRequestError && (cause.status === 409 || cause.code === 'AI_MODEL_CONFIG_NOT_FOUND')),
      )
      return false
    } finally {
      pending.current = false
      setOperation(null)
    }
  }

  return { operation, pending, error, message, conflict, clearFeedback, run, setError, setMessage, setOperation }
}

export function ModelFeedback({
  error,
  message,
  conflicted,
  busy,
  onReload,
}: {
  error: string
  message: string
  conflicted: boolean
  busy: boolean
  onReload: () => void
}) {
  if (error || conflicted) {
    return (
      <AdminCallout tone={conflicted ? 'warn' : 'error'}>
        <p className="wrap-anywhere">{error || '此配置已有更新。请读取最新配置后继续。'}</p>
        {conflicted ? (
          <Button variant="link" size="sm" className="min-h-11 px-0" disabled={busy} onClick={onReload}>
            读取最新配置
          </Button>
        ) : null}
      </AdminCallout>
    )
  }
  return message ? <AdminCallout tone="ok">{message}</AdminCallout> : null
}
