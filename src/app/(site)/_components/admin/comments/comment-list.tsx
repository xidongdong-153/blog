/* eslint-disable next/no-img-element */
'use client'

import type { CommentConfirmState } from './comment-confirm-dialog'
import type {
  AdminCommentDeleteMode,
  AdminCommentItem,
  AdminCommentList,
  AdminCommentStatus,
  AdminCommentStatusCounts,
  AdminCommentType,
  AdminDeleteCommentResult,
  BatchDeleteCommentsResult,
  RestoreCommentResult,
  TogglePinResult,
} from '@/server/modules/comments/comments.types'
import {
  ArrowUpRight,
  Check,
  CornerDownRight,
  LoaderCircle,
  MessageSquare,
  MessageSquareReply,
  Minus,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { Input } from '../ui/input'
import { AdminPageHeader } from '../ui/page-header'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { StatusPill } from '../ui/status-pill'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { commentAdminRequest } from './comment-api'
import { CommentConfirmDialog } from './comment-confirm-dialog'
import { CommentThreadDrawer } from './comment-thread-drawer'

interface AdminCommentListProps {
  data: AdminCommentList
  status: AdminCommentStatus
  targetKey: string
  type: AdminCommentType
  query: string
}

const STATUS_TABS: { value: AdminCommentStatus; label: string; countKey: keyof AdminCommentStatusCounts }[] = [
  { value: 'active', label: '正常', countKey: 'active' },
  { value: 'pinned', label: '已置顶', countKey: 'pinned' },
  { value: 'deleted', label: '已软删', countKey: 'deleted' },
  { value: 'all', label: '全部', countKey: 'all' },
]

function buildCommentsUrl({
  status,
  targetKey,
  type,
  query,
  page,
}: {
  status: AdminCommentStatus
  targetKey?: string
  type: AdminCommentType
  query: string
  page?: number
}) {
  const params = new URLSearchParams()
  if (status && status !== 'active') params.set('status', status)
  if (targetKey) params.set('targetKey', targetKey)
  if (type && type !== 'all') params.set('type', type)
  if (query.trim()) params.set('q', query.trim())
  if (page && page > 1) params.set('page', String(page))
  const search = params.toString()
  return search ? `/admin/comments?${search}` : '/admin/comments'
}

interface CommentCheckboxProps {
  checked: boolean
  indeterminate?: boolean
  ariaLabel?: string
  className?: string
  onCheckedChange: (checked: boolean) => void
}

function CommentCheckbox({
  checked,
  indeterminate = false,
  ariaLabel,
  className,
  onCheckedChange,
}: CommentCheckboxProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate
    }
  }, [indeterminate])

  return (
    <span className={cn('relative inline-flex size-4 shrink-0 items-center justify-center', className)}>
      <input
        ref={inputRef}
        type="checkbox"
        checked={checked}
        aria-label={ariaLabel}
        onChange={(event) => onCheckedChange(event.target.checked)}
        className="peer size-4 cursor-pointer appearance-none rounded-[4px] border border-hair bg-background transition-colors hover:border-foreground/35 checked:border-primary checked:bg-primary indeterminate:border-primary indeterminate:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
      {indeterminate ? (
        <Minus
          className="pointer-events-none absolute size-3 stroke-[2.75] text-primary-foreground"
          aria-hidden="true"
        />
      ) : checked ? (
        <Check
          className="pointer-events-none absolute size-3 stroke-[2.75] text-primary-foreground"
          aria-hidden="true"
        />
      ) : null}
    </span>
  )
}

/**
 * 后台评论管理工作台：支持状态/文章/层级/搜索筛选、多选批量操作、楼层上下文抽屉与站长直回。
 */
