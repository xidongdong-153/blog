'use client'

import type { RttSample } from './telemetry-helpers'
import { useId } from 'react'
import { formatRelativeTime } from '@/lib/date'

interface RttSparklineProps {
  samples: RttSample[]
}

const CHART_WIDTH = 320
const CHART_HEIGHT = 72
const PAD_X = 8
const PAD_Y = 10

/**
 * 纯 SVG 数据库 RTT 趋势微图，仅绘制本次会话实测探活样本（最多 12 次）。
 */
export function RttSparkline({ samples }: RttSparklineProps) {
  const gradientId = useId()
  const visibleSamples = samples.slice(-12)
  const validLatencies = visibleSamples
    .filter((sample) => sample.status === 'connected' && sample.latencyMs >= 0)
    .map((sample) => sample.latencyMs)

  const maxLatency = validLatencies.length > 0 ? Math.max(...validLatencies, 20) : 100
  const minLatency = validLatencies.length > 0 ? Math.min(...validLatencies) : 0
  const avgLatency =
    validLatencies.length > 0
      ? Math.round(validLatencies.reduce((sum, value) => sum + value, 0) / validLatencies.length)
      : null

  const innerWidth = CHART_WIDTH - PAD_X * 2
  const innerHeight = CHART_HEIGHT - PAD_Y * 2

  const points = visibleSamples.map((sample, index) => {
    const x =
      visibleSamples.length <= 1 ? PAD_X + innerWidth / 2 : PAD_X + (index / (visibleSamples.length - 1)) * innerWidth

    const isError = sample.status !== 'connected' || sample.latencyMs < 0
    const normalized = isError ? 1 : Math.min(1, Math.max(0, sample.latencyMs / maxLatency))
    const y = PAD_Y + innerHeight - normalized * innerHeight

    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      sample,
      isError,
    }
  })

  const linePoints = points.map((point) => `${point.x},${point.y}`).join(' ')
  const areaPath =
    points.length >= 2
      ? [
          `M ${points[0].x},${CHART_HEIGHT - PAD_Y}`,
          ...points.map((point) => `L ${point.x},${point.y}`),
          `L ${points[points.length - 1].x},${CHART_HEIGHT - PAD_Y} Z`,
        ].join(' ')
      : ''

  return (
    <div className="space-y-2 rounded-lg border border-hair bg-muted/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">本次会话探活样本</span>
        <div className="flex items-center gap-3 font-mono text-[11px] text-muted-foreground tabular-nums">
          <span>
            样本 <strong className="font-medium text-foreground">{visibleSamples.length}</strong>/12
          </span>
          {avgLatency !== null && (
            <span>
              均值 <strong className="font-medium text-foreground">{avgLatency}ms</strong>
            </span>
          )}
          {validLatencies.length > 0 && (
            <span>
              区间 {minLatency}–{Math.max(...validLatencies)}ms
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        role="img"
        aria-label={`数据库连通延迟趋势，本次会话共 ${visibleSamples.length} 次实测样本`}
        className="h-[72px] w-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.2" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        <line
          x1={PAD_X}
          y1={CHART_HEIGHT - PAD_Y}
          x2={CHART_WIDTH - PAD_X}
          y2={CHART_HEIGHT - PAD_Y}
          stroke="currentColor"
          strokeOpacity="0.14"
          strokeWidth="1"
          className="text-border"
        />

        {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} className="text-primary" />}

        {points.length >= 2 && (
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={linePoints}
            className="text-primary"
          />
        )}

        {points.map((point, index) => {
          const isLatest = index === points.length - 1
          return (
            <circle
              key={`${point.sample.checkedAt}-${index}`}
              cx={point.x}
              cy={point.y}
              r={isLatest ? 3.5 : 2.25}
              className={
                point.isError
                  ? 'fill-rose-600 dark:fill-rose-400'
                  : isLatest
                    ? 'fill-primary stroke-card stroke-[1.5]'
                    : 'fill-primary/75'
              }
            >
              <title>
                {point.isError
                  ? `连接异常（${formatRelativeTime(point.sample.checkedAt)}）`
                  : `${point.sample.latencyMs}ms（${formatRelativeTime(point.sample.checkedAt)}）`}
              </title>
            </circle>
          )
        })}
      </svg>

      {visibleSamples.length < 2 && (
        <p className="text-[11px] text-muted-foreground">
          仅记录本次打开监控页后的实测探活结果，继续刷新或开启自动探活后将连成趋势折线。
        </p>
      )}
    </div>
  )
}
