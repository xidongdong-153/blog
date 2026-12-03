'use client'

import type { StatusPillTone } from '../ui/status-pill'
import type { ManagedNote, ManagedNoteList, ManagedNoteListCounts, NoteStatus } from '@/lib/notes'
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  LoaderCircle,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { calculateReadingTime } from '@/lib/blog-meta'
import { formatDate } from '@/lib/date'
import { NOTE_STATUS_LABELS } from '@/lib/notes'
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
import { Switch } from '../ui/switch'
import { noteRequest } from './note-api'
import { NoteConfirmDialog } from './note-confirm-dialog'
import { NoteImportDrawer } from './note-import-drawer'

type NoteVisibilityFilter = 'all' | 'public' | 'draft'

const VISIBILITY_TABS: { value: NoteVisibilityFilter; label: string; countKey: keyof ManagedNoteListCounts }[] = [
  { value: 'all', label: '全部', countKey: 'all' },
  { value: 'public', label: '公开', countKey: 'public' },
  { value: 'draft', label: '草稿', countKey: 'draft' },
]

const NOTE_STATUS_TONES: Record<NoteStatus, StatusPillTone> = {
  'in-progress': 'warn',
  incomplete: 'error',
  ready: 'ok',
  archived: 'muted',
}

function buildNotesUrl({
  visibility,
  status,
  tag,
  query,
  page,
}: {
  visibility: string
  status?: string
  tag?: string
  query: string
  page?: number
}) {
  const params = new URLSearchParams()
  if (page && page > 1) params.set('page', String(page))
  if (query.trim()) params.set('q', query.trim())
  if (visibility && visibility !== 'all') params.set('visibility', visibility)
  if (status && status !== 'all') params.set('status', status)
  if (tag) params.set('tag', tag)
  const search = params.toString()
  return search ? `/admin/notes?${search}` : '/admin/notes'
}

