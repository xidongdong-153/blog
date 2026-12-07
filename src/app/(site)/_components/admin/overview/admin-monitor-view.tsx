'use client'

import type { RttSample } from './telemetry-helpers'
import type { AdminTelemetrySnapshot } from '@/server/modules/admin/admin.types'
import type {
  AdminPresenceMonitorData,
  HealthCheckHistoryData,
  VisitorDailyTrends,
} from '@/server/modules/monitor/monitor.types'
import { Activity, ArrowUpRight, Cpu, Database, Eye, Laptop, Radio, RefreshCw, TrendingUp, Users } from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { HealthHistoryPanel } from '@/app/(site)/_components/admin/monitor/health-history-panel'
import { PresenceControlPanel } from '@/app/(site)/_components/admin/monitor/presence-control-panel'
import { VisitorTrendsPanel } from '@/app/(site)/_components/admin/monitor/visitor-trends-panel'
import { Button } from '@/app/(site)/_components/admin/ui/button'
import { AdminCallout } from '@/app/(site)/_components/admin/ui/callout'
import { AdminPageHeader } from '@/app/(site)/_components/admin/ui/page-header'
import { StatusPill } from '@/app/(site)/_components/admin/ui/status-pill'
import { Switch } from '@/app/(site)/_components/admin/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/(site)/_components/admin/ui/tabs'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { formatDatabaseProviderLabel } from '@/server/infra/db/config'
import { RttSparkline } from './rtt-sparkline'
import {
  extractHostname,
  fetchTelemetrySnapshot,
  formatUptime,
  getAiTextStatusMeta,
  getDbRttBadge,
  getMemoryRatioPercent,
  getTelemetryOverall,
} from './telemetry-helpers'

type MonitorTab = 'realtime' | 'presence' | 'visitors' | 'health'

interface AdminMonitorViewProps {
  initialTelemetry: AdminTelemetrySnapshot
  initialPresence: AdminPresenceMonitorData
  initialVisitorTrends: VisitorDailyTrends
  initialHealthHistory: HealthCheckHistoryData
  initialTab?: MonitorTab
}

const POLL_INTERVAL_MS = 30_000
const MAX_SAMPLES = 12

function toRttSample(snapshot: AdminTelemetrySnapshot): RttSample {
  return {
    latencyMs: snapshot.db.latencyMs,
    checkedAt: snapshot.checkedAt,
    status: snapshot.db.status,
  }
}

/**
 * 独立实时监控诊断台：实时探活与管道、Mac 实时活动控制、访客增长趋势与健康检查历史。
 */
