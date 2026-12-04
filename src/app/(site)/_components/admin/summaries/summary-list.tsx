'use client'

import type { StatusPillTone } from '../ui/status-pill'
import type { SummaryPreviewTarget } from './summary-preview-drawer'
import type {
  AdminSummaryCounts,
  AdminSummaryFilter,
  AdminSummaryOverview,
  AdminSummaryPostItem,
  AdminSummaryStatus,
  AdminSummarySyncResult,
  DeleteSummaryCacheResult,
  GenerateSingleSummaryResult,
} from '@/server/modules/posts/posts-summaries-admin.service'
import { ArrowUpRight, Eye, FileText, LoaderCircle, RefreshCw, Search, Sparkles, Trash2, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { cn } from '@/lib/utils'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { Input } from '../ui/input'
import { AdminPageHeader } from '../ui/page-header'
import { StatusPill } from '../ui/status-pill'
import { summaryAdminRequest } from './summaries-api'
import { SummaryPreviewDrawer } from './summary-preview-drawer'

interface AdminSummaryListViewProps {
  data: AdminSummaryOverview
  status: AdminSummaryFilter
  query: string
}

const FILTER_TABS: {
  value: AdminSummaryFilter
  label: string
  countKey: keyof AdminSummaryCounts
}[] = [
  { value: 'all', label: '全部已发布', countKey: 'published' },
  { value: 'fresh', label: '最新', countKey: 'fresh' },
  { value: 'stale', label: '正文已变更', countKey: 'stale' },
  { value: 'missing', label: '缺失', countKey: 'missing' },
  { value: 'disabled', label: '已禁用', countKey: 'disabled' },
  { value: 'orphaned', label: '孤立缓存', countKey: 'orphaned' },
]

const STATUS_META: Record<AdminSummaryStatus, { label: string; tone: StatusPillTone }> = {
  fresh: { label: '最新', tone: 'ok' },
  stale: { label: '正文已变更', tone: 'warn' },
  missing: { label: '缺失', tone: 'error' },
  disabled: { label: '已禁用', tone: 'muted' },
}

const OUTCOME_META: Record<
  AdminSummarySyncResult['items'][number]['outcome'],
  { label: string; tone: StatusPillTone }
> = {
  generated: { label: '已生成', tone: 'ok' },
  skipped: { label: '跳过', tone: 'muted' },
  disabled: { label: '已禁用', tone: 'muted' },
  failed: { label: '失败', tone: 'error' },
}

function buildSummariesUrl({ status, query }: { status: AdminSummaryFilter; query: string }) {
  const params = new URLSearchParams()
  if (status && status !== 'all') params.set('status', status)
  if (query.trim()) params.set('q', query.trim())
  const search = params.toString()
  return search ? `/admin/summaries?${search}` : '/admin/summaries'
}

export function AdminSummaryListView({ data, status, query }: AdminSummaryListViewProps) {
  const router = useRouter()
  const [searchValue, setSearchValue] = useState(query)
  const [filtering, startFilter] = useTransition()
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [syncResult, setSyncResult] = useState<AdminSummarySyncResult | null>(null)
  const [previewTarget, setPreviewTarget] = useState<SummaryPreviewTarget | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ slug: string; title: string; isOrphaned: boolean } | null>(null)
  const debounceRef = useRef<number | null>(null)
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    setSearchValue(query)
  }, [query])

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current)
    }
  }, [])

  function navigate(next: Partial<{ status: AdminSummaryFilter; query: string }>) {
    const url = buildSummariesUrl({
      status: next.status ?? status,
      query: next.query ?? searchValue,
    })
    startFilter(() => {
      router.replace(url)
    })
  }

  function handleSearchChange(value: string) {
    setSearchValue(value)
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(() => {
      navigate({ query: value })
    }, 280)
  }

  async function handleBatchSync() {
    setBusyKey('sync')
    try {
      const result = await summaryAdminRequest<AdminSummarySyncResult>('/sync', 'POST')
      setSyncResult(result)
      if (!result.modelReady) {
        toast.error('文本模型未就绪，请先前往 AI 模型配置启用文本模型')
      } else if (result.failed > 0) {
        toast.warning(`同步完成：新生成 ${result.generated} 篇，失败 ${result.failed} 篇`)
      } else if (result.generated > 0) {
        toast.success(`已同步 ${result.generated} 篇文章摘要`)
      } else {
        toast.info('所有可生成文章的摘要均已是最新状态')
      }
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '批量同步摘要失败')
    } finally {
      setBusyKey(null)
    }
  }

  async function handleGenerateSingle(item: AdminSummaryPostItem) {
    setBusyKey(`gen:${item.postId}`)
    try {
      const result = await summaryAdminRequest<GenerateSingleSummaryResult>(
        `/${encodeURIComponent(item.postId)}/generate`,
        'POST',
      )
      toast.success(`已更新《${item.title}》的公开摘要`)
      if (previewTarget?.kind === 'post' && previewTarget.item.postId === item.postId) {
        setPreviewTarget({
          kind: 'post',
          item: {
            ...item,
            status: 'fresh',
            cachedSummary: result.summary,
            cachedHash: result.contentHash,
            cachedModel: result.model,
            cachedProtocol: result.protocol,
            cachedUpdatedAt: result.updatedAt,
          },
        })
      }
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '生成摘要失败')
    } finally {
      setBusyKey(null)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    setBusyKey(`del:${deleteTarget.slug}`)
    try {
      await summaryAdminRequest<DeleteSummaryCacheResult>(`/${encodeURIComponent(deleteTarget.slug)}`, 'DELETE')
      toast.success(
        deleteTarget.isOrphaned ? `已清理孤立缓存 /${deleteTarget.slug}` : `已清除《${deleteTarget.title}》的摘要缓存`,
      )
      if (
        (previewTarget?.kind === 'post' && previewTarget.item.slug === deleteTarget.slug) ||
        (previewTarget?.kind === 'orphaned' && previewTarget.item.slug === deleteTarget.slug)
      ) {
        setPreviewTarget(null)
      }
      setDeleteTarget(null)
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '清除缓存失败')
    } finally {
      setBusyKey(null)
    }
  }

  const pendingSyncCount = data.counts.missing + data.counts.stale

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="摘要缓存"
        meta={
          data.model.ready ? (
            <StatusPill tone="ok" dot>
              模型就绪 · {data.model.modelId}
            </StatusPill>
          ) : (
            <StatusPill tone="warn" dot>
              文本模型未就绪
            </StatusPill>
          )
        }
        actions={
          <Button
            size="sm"
            disabled={!data.model.ready || pendingSyncCount === 0 || busyKey !== null}
            pending={busyKey === 'sync'}
            onClick={() => void handleBatchSync()}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            批量同步缺失与过期{pendingSyncCount > 0 ? ` (${pendingSyncCount})` : ''}
          </Button>
        }
      />

      {!data.model.ready && (
        <AdminCallout tone="warn" title="文本模型尚未配置或未启用">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>当前无法生成或批量同步文章公开摘要，但仍可查看与清理既有缓存。</span>
            <Button variant="outline" size="sm" asChild>
              <Link href="/admin/ai?tab=models">
                前往配置文本模型
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </AdminCallout>
      )}

      {syncResult && (
        <AdminCallout
          tone={syncResult.failed > 0 ? 'warn' : syncResult.generated > 0 ? 'ok' : 'info'}
          title={`最近一次批量同步结果（共 ${syncResult.total} 篇已发布文章）`}
        >
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3 tabular-nums">
                <span>新生成 {syncResult.generated}</span>
                <span>跳过 {syncResult.skipped}</span>
                <span>已禁用 {syncResult.disabled}</span>
                <span className={cn(syncResult.failed > 0 && 'font-medium text-rose-600 dark:text-rose-400')}>
                  失败 {syncResult.failed}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSyncResult(null)}
                className="cursor-pointer text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                收起结果
              </button>
            </div>
            {syncResult.items.length > 0 && (
              <ul className="max-h-52 space-y-1 overflow-y-auto rounded-md border border-hair bg-background/70 p-2">
                {syncResult.items.map((entry) => (
                  <li
                    key={entry.postId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded px-2 py-1 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <StatusPill tone={OUTCOME_META[entry.outcome].tone}>
                        {OUTCOME_META[entry.outcome].label}
                      </StatusPill>
                      <span className="truncate font-medium text-foreground">{entry.title}</span>
                      <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline [overflow-wrap:anywhere]">
                        /{entry.slug}
                      </span>
                    </div>
                    {entry.reason && (
                      <span className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">{entry.reason}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </AdminCallout>
      )}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {FILTER_TABS.map((tab) => {
          const active = status === tab.value
          const count = data.counts[tab.countKey]
          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => navigate({ status: tab.value })}
              className={cn(
                'flex cursor-pointer flex-col items-start gap-1 rounded-lg border px-3.5 py-2.5 text-left transition-colors',
                active
                  ? 'border-primary/40 bg-primary/[0.06] text-foreground'
                  : 'border-hair bg-card text-muted-foreground hover:bg-muted/40 hover:text-foreground',
              )}
            >
              <span className="text-xs">{tab.label}</span>
              <span className="text-lg font-semibold tracking-tight tabular-nums text-foreground">{count}</span>
            </button>
          )
        })}
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="relative w-full max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={searchValue}
            onChange={(event) => handleSearchChange(event.target.value)}
            placeholder="搜索文章标题、地址或摘要内容…"
            aria-label="搜索文章或摘要"
            className="pr-8 pl-9"
          />
          {searchValue && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => {
                setSearchValue('')
                navigate({ query: '' })
              }}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        {filtering && <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />}
      </div>

      {status !== 'orphaned' && (
        <section className="space-y-2.5">
          {data.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-hair py-14 text-center">
              <FileText className="size-8 text-muted-foreground/50" aria-hidden="true" />
              <p className="text-sm font-medium text-foreground">没有匹配的已发布文章</p>
              <p className="text-xs text-muted-foreground">尝试切换状态筛选或清空搜索关键词</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-hair bg-card">
              <div className="divide-y divide-hair">
                {data.items.map((item) => {
                  const statusMeta = STATUS_META[item.status]
                  const isGenerating = busyKey === `gen:${item.postId}`
                  const hasCache = item.cachedSummary !== null || item.cachedHash !== null
                  return (
                    <div
                      key={item.postId}
                      className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/25 lg:flex-row lg:items-start lg:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/admin/posts/${item.postId}/edit`}
                            className="truncate text-sm font-semibold text-foreground hover:text-primary hover:underline"
                          >
                            {item.title}
                          </Link>
                          <StatusPill tone={statusMeta.tone} dot>
                            {statusMeta.label}
                          </StatusPill>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                          <span className="font-mono [overflow-wrap:anywhere]">/{item.slug}</span>
                          <span>发布于 {formatDate(item.date)}</span>
                          {item.cachedModel && <span className="font-mono">模型 {item.cachedModel}</span>}
                          {item.cachedUpdatedAt && <span>更新于 {formatRelativeTime(item.cachedUpdatedAt)}</span>}
                        </div>

                        {item.cachedSummary ? (
                          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {item.cachedSummary}
                          </p>
                        ) : (
                          <p className="text-xs text-muted-foreground/75">
                            {item.status === 'disabled' ? '已在文章设置中禁用 AI 摘要' : '尚未生成公开摘要缓存'}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button variant="ghost" size="sm" onClick={() => setPreviewTarget({ kind: 'post', item })}>
                          <Eye className="size-3.5" aria-hidden="true" />
                          详情
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={item.disableAiSummary || !data.model.ready || busyKey !== null}
                          pending={isGenerating}
                          onClick={() => void handleGenerateSingle(item)}
                        >
                          <RefreshCw className="size-3.5" aria-hidden="true" />
                          {item.cachedSummary ? '重生成' : '生成'}
                        </Button>
                        {hasCache && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyKey !== null}
                            onClick={(event) => {
                              deleteTriggerRef.current = event.currentTarget
                              setDeleteTarget({ slug: item.slug, title: item.title, isOrphaned: false })
                            }}
                            className="text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            清除
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {(status === 'orphaned' || (status === 'all' && data.orphaned.length > 0)) && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              孤立缓存项
              <span className="ml-1.5 text-xs font-normal text-muted-foreground tabular-nums">
                ({data.orphaned.length})
              </span>
            </h2>
            <span className="text-xs text-muted-foreground">对应文章已撤回或删除，可安全清理</span>
          </div>

          {data.orphaned.length === 0 ? (
            <div className="rounded-xl border border-dashed border-hair py-12 text-center text-xs text-muted-foreground">
              当前没有孤立的摘要缓存记录
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-hair bg-card">
              <div className="divide-y divide-hair">
                {data.orphaned.map((item) => (
                  <div
                    key={item.slug}
                    className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/25 lg:flex-row lg:items-start lg:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                          /{item.slug}
                        </span>
                        <StatusPill tone="warn" dot>
                          孤立缓存
                        </StatusPill>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                        <span className="font-mono">模型 {item.model}</span>
                        <span>更新于 {formatRelativeTime(item.updatedAt)}</span>
                      </div>
                      <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{item.summary}</p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <Button variant="ghost" size="sm" onClick={() => setPreviewTarget({ kind: 'orphaned', item })}>
                        <Eye className="size-3.5" aria-hidden="true" />
                        查看
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyKey !== null}
                        onClick={(event) => {
                          deleteTriggerRef.current = event.currentTarget
                          setDeleteTarget({ slug: item.slug, title: item.slug, isOrphaned: true })
                        }}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        清理缓存
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <SummaryPreviewDrawer
        target={previewTarget}
        modelReady={data.model.ready}
        busyKey={busyKey}
        onClose={() => setPreviewTarget(null)}
        onGenerate={(item) => void handleGenerateSingle(item)}
        onRequestDelete={(slug, title, isOrphaned) => setDeleteTarget({ slug, title, isOrphaned })}
      />

      <AlertDialog
        triggerRef={deleteTriggerRef}
        open={deleteTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && busyKey === null) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{deleteTarget?.isOrphaned ? '确认清理孤立缓存' : '确认清除摘要缓存'}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.isOrphaned
                ? `将从数据库中永久移除孤立缓存记录 /${deleteTarget.slug}。该地址当前没有对应的已发布文章，清理不会影响前台页面。`
                : `将移除文章《${deleteTarget?.title ?? ''}》（/${deleteTarget?.slug ?? ''}）的公开摘要缓存。清除后前台文章页将暂时不显示 AI 摘要，直至重新生成或批量同步。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyKey !== null}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={busyKey !== null}
              onClick={(event) => {
                event.preventDefault()
                void handleConfirmDelete()
              }}
            >
              {busyKey !== null ? '正在清除…' : '确认清除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
