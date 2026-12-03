'use client'

import type { VisitorDailyTrends, VisitorTrendDays } from '@/server/modules/monitor/monitor.types'
import { RefreshCw, TrendingUp } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/app/(site)/_components/admin/ui/button'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { fetchVisitorTrends } from './monitor-api'

interface VisitorTrendsPanelProps {
  initialData: VisitorDailyTrends
}

type ChartMetric = 'daily' | 'cumulative'

const CHART_WIDTH = 640
const CHART_HEIGHT = 200
const PAD_LEFT = 40
const PAD_RIGHT = 16
const PAD_TOP = 16
const PAD_BOTTOM = 28

function formatShortDate(dateKey: string): string {
  return dateKey.length >= 10 ? dateKey.slice(5) : dateKey
}

export function VisitorTrendsPanel({ initialData }: VisitorTrendsPanelProps) {
  const gradientId = useId()
  const [data, setData] = useState<VisitorDailyTrends>(initialData)
  const [days, setDays] = useState<VisitorTrendDays>(initialData.days)
  const [metric, setMetric] = useState<ChartMetric>('daily')
  const [loading, setLoading] = useState(false)

  const loadTrends = async (nextDays: VisitorTrendDays, notify: boolean) => {
    setLoading(true)
    try {
      const result = await fetchVisitorTrends(nextDays)
      setData(result)
      setDays(nextDays)
      if (notify) {
        toast.success(`已刷新近 ${nextDays} 天访客趋势`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '读取访客趋势失败')
    } finally {
      setLoading(false)
    }
  }

  const points = data.points
  const innerWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT
  const innerHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM

  const values = points.map((p) => (metric === 'daily' ? p.newVisitors : p.cumulativeVisitors))
  const rawMin = metric === 'cumulative' && values.length > 0 ? Math.min(...values) : 0
  const rawMax = values.length > 0 ? Math.max(...values) : 0
  const yMin = metric === 'cumulative' ? Math.max(0, Math.floor(rawMin * 0.95)) : 0
  const yMax = Math.max(yMin + 1, rawMax)
  const yMid = Math.round((yMin + yMax) / 2)

  const stepX = points.length > 1 ? innerWidth / (points.length - 1) : 0
  const barSlotWidth = points.length > 0 ? innerWidth / points.length : innerWidth
  const barWidth = Math.max(4, Math.min(28, barSlotWidth * 0.62))

  const labelStep = days === 30 ? 5 : 1

  const coords = points.map((point, index) => {
    const value = metric === 'daily' ? point.newVisitors : point.cumulativeVisitors
    const ratio = (value - yMin) / (yMax - yMin)
    const x =
      metric === 'daily'
        ? PAD_LEFT + barSlotWidth * index + barSlotWidth / 2
        : points.length <= 1
          ? PAD_LEFT + innerWidth / 2
          : PAD_LEFT + stepX * index
    const y = PAD_TOP + innerHeight - ratio * innerHeight

    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      value,
      point,
    }
  })

  const linePoints = coords.map((c) => `${c.x},${c.y}`).join(' ')
  const areaPath =
    coords.length >= 2
      ? [
          `M ${coords[0].x},${PAD_TOP + innerHeight}`,
          ...coords.map((c) => `L ${c.x},${c.y}`),
          `L ${coords[coords.length - 1].x},${PAD_TOP + innerHeight} Z`,
        ].join(' ')
      : ''

  return (
    <section className="space-y-5 rounded-xl border border-hair bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hair pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg border border-hair bg-muted/45 text-primary">
            <TrendingUp className="size-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">访客增长趋势</h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>UTC 按日统计</span>
              <span aria-hidden="true" className="opacity-40">
                ·
              </span>
              <span>
                更新时间{' '}
                <time
                  dateTime={data.generatedAt}
                  title={formatDate(data.generatedAt)}
                  className="font-mono text-foreground tabular-nums"
                >
                  {formatRelativeTime(data.generatedAt)}
                </time>
              </span>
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
                  if (option !== days) void loadTrends(option, false)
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

          <Button
            type="button"
            variant="outline"
            size="sm"
            pending={loading}
            onClick={() => void loadTrends(days, true)}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            刷新
          </Button>
        </div>
      </div>

      {/* 关键数字 */}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
          <dt className="text-xs text-muted-foreground">累计独立访客</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-foreground tabular-nums">{data.totalVisitors}</dd>
        </div>
        <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
          <dt className="text-xs text-muted-foreground">近 {data.days} 天新增</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-foreground tabular-nums">{data.totalNewInWindow}</dd>
        </div>
        <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
          <dt className="text-xs text-muted-foreground">日均新增</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-foreground tabular-nums">{data.averageDailyNew}</dd>
        </div>
        <div className="rounded-lg border border-hair bg-muted/20 p-3.5">
          <dt className="text-xs text-muted-foreground">峰值单日</dt>
          <dd className="mt-1 flex items-baseline gap-1.5 font-mono text-xl font-semibold text-foreground tabular-nums">
            <span>{data.peakDailyNew}</span>
            {data.peakDate && (
              <span className="text-[11px] font-normal text-muted-foreground">{formatShortDate(data.peakDate)}</span>
            )}
          </dd>
        </div>
        <div className="col-span-2 rounded-lg border border-hair bg-muted/20 p-3.5 sm:col-span-1">
          <dt className="text-xs text-muted-foreground">今日新增</dt>
          <dd className="mt-1 font-mono text-xl font-semibold text-foreground tabular-nums">{data.todayNew}</dd>
        </div>
      </dl>

      {/* 图表区 */}
      <div className="space-y-3 rounded-lg border border-hair bg-muted/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="inline-flex rounded-md border border-hair bg-card p-0.5">
            <button
              type="button"
              onClick={() => setMetric('daily')}
              className={
                metric === 'daily'
                  ? 'cursor-pointer rounded bg-muted/70 px-2.5 py-1 font-medium text-foreground'
                  : 'cursor-pointer rounded px-2.5 py-1 text-muted-foreground hover:text-foreground'
              }
            >
              每日新增
            </button>
            <button
              type="button"
              onClick={() => setMetric('cumulative')}
              className={
                metric === 'cumulative'
                  ? 'cursor-pointer rounded bg-muted/70 px-2.5 py-1 font-medium text-foreground'
                  : 'cursor-pointer rounded px-2.5 py-1 text-muted-foreground hover:text-foreground'
              }
            >
              累计趋势
            </button>
          </div>

          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            窗口前基线 {data.baselineVisitors} 人
          </span>
        </div>

        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          role="img"
          aria-label={`近 ${data.days} 天访客${metric === 'daily' ? '每日新增' : '累计'}趋势图`}
          className="h-[200px] w-full overflow-visible"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* 水平网格与 Y 轴刻度 */}
          {[
            { y: PAD_TOP, label: yMax },
            { y: PAD_TOP + innerHeight / 2, label: yMid },
            { y: PAD_TOP + innerHeight, label: yMin },
          ].map((tick, idx) => (
            <g key={idx}>
              <line
                x1={PAD_LEFT}
                y1={tick.y}
                x2={CHART_WIDTH - PAD_RIGHT}
                y2={tick.y}
                stroke="currentColor"
                strokeOpacity={idx === 2 ? 0.2 : 0.1}
                strokeWidth="1"
                className="text-border"
              />
              <text
                x={PAD_LEFT - 6}
                y={tick.y + 3.5}
                textAnchor="end"
                className="fill-muted-foreground font-mono text-[10px] tabular-nums"
              >
                {tick.label}
              </text>
            </g>
          ))}

          {metric === 'daily' ? (
            coords.map((item) => {
              const barHeight = Math.max(item.value > 0 ? 2 : 0, PAD_TOP + innerHeight - item.y)
              return (
                <g key={item.point.date}>
                  <rect
                    x={Number((item.x - barWidth / 2).toFixed(1))}
                    y={Number((PAD_TOP + innerHeight - barHeight).toFixed(1))}
                    width={Number(barWidth.toFixed(1))}
                    height={Number(barHeight.toFixed(1))}
                    rx="2"
                    className="fill-primary/80 transition-opacity hover:fill-primary"
                  >
                    <title>
                      {`${item.point.date}：新增 ${item.point.newVisitors} 人，累计 ${item.point.cumulativeVisitors} 人`}
                    </title>
                  </rect>
                </g>
              )
            })
          ) : (
            <>
              {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} className="text-primary" />}
              {coords.length >= 2 && (
                <polyline
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={linePoints}
                  className="text-primary"
                />
              )}
              {coords.map((item, idx) => (
                <circle
                  key={item.point.date}
                  cx={item.x}
                  cy={item.y}
                  r={idx === coords.length - 1 ? 3.5 : 2.25}
                  className={idx === coords.length - 1 ? 'fill-primary stroke-card stroke-[1.5]' : 'fill-primary/80'}
                >
                  <title>
                    {`${item.point.date}：累计 ${item.point.cumulativeVisitors} 人（当日新增 ${item.point.newVisitors} 人）`}
                  </title>
                </circle>
              ))}
            </>
          )}

          {/* X 轴日期标签 */}
          {coords.map((item, index) => {
            const isLast = index === coords.length - 1
            if (index % labelStep !== 0 && !isLast) return null
            if (days === 30 && !isLast && coords.length - 1 - index < 3) return null
            return (
              <text
                key={`label-${item.point.date}`}
                x={item.x}
                y={CHART_HEIGHT - 8}
                textAnchor="middle"
                className="fill-muted-foreground font-mono text-[10px] tabular-nums"
              >
                {formatShortDate(item.point.date)}
              </text>
            )
          })}
        </svg>
      </div>
    </section>
  )
}
