'use client'

import type { AdminShellData, AdminTelemetrySnapshot } from '@/server/modules/admin/admin.types'
import type { ApiResponse } from '@/server/shared/response'
import { Activity, ArrowRight, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { formatRelativeTime } from '@/lib/date'
import { cn } from '@/lib/utils'
import { formatDatabaseProviderLabel } from '@/server/infra/db/config'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { StatusPill } from '../ui/status-pill'

interface AdminHealthPopoverProps {
  initialHealth: AdminShellData['initialHealth']
}

function getToneFromOverall(overall: AdminShellData['initialHealth']['overall']) {
  if (overall === 'ok') return 'ok'
  if (overall === 'warn') return 'warn'
  return 'error'
}

function getSnapshotOverall(snapshot: AdminTelemetrySnapshot): AdminShellData['initialHealth']['overall'] {
  if (snapshot.db.status !== 'connected') return 'error'
  if (snapshot.pipelines.aiText.status === 'needs_check' || !snapshot.pipelines.aiText.masterKeyConfigured) {
    return 'warn'
  }
  return 'ok'
}

const DOT_CLASS = {
  ok: 'bg-emerald-600 dark:bg-emerald-400',
  warn: 'bg-amber-600 dark:bg-amber-400',
  error: 'bg-rose-600 dark:bg-rose-400',
} as const

const LABEL_MAP = {
  ok: '正常',
  warn: '留意',
  error: '异常',
} as const

/**
 * 顶栏实时健康微脉冲按钮与遥测探活 Popover。
 */
export function AdminHealthPopover({ initialHealth }: AdminHealthPopoverProps) {
  const [open, setOpen] = useState(false)
  const [snapshot, setSnapshot] = useState<AdminTelemetrySnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refreshTelemetry = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch('/api/admin/telemetry', { cache: 'no-store' })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }
      const payload = (await response.json()) as ApiResponse<AdminTelemetrySnapshot>
      if (!payload.success || !payload.data) {
        throw new Error(payload.error || '遥测数据无效')
      }
      setSnapshot(payload.data)
    } catch {
      setError('遥测探活失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open && !snapshot && !loading && !error) {
      void refreshTelemetry()
    }
  }, [open, snapshot, loading, error, refreshTelemetry])

  const overall = snapshot ? getSnapshotOverall(snapshot) : initialHealth.overall
  const dbLatencyMs = snapshot ? snapshot.db.latencyMs : initialHealth.dbLatencyMs
  const onlineVisitorsCount = snapshot ? snapshot.visitors.onlineVisitorsCount : initialHealth.onlineVisitorsCount
  const tone = getToneFromOverall(overall)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="查看系统健康与遥测"
          className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-hair bg-background/80 px-2.5 text-xs text-foreground transition-colors hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="relative flex size-2 shrink-0 items-center justify-center">
            {overall === 'ok' && (
              <span
                aria-hidden="true"
                className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500/45 motion-reduce:hidden"
              />
            )}
            <span aria-hidden="true" className={cn('relative size-2 rounded-full', DOT_CLASS[overall])} />
          </span>
          <span className="hidden font-medium sm:inline">{LABEL_MAP[overall]}</span>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {dbLatencyMs >= 0 ? `${dbLatencyMs}ms` : '--'}
          </span>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={6}
        className="w-80 border-hair bg-card p-3.5 shadow-[var(--surface-shadow)]"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-hair pb-2.5">
            <div className="flex items-center gap-2">
              <Activity className="size-3.5 text-primary" aria-hidden="true" />
              <span className="text-xs font-semibold text-foreground">系统健康快照</span>
            </div>
            <StatusPill tone={tone} dot>
              {LABEL_MAP[overall]}
            </StatusPill>
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">数据库</span>
              <span className="font-mono text-foreground tabular-nums">
                {snapshot ? `${formatDatabaseProviderLabel(snapshot.db.provider)} · ` : ''}
                {dbLatencyMs >= 0 ? `${dbLatencyMs}ms` : '连接异常'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">实时在线访客</span>
              <span className="font-mono text-foreground tabular-nums">{onlineVisitorsCount} 人</span>
            </div>

            {snapshot && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">文本 AI</span>
                  <StatusPill
                    tone={
                      snapshot.pipelines.aiText.status === 'ready'
                        ? 'ok'
                        : snapshot.pipelines.aiText.status === 'needs_check'
                          ? 'warn'
                          : 'muted'
                    }
                  >
                    {snapshot.pipelines.aiText.status === 'ready'
                      ? '就绪'
                      : snapshot.pipelines.aiText.status === 'needs_check'
                        ? '待校验'
                        : '未配置'}
                  </StatusPill>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">MCP 授权客户端</span>
                  <span className="font-mono text-foreground tabular-nums">
                    {snapshot.pipelines.mcp.authorizedClientsCount} 个
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">最近探活</span>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {formatRelativeTime(snapshot.checkedAt)}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-hair pt-2.5">
            <Button type="button" variant="outline" size="sm" onClick={refreshTelemetry} pending={loading}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              立即刷新
            </Button>
            <Link
              href="/admin/monitor"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              <span>打开实时监控</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
