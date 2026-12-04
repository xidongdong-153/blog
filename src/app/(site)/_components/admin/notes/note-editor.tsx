'use client'

import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import type { MarkdownEditorHandle } from '../posts/markdown-editor'
import type { StatusPillTone } from '../ui/status-pill'
import type { NotePreviewStatus } from './note-live-preview'
import type { ManagedNote, NoteInput, NoteStatus } from '@/lib/notes'
import {
  ArrowLeft,
  ArrowUpDown,
  Columns2,
  ExternalLink,
  Eye,
  FilePenLine,
  Plus,
  Save,
  SlidersHorizontal,
  WandSparkles,
  X,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { calculateReadingTime, getArticleWordCounts } from '@/lib/blog-meta'
import { formatDate } from '@/lib/date'
import { createEmptyNote, MAX_NOTE_BYTES, NOTE_STATUS_LABELS, noteSlugSchema, suggestNoteSlug } from '@/lib/notes'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { DatePicker } from '../ui/date-picker'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { SideDrawer } from '../ui/side-drawer'
import { StatusPill } from '../ui/status-pill'
import { Switch } from '../ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { noteRequest } from './note-api'
import { NoteConfirmDialog } from './note-confirm-dialog'
import { NoteLivePreview } from './note-live-preview'

const MarkdownEditor = dynamic(() => import('../posts/markdown-editor').then((module) => module.MarkdownEditor), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background" aria-label="编辑器加载中">
      <div className="h-10 shrink-0 border-b border-hair bg-muted/20" />
      <div className="min-h-0 flex-1" />
    </div>
  ),
})

type EditorMode = 'edit' | 'split' | 'preview'

const SPLIT_STORAGE_KEY = 'admin-note-editor-split-ratio'
const SPLIT_MIN = 35
const SPLIT_MAX = 65
const SPLIT_DEFAULT = 50

const NOTE_STATUS_TONES: Record<NoteStatus, StatusPillTone> = {
  'in-progress': 'warn',
  incomplete: 'error',
  ready: 'ok',
  archived: 'muted',
}

const PREVIEW_DOT_CLASS: Record<NotePreviewStatus['state'], string> = {
  empty: 'bg-muted-foreground/50',
  syncing: 'bg-primary animate-pulse motion-reduce:animate-none',
  synced: 'bg-emerald-600 dark:bg-emerald-400',
  stale: 'bg-amber-600 dark:bg-amber-400',
  error: 'bg-rose-600 dark:bg-rose-400',
}

function clampSplitPercent(value: number): number {
  return Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, Math.round(value)))
}

function persistSplitPercent(value: number) {
  try {
    localStorage.setItem(SPLIT_STORAGE_KEY, String(value))
  } catch {
    // 忽略隐私模式或配额异常
  }
}

