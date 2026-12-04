'use client'

import type { HealthCheckHistoryData, HealthHistoryDays } from '@/server/modules/monitor/monitor.types'
import { Activity, Play, RefreshCw, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/app/(site)/_components/admin/ui/alert-dialog'
import { Button } from '@/app/(site)/_components/admin/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/app/(site)/_components/admin/ui/select'
import { StatusPill } from '@/app/(site)/_components/admin/ui/status-pill'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { fetchHealthHistory, purgeHealthHistory, triggerHealthCheck } from './monitor-api'

interface HealthHistoryPanelProps {
  initialData: HealthCheckHistoryData
}

const HEALTHY_STATUSES = new Set(['connected', 'ok', 'operational'])
const PURGE_PRESETS = [
  { value: '7', label: '7 天前' },
  { value: '30', label: '30 天前' },
  { value: '90', label: '90 天前' },
  { value: '180', label: '180 天前' },
] as const

export function HealthHistoryPanel({ initialData }: HealthHistoryPanelProps) {
  const [data, setData] = useState<HealthCheckHistoryData>(initialData)
  const [days, setDays] = useState<HealthHistoryDays>(initialData.summary.days)
  const [loading, setLoading] = useState(false)
  const [checking, setChecking] = useState(false)
  const [purging, setPurging] = useState(false)
  const [purgeDays, setPurgeDays] = useState('30')
  const [purgeDialogOpen, setPurgeDialogOpen] = useState(false)
  const purgeTriggerRef = useRef<HTMLButtonElement | null>(null)

  const loadHistory = async (nextDays: HealthHistoryDays, notify: boolean) => {
    setLoading(true)
    try {
      const next = await fetchHealthHistory(nextDays, 50)
      setData(next)
      setDays(nextDays)
      if (notify) {
        toast.success(`已刷新近 ${nextDays} 天健康检查记录`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '读取健康检查历史失败')
    } finally {
      setLoading(false)
    }
  }

  const handleTriggerCheck = async () => {
    setChecking(true)
    try {
      const result = await triggerHealthCheck(days)
      const refreshed = await fetchHealthHistory(days, 50)
      setData(refreshed)
      toast.success(
        HEALTHY_STATUSES.has(result.record.status)
          ? `探测完成并落库（${result.record.latencyMs} ms）`
          : `探测异常已落库：${result.record.message || result.record.status}`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '执行健康探测失败')
    } finally {
      setChecking(false)
    }
  }

  const handlePurge = async () => {
    const olderThanDays = Number.parseInt(purgeDays, 10)
    if (!Number.isFinite(olderThanDays) || olderThanDays < 1) return
    setPurging(true)
    try {
      const result = await purgeHealthHistory(olderThanDays)
      setPurgeDialogOpen(false)
      const refreshed = await fetchHealthHistory(days, 50)
      setData(refreshed)
      toast.success(`已清理 ${result.deletedCount} 条 ${result.olderThanDays} 天前的健康检查记录`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '清理历史日志失败')
    } finally {
      setPurging(false)
    }
  }

  const { summary, records } = data

  return (
    <div className="space-y-6">
      <section className="space-y-5 rounded-xl border border-hair bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hair pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg border border-hair bg-muted/45 text-primary">
              <Activity className="size-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-foreground">健康检查历史</h2>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {summary.latestCheckedAt ? (
                  <>
                    最近落库{' '}
                    <time
                      dateTime={summary.latestCheckedAt}
                      title={formatDate(summary.latestCheckedAt)}
                      className="font-mono text-foreground tabular-nums"
                    >
                      {formatRelativeTime(summary.latestCheckedAt)}
                    </time>
                  </>
                ) : (
                  '当前窗口暂无落库记录'
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-hair bg-muted/45 p-0.5 text-xs">
              {([7, 30] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    if (option !== days) void loadHistory(option, false)
                  }}
                  className={
                    days === option
                      ? 'cursor-pointer rounded bg-card px-2.5 py-1 font-medium text-foreground shadow-xs'
                      : 'cursor-pointer rounded px-2.5 py-1 text-muted-foreground hover:text-foreground'
                  }
                >
                  近 {option} 天
                </button>
              ))}
            </div>

            <Button type="button" size="sm" pending={checking} onClick={() => void handleTriggerCheck()}>
              <Play className="size-3.5" aria-hidden="true" />
              立即探测并落库
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              pending={loading}
              onClick={() => void loadHistory(days, true)}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              刷新
            </Button>
          </div>
        </div>

        {/* 汇总指标 */}
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
            <dt className="text-xs text-muted-foreground">可用率</dt>
            <dd className="mt-1 font-mono text-xl font-semibold text-foreground tabular-nums">
              {summary.uptimePercent !== null ? `${summary.uptimePercent}%` : '—'}
            </dd>
          </div>
          <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
            <dt className="text-xs text-muted-foreground">平均延迟</dt>
            <dd className="mt-1 font-mono text-xl font-semibold text-foreground tabular-nums">
              {summary.avgLatencyMs !== null ? `${summary.avgLatencyMs} ms` : '—'}
            </dd>
          </div>
          <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
            <dt className="text-xs text-muted-foreground">P95 延迟</dt>
            <dd className="mt-1 font-mono text-xl font-semibold text-foreground tabular-nums">
              {summary.p95LatencyMs !== null ? `${summary.p95LatencyMs} ms` : '—'}
            </dd>
          </div>
          <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
            <dt className="text-xs text-muted-foreground">最大延迟</dt>
            <dd className="mt-1 font-mono text-xl font-semibold text-foreground tabular-nums">
              {summary.maxLatencyMs !== null ? `${summary.maxLatencyMs} ms` : '—'}
            </dd>
          </div>
          <div className="col-span-2 rounded-lg border border-hair bg-muted/20 p-3.5 sm:col-span-1">
            <dt className="text-xs text-muted-foreground">探测次数</dt>
            <dd className="mt-1 flex items-baseline gap-2 font-mono text-xl font-semibold text-foreground tabular-nums">
              <span>{summary.totalChecks}</span>
              {summary.failedChecks > 0 && (
                <span className="text-xs font-normal text-rose-600 dark:text-rose-400">
                  异常 {summary.failedChecks}
                </span>
              )}
            </dd>
          </div>
        </dl>

        {/* 日志清理条 */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hair bg-muted/25 px-4 py-3 text-xs">
          <span className="text-muted-foreground">历史日志保留清理</span>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={purgeDays} onValueChange={setPurgeDays}>
              <SelectTrigger size="sm" aria-label="选择清理时间阈值" className="w-28 bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PURGE_PRESETS.map((preset) => (
                  <SelectItem key={preset.value} value={preset.value}>
                    {preset.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              ref={purgeTriggerRef}
              type="button"
              variant="outline"
              size="sm"
              disabled={purging}
              onClick={() => setPurgeDialogOpen(true)}
              className="text-rose-600 hover:text-rose-600 dark:text-rose-400 dark:hover:text-rose-400"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              清理历史日志
            </Button>
          </div>
        </div>

        {/* 历史记录表 */}
        {records.length === 0 ? (
          <div className="rounded-lg border border-dashed border-hair py-10 text-center text-xs text-muted-foreground">
            近 {days} 天暂无健康检查落库记录，可点击上方「立即探测并落库」生成首条样本。
          </div>
        ) : (
          <div
            role="region"
            aria-label="健康检查历史记录"
            tabIndex={0}
            className="overflow-x-auto rounded-lg border border-hair"
          >
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-hair bg-muted/30 text-muted-foreground">
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    检查时间
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    服务
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    状态
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    延迟
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    诊断信息
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hair">
                {records.map((record) => {
                  const isHealthy = HEALTHY_STATUSES.has(record.status)
                  return (
                    <tr key={record.id}>
                      <td className="px-4 py-2.5 font-mono text-muted-foreground tabular-nums">
                        <time dateTime={record.checkedAt} title={formatDate(record.checkedAt)}>
                          {formatRelativeTime(record.checkedAt)}
                        </time>
                        <span className="ml-1.5 text-[11px] opacity-70">{formatDate(record.checkedAt)}</span>
                      </td>
                      <td className="px-4 py-2.5 font-mono font-medium text-foreground">{record.service}</td>
                      <td className="px-4 py-2.5">
                        <StatusPill tone={isHealthy ? 'ok' : 'error'} dot>
                          {record.status}
                        </StatusPill>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-foreground tabular-nums">
                        {record.latencyMs >= 0 ? `${record.latencyMs} ms` : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">{record.message || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AlertDialog triggerRef={purgeTriggerRef} open={purgeDialogOpen} onOpenChange={setPurgeDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认清理 {purgeDays} 天前的健康检查日志？</AlertDialogTitle>
            <AlertDialogDescription>
              将永久删除早于 {purgeDays} 天前的所有历史探活记录，不影响近期统计与其他业务数据。此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={purging}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={purging}
              onClick={(event) => {
                event.preventDefault()
                void handlePurge()
              }}
            >
              {purging ? '正在清理…' : '确认清理'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
