'use client'

import type { AdminPresenceMonitorData } from '@/server/modules/monitor/monitor.types'
import { Laptop, RefreshCw, Terminal, Trash2 } from 'lucide-react'
import Image from 'next/image'
import { useId, useState } from 'react'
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
import { AdminCallout } from '@/app/(site)/_components/admin/ui/callout'
import { StatusPill } from '@/app/(site)/_components/admin/ui/status-pill'
import { Switch } from '@/app/(site)/_components/admin/ui/switch'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { deleteAdminPresenceSnapshot, fetchAdminPresence, patchAdminPresenceSettings } from './monitor-api'

interface PresenceControlPanelProps {
  initialData: AdminPresenceMonitorData
}

function formatRemaining(remainingMs: number): string {
  const seconds = Math.ceil(remainingMs / 1000)
  return `剩余 ${seconds}s`
}

export function PresenceControlPanel({ initialData }: PresenceControlPanelProps) {
  const switchId = useId()
  const [data, setData] = useState<AdminPresenceMonitorData>(initialData)
  const [refreshing, setRefreshing] = useState(false)
  const [savingSwitch, setSavingSwitch] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [clearDialogOpen, setClearDialogOpen] = useState(false)

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      const next = await fetchAdminPresence()
      setData(next)
      toast.success('已刷新活动快照')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '刷新活动快照失败')
    } finally {
      setRefreshing(false)
    }
  }

  const handleTogglePublic = async (checked: boolean) => {
    setSavingSwitch(true)
    try {
      const next = await patchAdminPresenceSettings(checked)
      setData(next)
      toast.success(checked ? '已开启对外公开展示' : '已关闭对外公开展示')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新公开展示开关失败')
    } finally {
      setSavingSwitch(false)
    }
  }

  const handleClearSnapshot = async () => {
    setClearing(true)
    try {
      const result = await deleteAdminPresenceSnapshot()
      setData(result.presence)
      setClearDialogOpen(false)
      toast.success(result.cleared ? '已清除当前活动快照' : '当前无已存储快照')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '清除活动快照失败')
    } finally {
      setClearing(false)
    }
  }

  const snapshot = data.snapshot

  return (
    <div className="space-y-6">
      <section className="space-y-5 rounded-xl border border-hair bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hair pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg border border-hair bg-muted/45 text-primary">
              <Laptop className="size-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-foreground">Mac 实时活动控制</h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>
                  读取模式 <strong className="font-mono font-medium text-foreground">{data.readMode}</strong>
                </span>
                <span aria-hidden="true" className="opacity-40">
                  ·
                </span>
                <span>
                  核对时间{' '}
                  <time
                    dateTime={data.checkedAt}
                    title={formatDate(data.checkedAt)}
                    className="font-mono text-foreground tabular-nums"
                  >
                    {formatRelativeTime(data.checkedAt)}
                  </time>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={data.publicEnabled ? 'ok' : 'warn'} dot>
              {data.publicEnabled ? '对外公开已开启' : '对外公开已关闭'}
            </StatusPill>
            <StatusPill tone={data.effectivePublicStatus === 'active' ? 'primary' : 'muted'} dot>
              {data.effectivePublicStatus === 'active' ? '前台在线' : '前台离线'}
            </StatusPill>
            <Button type="button" variant="outline" size="sm" pending={refreshing} onClick={() => void handleRefresh()}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              刷新快照
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-hair bg-muted/25 px-4 py-3.5">
          <label htmlFor={switchId} className="flex cursor-pointer items-center gap-3">
            <Switch
              id={switchId}
              checked={data.publicEnabled}
              disabled={savingSwitch}
              onCheckedChange={(checked) => void handleTogglePublic(checked)}
            />
            <div className="space-y-0.5">
              <div className="text-sm font-medium text-foreground">对外公开展示实时活动</div>
              <div className="text-xs text-muted-foreground">
                关闭后公开接口固定返回离线，采集器鉴权上报与入库不受影响
              </div>
            </div>
          </label>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!data.hasSnapshot || clearing}
            onClick={() => setClearDialogOpen(true)}
            className="text-destructive hover:text-destructive"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            清除当前快照
          </Button>
        </div>

        {!data.publicEnabled && (
          <AdminCallout tone="warn" title="对外展示已关闭">
            当前前台与 /api/presence 对所有访客返回离线状态；Mac 采集器仍可继续通过 PUT /api/presence/report 上报。
          </AdminCallout>
        )}

        {!snapshot ? (
          <div className="rounded-lg border border-dashed border-hair py-10 text-center text-xs text-muted-foreground">
            数据库中暂无已落库的活动快照。
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-medium text-muted-foreground">最新上报元数据</h3>
              <StatusPill tone={data.isExpired ? 'muted' : 'ok'} dot>
                {data.isExpired ? '快照已过期' : formatRemaining(data.remainingMs)}
              </StatusPill>
            </div>

            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
                <dt className="text-xs text-muted-foreground">当前桌面应用</dt>
                <dd className="mt-1.5 flex items-center gap-2 text-sm font-medium text-foreground">
                  {snapshot.desktopApp ? (
                    <>
                      <Image
                        src={snapshot.desktopApp.icon}
                        alt=""
                        width={20}
                        height={20}
                        className="size-5 shrink-0 rounded-sm object-contain"
                      />
                      <span className="truncate">{snapshot.desktopApp.label}</span>
                      <span className="font-mono text-xs font-normal text-muted-foreground">
                        ({snapshot.desktopApp.id})
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">无</span>
                  )}
                </dd>
              </div>

              <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
                <dt className="text-xs text-muted-foreground">前台终端工具</dt>
                <dd className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
                  {snapshot.foregroundTool ? (
                    <>
                      <Terminal className="size-3.5 text-primary" aria-hidden="true" />
                      <span>{snapshot.foregroundTool.label}</span>
                      <span className="font-mono text-xs font-normal text-muted-foreground">
                        ({snapshot.foregroundTool.id})
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">无</span>
                  )}
                </dd>
              </div>

              <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
                <dt className="text-xs text-muted-foreground">上报状态 / 终端探测</dt>
                <dd className="mt-1.5 flex flex-wrap items-center gap-2">
                  <StatusPill tone={snapshot.availability === 'active' ? 'ok' : 'muted'}>
                    {snapshot.availability === 'active' ? 'active' : 'hidden'}
                  </StatusPill>
                  <StatusPill tone={snapshot.terminalDetection === 'known' ? 'primary' : 'muted'}>
                    {snapshot.terminalDetection === 'known' ? 'terminal: known' : 'terminal: unknown'}
                  </StatusPill>
                </dd>
              </div>

              <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
                <dt className="text-xs text-muted-foreground">后台终端工具</dt>
                <dd className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                  {snapshot.backgroundTools.length > 0 ? (
                    snapshot.backgroundTools.map((tool) => (
                      <span
                        key={tool.id}
                        className="rounded border border-hair bg-card px-2 py-0.5 font-mono text-foreground"
                      >
                        {tool.label}
                      </span>
                    ))
                  ) : (
                    <span className="text-muted-foreground">无</span>
                  )}
                </dd>
              </div>

              <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
                <dt className="text-xs text-muted-foreground">代次与序号 (generation / seq)</dt>
                <dd className="mt-1.5 font-mono text-sm font-medium text-foreground tabular-nums">
                  {snapshot.generation} / #{snapshot.seq}
                </dd>
              </div>

              <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
                <dt className="text-xs text-muted-foreground">上报时间 / 过期时间</dt>
                <dd className="mt-1.5 space-y-0.5 font-mono text-xs text-foreground tabular-nums">
                  <div title={snapshot.receivedAt}>
                    上报：{formatRelativeTime(snapshot.receivedAt)}（{formatDate(snapshot.receivedAt)}）
                  </div>
                  <div className="text-muted-foreground" title={snapshot.expiresAt}>
                    过期：{formatDate(snapshot.expiresAt)}
                  </div>
                </dd>
              </div>
            </dl>
          </div>
        )}
      </section>

      <AlertDialog open={clearDialogOpen} onOpenChange={setClearDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认清除当前活动快照？</AlertDialogTitle>
            <AlertDialogDescription>
              将立即删除数据库中保存的 Mac 实时活动快照（generation {snapshot?.generation ?? '-'} / seq #
              {snapshot?.seq ?? '-'}）。清除后前台将显示离线，直到采集器下一次上报新状态。此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={clearing}
              onClick={(event) => {
                event.preventDefault()
                void handleClearSnapshot()
              }}
            >
              {clearing ? '正在清除…' : '确认清除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
