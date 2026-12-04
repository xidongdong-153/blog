'use client'

import type {
  AdminFriendLinkCounts,
  AdminFriendLinkDto,
  AdminFriendLinkFilter,
  AdminFriendLinkListResult,
  FriendLinkBatchCheckResult,
  FriendLinkCheckResult,
} from '@/server/modules/links/links.types'
import {
  Activity,
  Check,
  ExternalLink,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { formatDate, formatRelativeTime } from '@/lib/date'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Input } from '../ui/input'
import { AdminPageHeader } from '../ui/page-header'
import { StatusPill } from '../ui/status-pill'
import { Switch } from '../ui/switch'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { linkAdminRequest } from './link-api'
import { LinkFormDrawer } from './link-form-drawer'
import { LinkReviewDialog } from './link-review-dialog'

const STATUS_TABS: Array<{ value: AdminFriendLinkFilter; label: string; countKey: keyof AdminFriendLinkCounts }> = [
  { value: 'all', label: '全部', countKey: 'all' },
  { value: 'pending', label: '待审核', countKey: 'pending' },
  { value: 'approved', label: '已通过', countKey: 'approved' },
  { value: 'rejected', label: '已婉拒', countKey: 'rejected' },
  { value: 'broken', label: '掉链', countKey: 'broken' },
]

const STATUS_LABEL: Record<AdminFriendLinkDto['status'], { label: string; tone: 'warn' | 'ok' | 'muted' }> = {
  pending: { label: '待审核', tone: 'warn' },
  approved: { label: '已通过', tone: 'ok' },
  rejected: { label: '已婉拒', tone: 'muted' },
}

function buildLinksUrl({ status, query, page }: { status: AdminFriendLinkFilter; query: string; page?: number }) {
  const params = new URLSearchParams()
  if (status !== 'all') params.set('status', status)
  if (query.trim()) params.set('q', query.trim())
  if (page && page > 1) params.set('page', String(page))
  const search = params.toString()
  return search ? `/admin/links?${search}` : '/admin/links'
}

function HealthBadge({ probe }: { probe: FriendLinkCheckResult }) {
  if (probe.ok) {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-emerald-700/25 bg-emerald-700/8 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-400">
        <span>正常</span>
        {probe.statusCode !== null && <span>{probe.statusCode}</span>}
        <span>·</span>
        <span>{probe.latencyMs}ms</span>
      </span>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className="inline-flex max-w-full cursor-help items-center gap-1 rounded border border-rose-600/30 bg-rose-600/8 px-1.5 py-0.5 font-mono text-[11px] text-rose-600 focus-visible:outline-2 focus-visible:outline-ring dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-400"
        >
          <span className="shrink-0">异常</span>
          {probe.statusCode !== null && <span className="shrink-0">{probe.statusCode}</span>}
          <span className="truncate">{probe.error || '无法访问'}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{probe.error ?? '探测失败'}</TooltipContent>
    </Tooltip>
  )
}