export function AdminCommentListView({ data, status, targetKey, type, query }: AdminCommentListProps) {
  const router = useRouter()
  const [searchValue, setSearchValue] = useState(query)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [confirmState, setConfirmState] = useState<CommentConfirmState | null>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [filtering, startFilter] = useTransition()

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerFocusId, setDrawerFocusId] = useState<number | null>(null)
  const [drawerReplyMode, setDrawerReplyMode] = useState(false)
  const [drawerRefreshKey, setDrawerRefreshKey] = useState(0)

  const debounceTimerRef = useRef<number | null>(null)
  const confirmTriggerRef = useRef<HTMLElement | null>(null)
  const confirmOriginRef = useRef<DOMRect | null>(null)

  useEffect(() => {
    setSearchValue(query)
  }, [query])

  useEffect(() => {
    const visibleIds = new Set(data.items.map((item) => item.id))
    setSelectedIds((prev) => {
      const next = prev.filter((id) => visibleIds.has(id))
      return next.length === prev.length ? prev : next
    })
  }, [data.items])

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current)
    }
  }, [])

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const selectedItems = useMemo(() => data.items.filter((item) => selectedSet.has(item.id)), [data.items, selectedSet])
  const allPageSelected = data.items.length > 0 && selectedItems.length === data.items.length
  const somePageSelected = selectedItems.length > 0 && !allPageSelected

  function cancelDebounce() {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
  }

  function navigate(
    overrides: Partial<{
      status: AdminCommentStatus
      targetKey: string
      type: AdminCommentType
      query: string
      page: number
    }>,
    replace = false,
  ) {
    cancelDebounce()
    setSelectedIds([])
    const target = buildCommentsUrl({
      status: overrides.status ?? status,
      targetKey: overrides.targetKey !== undefined ? overrides.targetKey : targetKey,
      type: overrides.type ?? type,
      query: overrides.query !== undefined ? overrides.query : searchValue,
      page: overrides.page ?? 1,
    })
    startFilter(() => {
      if (replace) router.replace(target)
      else router.push(target)
    })
  }

  function clearSearch() {
    cancelDebounce()
    setSearchValue('')
    if (query.trim()) {
      navigate({ query: '' }, true)
    }
  }

  function toggleRowSelection(id: number, checked: boolean) {
    setSelectedIds((prev) =>
      checked ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((item) => item !== id),
    )
  }

  function togglePageSelection(checked: boolean) {
    setSelectedIds(checked ? data.items.map((item) => item.id) : [])
  }

  function openDrawer(commentId: number, replyMode = false) {
    setDrawerFocusId(commentId)
    setDrawerReplyMode(replyMode)
    setDrawerOpen(true)
  }

  async function handleTogglePin(comment: AdminCommentItem) {
    if (busyId !== null || confirmBusy || comment.deleted || comment.parentId !== null) return
    setBusyId(comment.id)
    setError('')
    try {
      const res = await commentAdminRequest<TogglePinResult>(`/${comment.id}/pin`, 'PATCH')
      toast.success(res.isPinned ? '已置顶该评论' : '已取消置顶')
      setDrawerRefreshKey((value) => value + 1)
      router.refresh()
    } catch (err) {
      const message = err instanceof Error ? err.message : '更新置顶状态失败'
      setError(message)
      toast.error(message)
    } finally {
      setBusyId(null)
    }
  }

  async function handleRestore(comment: AdminCommentItem) {
    if (busyId !== null || confirmBusy || !comment.deleted) return
    if (!comment.canRestore) {
      toast.error('该评论的正文已在历史删除中清空，无法恢复')
      return
    }
    setBusyId(comment.id)
    setError('')
    try {
      const res = await commentAdminRequest<RestoreCommentResult>(`/${comment.id}/restore`, 'PATCH')
      toast.success(res.restored ? '评论已恢复' : '评论无需恢复')
      setDrawerRefreshKey((value) => value + 1)
      router.refresh()
    } catch (err) {
      const message = err instanceof Error ? err.message : '恢复评论失败'
      setError(message)
      toast.error(message)
    } finally {
      setBusyId(null)
    }
  }

  async function handleConfirmDelete() {
    if (!confirmState || confirmBusy) return
    setConfirmBusy(true)
    setError('')

    try {
      if (confirmState.kind === 'single') {
        const { comment, mode } = confirmState
        const res = await commentAdminRequest<AdminDeleteCommentResult>(`/${comment.id}?mode=${mode}`, 'DELETE')
        if (res.mode === 'hard') {
          toast.success(
            res.cascadedReplyCount > 0 ? `已彻底删除该评论及 ${res.cascadedReplyCount} 条子回复` : '评论已彻底删除',
          )
          if (drawerOpen) {
            if (comment.parentId === null) {
              setDrawerOpen(false)
              setDrawerFocusId(null)
            } else if (drawerFocusId === comment.id) {
              setDrawerFocusId(comment.parentId)
              setDrawerRefreshKey((value) => value + 1)
            } else {
              setDrawerRefreshKey((value) => value + 1)
            }
          }
        } else {
          toast.success('评论已软删除（保留原正文）')
          if (drawerOpen) {
            setDrawerRefreshKey((value) => value + 1)
          }
        }
      } else {
        const { items, mode } = confirmState
        const ids = items.map((item) => item.id)
        const res = await commentAdminRequest<BatchDeleteCommentsResult>('/batch-delete', 'POST', { ids, mode })
        if (res.mode === 'hard') {
          toast.success(
            res.cascadedReplyCount > 0
              ? `已彻底删除 ${res.deletedCount} 条记录（含额外级联 ${res.cascadedReplyCount} 条子回复）`
              : `已彻底删除 ${res.deletedCount} 条评论`,
          )
          if (drawerOpen && drawerFocusId !== null && ids.includes(drawerFocusId)) {
            setDrawerOpen(false)
            setDrawerFocusId(null)
          } else if (drawerOpen) {
            setDrawerRefreshKey((value) => value + 1)
          }
        } else {
          toast.success(`已软删除 ${res.affectedCount} 条评论`)
          if (drawerOpen) {
            setDrawerRefreshKey((value) => value + 1)
          }
        }
        setSelectedIds([])
      }

      setConfirmState(null)
      router.refresh()
    } catch (err) {
      const message = err instanceof Error ? err.message : '删除评论失败'
      setError(message)
      toast.error(message)
    } finally {
      setConfirmBusy(false)
    }
  }

  function requestDelete(comment: AdminCommentItem, mode: AdminCommentDeleteMode, trigger?: HTMLElement | null) {
    const activeTrigger = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    confirmTriggerRef.current = activeTrigger
    confirmOriginRef.current = activeTrigger ? activeTrigger.getBoundingClientRect() : null
    setConfirmState({ kind: 'single', mode, comment })
  }

  const hasFilters = Boolean(query.trim() || status !== 'active' || targetKey || type !== 'all')
  const hasActiveSelected = selectedItems.some((item) => !item.deleted)

  return (
    <div className="flex flex-col gap-5 pb-8 font-sans">
      <AdminPageHeader
        title="评论"
        meta={
          <span className="font-mono tabular-nums">
            {hasFilters
              ? `当前筛选 ${data.total} / 全部 ${data.counts.all} 条`
              : `正常 ${data.counts.active} · 共 ${data.counts.all} 条`}
          </span>
        }
      />

      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <nav
          aria-label="评论状态筛选"
          className="inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg border border-hair bg-muted/45 p-1"
        >
          {STATUS_TABS.map((tab) => {
            const active = status === tab.value
            const count = data.counts[tab.countKey]
            return (
              <Link
                key={tab.value}
                href={buildCommentsUrl({ status: tab.value, targetKey, type, query: searchValue })}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  cancelDebounce()
                  setSelectedIds([])
                }}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                  active
                    ? 'border-hair bg-card text-foreground shadow-2xs'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums',
                    active ? 'bg-primary/10 text-primary' : 'bg-muted/80 text-muted-foreground',
                  )}
                >
                  {count}
                </span>
              </Link>
            )
          })}
        </nav>

        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <Select
            value={targetKey || '__all__'}
            onValueChange={(next) => navigate({ targetKey: next === '__all__' ? '' : next })}
          >
            <SelectTrigger size="sm" aria-label="按文章筛选" className="h-9 max-w-[14rem] min-w-[9rem] bg-card">
              <SelectValue placeholder="全部文章" />
            </SelectTrigger>
            <SelectContent align="end" className="max-w-[calc(100vw-2rem)] sm:max-w-sm">
              <SelectItem value="__all__">全部文章</SelectItem>
              {data.posts.map((post) => (
                <SelectItem key={post.targetKey} value={post.targetKey}>
                  <span className="block max-w-[16rem] truncate sm:max-w-[20rem]">
                    {post.title} ({post.count})
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={type} onValueChange={(next) => navigate({ type: next as AdminCommentType })}>
            <SelectTrigger size="sm" aria-label="按层级筛选" className="h-9 min-w-[7.5rem] bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="all">全部层级</SelectItem>
              <SelectItem value="top">仅顶级评论</SelectItem>
              <SelectItem value="reply">仅回复</SelectItem>
            </SelectContent>
          </Select>

          <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-initial">
            <label htmlFor="comments-search" className="sr-only">
              搜索评论正文、昵称或邮箱
            </label>
            {filtering ? (
              <LoaderCircle
                aria-hidden="true"
                className="pointer-events-none absolute top-2.5 left-3 size-4 animate-spin text-primary motion-reduce:animate-none"
              />
            ) : (
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
              />
            )}
            <Input
              id="comments-search"
              name="q"
              type="search"
              value={searchValue}
              maxLength={240}
              placeholder="搜索正文、昵称或邮箱…"
              className="h-9 bg-card pr-9 pl-9 text-sm"
              onChange={(event) => {
                const next = event.target.value
                setSearchValue(next)
                cancelDebounce()
                debounceTimerRef.current = window.setTimeout(() => {
                  debounceTimerRef.current = null
                  if (next.trim() !== query.trim()) {
                    navigate({ query: next }, true)
                  }
                }, 300)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && searchValue) {
                  event.preventDefault()
                  clearSearch()
                }
              }}
            />
            {searchValue && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={clearSearch}
                className="absolute top-1.5 right-1.5 inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {error && <AdminCallout tone="error">{error}</AdminCallout>}

      <div className="overflow-hidden rounded-xl border border-hair bg-card">
        {data.items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hair bg-muted/30 px-4 py-2.5">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none">
              <CommentCheckbox
                checked={allPageSelected}
                indeterminate={somePageSelected}
                onCheckedChange={togglePageSelection}
              />
              <span>{selectedItems.length > 0 ? `已选 ${selectedItems.length} 条` : '全选本页'}</span>
            </label>

            {selectedItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => setSelectedIds([])}
                >
                  取消选择
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!hasActiveSelected || confirmBusy}
                  onClick={(event) => {
                    confirmTriggerRef.current = event.currentTarget
                    confirmOriginRef.current = event.currentTarget.getBoundingClientRect()
                    setConfirmState({ kind: 'batch', mode: 'soft', items: selectedItems })
                  }}
                >
                  批量软删除
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={confirmBusy}
                  onClick={(event) => {
                    confirmTriggerRef.current = event.currentTarget
                    confirmOriginRef.current = event.currentTarget.getBoundingClientRect()
                    setConfirmState({ kind: 'batch', mode: 'hard', items: selectedItems })
                  }}
                >
                  批量彻底删除
                </Button>
              </div>
            )}
          </div>
        )}

        {data.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="flex size-10 items-center justify-center rounded-full border border-hair bg-muted/50 text-muted-foreground">
              <MessageSquare className="size-4.5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                {hasFilters ? '没有符合筛选条件的评论' : '暂无评论记录'}
              </p>
              <p className="text-xs text-muted-foreground">
                {hasFilters ? '尝试切换状态、文章筛选或清空搜索关键词。' : '读者发表的评论与回复会显示在这里。'}
              </p>
            </div>
            {hasFilters && (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/comments">清除筛选</Link>
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-hair">
            {data.items.map((item) => {
              const checked = selectedSet.has(item.id)
              const rowBusy = busyId === item.id || confirmBusy
              const fallbackInitial = (item.author.name || '访客').charAt(0).toUpperCase()
              const hasContent = item.content.trim().length > 0
              const anchorHref = item.postSlug ? `/blog/${item.postSlug}#comment-${item.id}` : null

              return (
                <li
                  key={item.id}
                  className={cn(
                    'flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-muted/20',
                    checked && 'bg-primary/[0.03]',
                  )}
                >
                  <CommentCheckbox
                    checked={checked}
                    ariaLabel={`选择评论 #${item.id}`}
                    className="mt-1"
                    onCheckedChange={(nextChecked) => toggleRowSelection(item.id, nextChecked)}
                  />

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <div className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hair bg-muted text-xs font-medium text-foreground">
                          {item.author.image ? (
                            <img src={item.author.image} alt={item.author.name} className="size-full object-cover" />
                          ) : (
                            <span>{fallbackInitial}</span>
                          )}
                        </div>
                        <span className="truncate text-xs font-semibold text-foreground">{item.author.name}</span>
                        <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">
                          {item.author.email}
                        </span>
                        {item.author.isOwner && <StatusPill tone="primary">站长</StatusPill>}
                        <StatusPill tone="muted">{item.parentId === null ? '顶级' : '回复'}</StatusPill>
                        {item.isPinned && (
                          <StatusPill tone="primary">
                            <Pin className="size-2.5" aria-hidden="true" />
                            置顶
                          </StatusPill>
                        )}
                        {item.deleted && (
                          <StatusPill tone="error" dot>
                            已软删
                          </StatusPill>
                        )}
                        {item.deleted && !item.canRestore && <StatusPill tone="warn">空正文不可恢复</StatusPill>}
                        {item.parentId === null && item.replyCount > 0 && (
                          <StatusPill tone="muted">{item.replyCount} 条回复</StatusPill>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono text-[11px]">#{item.id}</span>
                        <time
                          dateTime={item.createdAt}
                          title={formatDate(item.createdAt)}
                          suppressHydrationWarning
                          className="shrink-0 font-mono text-xs tabular-nums"
                        >
                          {formatRelativeTime(item.createdAt)}
                        </time>
                      </div>
                    </div>

                    {item.parentId !== null && item.replyToUser && (
                      <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <CornerDownRight className="size-3 shrink-0" aria-hidden="true" />
                        <span>回复 @{item.replyToUser.name}</span>
                      </div>
                    )}

                    <div>
                      {hasContent ? (
                        <p
                          className={cn(
                            'line-clamp-3 whitespace-pre-wrap break-words text-sm leading-relaxed',
                            item.deleted ? 'text-muted-foreground' : 'text-foreground',
                          )}
                        >
                          {item.content}
                        </p>
                      ) : (
                        <p className="text-xs italic text-muted-foreground">（历史删除已清空正文，无法恢复）</p>
                      )}
                      {item.deleted && item.deletedAt && (
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          软删除于 {formatDate(item.deletedAt)}（
                          <span suppressHydrationWarning>{formatRelativeTime(item.deletedAt)}</span>）
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      {anchorHref ? (
                        <Link
                          href={anchorHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
                        >
                          <span className="max-w-[16rem] truncate sm:max-w-sm">{item.postTitle}</span>
                          <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
                        </Link>
                      ) : (
                        <span className="truncate text-xs text-muted-foreground">{item.postTitle}</span>
                      )}

                      <div className="flex flex-wrap items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={filtering}
                          onClick={() => openDrawer(item.id, false)}
                          className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                        >
                          <MessageSquare className="size-3.5" aria-hidden="true" />
                          查看楼层
                        </Button>

                        {!item.deleted && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={filtering}
                            onClick={() => openDrawer(item.id, true)}
                            className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                          >
                            <MessageSquareReply className="size-3.5" aria-hidden="true" />
                            回复
                          </Button>
                        )}

                        {!item.deleted && item.parentId === null && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={rowBusy}
                            pending={busyId === item.id}
                            onClick={() => void handleTogglePin(item)}
                            className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                          >
                            {item.isPinned ? (
                              <>
                                <PinOff className="size-3.5" aria-hidden="true" />
                                取消置顶
                              </>
                            ) : (
                              <>
                                <Pin className="size-3.5" aria-hidden="true" />
                                置顶
                              </>
                            )}
                          </Button>
                        )}

                        {item.deleted ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                tabIndex={rowBusy || !item.canRestore ? 0 : undefined}
                                className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                              >
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={rowBusy || !item.canRestore}
                                  pending={busyId === item.id}
                                  onClick={() => void handleRestore(item)}
                                  className="h-8 px-2.5 text-xs text-emerald-700 hover:bg-emerald-700/10 hover:text-emerald-700 dark:text-emerald-400 dark:hover:bg-emerald-400/10 dark:hover:text-emerald-400"
                                >
                                  <RotateCcw className="size-3.5" aria-hidden="true" />
                                  恢复
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>
                              {item.canRestore ? '恢复这条评论' : '历史删除已清空正文，无法恢复'}
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={rowBusy}
                            onClick={(event) => requestDelete(item, 'soft', event.currentTarget)}
                            className="h-8 px-2.5 text-xs text-amber-700 hover:bg-amber-700/10 hover:text-amber-700 dark:text-amber-400 dark:hover:bg-amber-400/10 dark:hover:text-amber-400"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            软删除
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={rowBusy}
                          onClick={(event) => requestDelete(item, 'hard', event.currentTarget)}
                          className="h-8 px-2.5 text-xs text-rose-600 hover:bg-rose-600/10 hover:text-rose-600 dark:text-rose-400 dark:hover:bg-rose-400/10 dark:hover:text-rose-400"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          彻底删除
                        </Button>
                      </div>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {(data.totalPages > 1 || data.page > 1) && (
        <nav aria-label="评论列表分页" className="flex items-center justify-between border-t border-hair pt-4 text-sm">
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            第 {data.page} / {data.totalPages} 页 · 共 {data.total} 条
          </span>
          <div className="flex gap-2">
            {data.page > 1 && (
              <Button asChild variant="outline" size="sm">
                <Link href={buildCommentsUrl({ status, targetKey, type, query: searchValue, page: data.page - 1 })}>
                  上一页
                </Link>
              </Button>
            )}
            {data.page < data.totalPages && (
              <Button asChild variant="outline" size="sm">
                <Link href={buildCommentsUrl({ status, targetKey, type, query: searchValue, page: data.page + 1 })}>
                  下一页
                </Link>
              </Button>
            )}
          </div>
        </nav>
      )}

      <CommentThreadDrawer
        open={drawerOpen}
        focusCommentId={drawerFocusId}
        initialReplyMode={drawerReplyMode}
        refreshKey={drawerRefreshKey}
        busyId={busyId}
        onOpenChange={(open) => {
          if (!open && (confirmState !== null || confirmBusy)) return
          setDrawerOpen(open)
          if (!open) {
            setDrawerReplyMode(false)
          }
        }}
        onTogglePin={handleTogglePin}
        onRestore={handleRestore}
        onRequestDelete={requestDelete}
        onReplied={() => router.refresh()}
      />

      <CommentConfirmDialog
        state={confirmState}
        busy={confirmBusy}
        triggerRef={confirmTriggerRef}
        originRectRef={confirmOriginRef}
        onConfirm={() => void handleConfirmDelete()}
        onClose={() => setConfirmState(null)}
      />
    </div>
  )
}
