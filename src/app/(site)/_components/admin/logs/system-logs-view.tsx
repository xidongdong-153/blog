'use client'

import type { SystemLogFilters, SystemLogItem, SystemLogPage } from '@/lib/system-logs'
import type { ApiResponse } from '@/server/shared/response'
import { ChevronDown, ChevronRight, Info, ListFilter, RefreshCw, Search, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useId, useRef, useState } from 'react'
import { formatDateTime } from '@/lib/date'
import {
  DEFAULT_SYSTEM_LOG_FILTERS,
  MAX_SYSTEM_LOG_QUERY_LENGTH,
  normalizeSystemLogQuery,
  SYSTEM_LOG_LEVEL_FILTER_LABELS,
  SYSTEM_LOG_PERIOD_LABELS,
  SYSTEM_LOG_SOURCE_FILTER_LABELS,
  SYSTEM_LOG_SOURCE_LABELS,
} from '@/lib/system-logs'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Input } from '../ui/input'
import { AdminPageHeader } from '../ui/page-header'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { SystemLogDetail, SystemLogLevelPill } from './system-log-detail'

type LoadMode = 'replace' | 'append'
const LOG_ROW_LAYOUT = '@min-[40rem]:grid-cols-[10.5rem_4.5rem_6rem_minmax(0,1fr)]'

