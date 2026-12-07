'use client'

import type { AdminTelemetrySnapshot } from '@/server/modules/admin/admin.types'
import { ArrowUpRight, Eye, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/app/(site)/_components/admin/ui/button'
import { StatusPill } from '@/app/(site)/_components/admin/ui/status-pill'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { formatDatabaseProviderLabel } from '@/server/infra/db/config'
import {
  fetchTelemetrySnapshot,
  getAiTextStatusMeta,
  getDbRttBadge,
  getMemoryRatioPercent,
  getTelemetryOverall,
} from './telemetry-helpers'

interface LivePulseRailProps {
  initialTelemetry: AdminTelemetrySnapshot
}

/**
 * 右侧「站点脉搏」栏：实时遥测快照、集成管道速览与此刻在读文章榜。
 */
export function LivePulseRail({ initialTelemetry }: LivePulseRailProps) {
  const [telemetry, setTelemetry] = useState<AdminTelemetrySnapshot>(initialTelemetry)
  const [refreshing, setRefreshing] = useState(false)

  const handleRefresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      const nextSnapshot = await fetchTelemetrySnapshot()
      setTelemetry(nextSnapshot)
      toast.success('站点遥测已刷新')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '遥测刷新失败')
    } finally {
      setRefreshing(false)
    }
  }

  const overall = getTelemetryOverall(telemetry)
  const dbBadge = getDbRttBadge(telemetry.db)
  const aiTextMeta = getAiTextStatusMeta(telemetry.pipelines.aiText)
  const memoryRatio = getMemoryRatioPercent(telemetry.process.memory)

  return (
    <aside aria-label="站点脉搏" className="space-y-4">
      <section className="rounded-xl border border-hair bg-card p-4">
        <div className="flex items-center justify-between gap-2 border-b border-hair pb-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">站点脉搏</h2>
            <StatusPill tone={overall.tone} dot>
              {overall.label}
            </StatusPill>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            pending={refreshing}
            onClick={handleRefresh}
            className="h-7 px-2 text-xs"
          >
            <RefreshCw className="size-3" aria-hidden="true" />
            刷新
          </Button>
        </div>

        <div className="mt-3 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">最近同步</span>
            <time
              dateTime={telemetry.checkedAt}
              title={formatDate(telemetry.checkedAt)}
              className="font-mono text-foreground tabular-nums"
            >
              {formatRelativeTime(telemetry.checkedAt)}
            </time>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">数据库 ({formatDatabaseProviderLabel(telemetry.db.provider)})</span>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-foreground tabular-nums">
                {telemetry.db.latencyMs >= 0 ? `${telemetry.db.latencyMs}ms` : '--'}
              </span>
              <StatusPill tone={dbBadge.tone}>{dbBadge.label}</StatusPill>
            </div>
          </div>

          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">进程内存 (Heap / RSS)</span>
              <span className="font-mono text-foreground tabular-nums">
                {telemetry.process.memory.heapUsedMb} / {telemetry.process.memory.rssMb} MB
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Heap 占 RSS 比例"
              aria-valuenow={memoryRatio}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-200"
                style={{ width: `${memoryRatio}%` }}
              />
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2 border-t border-hair pt-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <Link href="/admin/ai?tab=models" className="text-muted-foreground hover:text-primary">
              AI 文本模型
            </Link>
            <StatusPill tone={aiTextMeta.tone}>{aiTextMeta.label}</StatusPill>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Link href="/admin/ai?tab=models&model=images" className="text-muted-foreground hover:text-primary">
              AI 生图模型
            </Link>
            <StatusPill tone={telemetry.pipelines.aiImage.configured ? 'ok' : 'muted'}>
              {telemetry.pipelines.aiImage.configured ? '已配置' : '未配置'}
            </StatusPill>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Link href="/admin/monitor" className="text-muted-foreground hover:text-primary">
              Resend 邮件
            </Link>
            <StatusPill tone={telemetry.pipelines.email.status === 'ready' ? 'ok' : 'warn'}>
              {telemetry.pipelines.email.status === 'ready' ? '已启用' : '模拟模式'}
            </StatusPill>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Link href="/admin/monitor" className="text-muted-foreground hover:text-primary">
              Mac 工位采集
            </Link>
            <StatusPill tone={telemetry.pipelines.presence.status === 'online' ? 'ok' : 'muted'}>
              {telemetry.pipelines.presence.label}
            </StatusPill>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Link href="/admin/mcp" className="text-muted-foreground hover:text-primary">
              MCP 授权客户端
            </Link>
            <span className="font-mono text-foreground tabular-nums">
              {telemetry.pipelines.mcp.authorizedClientsCount} 个
            </span>
          </div>
        </div>

        <div className="mt-3 border-t border-hair pt-2.5 text-right">
          <Link href="/admin/monitor" className="text-xs font-medium text-primary underline-offset-4 hover:underline">
            进入完整实时监控 →
          </Link>
        </div>
      </section>

      <section className="rounded-xl border border-hair bg-card p-4">
        <div className="flex items-center justify-between gap-2 border-b border-hair pb-3">
          <h2 className="text-sm font-semibold text-foreground">此刻在读文章榜</h2>
          <span className="inline-flex items-center gap-1 font-mono text-xs text-foreground tabular-nums">
            <Eye className="size-3.5 text-primary" aria-hidden="true" />
            {telemetry.visitors.onlineVisitorsCount} 人在线
          </span>
        </div>

        {telemetry.visitors.activeArticles.length === 0 ? (
          <p className="py-5 text-center text-xs leading-relaxed text-muted-foreground">
            当前暂无访客停留在具体文章页。
          </p>
        ) : (
          <div className="mt-2 divide-y divide-hair">
            {telemetry.visitors.activeArticles.map((article) => (
              <div key={article.slug} className="flex items-center justify-between gap-2 py-2.5 first:pt-1 last:pb-1">
                <div className="min-w-0 flex-1 space-y-0.5">
                  {article.postId ? (
                    <Link
                      href={`/admin/posts/${article.postId}/edit`}
                      className="block truncate text-xs font-medium text-foreground transition-colors hover:text-primary"
                    >
                      {article.title}
                    </Link>
                  ) : (
                    <span className="block truncate text-xs font-medium text-foreground">{article.title}</span>
                  )}
                  <span className="block truncate font-mono text-[11px] text-muted-foreground">{article.slug}</span>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <StatusPill tone="primary">{article.viewers} 人</StatusPill>
                  <Link
                    href={`/blog/${article.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`在新标签阅读 ${article.title}`}
                    className="inline-flex size-7 items-center justify-center rounded-md border border-hair text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </aside>
  )
}