function NoteRowActions({
  note,
  busy,
  onToggleVisibility,
  onRequestDelete,
}: {
  note: ManagedNote
  busy: boolean
  onToggleVisibility: (note: ManagedNote) => void
  onRequestDelete: (note: ManagedNote, trigger: HTMLButtonElement | null, origin?: DOMRect) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          variant="ghost"
          size="icon-sm"
          disabled={busy}
          aria-label={`更多操作“${note.title || note.slug}”`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {!note.draft && (
          <DropdownMenuItem asChild>
            <Link href={`/notes/${note.slug}`} target="_blank">
              <Eye />
              查看公开笔记
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={busy} onSelect={() => onToggleVisibility(note)}>
          {note.draft ? <Eye /> : <EyeOff />}
          {note.draft ? '设为公开' : '转为草稿'}
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a download href={`/api/admin/notes/export?id=${encodeURIComponent(note.id)}`}>
            <Download />
            导出 Markdown
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={busy}
          onSelect={(event) => {
            const origin =
              event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : undefined
            onRequestDelete(note, trigger.current, origin)
          }}
        >
          <Trash2 />
          删除
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** 笔记管理台账列表：支持搜索、状态与标签筛选、公开/草稿快捷切换、导入导出与删除确认。 */
export function NoteList({
  data,
  query,
  status,
  visibility,
  tag,
}: {
  data: ManagedNoteList
  query: string
  status: string
  visibility: string
  tag: string
}) {
  const router = useRouter()
  const [searchValue, setSearchValue] = useState(query)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<ManagedNote | null>(null)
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
    const target = buildNotesUrl({ visibility, status, tag, query: nextQuery })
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

  async function copyPublicUrl(note: ManagedNote) {
    const url = `${window.location.origin}/notes/${note.slug}`
    try {
      await navigator.clipboard.writeText(url)
      setCopiedId(note.id)
      toast.success(note.draft ? '已复制笔记地址（当前为草稿）' : '已复制公开地址')
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(setCopiedId, 2000, null)
    } catch {
      toast.error('复制失败，请手动复制地址')
    }
  }

  async function toggleVisibility(note: ManagedNote) {
    if (busyRef.current) return
    busyRef.current = true
    setTogglingId(note.id)
    setError('')
    const nextDraft = !note.draft
    try {
      await noteRequest<ManagedNote>(`/${note.id}/visibility`, 'PATCH', { draft: nextDraft })
      toast.success(nextDraft ? '已转为草稿' : '已设为公开')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '切换可见性失败')
    } finally {
      busyRef.current = false
      setTogglingId(null)
    }
  }

  async function confirmDelete(note: ManagedNote) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await noteRequest(`/${note.id}`, 'DELETE')
      setConfirmOpen(false)
      toast.success('笔记已删除')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除失败，请稍后重试')
      setConfirmOpen(false)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const totalAll = data.counts.all
  const hasFilters = Boolean(query.trim() || visibility !== 'all' || status !== 'all' || tag)

  return (
    <div className="flex flex-col gap-5 pb-8 font-sans">
      <AdminPageHeader
        title="笔记"
        meta={
          <span className="font-mono tabular-nums">
            {hasFilters ? `筛选 ${data.total} / ${totalAll} 篇` : `共 ${totalAll} 篇`}
          </span>
        }
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={totalAll === 0}>
                  <Download />
                  导出
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem asChild>
                  <a download href="/api/admin/notes/export">
                    导出全部笔记 (.zip)
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a download href="/api/admin/notes/export?visibility=public">
                    导出公开笔记 (.zip)
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a download href="/api/admin/notes/export?visibility=draft">
                    导出草稿 (.zip)
                  </a>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <Upload />
              导入笔记
            </Button>

            <Button asChild size="sm">
              <Link href="/admin/notes/new">
                <Plus />
                新建笔记
              </Link>
            </Button>
          </>
        }
      />

      {/* 筛选工具条：可见性分段 + 状态/标签筛选 + 防抖搜索 */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <nav
          aria-label="笔记可见性筛选"
          className="inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg border border-hair bg-muted/45 p-1"
        >
          {VISIBILITY_TABS.map((item) => {
            const active = visibility === item.value
            const countValue = data.counts[item.countKey]
            return (
              <Link
                key={item.value}
                href={buildNotesUrl({ visibility: item.value, status, tag, query: searchValue })}
                aria-current={active ? 'page' : undefined}
                onClick={cancelDebounce}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${
                  active
                    ? 'border-hair bg-card text-foreground shadow-2xs'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums ${
                    active ? 'bg-primary/10 text-primary' : 'bg-muted/80 text-muted-foreground'
                  }`}
                >
                  {countValue}
                </span>
              </Link>
            )
          })}
        </nav>

        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <Select
            value={status || 'all'}
            onValueChange={(next) => {
              cancelDebounce()
              startFilter(() => router.push(buildNotesUrl({ visibility, status: next, tag, query: searchValue })))
            }}
          >
            <SelectTrigger size="sm" aria-label="按整理状态筛选" className="h-9 min-w-[7.25rem] bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="all">全部状态</SelectItem>
              {Object.entries(NOTE_STATUS_LABELS).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {(data.availableTags.length > 0 || tag) && (
            <Select
              value={tag || '__all__'}
              onValueChange={(next) => {
                cancelDebounce()
                const nextTag = next === '__all__' ? '' : next
                startFilter(() => router.push(buildNotesUrl({ visibility, status, tag: nextTag, query: searchValue })))
              }}
            >
              <SelectTrigger size="sm" aria-label="按标签筛选" className="h-9 min-w-[7.25rem] bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="__all__">全部标签</SelectItem>
                {data.availableTags.map((item) => (
                  <SelectItem key={item} value={item}>
                    #{item}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <form
            action="/admin/notes"
            method="get"
            className="relative min-w-0 flex-1 sm:w-60 sm:flex-initial"
            onSubmit={(event) => {
              event.preventDefault()
              cancelDebounce()
              navigateWithSearch(searchValue, false)
            }}
          >
            <label htmlFor="notes-search" className="sr-only">
              搜索笔记标题、地址或标签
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
              id="notes-search"
              name="q"
              type="search"
              value={searchValue}
              maxLength={240}
              placeholder="搜索标题、地址或标签…"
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
                href="/admin/notes"
                onClick={() => {
                  cancelDebounce()
                  setSearchValue('')
                }}
              >
                重置筛选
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

      {/* 笔记台账 */}
      <div
        aria-busy={busy || filtering || togglingId !== null}
        className="overflow-hidden rounded-xl border border-hair bg-card"
      >
        <div className="hidden grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_6.5rem_8.5rem] gap-4 border-b border-hair bg-muted/30 px-5 py-2.5 text-xs font-medium text-muted-foreground md:grid">
          <span>笔记</span>
          <span>状态</span>
          <span>可见性</span>
          <span>笔记日期</span>
          <span className="text-right">操作</span>
        </div>

        {data.notes.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-5 py-14 text-center text-sm text-muted-foreground">
            <p>{hasFilters ? '没有匹配筛选条件的笔记。' : '还没有笔记，记录第一条想法或从 Markdown 导入。'}</p>
            <div className="flex flex-wrap items-center gap-2">
              {hasFilters && (
                <Button asChild variant="outline" size="sm">
                  <Link href="/admin/notes">查看全部</Link>
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
                <Upload />
                导入笔记
              </Button>
              <Button asChild size="sm">
                <Link href="/admin/notes/new">新建笔记</Link>
              </Button>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-hair">
            {data.notes.map((note) => {
              const readingTime = calculateReadingTime(note.content)
              const copied = copiedId === note.id
              const rowBusy = busy || filtering || togglingId === note.id

              return (
                <li
                  key={note.id}
                  className="grid min-w-0 gap-x-4 gap-y-2.5 px-5 py-3.5 transition-colors hover:bg-muted/25 md:grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_6.5rem_8.5rem] md:items-center"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/admin/notes/${note.id}/edit`}
                      className="inline-block max-w-full rounded-sm text-sm font-medium leading-snug text-foreground break-words transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:text-[15px]"
                    >
                      {note.title || '未命名笔记'}
                    </Link>
                    {note.description && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{note.description}</p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs tabular-nums text-muted-foreground">
                      <span className="break-all">/notes/{note.slug}</span>
                      <span aria-hidden="true">·</span>
                      <span>{readingTime}</span>
                      {note.tags.length > 0 && (
                        <>
                          <span aria-hidden="true">/</span>
                          <span className="truncate">
                            {note.tags
                              .slice(0, 3)
                              .map((item) => `#${item}`)
                              .join(' ')}
                            {note.tags.length > 3 ? ` +${note.tags.length - 3}` : ''}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div>
                    <StatusPill tone={NOTE_STATUS_TONES[note.status]} dot>
                      {NOTE_STATUS_LABELS[note.status]}
                    </StatusPill>
                  </div>

                  <div className="flex items-center gap-2">
                    <Switch
                      size="sm"
                      checked={!note.draft}
                      disabled={rowBusy}
                      aria-label={`切换“${note.title || note.slug}”公开状态，当前为${note.draft ? '草稿' : '公开'}`}
                      onCheckedChange={() => void toggleVisibility(note)}
                    />
                    <span className="text-xs text-muted-foreground">{note.draft ? '草稿' : '公开'}</span>
                  </div>

                  <time dateTime={note.date} className="font-mono text-xs tabular-nums text-muted-foreground">
                    {formatDate(note.date)}
                  </time>

                  <div className="flex items-center gap-1 md:justify-end">
                    <Button asChild variant="ghost" size="sm" className="h-8 px-2.5 text-xs">
                      <Link href={`/admin/notes/${note.id}/edit`}>编辑</Link>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title={copied ? '已复制公开地址' : '复制公开地址'}
                      aria-label={`复制“${note.title || note.slug}”的公开地址`}
                      onClick={() => void copyPublicUrl(note)}
                    >
                      {copied ? <Check className="text-emerald-600 dark:text-emerald-400" /> : <Copy />}
                    </Button>
                    <NoteRowActions
                      note={note}
                      busy={rowBusy}
                      onToggleVisibility={(selected) => void toggleVisibility(selected)}
                      onRequestDelete={(selected, trigger, origin) => {
                        actionTrigger.current = trigger
                        originRectRef.current = origin ?? null
                        setPendingDelete(selected)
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
        <nav aria-label="笔记列表分页" className="flex items-center justify-between border-t border-hair pt-4 text-sm">
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            第 {data.page} / {data.totalPages} 页
          </span>
          <div className="flex gap-2">
            {data.page > 1 && (
              <Button asChild variant="outline" size="sm">
                <Link href={buildNotesUrl({ visibility, status, tag, query: searchValue, page: data.page - 1 })}>
                  上一页
                </Link>
              </Button>
            )}
            {data.page < data.totalPages && (
              <Button asChild variant="outline" size="sm">
                <Link href={buildNotesUrl({ visibility, status, tag, query: searchValue, page: data.page + 1 })}>
                  下一页
                </Link>
              </Button>
            )}
          </div>
        </nav>
      )}

      <NoteImportDrawer open={importOpen} onOpenChange={setImportOpen} onImported={() => router.refresh()} />

      {pendingDelete && (
        <NoteConfirmDialog
          open={confirmOpen}
          returnFocusRef={actionTrigger}
          originRectRef={originRectRef}
          variant="destructive"
          title="删除笔记"
          message={`永久删除笔记“${pendingDelete.title || pendingDelete.slug}”（/notes/${pendingDelete.slug}），删除后无法恢复。`}
          confirmLabel="永久删除"
          busy={busy}
          onConfirm={() => void confirmDelete(pendingDelete)}
          onClose={() => setConfirmOpen(false)}
        />
      )}
    </div>
  )
}
