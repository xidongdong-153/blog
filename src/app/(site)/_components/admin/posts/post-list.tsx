'use client'

import type { ManagedPost, ManagedPostList, ManagedPostListCounts } from '@/lib/posts'
import {
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  LoaderCircle,
  MoreHorizontal,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { BLOG_CATEGORY_LABELS, calculateReadingTime } from '@/lib/blog-meta'
import { formatDate } from '@/lib/date'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { StatusPill } from '../ui/status-pill'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { postRequest } from './post-api'
import { PostConfirmDialog } from './post-confirm-dialog'

type PostAction = 'withdraw' | 'delete' | 'summary'
type PostStatusFilter = 'all' | 'published' | 'draft' | 'unpublished_changes'

const STATUS_TABS: { value: PostStatusFilter; label: string; countKey: keyof ManagedPostListCounts }[] = [
  { value: 'all', label: '全部', countKey: 'all' },
  { value: 'published', label: '已发布', countKey: 'published' },
  { value: 'draft', label: '草稿', countKey: 'draft' },
  { value: 'unpublished_changes', label: '未发布修改', countKey: 'unpublishedChanges' },
]

function buildPostsUrl({
  status,
  category,
  query,
  page,
}: {
  status: string
  category?: string
  query: string
  page?: number
}) {
  const params = new URLSearchParams()
  if (page && page > 1) params.set('page', String(page))
  if (query.trim()) params.set('q', query.trim())
  if (status && status !== 'all') params.set('status', status)
  if (category && category !== 'all') params.set('category', category)
  const search = params.toString()
  return search ? `/admin/posts?${search}` : '/admin/posts'
}

function PostActions({
  post,
  busy,
  onAction,
}: {
  post: ManagedPost
  busy: boolean
  onAction: (post: ManagedPost, action: PostAction, trigger: HTMLButtonElement | null, origin?: DOMRect) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={trigger}
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              aria-label={`更多操作“${post.document.title || post.slug}”`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>更多操作</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-52">
        {post.published && (
          <DropdownMenuItem asChild>
            <Link href={`/blog/${post.slug}`} target="_blank">
              <Eye />
              查看公开文章
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link href={`/admin/posts/${post.id}/preview`} target="_blank">
            <FileText />
            预览工作稿
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a download href={`/api/admin/posts/${post.id}/export?version=draft`}>
            <Download />
            导出工作稿
          </a>
        </DropdownMenuItem>
        {post.published && (
          <DropdownMenuItem asChild>
            <a download href={`/api/admin/posts/${post.id}/export?version=published`}>
              <Download />
              导出公开版本
            </a>
          </DropdownMenuItem>
        )}
        {post.published && !post.published.disableAiSummary && (
          <DropdownMenuItem disabled={busy} onSelect={() => onAction(post, 'summary', trigger.current)}>
            <Sparkles />
            生成 AI 摘要
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {post.published && (
          <DropdownMenuItem
            disabled={busy}
            onSelect={(event) => {
              const origin =
                event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : undefined
              onAction(post, 'withdraw', trigger.current, origin)
            }}
          >
            <Undo2 />
            撤回
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          variant="destructive"
          disabled={busy}
          onSelect={(event) => {
            const origin =
              event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : undefined
            onAction(post, 'delete', trigger.current, origin)
          }}
        >
          <Trash2 />
          删除
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** 文章管理台账列表，支持状态分段切换、分类筛选、防抖搜索与工作稿操作。 */
export function PostList({
  data,
  query,
  status,
  category = '',
}: {
  data: ManagedPostList
  query: string
  status: string
  category?: string
}) {
  const router = useRouter()
  const [searchValue, setSearchValue] = useState(query)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [pending, setPending] = useState<{ post: ManagedPost; action: 'withdraw' | 'delete' } | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [filtering, startFilter] = useTransition()
  const [error, setError] = useState('')
  const actionTrigger = useRef<HTMLButtonElement | null>(null)
  const originRectRef = useRef<DOMRect | null>(null)
  const busyRef = useRef(false)
  const debounceTimerRef = useRef<number | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setSearchValue(query)
  }, [query])

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current)
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    }
  }, [])

  function cancelDebounce() {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
  }

  function navigateWithSearch(nextQuery: string, replace = true) {
    const target = buildPostsUrl({ status, category, query: nextQuery })
    startFilter(() => {
      if (replace) router.replace(target)
      else router.push(target)
    })
  }

  function clearSearch() {
    cancelDebounce()
    setSearchValue('')
    if (query.trim()) {
      navigateWithSearch('', true)
    }
  }

  async function copyPublicUrl(post: ManagedPost) {
    const url = `${window.location.origin}/blog/${post.slug}`
    try {
      await navigator.clipboard.writeText(url)
      setCopiedId(post.id)
      toast.success(post.published ? '已复制公开地址' : '已复制文章地址（尚未发布）')
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(setCopiedId, 2000, null)
    } catch {
      toast.error('复制失败，请手动复制地址')
    }
  }

  async function run(post: ManagedPost, action: PostAction) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    const notification = action === 'summary' ? toast.loading('正在生成 AI 摘要…') : undefined
    try {
      await postRequest(
        `/${post.id}${action === 'delete' ? '' : `/${action}`}`,
        action === 'delete' ? 'DELETE' : 'POST',
        action === 'summary' ? {} : { revision: post.revision },
      )
      setConfirmOpen(false)
      toast.success(action === 'delete' ? '文章已删除' : action === 'withdraw' ? '文章已撤回' : 'AI 摘要已生成', {
        id: notification,
      })
      router.refresh()
    } catch (cause) {
      if (notification !== undefined) toast.dismiss(notification)
      setError(cause instanceof Error ? cause.message : '操作失败，请稍后重试')
      setConfirmOpen(false)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const totalAll = data.counts?.all ?? data.total
  const hasFilters = Boolean(query.trim() || status !== 'all' || category)

  return (
    <div className="flex flex-col gap-5 pb-8 font-sans">
      <AdminPageHeader
        title="文章"
        meta={
          <span className="font-mono tabular-nums">
            {hasFilters ? `筛选 ${data.total} / ${totalAll} 篇` : `共 ${totalAll} 篇`}
          </span>
        }
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Download />
                  导出
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem asChild>
                  <a download href="/api/admin/posts/export?version=draft">
                    导出全部工作稿
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a download href="/api/admin/posts/export?version=published">
                    导出已发布版本
                  </a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/posts/import">
                <Upload />
                导入文章
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/admin/posts/new">
                <Plus />
                新建文章
              </Link>
            </Button>
          </>
        }
      />

      {/* 单行筛选工具条：状态分段切换 + 分类下拉 + 300ms 防抖搜索 */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <nav
          aria-label="文章状态筛选"
          className="inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg border border-hair bg-muted/45 p-1"
        >
          {STATUS_TABS.map((item) => {
            const active = status === item.value
            const countValue = data.counts ? data.counts[item.countKey] : item.value === status ? data.total : undefined
            return (
              <Link
                key={item.value}
                href={buildPostsUrl({ status: item.value, category, query: searchValue })}
                aria-current={active ? 'page' : undefined}
                onClick={cancelDebounce}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${
                  active
                    ? 'border-hair bg-card text-foreground shadow-2xs'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>{item.label}</span>
                {countValue !== undefined && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums ${
                      active ? 'bg-primary/10 text-primary' : 'bg-muted/80 text-muted-foreground'
                    }`}
                  >
                    {countValue}
                  </span>
                )}
              </Link>
            )
          })}
        </nav>

        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <Select
            value={category || 'all'}
            onValueChange={(next) => {
              cancelDebounce()
              const nextCategory = next === 'all' ? '' : next
              startFilter(() => router.push(buildPostsUrl({ status, category: nextCategory, query: searchValue })))
            }}
          >
            <SelectTrigger size="sm" aria-label="按分类筛选" className="h-9 min-w-[7.5rem] bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="all">全部分类</SelectItem>
              {Object.entries(BLOG_CATEGORY_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <form
            action="/admin/posts"
            method="get"
            className="relative min-w-0 flex-1 sm:w-64 sm:flex-initial"
            onSubmit={(event) => {
              event.preventDefault()
              cancelDebounce()
              navigateWithSearch(searchValue, false)
            }}
          >
            <label htmlFor="posts-search" className="sr-only">
              搜索文章标题或地址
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
              id="posts-search"
              name="q"
              type="search"
              value={searchValue}
              maxLength={240}
              placeholder="搜索标题或地址…"
              className="h-9 bg-card pl-9 pr-9 text-sm"
              onChange={(event) => {
                const next = event.target.value
                setSearchValue(next)
                cancelDebounce()
                debounceTimerRef.current = window.setTimeout(() => {
                  debounceTimerRef.current = null
                  if (next.trim() !== query.trim()) {
                    navigateWithSearch(next, true)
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
                onClick={clearSearch}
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
                href="/admin/posts"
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

      {/* 文章台账 */}
      <div aria-busy={busy || filtering} className="overflow-hidden rounded-xl border border-hair bg-card">
        <div className="hidden grid-cols-[minmax(0,1fr)_9.5rem_4.5rem_6.5rem_8.5rem] gap-4 border-b border-hair bg-muted/30 px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid">
          <span>文章</span>
          <span>状态</span>
          <span>分类</span>
          <span>更新时间</span>
          <span className="text-right">操作</span>
        </div>

        {data.posts.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-5 py-14 text-center text-sm text-muted-foreground">
            <p>{hasFilters ? '没有匹配筛选条件的文章。' : '还没有文章，开始写第一篇吧。'}</p>
            <div className="flex flex-wrap items-center gap-2">
              {hasFilters && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/admin/posts">清除筛选</Link>
                </Button>
              )}
              <Button asChild size="sm">
                <Link href="/admin/posts/new">新建文章</Link>
              </Button>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-hair">
            {data.posts.map((post) => {
              const readingTime = calculateReadingTime(post.document.content)
              const copied = copiedId === post.id
              return (
                <li
                  key={post.id}
                  className="grid min-w-0 gap-x-4 gap-y-2.5 px-5 py-3 transition-colors hover:bg-muted/25 md:grid-cols-[minmax(0,1fr)_9.5rem_4.5rem_6.5rem_8.5rem] md:items-center"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/admin/posts/${post.id}/edit`}
                      className="inline-block max-w-full rounded-sm text-sm font-medium leading-snug text-foreground break-words transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-[15px]"
                    >
                      {post.document.title || '未命名文章'}
                    </Link>
                    {post.document.description && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{post.document.description}</p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs tabular-nums text-muted-foreground">
                      <span className="break-all">/blog/{post.slug}</span>
                      <span aria-hidden="true">·</span>
                      <span>{readingTime}</span>
                      {post.document.aiGenerated && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>AI 生成</span>
                        </>
                      )}
                      {post.document.tags.length > 0 && (
                        <>
                          <span aria-hidden="true">/</span>
                          <span className="truncate">
                            {post.document.tags
                              .slice(0, 3)
                              .map((tag) => `#${tag}`)
                              .join(' ')}
                            {post.document.tags.length > 3 ? ` +${post.document.tags.length - 3}` : ''}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill tone={post.published ? 'ok' : 'muted'} dot>
                      {post.published ? '已发布' : '草稿'}
                    </StatusPill>
                    {post.published && post.hasUnpublishedChanges && <StatusPill tone="warn">未发布修改</StatusPill>}
                  </div>

                  <span className="text-xs text-muted-foreground">{BLOG_CATEGORY_LABELS[post.document.category]}</span>

                  <time dateTime={post.updatedAt} className="font-mono text-xs tabular-nums text-muted-foreground">
                    {formatDate(post.updatedAt)}
                  </time>

                  <div className="flex items-center gap-1 md:justify-end">
                    <Button asChild variant="ghost" size="sm" className="h-8 px-2.5 text-xs">
                      <Link href={`/admin/posts/${post.id}/edit`}>编辑</Link>
                    </Button>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`复制“${post.document.title || post.slug}”的公开地址`}
                          onClick={() => void copyPublicUrl(post)}
                        >
                          {copied ? <Check className="text-emerald-700 dark:text-emerald-400" /> : <Copy />}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{copied ? '已复制公开地址' : '复制公开地址'}</TooltipContent>
                    </Tooltip>
                    <PostActions
                      post={post}
                      busy={busy || filtering}
                      onAction={(selected, action, trigger, origin) => {
                        if (action === 'summary') {
                          void run(selected, action)
                          return
                        }
                        actionTrigger.current = trigger
                        originRectRef.current = origin ?? null
                        setPending({ post: selected, action })
                        setConfirmOpen(true)
                      }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {(data.totalPages > 1 || data.page > 1) && (
        <nav aria-label="文章列表分页" className="flex items-center justify-between border-t border-hair pt-4 text-sm">
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            第 {data.page} / {data.totalPages} 页
          </span>
          <div className="flex gap-2">
            {data.page > 1 && (
              <Button asChild variant="outline" size="sm">
                <Link href={buildPostsUrl({ status, category, query: searchValue, page: data.page - 1 })}>上一页</Link>
              </Button>
            )}
            {data.page < data.totalPages && (
              <Button asChild variant="outline" size="sm">
                <Link href={buildPostsUrl({ status, category, query: searchValue, page: data.page + 1 })}>下一页</Link>
              </Button>
            )}
          </div>
        </nav>
      )}

      {pending && (
        <PostConfirmDialog
          open={confirmOpen}
          returnFocusRef={actionTrigger}
          originRectRef={originRectRef}
          variant={pending.action === 'delete' ? 'destructive' : 'default'}
          title={pending.action === 'delete' ? '删除文章' : '撤回文章'}
          message={
            pending.action === 'delete'
              ? `永久删除“${pending.post.document.title || pending.post.slug}”及其评论和 AI 摘要，无法恢复。`
              : `撤回“${pending.post.document.title || pending.post.slug}”后访客将无法访问，工作稿和评论会保留。`
          }
          confirmLabel={pending.action === 'delete' ? '永久删除' : '撤回'}
          busy={busy}
          onConfirm={() => {
            void run(pending.post, pending.action)
          }}
          onClose={() => setConfirmOpen(false)}
        />
      )}
    </div>
  )
}