function LogFilterSelect<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: Value
  options: Record<Value, string>
  onChange: (value: Value) => void
}) {
  const id = useId()
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-xs text-muted-foreground">
        {label}
      </label>
      <Select value={value} onValueChange={(next) => onChange(next as Value)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(options) as Value[]).map((key) => (
            <SelectItem key={key} value={key}>
              {options[key]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function LogScope() {
  return (
    <Collapsible>
      <AdminPageHeader
        title="系统日志"
        className="flex-row flex-wrap items-center justify-between"
        actions={
          <CollapsibleTrigger asChild>
            <Button variant="outline" size="sm" className="group max-sm:h-11">
              <Info aria-hidden="true" />
              采集范围
              <ChevronDown aria-hidden="true" className="group-data-[state=open]:rotate-180" />
            </Button>
          </CollapsibleTrigger>
        }
      />
      <CollapsibleContent>
        <div className="mt-4 space-y-2 rounded-xl border border-hair bg-card px-4 py-3 text-sm text-muted-foreground">
          <p>保留最近 7 天的应用服务请求异常、友链申请异常和后台批量摘要结果。事件从接入后开始记录。</p>
          <p>启动异常和应用原始输出看服务器的 blog 容器日志，部署与迁移任务看 GitHub Actions。</p>
          <Button asChild variant="link" size="sm" className="px-0">
            <Link href="/admin/monitor?tab=health">查看数据库健康历史</Link>
          </Button>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function SystemLogsView({ initialPage }: { initialPage: SystemLogPage | null }) {
  const [filters, setFilters] = useState(DEFAULT_SYSTEM_LOG_FILTERS)
  const [searchText, setSearchText] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [page, setPage] = useState(initialPage)
  const [loading, setLoading] = useState<LoadMode | null>(null)
  const [error, setError] = useState<LoadMode | 'auth' | null>(initialPage ? null : 'replace')
  const [selected, setSelected] = useState<SystemLogItem | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const request = useRef<AbortController | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const composing = useRef(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const searchId = useId()
  const filterId = useId()

  useEffect(
    () => () => {
      request.current?.abort()
      clearTimeout(timer.current)
    },
    [],
  )

  function discardDetail() {
    setSelected(null)
    setDetailOpen(false)
    searchRef.current?.focus({ preventScroll: true })
  }

  async function loadLogs(next: SystemLogFilters, before: string | null = null) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const mode = before ? 'append' : 'replace'
    setLoading(mode)
    setError(null)
    if (!before) setPage(null)
    const params = new URLSearchParams({ ...next })
    if (before) params.set('before', before)

    try {
      const response = await fetch(`/api/admin/logs?${params}`, { cache: 'no-store', signal: controller.signal })
      if (controller.signal.aborted) return
      if (response.status === 401 || response.status === 403) {
        setPage(null)
        discardDetail()
        setError('auth')
        return
      }
      const payload: ApiResponse<SystemLogPage> = await response.json()
      if (controller.signal.aborted) return
      const data = payload.data
      if (!response.ok || !payload.success || !data) {
        setError(mode)
        return
      }
      if (before && data.status === 'not-ready') discardDetail()
      setPage((previous) =>
        before && previous?.status === 'ready' && data.status === 'ready'
          ? { ...data, items: [...previous.items, ...data.items] }
          : data,
      )
    } catch {
      if (!controller.signal.aborted) setError(mode)
    } finally {
      if (!controller.signal.aborted) setLoading(null)
    }
  }

  function applyFilters(next: SystemLogFilters) {
    clearTimeout(timer.current)
    setFilters(next)
    void loadLogs(next)
  }

  function changeFilter<Key extends 'period' | 'level' | 'source'>(key: Key, value: SystemLogFilters[Key]) {
    applyFilters({ ...filters, [key]: value, q: normalizeSystemLogQuery(searchText) })
  }

  function applySearch(value: string) {
    clearTimeout(timer.current)
    const q = normalizeSystemLogQuery(value)
    if (q !== filters.q) applyFilters({ ...filters, q })
  }

  function scheduleSearch(value: string) {
    clearTimeout(timer.current)
    timer.current = setTimeout(applySearch, 300, value)
  }

  function resetFilters() {
    setSearchText('')
    applyFilters(DEFAULT_SYSTEM_LOG_FILTERS)
    searchRef.current?.focus({ preventScroll: true })
  }

  function refresh() {
    applyFilters({ ...filters, q: normalizeSystemLogQuery(searchText) })
  }

  function closeDetail() {
    setDetailOpen(false)
    if (normalizeSystemLogQuery(searchText) !== filters.q) {
      searchRef.current?.focus({ preventScroll: true })
      applySearch(searchText)
    }
  }

  const ready = page?.status === 'ready' ? page : null
  const items = ready?.items ?? []
  const nextCursor = ready?.nextCursor ?? null
  const hasCustomFilters =
    filters.period !== '24h' || filters.level !== 'attention' || filters.source !== 'all' || Boolean(searchText)
  const filterLabel = [
    SYSTEM_LOG_PERIOD_LABELS[filters.period],
    SYSTEM_LOG_LEVEL_FILTER_LABELS[filters.level],
    filters.source === 'all' ? '' : SYSTEM_LOG_SOURCE_LABELS[filters.source],
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="@container space-y-4 pb-8">
      <LogScope />
      <form
        role="search"
        aria-label="日志筛选"
        className="grid items-end gap-3 @min-[48rem]:grid-cols-[27rem_minmax(0,1fr)]"
        onSubmit={(event) => {
          event.preventDefault()
          if (!composing.current) applySearch(searchText)
        }}
      >
        <div className="flex min-w-0 items-center justify-between gap-2 @min-[48rem]:hidden">
          <span className="text-xs leading-5 text-muted-foreground">{filterLabel}</span>
          <Button
            variant="outline"
            size="sm"
            className="h-11"
            aria-expanded={expanded}
            aria-controls={filterId}
            onClick={() => setExpanded(!expanded)}
          >
            <ListFilter aria-hidden="true" />
            筛选条件
          </Button>
        </div>
        <div
          id={filterId}
          className={cn(
            'grid-cols-2 gap-2 min-[460px]:grid-cols-[1fr_1.35fr_1fr] @min-[48rem]:grid',
            expanded ? 'grid' : 'hidden',
          )}
        >
          <LogFilterSelect
            label="时间范围"
            value={filters.period}
            options={SYSTEM_LOG_PERIOD_LABELS}
            onChange={(value) => changeFilter('period', value)}
          />
          <LogFilterSelect
            label="级别"
            value={filters.level}
            options={SYSTEM_LOG_LEVEL_FILTER_LABELS}
            onChange={(value) => changeFilter('level', value)}
          />
          <LogFilterSelect
            label="来源"
            value={filters.source}
            options={SYSTEM_LOG_SOURCE_FILTER_LABELS}
            onChange={(value) => changeFilter('source', value)}
          />
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor={searchId} className="block text-xs text-muted-foreground">
            关键词
          </label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={searchId}
              ref={searchRef}
              type="search"
              value={searchText}
              maxLength={MAX_SYSTEM_LOG_QUERY_LENGTH}
              autoComplete="off"
              spellCheck={false}
              placeholder="搜索摘要、事件码或编号"
              className="h-11 pr-11 pl-9 [&::-webkit-search-cancel-button]:hidden"
              onCompositionStart={() => {
                composing.current = true
                clearTimeout(timer.current)
              }}
              onCompositionEnd={(event) => {
                composing.current = false
                scheduleSearch(event.currentTarget.value)
              }}
              onChange={(event) => {
                setSearchText(event.target.value)
                if (!composing.current) scheduleSearch(event.target.value)
              }}
            />
            {searchText ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="清除关键词"
                className="absolute top-0 right-0 text-muted-foreground"
                onClick={() => {
                  setSearchText('')
                  applySearch('')
                  searchRef.current?.focus()
                }}
              >
                <X aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </div>
      </form>

      <section
        className="overflow-hidden rounded-xl border border-hair bg-card"
        aria-label="日志查询结果"
        aria-busy={loading !== null}
      >
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 border-b border-hair px-4 py-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
            <span role="status" className="font-medium tabular-nums">
              {ready ? `${nextCursor ? '已显示 ' : ''}${items.length} 条日志` : loading ? '正在读取日志…' : '查询结果'}
            </span>
            {ready ? (
              <span className="font-mono leading-5 text-muted-foreground">
                {formatDateTime(ready.windowStart)} 至 {formatDateTime(ready.windowEnd)} UTC
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {hasCustomFilters && items.length > 0 ? (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                恢复默认
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" disabled={loading !== null} onClick={refresh}>
              <RefreshCw aria-hidden="true" /> 刷新
            </Button>
          </div>
        </div>

        {error === 'replace' || error === 'auth' ? (
          <div className="space-y-3 p-4">
            <AdminCallout tone="error" title="暂时无法读取日志">
              {error === 'auth'
                ? '请重新登录站长账号。'
                : '重试可保留当前筛选。应用或数据库故障时可查服务器的 blog 容器日志。'}
            </AdminCallout>
            <Button variant="outline" size="sm" onClick={refresh}>
              重试
            </Button>
          </div>
        ) : null}
        {loading === 'replace' ? (
          <div className="divide-y divide-hair" aria-hidden="true">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-4 px-4 py-4 motion-safe:animate-pulse">
                <div className="h-3 w-24 shrink-0 rounded bg-muted" />
                <div className="h-3 w-48 rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : null}
        {page?.status === 'not-ready' ? (
          <div className="space-y-1 px-4 py-9 text-center">
            <h2 className="text-sm font-medium">日志采集尚未接入</h2>
            <p className="text-sm text-muted-foreground">
              数据库迁移完成后开始记录。
              <Link href="/admin/monitor?tab=health" className="text-primary underline underline-offset-4">
                查看数据库健康历史
              </Link>
            </p>
          </div>
        ) : null}
        {ready && items.length === 0 ? (
          <div className="space-y-1 px-4 py-9 text-center">
            <h2 className="text-sm font-medium">{ready.hasEvents ? '没有符合条件的日志' : '暂无已采集事件'}</h2>
            <p className="text-sm text-muted-foreground">
              {ready.hasEvents
                ? '可以清除关键词、扩大时间范围或切换级别。'
                : '应用服务、友链和后台批量摘要产生的事件会出现在这里。'}
            </p>
            {hasCustomFilters ? (
              <Button variant="outline" size="sm" className="mt-3" onClick={resetFilters}>
                恢复默认筛选
              </Button>
            ) : null}
          </div>
        ) : null}
        {items.length > 0 ? (
          <>
            <div
              aria-hidden="true"
              className={cn(
                'hidden gap-x-3 border-b border-hair bg-muted/35 px-4 py-2 text-xs text-muted-foreground @min-[40rem]:grid',
                LOG_ROW_LAYOUT,
              )}
            >
              <span>时间 · UTC</span>
              <span>级别</span>
              <span>来源</span>
              <span>事件摘要</span>
            </div>
            <ul aria-label="系统日志" className="divide-y divide-hair">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={detailOpen && selected?.id === item.id}
                    className={cn(
                      'grid w-full cursor-pointer grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 px-4 py-3 text-left transition-colors hover:bg-muted/45 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-expanded:bg-muted/50',
                      LOG_ROW_LAYOUT,
                    )}
                    onClick={(event) => {
                      clearTimeout(timer.current)
                      event.currentTarget.focus({ preventScroll: true })
                      setSelected(item)
                      setDetailOpen(true)
                    }}
                  >
                    <time dateTime={item.occurredAt} className="font-mono text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(item.occurredAt)}
                    </time>
                    <span>
                      <SystemLogLevelPill level={item.level} />
                    </span>
                    <span className="text-xs text-muted-foreground">{SYSTEM_LOG_SOURCE_LABELS[item.source]}</span>
                    <span className="col-span-full row-start-1 flex min-w-0 items-center justify-between gap-2 @min-[40rem]:col-span-1 @min-[40rem]:row-start-auto">
                      <span className="min-w-0 text-sm font-medium wrap-anywhere">
                        {item.summary}
                        {item.applicationId !== null ? (
                          <span className="ms-2 font-mono text-xs font-normal text-muted-foreground">
                            #{item.applicationId}
                          </span>
                        ) : null}
                      </span>
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {nextCursor ? (
          <div className="space-y-3 border-t border-hair px-4 py-3 text-center">
            {error === 'append' ? (
              <p role="alert" className="text-sm text-muted-foreground">
                暂时无法读取更多日志。
              </p>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              pending={loading === 'append'}
              onClick={() => {
                clearTimeout(timer.current)
                const q = normalizeSystemLogQuery(searchText)
                if (q !== filters.q) applyFilters({ ...filters, q })
                else void loadLogs(filters, nextCursor)
              }}
            >
              {error === 'append' ? '重试' : '加载更多'}
            </Button>
          </div>
        ) : null}
      </section>
      {selected ? <SystemLogDetail key={selected.id} event={selected} open={detailOpen} onClose={closeDetail} /> : null}
    </div>
  )
}