export function LinksManager({
  data,
  status,
  query,
  initialActionNew = false,
}: {
  data: AdminFriendLinkListResult
  status: AdminFriendLinkFilter
  query: string
  initialActionNew?: boolean
}) {
  const router = useRouter()
  const [searchValue, setSearchValue] = useState(query)
  const [filtering, startFilter] = useTransition()
  const [error, setError] = useState('')

  const [drawerOpen, setDrawerOpen] = useState(initialActionNew)
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit'>('create')
  const [editingLink, setEditingLink] = useState<AdminFriendLinkDto | null>(null)

  const [reviewState, setReviewState] = useState<{
    open: boolean
    link: AdminFriendLinkDto | null
    action: 'approve' | 'reject'
  }>({ open: false, link: null, action: 'approve' })

  const [deleteTarget, setDeleteTarget] = useState<AdminFriendLinkDto | null>(null)
  const [deleting, setDeleting] = useState(false)

  const [checkingIds, setCheckingIds] = useState<Record<number, boolean>>({})
  const [togglingIds, setTogglingIds] = useState<Record<number, boolean>>({})
  const [probeResults, setProbeResults] = useState<Record<number, FriendLinkCheckResult>>({})
  const [batchChecking, setBatchChecking] = useState(false)
  const [batchSummary, setBatchSummary] = useState<FriendLinkBatchCheckResult | null>(null)

  const focusTriggerRef = useRef<HTMLButtonElement | null>(null)
  const originRectRef = useRef<DOMRect | null>(null)
  const debounceTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setSearchValue(query)
  }, [query])

  useEffect(() => {
    if (initialActionNew) {
      setDrawerMode('create')
      setEditingLink(null)
      setDrawerOpen(true)
    }
  }, [initialActionNew])

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current)
    }
  }, [])

  function cancelDebounce() {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
  }

  function navigateWithSearch(nextQuery: string, replace = true) {
    const target = buildLinksUrl({ status, query: nextQuery })
    startFilter(() => {
      if (replace) router.replace(target)
      else router.push(target)
    })
  }

  function handleDrawerOpenChange(nextOpen: boolean) {
    setDrawerOpen(nextOpen)
    if (!nextOpen && initialActionNew) {
      router.replace(buildLinksUrl({ status, query: searchValue, page: data.page }))
    }
  }

  async function handleBatchCheck() {
    if (batchChecking) return
    setBatchChecking(true)
    setError('')
    const loadingId = toast.loading('正在探测已通过友链连通性…')
    try {
      const result = await linkAdminRequest<FriendLinkBatchCheckResult>('/check-batch', 'POST', {
        scope: 'approved',
        autoUpdateBroken: false,
      })
      setBatchSummary(result)
      setProbeResults((prev) => {
        const next = { ...prev }
        for (const item of result.results) next[item.id] = item
        return next
      })
      if (result.total === 0) {
        toast.info('当前没有可探测的已通过友链', { id: loadingId })
      } else if (result.failedCount === 0) {
        toast.success(`已检测 ${result.total} 条友链，全部连通`, { id: loadingId })
      } else {
        toast.warning(`检测完成：${result.okCount} 条正常，${result.failedCount} 条异常`, { id: loadingId })
      }
    } catch (cause) {
      toast.dismiss(loadingId)
      setError(cause instanceof Error ? cause.message : '批量检测失败，请稍后重试')
    } finally {
      setBatchChecking(false)
    }
  }

  async function handleCheckOne(link: AdminFriendLinkDto) {
    if (checkingIds[link.id]) return
    setCheckingIds((prev) => ({ ...prev, [link.id]: true }))
    setError('')
    try {
      const result = await linkAdminRequest<FriendLinkCheckResult>(`/${link.id}/check`, 'POST', {
        autoUpdateBroken: false,
      })
      setProbeResults((prev) => ({ ...prev, [link.id]: result }))
      if (result.ok) {
        toast.success(`「${link.name}」连通正常（${result.statusCode ?? 200} · ${result.latencyMs}ms）`)
      } else {
        toast.warning(`「${link.name}」探测异常：${result.error || `HTTP ${result.statusCode}`}`)
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '探测失败')
    } finally {
      setCheckingIds((prev) => ({ ...prev, [link.id]: false }))
    }
  }

  async function handleToggleBroken(link: AdminFriendLinkDto, nextBroken: boolean) {
    if (togglingIds[link.id]) return
    setTogglingIds((prev) => ({ ...prev, [link.id]: true }))
    setError('')
    try {
      await linkAdminRequest<AdminFriendLinkDto>(`/${link.id}`, 'PATCH', { isBroken: nextBroken })
      toast.success(nextBroken ? `已将「${link.name}」标为掉链，前台已隐藏` : `已恢复「${link.name}」正常展示`)
      router.refresh()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '更新掉链状态失败')
    } finally {
      setTogglingIds((prev) => ({ ...prev, [link.id]: false }))
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    setError('')
    try {
      await linkAdminRequest<{ id: number }>(`/${deleteTarget.id}`, 'DELETE')
      toast.success(`已删除友链「${deleteTarget.name}」`)
      setDeleteTarget(null)
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除失败，请稍后重试')
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const hasFilters = Boolean(query.trim() || status !== 'all')

  return (
    <div className="flex flex-col gap-5 pb-8 font-sans">
      <AdminPageHeader
        title="友链"
        meta={
          <span className="font-mono tabular-nums">
            {hasFilters ? `筛选 ${data.total} / ${data.counts.all} 条` : `共 ${data.counts.all} 条`}
            {data.counts.pending > 0 ? ` · ${data.counts.pending} 待审` : ''}
          </span>
        }
        actions={
          <>
            <Button variant="outline" size="sm" pending={batchChecking} onClick={() => void handleBatchCheck()}>
              <Activity />
              检测已通过友链
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setDrawerMode('create')
                setEditingLink(null)
                setDrawerOpen(true)
              }}
            >
              <Plus />
              新增友链
            </Button>
          </>
        }
      />

      {/* 状态分段筛选 + 关键词搜索 */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          value={status}
          onValueChange={(next) => {
            cancelDebounce()
            const target = buildLinksUrl({ status: next as AdminFriendLinkFilter, query: searchValue })
            startFilter(() => router.push(target))
          }}
        >
          <TabsList className="h-auto w-fit max-w-full flex-wrap gap-1 border border-hair bg-muted/45 p-1">
            {STATUS_TABS.map((tab) => {
              const countValue = data.counts[tab.countKey]
              const active = status === tab.value
              return (
                <TabsTrigger key={tab.value} value={tab.value} className="h-8 flex-initial px-2.5 py-1 text-xs">
                  <span>{tab.label}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums ${
                      active ? 'bg-primary/10 text-primary' : 'bg-muted/80 text-muted-foreground'
                    }`}
                  >
                    {countValue}
                  </span>
                </TabsTrigger>
              )
            })}
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <form
            action="/admin/links"
            method="get"
            className="relative min-w-0 flex-1 sm:w-64 sm:flex-initial"
            onSubmit={(event) => {
              event.preventDefault()
              cancelDebounce()
              navigateWithSearch(searchValue, false)
            }}
          >
            <label htmlFor="links-search" className="sr-only">
              搜索友链名称、网址或站长
            </label>
            {filtering ? (
              <LoaderCircle
                aria-label="正在筛选"
                className="pointer-events-none absolute top-2.5 left-3 size-4 animate-spin text-primary motion-reduce:animate-none"
              />
            ) : (
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
              />
            )}
            <Input
              id="links-search"
              name="q"
              type="search"
              value={searchValue}
              maxLength={100}
              placeholder="搜索站点、网址或邮箱…"
              className="h-9 bg-card pr-8 pl-9 text-sm"
              onChange={(event) => {
                const next = event.target.value
                setSearchValue(next)
                cancelDebounce()
                debounceTimerRef.current = window.setTimeout(navigateWithSearch, 300, next, true)
              }}
            />
            {searchValue && (
              <button
                type="button"
                onClick={() => {
                  cancelDebounce()
                  setSearchValue('')
                  if (query.trim()) navigateWithSearch('', true)
                }}
                aria-label="清空搜索"
                className="absolute top-1 right-1 inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </form>

          {hasFilters && (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="h-9 shrink-0 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <Link
                href="/admin/links"
                onClick={() => {
                  cancelDebounce()
                  setSearchValue('')
                }}
              >
                清除筛选
              </Link>
            </Button>
          )}
        </div>
      </div>

      {batchSummary && (
        <AdminCallout tone={batchSummary.failedCount > 0 ? 'warn' : 'ok'}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              本次共探测 {batchSummary.total} 条已通过友链：正常 {batchSummary.okCount} 条，异常{' '}
              {batchSummary.failedCount} 条{batchSummary.truncated ? '（已截断前 50 条）' : ''}
              。可在对应行切换「掉链」开关决定是否在前台隐藏。
            </span>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setBatchSummary(null)}>
              收起
            </Button>
          </div>
        </AdminCallout>
      )}

      {error && (
        <AdminCallout tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <Button variant="ghost" size="sm" onClick={() => router.refresh()}>
              刷新列表
            </Button>
          </div>
        </AdminCallout>
      )}

      {/* 友链台账 */}
      <div aria-busy={filtering || batchChecking} className="overflow-hidden rounded-xl border border-hair bg-card">
        <div className="hidden grid-cols-[minmax(0,1fr)_8rem_4.5rem_5.5rem_auto] gap-4 border-b border-hair bg-muted/30 px-5 py-2.5 text-xs font-medium text-muted-foreground lg:grid">
          <span>站点</span>
          <span>状态与连通</span>
          <span>掉链隐藏</span>
          <span>更新</span>
          <span className="text-right">操作</span>
        </div>

        {data.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-5 py-14 text-center text-sm text-muted-foreground">
            <p>{hasFilters ? '没有匹配筛选条件的友链。' : '还没有友链记录。'}</p>
            <div className="flex flex-wrap items-center gap-2">
              {hasFilters && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/admin/links">清除筛选</Link>
                </Button>
              )}
              <Button
                size="sm"
                onClick={() => {
                  setDrawerMode('create')
                  setEditingLink(null)
                  setDrawerOpen(true)
                }}
              >
                新增友链
              </Button>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-hair">
            {data.items.map((item) => {
              const badge = STATUS_LABEL[item.status]
              const probe = probeResults[item.id]
              const checking = Boolean(checkingIds[item.id])
              const toggling = Boolean(togglingIds[item.id])
              return (
                <li
                  key={item.id}
                  className="grid min-w-0 gap-x-4 gap-y-3 px-5 py-3.5 transition-colors hover:bg-muted/25 lg:grid-cols-[minmax(0,1fr)_8rem_4.5rem_5.5rem_auto] lg:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-w-0 max-w-full items-center gap-1 text-sm font-medium text-foreground transition-colors hover:text-primary"
                      >
                        <span className="[overflow-wrap:anywhere]">{item.name}</span>
                        <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </a>
                      {item.sortOrder !== 0 && (
                        <span className="rounded border border-hair bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                          权重 {item.sortOrder}
                        </span>
                      )}
                      {item.hasAddedUs && (
                        <span className="rounded border border-emerald-700/20 bg-emerald-700/5 px-1.5 py-0.5 text-[11px] text-emerald-700 dark:border-emerald-400/20 dark:text-emerald-400">
                          已互链
                        </span>
                      )}
                    </div>
                    <p className="line-clamp-1 text-xs text-muted-foreground">{item.description}</p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted-foreground">
                      <span className="max-w-full truncate">{item.url}</span>
                      {item.ownerName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.ownerName}</span>
                        </>
                      )}
                      {item.email && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{item.email}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill tone={badge.tone} dot>
                      {badge.label}
                    </StatusPill>
                    {item.isBroken && <StatusPill tone="error">掉链</StatusPill>}
                    {probe && <HealthBadge probe={probe} />}
                  </div>

                  <div className="flex items-center gap-2">
                    <Switch
                      size="sm"
                      checked={item.isBroken}
                      disabled={toggling}
                      aria-label={`切换「${item.name}」掉链状态`}
                      onCheckedChange={(checked) => void handleToggleBroken(item, checked)}
                    />
                    <span className="text-xs text-muted-foreground lg:hidden">
                      {item.isBroken ? '掉链隐藏' : '正常'}
                    </span>
                  </div>

                  <time
                    dateTime={item.updatedAt}
                    title={formatDate(item.updatedAt)}
                    className="font-mono text-xs tabular-nums text-muted-foreground"
                  >
                    {formatRelativeTime(item.updatedAt)}
                  </time>

                  <div className="flex flex-wrap items-center gap-1 lg:flex-nowrap lg:justify-end">
                    {item.status === 'pending' && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs"
                          onClick={(event) => {
                            focusTriggerRef.current = event.currentTarget
                            originRectRef.current = event.currentTarget.getBoundingClientRect()
                            setReviewState({ open: true, link: item, action: 'approve' })
                          }}
                        >
                          <Check />
                          通过
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-xs text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                          onClick={(event) => {
                            focusTriggerRef.current = event.currentTarget
                            originRectRef.current = event.currentTarget.getBoundingClientRect()
                            setReviewState({ open: true, link: item, action: 'reject' })
                          }}
                        >
                          拒绝
                        </Button>
                      </>
                    )}

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`检测「${item.name}」连通性`}
                          pending={checking}
                          onClick={() => void handleCheckOne(item)}
                        >
                          <Activity />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>检测连通性</TooltipContent>
                    </Tooltip>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`编辑「${item.name}」`}
                          onClick={() => {
                            setDrawerMode('edit')
                            setEditingLink(item)
                            setDrawerOpen(true)
                          }}
                        >
                          <Pencil />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>编辑</TooltipContent>
                    </Tooltip>

                    <DropdownMenu>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`更多操作「${item.name}」`}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                        </TooltipTrigger>
                        <TooltipContent>更多操作</TooltipContent>
                      </Tooltip>
                      <DropdownMenuContent align="end" className="w-40">
                        {item.status === 'rejected' && (
                          <DropdownMenuItem
                            onSelect={(event) => {
                              originRectRef.current =
                                event.currentTarget instanceof HTMLElement
                                  ? event.currentTarget.getBoundingClientRect()
                                  : null
                              setReviewState({ open: true, link: item, action: 'approve' })
                            }}
                          >
                            <Check />
                            通过
                          </DropdownMenuItem>
                        )}
                        {item.status === 'approved' && (
                          <DropdownMenuItem
                            onSelect={(event) => {
                              originRectRef.current =
                                event.currentTarget instanceof HTMLElement
                                  ? event.currentTarget.getBoundingClientRect()
                                  : null
                              setReviewState({ open: true, link: item, action: 'reject' })
                            }}
                          >
                            <X />
                            拒绝
                          </DropdownMenuItem>
                        )}
                        {item.status !== 'pending' && <DropdownMenuSeparator />}
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={(event) => {
                            originRectRef.current =
                              event.currentTarget instanceof HTMLElement
                                ? event.currentTarget.getBoundingClientRect()
                                : null
                            setDeleteTarget(item)
                          }}
                        >
                          <Trash2 />
                          永久删除
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {(data.totalPages > 1 || data.page > 1) && (
        <nav aria-label="友链列表分页" className="flex items-center justify-between border-t border-hair pt-4 text-sm">
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            第 {data.page} / {data.totalPages} 页
          </span>
          <div className="flex gap-2">
            {data.page > 1 && (
              <Button asChild variant="outline" size="sm">
                <Link href={buildLinksUrl({ status, query: searchValue, page: data.page - 1 })}>上一页</Link>
              </Button>
            )}
            {data.page < data.totalPages && (
              <Button asChild variant="outline" size="sm">
                <Link href={buildLinksUrl({ status, query: searchValue, page: data.page + 1 })}>下一页</Link>
              </Button>
            )}
          </div>
        </nav>
      )}

      <LinkFormDrawer
        open={drawerOpen}
        mode={drawerMode}
        link={editingLink}
        onOpenChange={handleDrawerOpenChange}
        onSaved={() => router.refresh()}
      />

      <LinkReviewDialog
        open={reviewState.open}
        link={reviewState.link}
        action={reviewState.action}
        returnFocusRef={focusTriggerRef}
        originRectRef={originRectRef}
        onOpenChange={(next) => setReviewState((prev) => ({ ...prev, open: next }))}
        onReviewed={() => router.refresh()}
      />

      <AlertDialog
        triggerRef={focusTriggerRef}
        originRectRef={originRectRef}
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next && !deleting) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent
          className="font-sans"
          onEscapeKeyDown={(event) => {
            if (deleting) event.preventDefault()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>永久删除友链</AlertDialogTitle>
            <AlertDialogDescription className="break-words leading-relaxed">
              {deleteTarget ? `确认永久删除「${deleteTarget.name}」（${deleteTarget.url}）？此操作不可恢复。` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <Button variant="destructive" pending={deleting} onClick={() => void handleDeleteConfirm()}>
              确认删除
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