function formatSavedClock(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

function toNoteInput(note: ManagedNote): NoteInput {
  return {
    slug: note.slug,
    title: note.title,
    description: note.description,
    date: note.date,
    status: note.status,
    tags: note.tags,
    draft: note.draft,
    content: note.content,
  }
}

function resolveFieldFocusTarget(message: string): string | null {
  if (message.includes('标题')) return 'note-title'
  if (message.includes('笔记地址') || message.includes('slug')) return 'note-slug'
  if (message.includes('日期')) return 'note-date'
  if (message.includes('状态')) return 'note-status'
  return null
}

/** 笔记 Markdown 编辑器：支持双栏 / 切换预览、全套元数据抽屉、快捷键保存与未保存离开提醒。 */
export function NoteEditor({ initial, availableTags = [] }: { initial?: ManagedNote; availableTags?: string[] }) {
  const router = useRouter()
  const [record, setRecord] = useState<ManagedNote | undefined>(initial)
  const [input, setInput] = useState<NoteInput>(() => (initial ? toNoteInput(initial) : createEmptyNote()))
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(initial ? toNoteInput(initial) : createEmptyNote()),
  )
  const [lastSavedClock, setLastSavedClock] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<EditorMode>('split')
  const [splitPercent, setSplitPercent] = useState<number>(SPLIT_DEFAULT)
  const [isDraggingSplit, setIsDraggingSplit] = useState(false)
  const [syncScroll, setSyncScroll] = useState(true)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [focusTargetRequest, setFocusTargetRequest] = useState<{ targetId: string; nonce: number } | null>(null)
  const [previewStatus, setPreviewStatus] = useState<NotePreviewStatus>({ state: 'empty', label: '等待正文' })
  const [tagDraft, setTagDraft] = useState('')
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)

  const busyRef = useRef(false)
  const navigationApproved = useRef(false)
  const isComposingTagRef = useRef(false)
  const inspectorButtonRef = useRef<HTMLButtonElement>(null)
  const leaveTriggerRef = useRef<HTMLElement | null>(null)
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null)
  const splitContainerRef = useRef<HTMLDivElement | null>(null)
  const editorScrollRef = useRef<HTMLDivElement | null>(null)
  const previewScrollRef = useRef<HTMLDivElement | null>(null)
  const editorHandleRef = useRef<MarkdownEditorHandle | null>(null)
  const suppressEditorUntilRef = useRef(0)
  const suppressPreviewUntilRef = useRef(0)
  const needsInitialPreviewSyncRef = useRef(false)
  const syncScrollRef = useRef(syncScroll)
  syncScrollRef.current = syncScroll
  const modeRef = useRef(mode)
  modeRef.current = mode

  const dirty = JSON.stringify(input) !== savedSnapshot
  const slugInvalid = Boolean(input.slug.trim() && !noteSlugSchema.safeParse(input.slug).success)
  const missingRequired = !input.slug.trim() || !input.title.trim()

  const setField = useCallback(<K extends keyof NoteInput>(field: K, value: NoteInput[K]) => {
    setInput((current) => ({ ...current, [field]: value }))
  }, [])

  // 读取持久化分栏比例
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SPLIT_STORAGE_KEY)
      if (!raw) return
      const parsed = Number(raw)
      if (Number.isFinite(parsed)) setSplitPercent(clampSplitPercent(parsed))
    } catch {
      // 忽略异常
    }
  }, [])

  // 窄屏退出分栏模式
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const adapt = () => {
      if (!media.matches) setMode((current) => (current === 'split' ? 'edit' : current))
    }
    adapt()
    media.addEventListener('change', adapt)
    return () => media.removeEventListener('change', adapt)
  }, [])

  const openInspectorAndFocus = useCallback((targetId: string) => {
    if (targetId === 'note-title') {
      if (modeRef.current === 'preview') setMode('edit')
      window.requestAnimationFrame(() => {
        const el = document.getElementById('note-title')
        el?.focus()
        el?.scrollIntoView({ block: 'center' })
      })
      return
    }
    setInspectorOpen(true)
    setFocusTargetRequest((current) => ({ targetId, nonce: (current?.nonce ?? 0) + 1 }))
  }, [])

  useEffect(() => {
    if (!inspectorOpen || !focusTargetRequest) return
    const targetId = focusTargetRequest.targetId
    let cancelled = false
    let retryTimer: number | null = null

    const focusField = (allowRetry: boolean) => {
      if (cancelled) return
      const target = document.getElementById(targetId)
      if (target) {
        target.focus()
        target.scrollIntoView({ block: 'nearest' })
        return
      }
      if (allowRetry) {
        retryTimer = window.setTimeout(focusField, 60, false)
      }
    }

    let frame2 = 0
    const frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => focusField(true))
    })

    return () => {
      cancelled = true
      window.cancelAnimationFrame(frame1)
      window.cancelAnimationFrame(frame2)
      if (retryTimer !== null) window.clearTimeout(retryTimer)
    }
  }, [inspectorOpen, focusTargetRequest])

  const persist = useCallback(
    async (overrideInput?: NoteInput) => {
      if (busyRef.current) return
      const payload = overrideInput ?? input
      if (!payload.title.trim()) {
        setError('请输入笔记标题')
        openInspectorAndFocus('note-title')
        return
      }
      const nextPayload: NoteInput = {
        ...payload,
        slug: payload.slug.trim() || suggestNoteSlug(payload.title, payload.date),
      }
      if (!nextPayload.slug) {
        setError('请输入笔记地址')
        openInspectorAndFocus('note-slug')
        return
      }

      busyRef.current = true
      setSaving(true)
      setError('')
      try {
        const result = record
          ? await noteRequest<ManagedNote>(`/${record.id}`, 'PUT', nextPayload)
          : await noteRequest<ManagedNote>('', 'POST', nextPayload)
        const normalized = toNoteInput(result)
        setRecord(result)
        setInput(normalized)
        setSavedSnapshot(JSON.stringify(normalized))
        setLastSavedClock(formatSavedClock(new Date()))
        if (!record) {
          window.history.replaceState(null, '', `/admin/notes/${result.id}/edit`)
          document.title = document.title.replace('新建笔记', '编辑笔记')
        }
        toast.success(result.draft ? '笔记草稿已保存' : '笔记已保存并公开')
        router.refresh()
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : '保存失败，请稍后重试'
        setError(message)
        const focusId = resolveFieldFocusTarget(message)
        if (focusId) openInspectorAndFocus(focusId)
      } finally {
        busyRef.current = false
        setSaving(false)
      }
    },
    [input, openInspectorAndFocus, record, router],
  )

  const saveRef = useRef(() => {
    void persist()
  })
  saveRef.current = () => {
    void persist()
  }

  // 全局保存快捷键 ⌘S / Ctrl+S
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveRef.current()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  // 未保存离开拦截
  useEffect(() => {
    if (!dirty) return
    function beforeUnload(event: BeforeUnloadEvent) {
      if (!navigationApproved.current) event.preventDefault()
    }
    function handleNavigation(event: MouseEvent) {
      const target = event.target instanceof Element ? event.target.closest('a') : null
      if (!target || target.target === '_blank' || target.hasAttribute('download') || event.ctrlKey || event.metaKey)
        return
      const url = new URL(target.href, location.href)
      if (url.pathname === location.pathname && url.search === location.search) return
      if (navigationApproved.current) return
      event.preventDefault()
      event.stopPropagation()
      leaveTriggerRef.current = target
      setPendingNavigation(url.href)
      setLeaveOpen(true)
    }
    function handleBeforeNavigate(event: Event) {
      const customEvent = event as CustomEvent<{ href?: string }>
      const href = customEvent.detail?.href
      if (!href || navigationApproved.current) return
      const url = new URL(href, location.href)
      if (url.pathname === location.pathname && url.search === location.search) return
      customEvent.preventDefault()
      leaveTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setPendingNavigation(url.href)
      setLeaveOpen(true)
    }

    window.addEventListener('beforeunload', beforeUnload)
    document.addEventListener('click', handleNavigation, true)
    window.addEventListener('admin:before-navigate', handleBeforeNavigate)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      document.removeEventListener('click', handleNavigation, true)
      window.removeEventListener('admin:before-navigate', handleBeforeNavigate)
    }
  }, [dirty])

  // 分栏比例同步滚动
  const handlePreviewRendered = useCallback(() => {
    if (!needsInitialPreviewSyncRef.current || modeRef.current !== 'split' || !syncScrollRef.current) return
    const editorEl = editorScrollRef.current
    const previewEl = previewScrollRef.current
    if (!editorEl || !previewEl) return
    const maxFrom = editorEl.scrollHeight - editorEl.clientHeight
    const maxTo = previewEl.scrollHeight - previewEl.clientHeight
    if (maxFrom <= 0 || maxTo <= 0) return
    needsInitialPreviewSyncRef.current = false
    suppressPreviewUntilRef.current = performance.now() + 80
    previewEl.scrollTop = (editorEl.scrollTop / maxFrom) * maxTo
  }, [])

  useEffect(() => {
    if (mode !== 'split' || !syncScroll) return
    needsInitialPreviewSyncRef.current = true
    let attached = false
    let cleanupListeners: (() => void) | null = null

    function bind() {
      const editorEl = editorScrollRef.current
      const previewEl = previewScrollRef.current
      if (!editorEl || !previewEl || attached) return false
      attached = true

      const sync = (
        from: HTMLDivElement,
        to: HTMLDivElement,
        suppressSelfUntil: RefObject<number>,
        suppressOtherUntil: RefObject<number>,
      ) => {
        if (performance.now() < suppressSelfUntil.current) return
        const maxFrom = from.scrollHeight - from.clientHeight
        const maxTo = to.scrollHeight - to.clientHeight
        if (maxFrom <= 0 || maxTo <= 0) return
        const nextTop = (from.scrollTop / maxFrom) * maxTo
        if (Math.abs(to.scrollTop - nextTop) <= 1) return
        suppressOtherUntil.current = performance.now() + 80
        to.scrollTop = nextTop
      }

      const onEditorScroll = () => sync(editorEl, previewEl, suppressEditorUntilRef, suppressPreviewUntilRef)
      const onPreviewScroll = () => sync(previewEl, editorEl, suppressPreviewUntilRef, suppressEditorUntilRef)
      editorEl.addEventListener('scroll', onEditorScroll, { passive: true })
      previewEl.addEventListener('scroll', onPreviewScroll, { passive: true })

      cleanupListeners = () => {
        editorEl.removeEventListener('scroll', onEditorScroll)
        previewEl.removeEventListener('scroll', onPreviewScroll)
      }
      return true
    }

    if (!bind()) {
      const timer = window.setInterval(() => {
        if (bind()) window.clearInterval(timer)
      }, 150)
      return () => {
        window.clearInterval(timer)
        cleanupListeners?.()
      }
    }
    return () => {
      cleanupListeners?.()
    }
  }, [mode, syncScroll])

  // 分栏隔条拖拽
  const handleSeparatorPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setIsDraggingSplit(true)
  }, [])

  const handleSeparatorPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!isDraggingSplit) return
      const container = splitContainerRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0) return
      setSplitPercent(clampSplitPercent(((event.clientX - rect.left) / rect.width) * 100))
    },
    [isDraggingSplit],
  )

  const handleSeparatorPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!isDraggingSplit) return
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
      setIsDraggingSplit(false)
      persistSplitPercent(splitPercent)
    },
    [isDraggingSplit, splitPercent],
  )

  const resetSplitRatio = useCallback(() => {
    setSplitPercent(SPLIT_DEFAULT)
    persistSplitPercent(SPLIT_DEFAULT)
  }, [])

  const handleSeparatorKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      let next: number | null = null
      if (event.key === 'ArrowLeft') next = clampSplitPercent(splitPercent - 5)
      else if (event.key === 'ArrowRight') next = clampSplitPercent(splitPercent + 5)
      else if (event.key === 'Home') next = SPLIT_MIN
      else if (event.key === 'End') next = SPLIT_MAX
      else if (event.key === 'Enter' || event.key === '0') next = SPLIT_DEFAULT
      if (next === null) return
      event.preventDefault()
      setSplitPercent(next)
      persistSplitPercent(next)
    },
    [splitPercent],
  )

  const allTagOptions = useMemo(() => {
    const merged = new Set([...availableTags, ...input.tags])
    return [...merged].filter((tag) => !input.tags.includes(tag))
  }, [availableTags, input.tags])

  function updateTags(nextTags: string[]) {
    const unique = [...new Set(nextTags.map((tag) => tag.trim().slice(0, 60)).filter(Boolean))].slice(0, 30)
    setField('tags', unique)
  }

  function commitTagDraft(raw = tagDraft) {
    const parsed = raw
      .split(/[,，]/)
      .map((tag) => tag.trim().slice(0, 60))
      .filter(Boolean)
    if (parsed.length > 0) updateTags([...input.tags, ...parsed])
    setTagDraft('')
  }

  const wordStats = useMemo(() => getArticleWordCounts(input.content), [input.content])
  const readingTime = useMemo(() => calculateReadingTime(input.content), [input.content])
  const telemetry = useMemo(() => {
    const bytes = new TextEncoder().encode(input.content).length
    const lines = input.content ? input.content.split('\n').length : 0
    return { bytes, lines, kb: (bytes / 1024).toFixed(1), ratio: bytes / MAX_NOTE_BYTES }
  }, [input.content])

  const noteHeader = (
    <div className="mb-5 flex flex-col gap-3 border-b border-hair pb-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted-foreground">
        <button
          type="button"
          onClick={() => openInspectorAndFocus('note-date')}
          className="cursor-pointer rounded-sm tabular-nums underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <time dateTime={input.date}>{formatDate(input.date)}</time>
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => openInspectorAndFocus('note-status')}
          className="cursor-pointer rounded-sm text-primary underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {NOTE_STATUS_LABELS[input.status]}
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => openInspectorAndFocus('note-slug')}
          className={cn(
            'cursor-pointer rounded-sm text-left underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring',
            !input.slug.trim() && 'text-amber-700 dark:text-amber-400',
          )}
        >
          {input.slug ? `/notes/${input.slug}` : '设置笔记地址…'}
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => openInspectorAndFocus('note-tags')}
          className="cursor-pointer rounded-sm text-left underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {input.tags.length > 0 ? input.tags.map((item) => `#${item}`).join(' ') : '添加标签…'}
        </button>
      </div>

      <label htmlFor="note-title" className="sr-only">
        笔记标题
      </label>
      <textarea
        id="note-title"
        rows={1}
        maxLength={240}
        disabled={saving}
        value={input.title}
        placeholder="输入笔记标题"
        onChange={(event) => setField('title', event.target.value.replace(/[\r\n]+/g, ' '))}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            descriptionRef.current?.focus()
          }
        }}
        className="w-full resize-none [field-sizing:content] border-0 bg-transparent p-0 font-serif text-2xl leading-[1.25] font-medium tracking-tight text-foreground caret-primary selection:bg-primary/20 placeholder:text-muted-foreground/60 focus:outline-none sm:text-3xl"
      />

      <label htmlFor="note-description" className="sr-only">
        笔记简介
      </label>
      <textarea
        ref={descriptionRef}
        id="note-description"
        rows={1}
        maxLength={1000}
        disabled={saving}
        value={input.description}
        placeholder="添加一句简介或备忘说明（可选）"
        onChange={(event) => setField('description', event.target.value)}
        className="w-full resize-none [field-sizing:content] border-0 bg-transparent p-0 text-sm leading-relaxed text-muted-foreground caret-primary selection:bg-primary/20 placeholder:text-muted-foreground/60 focus:outline-none"
      />
    </div>
  )

  const renderModeTabs = (compact = false) => (
    <div
      role="tablist"
      aria-label="编辑器视图"
      className="inline-flex items-center rounded-md border border-hair bg-background/70 p-0.5"
    >
      <button
        id={compact ? 'note-tab-edit-mobile' : 'note-tab-edit'}
        type="button"
        role="tab"
        aria-selected={mode === 'edit'}
        aria-controls="note-editor-panel"
        onClick={() => setMode('edit')}
        className={cn(
          'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
          mode === 'edit' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <FilePenLine className="size-3.5" aria-hidden="true" />
        <span>编辑</span>
      </button>
      <button
        id={compact ? 'note-tab-split-mobile' : 'note-tab-split'}
        type="button"
        role="tab"
        aria-selected={mode === 'split'}
        aria-controls="note-editor-panel"
        onClick={() => setMode('split')}
        className={cn(
          'hidden h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring lg:inline-flex',
          mode === 'split' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <Columns2 className="size-3.5" aria-hidden="true" />
        <span>分栏</span>
      </button>
      <button
        id={compact ? 'note-tab-preview-mobile' : 'note-tab-preview'}
        type="button"
        role="tab"
        aria-selected={mode === 'preview'}
        aria-controls="note-editor-panel"
        onClick={() => setMode('preview')}
        className={cn(
          'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
          mode === 'preview' ? 'bg-card text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <Eye className="size-3.5" aria-hidden="true" />
        <span>预览</span>
      </button>
    </div>
  )

  return (
    <div className="flex min-h-[34rem] flex-col rounded-xl border border-hair bg-background font-sans lg:h-[calc(100dvh-5.5rem)] lg:overflow-hidden">
      {/* 顶栏 */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-hair bg-muted/35 px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="icon-sm" className="size-8 text-muted-foreground hover:text-foreground">
            <Link href="/admin/notes" aria-label="返回笔记列表">
              <ArrowLeft className="size-4" />
            </Link>
          </Button>

          <div className="flex min-w-0 items-center gap-2" aria-live="polite">
            <StatusPill tone={input.draft ? 'muted' : 'ok'} dot>
              {input.draft ? '草稿' : '公开'}
            </StatusPill>
            <StatusPill tone={NOTE_STATUS_TONES[input.status]} className="hidden md:inline-flex">
              {NOTE_STATUS_LABELS[input.status]}
            </StatusPill>
            {saving ? (
              <span className="font-mono text-xs text-muted-foreground">保存中…</span>
            ) : dirty || !record ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-amber-700 dark:text-amber-400">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400" />
                <span className="truncate">未保存</span>
              </span>
            ) : (
              <span className="truncate font-mono text-xs tabular-nums text-muted-foreground">
                {lastSavedClock ? `已保存 ${lastSavedClock}` : '已保存'}
              </span>
            )}
          </div>
        </div>

        <div className="hidden shrink-0 sm:flex">{renderModeTabs(false)}</div>

        <div className="flex shrink-0 items-center gap-1.5">
          <label className="hidden cursor-pointer items-center gap-1.5 rounded-md border border-hair bg-card/70 px-2 py-1 text-xs text-foreground sm:inline-flex">
            <Switch
              size="sm"
              disabled={saving}
              checked={!input.draft}
              onCheckedChange={(checked) => setField('draft', !checked)}
            />
            <span>{input.draft ? '草稿' : '公开'}</span>
          </label>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                ref={inspectorButtonRef}
                variant={inspectorOpen ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setInspectorOpen((current) => !current)}
                aria-label="笔记属性"
                aria-expanded={inspectorOpen}
                className="relative h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">属性</span>
                {missingRequired && (
                  <span aria-label="待填写必填信息" className="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent sideOffset={8}>笔记属性（地址、日期、状态、标签）</TooltipContent>
          </Tooltip>

          {record && !record.draft && (
            <Button asChild variant="ghost" size="sm" className="hidden h-8 gap-1 px-2 text-xs sm:inline-flex">
              <Link href={`/notes/${record.slug}`} target="_blank">
                <ExternalLink className="size-3.5" aria-hidden="true" />
                <span className="hidden lg:inline">查看</span>
              </Link>
            </Button>
          )}

          <Button
            size="sm"
            disabled={saving}
            pending={saving}
            onClick={() => void persist()}
            className="h-8 gap-1.5 px-2.5 text-xs sm:px-3"
          >
            <Save className="size-3.5" aria-hidden="true" />
            <span>保存</span>
            <kbd className="hidden font-mono text-[11px] opacity-75 xl:inline">⌘S</kbd>
          </Button>
        </div>
      </header>

      {/* 移动端视图切换 */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-hair bg-muted/20 px-3 sm:hidden">
        {renderModeTabs(true)}
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-foreground">
          <Switch
            size="sm"
            disabled={saving}
            checked={!input.draft}
            onCheckedChange={(checked) => setField('draft', !checked)}
          />
          <span>{input.draft ? '草稿' : '公开'}</span>
        </label>
      </div>

      {error && (
        <div className="shrink-0 border-b border-hair bg-background px-3 py-2 sm:px-4">
          <AdminCallout tone="error">{error}</AdminCallout>
        </div>
      )}

      {/* 主工作区 */}
      <div className={cn('flex min-h-0 flex-1 overflow-hidden', isDraggingSplit && 'select-none')}>
        <div
          id="note-editor-panel"
          role="tabpanel"
          aria-labelledby={`note-tab-${mode}`}
          ref={splitContainerRef}
          className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
        >
          <div
            style={mode === 'split' ? { flexBasis: `${splitPercent}%` } : undefined}
            className={cn(
              mode === 'preview'
                ? 'hidden'
                : mode === 'split'
                  ? 'flex min-h-0 min-w-0 flex-1 flex-col lg:flex-none lg:shrink-0 lg:grow-0'
                  : 'flex min-h-0 min-w-0 flex-1 flex-col',
            )}
          >
            <MarkdownEditor
              value={input.content}
              onChange={(value) => setField('content', value)}
              disabled={saving}
              scrollRef={editorScrollRef}
              headerSlot={noteHeader}
              editorHandleRef={editorHandleRef}
              contentClassName={
                mode === 'split'
                  ? 'mx-auto w-full max-w-[44rem] px-5 pt-6 sm:px-7 sm:pt-7'
                  : 'mx-auto w-full max-w-[46rem] px-5 pt-7 sm:px-8 sm:pt-8'
              }
            />
          </div>

          {mode === 'split' && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整编辑与预览分栏比例"
              aria-valuemin={SPLIT_MIN}
              aria-valuemax={SPLIT_MAX}
              aria-valuenow={Math.round(splitPercent)}
              tabIndex={0}
              onPointerDown={handleSeparatorPointerDown}
              onPointerMove={handleSeparatorPointerMove}
              onPointerUp={handleSeparatorPointerUp}
              onPointerCancel={handleSeparatorPointerUp}
              onDoubleClick={resetSplitRatio}
              onKeyDown={handleSeparatorKeyDown}
              className={cn(
                'group/resizer relative z-10 hidden w-px shrink-0 cursor-col-resize items-center justify-center bg-hair transition-colors hover:bg-primary/60 focus-visible:bg-primary focus-visible:outline-none lg:flex',
                isDraggingSplit && 'bg-primary',
              )}
            >
              <span aria-hidden="true" className="absolute inset-y-0 -inset-x-1.5" />
              <span
                aria-hidden="true"
                className={cn(
                  'h-8 w-1 rounded-full bg-primary/70 opacity-0 transition-opacity group-hover/resizer:opacity-100 group-focus-visible/resizer:opacity-100',
                  isDraggingSplit && 'opacity-100',
                )}
              />
            </div>
          )}

          {mode !== 'edit' && (
            <div
              className={cn(
                mode === 'split'
                  ? 'hidden min-h-0 min-w-0 flex-1 flex-col lg:flex'
                  : 'flex min-h-0 min-w-0 flex-1 flex-col',
              )}
            >
              <NoteLivePreview
                source={input.content}
                title={input.title}
                description={input.description}
                date={input.date}
                status={input.status}
                tags={input.tags}
                draft={input.draft}
                scrollRef={previewScrollRef}
                onRendered={handlePreviewRendered}
                onStatusChange={setPreviewStatus}
              />
            </div>
          )}
        </div>
      </div>

      {/* 底栏状态 */}
      <footer className="flex h-8 shrink-0 items-center justify-between gap-3 border-t border-hair bg-muted/25 px-3 font-mono text-xs tabular-nums text-muted-foreground sm:px-4">
        <div className="flex min-w-0 items-center gap-2 truncate">
          <span className="truncate">
            {wordStats.total} 字 · {readingTime}
            <span className="hidden sm:inline"> · {telemetry.lines} 行</span>
          </span>
          <span aria-hidden="true" className={cn(telemetry.ratio > 0.85 ? 'inline' : 'hidden sm:inline')}>
            ·
          </span>
          <span
            className={cn(
              telemetry.ratio > 1
                ? 'font-medium text-rose-600 dark:text-rose-400'
                : telemetry.ratio > 0.85
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'hidden sm:inline',
            )}
          >
            {telemetry.kb} / 1024 KB
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {mode === 'split' && (
            <>
              <button
                type="button"
                aria-pressed={syncScroll}
                onClick={() => setSyncScroll((current) => !current)}
                className={cn(
                  'hidden cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring lg:inline-flex',
                  syncScroll ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <ArrowUpDown className="size-3" aria-hidden="true" />
                <span>同步滚动</span>
              </button>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={resetSplitRatio}
                    className="hidden cursor-pointer rounded-sm px-1 py-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring lg:inline-flex"
                  >
                    {splitPercent}:{100 - splitPercent}
                  </button>
                </TooltipTrigger>
                <TooltipContent>点击重置分栏比例为 50:50</TooltipContent>
              </Tooltip>
            </>
          )}

          {mode !== 'edit' && (
            <span role="status" className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={cn('size-1.5 rounded-full', PREVIEW_DOT_CLASS[previewStatus.state])}
              />
              <span>{previewStatus.label}</span>
            </span>
          )}
        </div>
      </footer>

      {/* 笔记属性抽屉 */}
      <SideDrawer open={inspectorOpen} onOpenChange={setInspectorOpen} width="md" title="笔记属性">
        <fieldset disabled={saving} className="flex min-w-0 flex-col divide-y divide-hair font-sans">
          <section className="flex flex-col gap-4 pb-5">
            <h3 className="text-xs font-semibold tracking-wide text-foreground">基本属性</h3>

            <FormField
              label="笔记地址"
              htmlFor="note-slug"
              required
              error={slugInvalid ? '仅支持小写字母、数字和连字符（如 quick-memo）' : undefined}
              hint={
                <span className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] break-all">
                  <span>/notes/{input.slug || '…'}</span>
                  <button
                    type="button"
                    disabled={saving || !input.title.trim()}
                    onClick={() => {
                      const suggested = suggestNoteSlug(input.title, input.date)
                      if (suggested) setField('slug', suggested)
                    }}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-sans text-[11px] font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <WandSparkles className="size-3" aria-hidden="true" />
                    从标题建议
                  </button>
                </span>
              }
            >
              <Input
                id="note-slug"
                value={input.slug}
                maxLength={128}
                required
                aria-invalid={slugInvalid || undefined}
                onChange={(event) => setField('slug', event.target.value)}
                placeholder="quick-memo"
                className="font-mono text-xs"
              />
            </FormField>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="记录日期" htmlFor="note-date" required className="min-w-0">
                <DatePicker
                  id="note-date"
                  value={input.date}
                  required
                  disabled={saving}
                  onValueChange={(value) => setField('date', value)}
                />
              </FormField>

              <FormField label="整理状态" htmlFor="note-status" className="min-w-0">
                <Select
                  value={input.status}
                  disabled={saving}
                  onValueChange={(value) => setField('status', value as NoteStatus)}
                >
                  <SelectTrigger id="note-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(NOTE_STATUS_LABELS).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>

            <FormField
              label="标签"
              htmlFor="note-tags"
              hint={input.tags.length >= 30 ? '已达到 30 个标签上限' : undefined}
            >
              <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-hair bg-muted/45 px-2.5 py-2 transition-[background-color,border-color,box-shadow] focus-within:border-primary focus-within:bg-card/90 focus-within:ring-2 focus-within:ring-primary/20">
                {input.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex max-w-full items-center gap-1 rounded-md border border-hair bg-card px-2 py-0.5 font-mono text-xs text-foreground"
                  >
                    <span className="truncate">#{tag}</span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => updateTags(input.tags.filter((item) => item !== tag))}
                      aria-label={`移除标签 ${tag}`}
                      className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
                <input
                  id="note-tags"
                  type="text"
                  value={tagDraft}
                  maxLength={120}
                  disabled={saving || input.tags.length >= 30}
                  placeholder={input.tags.length === 0 ? '回车或逗号添加标签…' : '添加标签…'}
                  className="min-w-[7rem] flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
                  onCompositionStart={() => {
                    isComposingTagRef.current = true
                  }}
                  onCompositionEnd={() => {
                    isComposingTagRef.current = false
                  }}
                  onChange={(event) => {
                    const val = event.target.value
                    if (!isComposingTagRef.current && /[,，]/.test(val)) {
                      commitTagDraft(val)
                    } else {
                      setTagDraft(val)
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || isComposingTagRef.current) return
                    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
                      event.preventDefault()
                      commitTagDraft()
                    } else if (event.key === 'Backspace' && !tagDraft && input.tags.length > 0) {
                      event.preventDefault()
                      updateTags(input.tags.slice(0, -1))
                    }
                  }}
                  onBlur={() => {
                    if (tagDraft.trim()) commitTagDraft()
                  }}
                />
              </div>

              {allTagOptions.length > 0 && (
                <div className="space-y-1.5 pt-1.5">
                  <span className="block text-[11px] text-muted-foreground">已有标签</span>
                  <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                    {allTagOptions.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        disabled={saving || input.tags.length >= 30}
                        onClick={() => updateTags([...input.tags, tag])}
                        className="inline-flex cursor-pointer items-center gap-0.5 rounded-md border border-hair bg-background/70 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus className="size-2.5" aria-hidden="true" />
                        <span>{tag}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </FormField>
          </section>

          <section className="flex flex-col gap-3 pt-5">
            <h3 className="text-xs font-semibold tracking-wide text-foreground">公开设置</h3>
            <label
              htmlFor="note-draft"
              className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-xs text-foreground"
            >
              <div className="space-y-0.5">
                <span className="block font-medium">公开展示</span>
                <span className="block text-muted-foreground">
                  {input.draft ? '当前为草稿，仅站长可在后台查看' : '保存后访客可在 /notes 列表中访问'}
                </span>
              </div>
              <Switch
                id="note-draft"
                disabled={saving}
                checked={!input.draft}
                onCheckedChange={(checked) => setField('draft', !checked)}
              />
            </label>
          </section>
        </fieldset>
      </SideDrawer>

      {pendingNavigation && (
        <NoteConfirmDialog
          open={leaveOpen}
          returnFocusRef={leaveTriggerRef}
          variant="destructive"
          title="离开编辑器"
          message="有未保存的修改，离开后这些修改将丢失。"
          confirmLabel="放弃修改并离开"
          busy={false}
          onConfirm={() => {
            navigationApproved.current = true
            router.push(pendingNavigation)
            setLeaveOpen(false)
          }}
          onClose={() => setLeaveOpen(false)}
        />
      )}
    </div>
  )
}
