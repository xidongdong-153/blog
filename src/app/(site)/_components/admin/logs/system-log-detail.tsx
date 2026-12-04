'use client'

import type { StatusPillTone } from '../ui/status-pill'
import type { SystemLogItem, SystemLogLevel } from '@/lib/system-logs'
import { ArrowRight, Copy } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { formatDateTime } from '@/lib/date'
import { SYSTEM_LOG_LEVEL_LABELS, SYSTEM_LOG_REASON_LABELS, SYSTEM_LOG_SOURCE_LABELS } from '@/lib/system-logs'
import { Button } from '../ui/button'
import { SideDrawer } from '../ui/side-drawer'
import { StatusPill } from '../ui/status-pill'
import { Textarea } from '../ui/textarea'

const LEVEL_TONES: Record<SystemLogLevel, StatusPillTone> = { error: 'error', warn: 'warn', info: 'muted' }

export function SystemLogLevelPill({ level }: { level: SystemLogLevel }) {
  return (
    <StatusPill tone={LEVEL_TONES[level]} dot>
      {SYSTEM_LOG_LEVEL_LABELS[level]}
    </StatusPill>
  )
}

function getDetailFields(event: SystemLogItem) {
  const fields = [
    { label: '发生时间', value: `${formatDateTime(event.occurredAt)} UTC`, mono: true },
    { label: '事件编号', value: event.id, mono: true },
    { label: '事件码', value: event.code, mono: true },
    { label: '结果', value: event.outcome },
  ]
  if (event.reason) fields.push({ label: '原因', value: SYSTEM_LOG_REASON_LABELS[event.reason] })
  if (event.method) fields.push({ label: '请求方法', value: event.method, mono: true })
  if (event.applicationId !== null) fields.push({ label: '申请编号', value: `#${event.applicationId}`, mono: true })
  if (event.counts) {
    const { total, generated, skipped, disabled, failed } = event.counts
    fields.push({
      label: '同步统计',
      value: `共 ${total} 篇 · 生成 ${generated} · 跳过 ${skipped} · 停用 ${disabled} · 失败 ${failed}`,
    })
  }
  return fields
}

function getTroubleshootingLink(event: SystemLogItem) {
  if (event.source === 'summaries') {
    return event.reason === 'model_not_ready'
      ? { href: '/admin/ai?tab=models', label: '查看文本模型设置' }
      : { href: '/admin/summaries', label: '查看当前摘要缓存' }
  }
  if (event.applicationId !== null) return { href: '/admin/links?status=pending', label: '查看待审核友链' }
  return null
}

export function SystemLogDetail({
  event,
  open,
  onClose,
}: {
  event: SystemLogItem
  open: boolean
  onClose: () => void
}) {
  const [copyState, setCopyState] = useState<'copied' | 'fallback' | null>(null)
  const copyVersion = useRef(0)
  const fallbackRef = useRef<HTMLTextAreaElement>(null)
  const fallbackId = useId()
  const fields = getDetailFields(event)
  const source = SYSTEM_LOG_SOURCE_LABELS[event.source]
  const link = getTroubleshootingLink(event)
  const copyText = [
    `${SYSTEM_LOG_LEVEL_LABELS[event.level]} · ${source}`,
    event.summary,
    ...fields.map(({ label, value }) => `${label}：${value}`),
  ].join('\n')

  useEffect(() => {
    if (copyState === 'fallback' && open) {
      fallbackRef.current?.focus()
      fallbackRef.current?.select()
    }
  }, [copyState, open])

  function close() {
    copyVersion.current++
    setCopyState(null)
    onClose()
  }

  async function copySummary() {
    const version = ++copyVersion.current
    setCopyState(null)
    try {
      await navigator.clipboard.writeText(copyText)
      if (copyVersion.current === version) setCopyState('copied')
    } catch {
      if (copyVersion.current === version) setCopyState('fallback')
    }
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) close()
      }}
      title="日志详情"
      width="lg"
      className="max-sm:max-w-none"
      footer={
        <>
          <span role="status" className="me-auto text-xs text-muted-foreground">
            {copyState === 'copied' ? '已复制脱敏摘要' : null}
          </span>
          <Button onClick={copySummary}>
            <Copy aria-hidden="true" />
            复制脱敏摘要
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <SystemLogLevelPill level={event.level} />
            {source}
          </div>
          <h3 className="mt-2 text-lg font-semibold tracking-tight text-foreground">{event.summary}</h3>
        </div>
        <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-3 border-t border-hair pt-4 text-sm">
          {fields.map(({ label, value, mono }) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className={mono ? 'font-mono text-xs leading-5 wrap-anywhere' : 'min-w-0 wrap-anywhere'}>{value}</dd>
            </div>
          ))}
        </dl>
        {link ? (
          <Button asChild variant="link" size="sm" className="px-0">
            <Link href={link.href} onClick={close}>
              {link.label}
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
        {event.source === 'application' ? (
          <p className="border-t border-hair pt-4 text-sm text-muted-foreground">
            用发生时间和事件编号在服务器的 blog 容器日志中查找这次异常。
          </p>
        ) : null}
        {copyState === 'fallback' ? (
          <div className="space-y-2 border-t border-hair pt-4">
            <label htmlFor={fallbackId} className="block text-sm text-muted-foreground">
              自动复制不可用。可手动复制下方文本。
            </label>
            <Textarea id={fallbackId} ref={fallbackRef} value={copyText} readOnly rows={6} />
          </div>
        ) : null}
      </div>
    </SideDrawer>
  )
}