export function AdminMonitorView({
  initialTelemetry,
  initialPresence,
  initialVisitorTrends,
  initialHealthHistory,
  initialTab = 'realtime',
}: AdminMonitorViewProps) {
  const autoRefreshId = useId()
  const [activeTab, setActiveTab] = useState<MonitorTab>(initialTab)
  const [telemetry, setTelemetry] = useState<AdminTelemetrySnapshot>(initialTelemetry)
  const [samples, setSamples] = useState<RttSample[]>(() => [toRttSample(initialTelemetry)])
  const [probing, setProbing] = useState(false)
  const [probeError, setProbeError] = useState<string | null>(null)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [pageVisible, setPageVisible] = useState(true)
  const probingRef = useRef(false)

  const runProbe = useCallback(async (manual: boolean) => {
    if (probingRef.current) return
    probingRef.current = true
    setProbing(true)
    setProbeError(null)

    try {
      const next = await fetchTelemetrySnapshot()
      setTelemetry(next)
      setSamples((prev) => [...prev.slice(-(MAX_SAMPLES - 1)), toRttSample(next)])
      if (manual) {
        toast.success('已完成实时探活')
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '遥测探活失败，请稍后重试'
      setProbeError(message)
      if (manual) {
        toast.error(message)
      }
    } finally {
      probingRef.current = false
      setProbing(false)
    }
  }, [])

  useEffect(() => {
    const syncVisibility = () => {
      setPageVisible(document.visibilityState === 'visible')
    }
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    return () => document.removeEventListener('visibilitychange', syncVisibility)
  }, [])

  useEffect(() => {
    if (!autoRefresh || !pageVisible) return
    const timer = window.setInterval(() => {
      void runProbe(false)
    }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [autoRefresh, pageVisible, runProbe])

  const overall = getTelemetryOverall(telemetry)
  const dbBadge = getDbRttBadge(telemetry.db)
  const aiTextMeta = getAiTextStatusMeta(telemetry.pipelines.aiText)
  const memoryRatio = getMemoryRatioPercent(telemetry.process.memory)
  const providerLabel = formatDatabaseProviderLabel(telemetry.db.provider)

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="实时监控"
        meta={
          <>
            <StatusPill tone={overall.tone} dot>
              {overall.label}
            </StatusPill>
            <span>
              上次探活{' '}
              <time
                dateTime={telemetry.checkedAt}
                title={formatDate(telemetry.checkedAt)}
                className="font-mono text-foreground tabular-nums"
              >
                {formatRelativeTime(telemetry.checkedAt)}
              </time>
            </span>
            <span aria-hidden="true" className="opacity-40">
              ·
            </span>
            <span className="font-mono text-foreground">{providerLabel}</span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor={autoRefreshId}
              className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-hair bg-card px-3 py-1.5 text-xs text-foreground"
            >
              <Switch id={autoRefreshId} size="sm" checked={autoRefresh} onCheckedChange={setAutoRefresh} />
              <span>30s 自动刷新</span>
              {autoRefresh && !pageVisible && <span className="text-muted-foreground">(后台已暂停)</span>}
            </label>

            <Button type="button" size="sm" pending={probing} onClick={() => void runProbe(true)}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              立即探活
            </Button>
          </div>
        }
      />

      {probeError && (
        <AdminCallout tone="error" title="最近一次探活失败">
          {probeError}（下方仍展示上一次成功采集的快照。）
        </AdminCallout>
      )}

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as MonitorTab)} className="space-y-6">
        <div className="w-full max-w-full overflow-x-auto no-scrollbar pb-1">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 sm:inline-flex sm:w-fit sm:flex-nowrap">
            <TabsTrigger value="realtime" className="flex-none sm:flex-1">
              <Radio className="size-3.5" aria-hidden="true" />
              实时探活与管道
            </TabsTrigger>
            <TabsTrigger value="presence" className="flex-none sm:flex-1">
              <Laptop className="size-3.5" aria-hidden="true" />
              Mac 实时活动
            </TabsTrigger>
            <TabsTrigger value="visitors" className="flex-none sm:flex-1">
              <TrendingUp className="size-3.5" aria-hidden="true" />
              访客趋势
            </TabsTrigger>
            <TabsTrigger value="health" className="flex-none sm:flex-1">
              <Activity className="size-3.5" aria-hidden="true" />
              健康历史
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="realtime" className="space-y-6">
          {/* 上半区：双栏诊断卡 */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="space-y-4 rounded-xl border border-hair bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-lg border border-hair bg-muted/45 text-primary">
                    <Database className="size-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">数据库连通诊断</h2>
                    <p className="text-xs text-muted-foreground">
                      {providerLabel} · {telemetry.db.message}
                    </p>
                  </div>
                </div>
                <StatusPill tone={dbBadge.tone} dot>
                  {dbBadge.label}
                </StatusPill>
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 border-y border-hair py-3">
                <div>
                  <div className="text-xs text-muted-foreground">当前往返延迟 (RTT)</div>
                  <div className="mt-0.5 font-mono text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                    {telemetry.db.latencyMs >= 0 ? `${telemetry.db.latencyMs} ms` : '连接失败'}
                  </div>
                </div>
                <div className="text-right text-xs text-muted-foreground">
                  <div>阈值参考</div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums">
                    &lt; 150ms 正常 · 150–499ms 较慢 · &ge; 500ms 偏高
                  </div>
                </div>
              </div>

              <RttSparkline samples={samples} />
            </section>

            <section className="space-y-4 rounded-xl border border-hair bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-lg border border-hair bg-muted/45 text-primary">
                    <Cpu className="size-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">进程与内存诊断</h2>
                    <p className="text-xs text-muted-foreground">Node.js 运行时与进程内存驻留水位</p>
                  </div>
                </div>
              </div>

              <dl className="grid grid-cols-1 gap-3 border-y border-hair py-3 text-xs sm:grid-cols-3">
                <div>
                  <dt className="text-muted-foreground">Node 版本</dt>
                  <dd className="mt-1 font-mono text-sm font-medium text-foreground tabular-nums">
                    {telemetry.process.nodeVersion}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">平台 / 架构</dt>
                  <dd className="mt-1 font-mono text-sm font-medium text-foreground">
                    {telemetry.process.platform} / {telemetry.process.arch}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">运行时长</dt>
                  <dd className="mt-1 font-mono text-sm font-medium text-foreground tabular-nums">
                    {formatUptime(telemetry.process.uptimeSeconds)}
                  </dd>
                </div>
              </dl>

              <div className="space-y-2.5 rounded-lg border border-hair bg-muted/30 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-foreground">Heap 已用 / RSS 占用</span>
                  <span className="font-mono text-foreground tabular-nums">
                    {telemetry.process.memory.heapUsedMb} MB / {telemetry.process.memory.rssMb} MB ({memoryRatio}%)
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-label="Heap 已用内存占 RSS 比例"
                  aria-valuenow={memoryRatio}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-200"
                    style={{ width: `${memoryRatio}%` }}
                  />
                </div>
              </div>
            </section>
          </div>

          {/* 外部集成管道诊断表 */}
          <section className="rounded-xl border border-hair bg-card">
            <div className="flex items-center justify-between gap-2 border-b border-hair px-5 py-3.5">
              <h2 className="text-sm font-semibold text-foreground">外部集成管道诊断</h2>
            </div>

            <div role="region" aria-label="外部集成管道诊断" tabIndex={0} className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-hair bg-muted/30 text-muted-foreground">
                    <th scope="col" className="px-5 py-2.5 font-medium whitespace-nowrap">
                      管道名称
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">
                      状态
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">
                      端点 / 协议
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      核心配置与明细
                    </th>
                    <th scope="col" className="px-5 py-2.5 text-right font-medium whitespace-nowrap">
                      配置入口
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hair">
                  <tr>
                    <td className="px-5 py-3 font-medium whitespace-nowrap text-foreground">AI 文本模型</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusPill tone={aiTextMeta.tone} dot>
                        {aiTextMeta.label}
                      </StatusPill>
                    </td>
                    <td className="px-4 py-3 font-mono whitespace-nowrap text-muted-foreground">
                      {telemetry.pipelines.aiText.protocol} · {extractHostname(telemetry.pipelines.aiText.baseUrl)}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>
                          Model:{' '}
                          <strong className="font-mono font-medium text-foreground">
                            {telemetry.pipelines.aiText.modelId || '未配置'}
                          </strong>
                        </span>
                        <span>
                          主密钥:{' '}
                          <strong className="font-medium text-foreground">
                            {telemetry.pipelines.aiText.masterKeyConfigured ? '已配置' : '未配置'}
                          </strong>
                        </span>
                        <span className="font-mono tabular-nums">
                          验活:{' '}
                          {telemetry.pipelines.aiText.checkedAt
                            ? formatRelativeTime(telemetry.pipelines.aiText.checkedAt)
                            : '尚未验活'}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <Link
                        href="/admin/ai?tab=models"
                        className="inline-flex items-center whitespace-nowrap font-medium text-primary underline-offset-4 hover:underline"
                      >
                        前往配置 →
                      </Link>
                    </td>
                  </tr>

                  <tr>
                    <td className="px-5 py-3 font-medium whitespace-nowrap text-foreground">AI 生图模型</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusPill tone={telemetry.pipelines.aiImage.configured ? 'ok' : 'muted'} dot>
                        {telemetry.pipelines.aiImage.configured ? '已配置' : '未配置'}
                      </StatusPill>
                    </td>
                    <td className="px-4 py-3 font-mono whitespace-nowrap text-muted-foreground">
                      {extractHostname(telemetry.pipelines.aiImage.baseUrl)}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      Model:{' '}
                      <strong className="font-mono font-medium text-foreground">
                        {telemetry.pipelines.aiImage.modelId || '未配置'}
                      </strong>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <Link
                        href="/admin/ai?tab=models&model=images"
                        className="inline-flex items-center whitespace-nowrap font-medium text-primary underline-offset-4 hover:underline"
                      >
                        前往配置 →
                      </Link>
                    </td>
                  </tr>

                  <tr>
                    <td className="px-5 py-3 font-medium whitespace-nowrap text-foreground">Resend 邮件通知</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusPill tone={telemetry.pipelines.email.status === 'ready' ? 'ok' : 'warn'} dot>
                        {telemetry.pipelines.email.status === 'ready' ? '已启用' : '模拟模式'}
                      </StatusPill>
                    </td>
                    <td className="px-4 py-3 font-mono whitespace-nowrap text-muted-foreground">RESEND_API_KEY</td>
                    <td className="px-4 py-3 text-muted-foreground">{telemetry.pipelines.email.label}</td>
                    <td className="px-5 py-3 text-right whitespace-nowrap text-muted-foreground">环境变量托管</td>
                  </tr>

                  <tr>
                    <td className="px-5 py-3 font-medium whitespace-nowrap text-foreground">Mac 工位采集</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusPill tone={telemetry.pipelines.presence.status === 'online' ? 'ok' : 'muted'} dot>
                        {telemetry.pipelines.presence.status === 'online' ? '在线' : '待机'}
                      </StatusPill>
                    </td>
                    <td className="px-4 py-3 font-mono whitespace-nowrap text-muted-foreground">/api/presence</td>
                    <td className="px-4 py-3 text-muted-foreground">{telemetry.pipelines.presence.label}</td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setActiveTab('presence')}
                        className="inline-flex cursor-pointer items-center whitespace-nowrap font-medium text-primary underline-offset-4 hover:underline"
                      >
                        活动控制 →
                      </button>
                    </td>
                  </tr>

                  <tr>
                    <td className="px-5 py-3 font-medium whitespace-nowrap text-foreground">MCP OAuth 客户端</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusPill tone={telemetry.pipelines.mcp.authorizedClientsCount > 0 ? 'primary' : 'muted'} dot>
                        {telemetry.pipelines.mcp.authorizedClientsCount > 0 ? '已授权' : '无授权'}
                      </StatusPill>
                    </td>
                    <td className="px-4 py-3 font-mono whitespace-nowrap text-muted-foreground">/api/mcp</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      已授权客户端{' '}
                      <strong className="font-mono font-medium text-foreground tabular-nums">
                        {telemetry.pipelines.mcp.authorizedClientsCount}
                      </strong>{' '}
                      个
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <Link
                        href="/admin/mcp"
                        className="inline-flex items-center whitespace-nowrap font-medium text-primary underline-offset-4 hover:underline"
                      >
                        管理授权 →
                      </Link>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 实时访客与在读文章明细 */}
          <section className="rounded-xl border border-hair bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hair pb-3.5">
              <h2 className="text-sm font-semibold text-foreground">实时访客与在读文章</h2>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Eye className="size-3.5 text-primary" aria-hidden="true" />
                  <span>当前在线</span>
                  <strong className="font-mono text-sm font-semibold text-foreground tabular-nums">
                    {telemetry.visitors.onlineVisitorsCount}
                  </strong>
                  <span>人</span>
                </div>

                <div className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Users className="size-3.5 text-primary" aria-hidden="true" />
                  <span>累计独立访客</span>
                  <strong className="font-mono text-sm font-semibold text-foreground tabular-nums">
                    {telemetry.visitors.uniqueVisitorsCount !== null
                      ? telemetry.visitors.uniqueVisitorsCount
                      : '统计中'}
                  </strong>
                  {telemetry.visitors.uniqueVisitorsCount !== null && <span>人</span>}
                </div>
              </div>
            </div>

            {telemetry.visitors.activeArticles.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                当前暂无访客停留在具体文章页面（在线访客可能正在首页、笔记或状态页浏览）。
              </div>
            ) : (
              <div className="mt-3 divide-y divide-hair">
                {telemetry.visitors.activeArticles.map((article) => (
                  <div
                    key={article.slug}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="truncate text-sm font-medium text-foreground">{article.title}</div>
                      <div className="truncate font-mono text-xs text-muted-foreground">/blog/{article.slug}</div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <StatusPill tone="primary" dot>
                        {article.viewers} 人在读
                      </StatusPill>

                      {article.postId && (
                        <Button asChild variant="outline" size="sm" className="h-8 px-2.5">
                          <Link href={`/admin/posts/${article.postId}/edit`}>编辑文章</Link>
                        </Button>
                      )}

                      <Button asChild variant="ghost" size="sm" className="h-8 px-2.5">
                        <Link href={`/blog/${article.slug}`} target="_blank" rel="noopener noreferrer">
                          前台阅读
                          <ArrowUpRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </TabsContent>

        <TabsContent value="presence">
          <PresenceControlPanel initialData={initialPresence} />
        </TabsContent>

        <TabsContent value="visitors">
          <VisitorTrendsPanel initialData={initialVisitorTrends} />
        </TabsContent>

        <TabsContent value="health">
          <HealthHistoryPanel initialData={initialHealthHistory} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
