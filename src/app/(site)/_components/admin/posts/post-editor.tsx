'use client'

import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import type { LivePreviewStatus } from './live-mdx-preview'
import type { MarkdownEditorHandle, MarkdownSourceSnapshot } from './markdown-editor'
import type { OutlineItem } from './post-outline'
import type { PostWritingAction, PostWritingSnapshot } from './post-writing-assistance'
import type { ManagedPost, PostDocument, PostInput } from '@/lib/posts'
import {
  ArrowLeft,
  ArrowUpDown,
  Columns2,
  ExternalLink,
  Eye,
  FilePenLine,
  ListTree,
  Maximize2,
  Minimize2,
  Save,
  SlidersHorizontal,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BLOG_CATEGORY_LABELS, calculateReadingTime, getArticleWordCounts } from '@/lib/blog-meta'
import { formatDate } from '@/lib/date'
import { generatedPostDraftSchema } from '@/lib/post-draft'
import { createEmptyPost, MAX_POST_BYTES } from '@/lib/posts'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { SideDrawer } from '../ui/side-drawer'
import { StatusPill } from '../ui/status-pill'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { LiveMdxPreview } from './live-mdx-preview'
import { PostAiMenu } from './post-ai-menu'
import { postRequest } from './post-api'
import { PostConfirmDialog } from './post-confirm-dialog'
import { PostGenerateDialog } from './post-generate-dialog'
import { extractOutlineHeadings, PostOutlinePopover, PostOutlineRail } from './post-outline'
import { PostPropertiesPanel } from './post-properties-panel'
import { PostPublishDialog } from './post-publish-dialog'
import { PostWritingDialog, usePostWritingAssistance } from './post-writing-assistance'

const MarkdownEditor = dynamic(() => import('./markdown-editor').then((module) => module.MarkdownEditor), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background" aria-label="编辑器加载中">
      <div className="h-10 shrink-0 border-b border-hair bg-muted/20" />
      <div className="min-h-0 flex-1" />
    </div>
  ),
})

type EditorMode = 'edit' | 'split' | 'preview'

const SPLIT_STORAGE_KEY = 'admin-editor-split-ratio'
const SPLIT_MIN = 35
const SPLIT_MAX = 65
const SPLIT_DEFAULT = 50

const OPEN_INTERACTIVE_OVERLAY_SELECTOR = [
  '[data-slot="popover-content"]:not([data-state="closed"])',
  '[data-slot="dropdown-menu-content"]:not([data-state="closed"])',
  '[data-slot="dropdown-menu-sub-content"]:not([data-state="closed"])',
  '[data-slot="select-content"]:not([data-state="closed"])',
  '[data-slot="side-drawer"][data-state="open"]',
  '[data-slot="admin-command-palette"]',
  '[role="menu"]:not([data-state="closed"])',
  '[role="listbox"]:not([data-state="closed"])',
  '[role="dialog"]:not([data-state="closed"])',
  '[role="alertdialog"]:not([data-state="closed"])',
].join(', ')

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

function resolveInspectorErrorTarget(message: string): string | null {
  if (message.includes('文章地址')) return 'post-slug'
  if (message.includes('日期')) return 'post-date'
  if (message.includes('图片')) return 'post-cover'
  if (message.includes('主题色')) return 'post-color'
  return null
}

const PREVIEW_DOT_CLASS: Record<LivePreviewStatus['state'], string> = {
  empty: 'bg-muted-foreground/50',
  syncing: 'bg-primary animate-pulse motion-reduce:animate-none',
  synced: 'bg-emerald-600 dark:bg-emerald-400',
  stale: 'bg-amber-600 dark:bg-amber-400',
  error: 'bg-rose-600 dark:bg-rose-400',
}

/** 墨案沉浸式文章写作工作台：全视口无框画布、可拖拉对称分栏、章节大纲、专注模式与按需属性抽屉。 */
export function PostEditor({ initial, availableTags = [] }: { initial?: ManagedPost; availableTags?: string[] }) {
  const router = useRouter()
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const navigationApproved = useRef(false)
  const [record, setRecord] = useState(initial)
  const [input, setInput] = useState<PostInput>(() =>
    initial ? { slug: initial.slug, document: initial.document } : createEmptyPost(),
  )
  const [savedInput, setSavedInput] = useState(() =>
    JSON.stringify(initial ? { slug: initial.slug, document: initial.document } : createEmptyPost()),
  )
  const [lastSavedClock, setLastSavedClock] = useState<string | null>(null)
  const [tagsText, setTagsText] = useState(initial?.document.tags.join(', ') ?? '')
  const [operation, setOperation] = useState<'save' | 'preview' | 'publish' | 'generate' | null>(null)
  const [generateOpen, setGenerateOpen] = useState(false)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<EditorMode>('split')
  const [splitPercent, setSplitPercent] = useState<number>(SPLIT_DEFAULT)
  const [isDraggingSplit, setIsDraggingSplit] = useState(false)
  const [syncScroll, setSyncScroll] = useState(true)
  const [writerFocus, setWriterFocus] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [activeOutlineId, setActiveOutlineId] = useState<string | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [focusTargetRequest, setFocusTargetRequest] = useState<{ targetId: string; nonce: number } | null>(null)
  const [previewStatus, setPreviewStatus] = useState<LivePreviewStatus>({ state: 'empty', label: '等待正文' })

  const writing = usePostWritingAssistance()
  const aiDialogOpen = generateOpen || Boolean(writing.session?.open)
  const busy = operation !== null
  const busyRef = useRef(false)
  const writingButtonRef = useRef<HTMLButtonElement>(null)
  const writingSourceRef = useRef<MarkdownSourceSnapshot | null>(null)
  const publishButtonRef = useRef<HTMLButtonElement>(null)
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

  const dirty = JSON.stringify(input) !== savedInput
  const doc = input.document
  const slugMissing = !input.slug.trim()

  const setDocument = useCallback(<K extends keyof PostDocument>(field: K, value: PostDocument[K]) => {
    setInput((current) => ({ ...current, document: { ...current.document, [field]: value } }))
  }, [])

  function captureWritingSource() {
    writingSourceRef.current =
      mode === 'preview'
        ? { content: doc.content }
        : (editorHandleRef.current?.captureSource() ?? { content: doc.content })
  }

  function isWritingSnapshotStale(snapshot: PostWritingSnapshot) {
    return (
      doc.content !== snapshot.content || (snapshot.action === 'summary' && doc.description !== snapshot.description)
    )
  }

  function openAiAction(action: 'draft' | PostWritingAction, trigger: HTMLButtonElement | null) {
    if (busyRef.current || aiDialogOpen) return false
    if (action === 'draft') {
      writingButtonRef.current = trigger
      setGenerateOpen(true)
      return true
    }
    const source = writingSourceRef.current ?? { content: doc.content }
    if (source.content !== doc.content) {
      toast.error('正文刚刚变更，请重新打开 AI 写作菜单。')
      return false
    }
    const range = action === 'polish' ? source.range : undefined
    const text = range ? source.content.slice(range.from, range.to) : source.content
    if (!text.trim()) {
      toast.error(range ? '选中内容为空，请重新选择。' : '请先输入正文，再使用这项写作功能。')
      return false
    }
    writingButtonRef.current = trigger
    void writing.generate(
      action === 'summary'
        ? { action, content: source.content, description: doc.description }
        : { action, content: source.content, range },
    )
    return true
  }

  function applyWritingSuggestion(snapshot: PostWritingSnapshot, candidate: string) {
    const liveContent = editorHandleRef.current?.captureSource()?.content
    if (
      busyRef.current ||
      isWritingSnapshotStale(snapshot) ||
      (liveContent !== undefined && liveContent !== snapshot.content)
    ) {
      return false
    }

    if (snapshot.action === 'summary') {
      setDocument('description', candidate)
      toast.success('摘要已填入导语')
    } else {
      if (!editorHandleRef.current?.replaceSource(snapshot, candidate)) return false
      toast.success(snapshot.range ? '选中内容已替换' : '正文已替换')
    }
    if (mode === 'preview') setMode('edit')
    return true
  }

  // SSR 安全读取持久化分栏比例
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SPLIT_STORAGE_KEY)
      if (!raw) return
      const parsed = Number(raw)
      if (Number.isFinite(parsed)) {
        setSplitPercent(clampSplitPercent(parsed))
      }
    } catch {
      // 忽略 localStorage 不可用
    }
  }, [])

  const openInspectorAndFocus = useCallback(
    (targetId: string) => {
      if (writerFocus) setWriterFocus(false)
      setInspectorOpen(true)
      setFocusTargetRequest((current) => ({ targetId, nonce: (current?.nonce ?? 0) + 1 }))
    },
    [writerFocus],
  )

  // 属性抽屉打开或目标字段变更后，待折叠组展开并稳定聚焦到目标 DOM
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

  async function persist(): Promise<ManagedPost> {
    const body = { ...input }
    const result = record
      ? await postRequest<ManagedPost>(`/${record.id}`, 'PUT', { ...body, revision: record.revision })
      : await postRequest<ManagedPost>('', 'POST', body)
    setRecord(result)
    setInput({ slug: result.slug, document: result.document })
    setTagsText(result.document.tags.join(', '))
    setSavedInput(JSON.stringify({ slug: result.slug, document: result.document }))
    setLastSavedClock(formatSavedClock(new Date()))
    if (!record) {
      window.history.replaceState(null, '', `/admin/posts/${result.id}/edit`)
      document.title = document.title.replace('新建文章', '编辑文章')
    }
    return result
  }

  async function generateDraft(overview: string, signal: AbortSignal) {
    if (busyRef.current) throw new Error('请等待当前操作完成')
    busyRef.current = true
    setOperation('generate')
    setError('')
    try {
      const result = await postRequest<unknown>('/generate-draft', 'POST', { overview }, signal)
      const parsed = generatedPostDraftSchema.safeParse(result)
      if (!parsed.success) throw new Error('生成的初稿格式无效，请重试')
      if (signal.aborted) return
      const { slug, heroColor, ...document } = parsed.data
      setInput((current) => ({
        slug: record?.slugLocked ? current.slug : slug,
        document: {
          ...current.document,
          ...document,
          heroColor: current.document.heroColor || heroColor,
          aiGenerated: true,
        },
      }))
      setTagsText(document.tags.join(', '))
      toast.success('初稿已填入，请检查后保存')
    } finally {
      busyRef.current = false
      setOperation(null)
    }
  }

  async function perform(action: 'save' | 'preview' | 'publish') {
    if (busyRef.current || aiDialogOpen) return
    busyRef.current = true
    setOperation(action)
    setError('')
    const previewWindow = action === 'preview' ? window.open('about:blank', '_blank') : null
    if (previewWindow) previewWindow.opener = null
    try {
      if (action === 'preview' && !previewWindow) throw new Error('预览窗口被拦截，请允许弹出窗口后重试')
      const current = dirty || !record ? await persist() : record
      if (action === 'publish') {
        const published = await postRequest<ManagedPost>(`/${current.id}/publish`, 'POST', {
          revision: current.revision,
        })
        setRecord(published)
        setConfirmPublish(false)
        toast.success('文章已发布', {
          action: {
            label: '查看文章',
            onClick: () => window.open(`/blog/${published.slug}`, '_blank', 'noopener,noreferrer'),
          },
        })
      } else if (action === 'preview') {
        if (previewWindow)
          previewWindow.location.replace(`/admin/posts/${current.id}/preview?revision=${current.revision}`)
      } else {
        toast.success('草稿已保存')
      }
    } catch (cause) {
      previewWindow?.close()
      setConfirmPublish(false)
      const message = cause instanceof Error ? cause.message : '操作失败，请稍后重试'
      setError(message)
      const fieldId = resolveInspectorErrorTarget(message)
      if (fieldId) openInspectorAndFocus(fieldId)
    } finally {
      busyRef.current = false
      setOperation(null)
    }
  }

  // 窄屏退出分栏模式，自动切回编辑模式
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const adapt = () => {
      if (!media.matches) setMode((current) => (current === 'split' ? 'edit' : current))
    }
    adapt()
    media.addEventListener('change', adapt)
    return () => media.removeEventListener('change', adapt)
  }, [])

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

  // 分栏模式双向比例同步滚动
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

      window.requestAnimationFrame(() => {
        if (previewEl.scrollHeight - previewEl.clientHeight > 0) {
          needsInitialPreviewSyncRef.current = false
          sync(editorEl, previewEl, suppressEditorUntilRef, suppressPreviewUntilRef)
        }
      })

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

  const saveRef = useRef(() => {
    void perform('save')
  })
  saveRef.current = () => {
    void perform('save')
  }

  // 全局写作快捷键：⌘S 保存、⌘⇧F 切换专注写作、Esc 退出专注写作
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229) return
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && key === 's') {
        event.preventDefault()
        saveRef.current()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && key === 'f') {
        if (aiDialogOpen || confirmPublish || leaveOpen) return
        event.preventDefault()
        setWriterFocus((current) => {
          const next = !current
          if (next) setInspectorOpen(false)
          return next
        })
        return
      }
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        const hasOpenOverlay = Boolean(document.querySelector(OPEN_INTERACTIVE_OVERLAY_SELECTOR))
        if (hasOpenOverlay) return
        if (writerFocus && !aiDialogOpen && !confirmPublish && !leaveOpen && !inspectorOpen) {
          event.preventDefault()
          setWriterFocus(false)
        }
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [writerFocus, aiDialogOpen, confirmPublish, leaveOpen, inspectorOpen])

  // 未保存离开拦截：beforeunload + <a> 捕获 + 命令面板自定义事件 admin:before-navigate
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

  // 可拖拉分栏隔条事件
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
      const ratio = ((event.clientX - rect.left) / rect.width) * 100
      setSplitPercent(clampSplitPercent(ratio))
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

  // 文章大纲解析与跳转
  const outlineItems = useMemo(() => extractOutlineHeadings(doc.content), [doc.content])

  const handleSelectOutline = useCallback((item: OutlineItem) => {
    setActiveOutlineId(item.id)
    const currentMode = modeRef.current
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (currentMode === 'split') {
      // 双向跳转时暂时抑制比例同步互相覆盖
      const until = performance.now() + 300
      suppressEditorUntilRef.current = until
      suppressPreviewUntilRef.current = until
    }

    if (currentMode === 'edit' || currentMode === 'split') {
      editorHandleRef.current?.jumpToOffset(item.offset)
    }

    if (currentMode === 'preview' || currentMode === 'split') {
      const previewEl = previewScrollRef.current
      if (previewEl) {
        const escapedId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(item.id) : item.id
        const headingEl = previewEl.querySelector<HTMLElement>(`[id="${escapedId}"]`)
        if (headingEl) {
          const containerRect = previewEl.getBoundingClientRect()
          const targetRect = headingEl.getBoundingClientRect()
          const top = targetRect.top - containerRect.top + previewEl.scrollTop - 24
          previewEl.scrollTo({
            top: Math.max(0, top),
            behavior: reducedMotion ? 'auto' : 'smooth',
          })
        }
      }
    }
  }, [])

  // 字数、阅读时长、行数与体积配额统计
  const wordStats = useMemo(() => getArticleWordCounts(doc.content), [doc.content])
  const readingTime = useMemo(() => calculateReadingTime(doc.content), [doc.content])
  const telemetry = useMemo(() => {
    const bytes = new TextEncoder().encode(doc.content).length
    const lines = doc.content ? doc.content.split('\n').length : 0
    const kb = (bytes / 1024).toFixed(1)
    const ratio = bytes / MAX_POST_BYTES
    return { bytes, lines, kb, ratio }
  }, [doc.content])

  const saveRhythmNode = busy ? (
    <span className="font-mono text-xs text-muted-foreground">
      {operation === 'save'
        ? '保存中…'
        : operation === 'publish'
          ? '发布中…'
          : operation === 'generate'
            ? '生成中…'
            : '预览中…'}
    </span>
  ) : dirty || !record ? (
    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-amber-700 dark:text-amber-400">
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400" />
      <span>未保存</span>
    </span>
  ) : (
    <span className="font-mono text-xs tabular-nums text-muted-foreground">
      {lastSavedClock ? `已保存 ${lastSavedClock}` : '已保存'}
    </span>
  )

  const handleModeTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const isDesktop = window.matchMedia('(min-width: 1024px)').matches
    const available: EditorMode[] = isDesktop ? ['edit', 'split', 'preview'] : ['edit', 'preview']
    const index = available.indexOf(mode)
    if (index === -1) return
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      setMode(available[(index + 1) % available.length])
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setMode(available[(index - 1 + available.length) % available.length])
    }
  }

  // 嵌入编辑区滚动流顶部的文章题头（与右侧预览区 1:1 结构对称）
  const articleHeader = (
    <div className="mb-5 flex flex-col gap-3 border-b border-hair pb-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted-foreground">
        <button
          type="button"
          onClick={() => openInspectorAndFocus('post-category')}
          className="cursor-pointer rounded-sm text-primary underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {BLOG_CATEGORY_LABELS[doc.category]}
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => openInspectorAndFocus('post-date')}
          className="cursor-pointer rounded-sm tabular-nums underline-offset-4 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <time dateTime={doc.date}>{formatDate(doc.date)}</time>
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => openInspectorAndFocus('post-slug')}
          className={cn(
            'cursor-pointer rounded-sm text-left underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring',
            slugMissing && 'text-amber-700 dark:text-amber-400',
          )}
        >
          {input.slug ? `/blog/${input.slug}` : '设置文章地址…'}
        </button>
      </div>

      <label htmlFor="post-title" className="sr-only">
        标题
      </label>
      <textarea
        id="post-title"
        rows={1}
        maxLength={240}
        disabled={busy}
        value={doc.title}
        placeholder="输入文章标题"
        onChange={(event) => setDocument('title', event.target.value.replace(/[\r\n]+/g, ' '))}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            descriptionRef.current?.focus()
          }
        }}
        className="w-full resize-none [field-sizing:content] border-0 bg-transparent p-0 font-serif text-2xl leading-[1.25] font-medium tracking-tight text-foreground caret-primary selection:bg-primary/20 placeholder:text-muted-foreground/60 focus:outline-none sm:text-3xl lg:text-[2.125rem]"
      />

      <label htmlFor="post-description" className="sr-only">
        描述
      </label>
      <textarea
        ref={descriptionRef}
        id="post-description"
        rows={1}
        maxLength={1000}
        disabled={busy}
        value={doc.description}
        placeholder="添加一句文章导语或摘要（可选）"
        onChange={(event) => setDocument('description', event.target.value)}
        className="w-full resize-none [field-sizing:content] border-0 bg-transparent p-0 text-sm leading-relaxed text-muted-foreground caret-primary selection:bg-primary/20 placeholder:text-muted-foreground/60 focus:outline-none"
      />
    </div>
  )

  const renderModeTabs = (compact = false) => (
    <div
      role="tablist"
      aria-label="编辑器视图"
      onKeyDown={handleModeTabKeyDown}
      className="inline-flex items-center rounded-md border border-hair bg-background/70 p-0.5"
    >
      <button
        id={compact ? 'post-tab-edit-mobile' : 'post-tab-edit'}
        type="button"
        role="tab"
        aria-selected={mode === 'edit'}
        aria-controls="post-editor-panel"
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
        id={compact ? 'post-tab-split-mobile' : 'post-tab-split'}
        type="button"
        role="tab"
        aria-selected={mode === 'split'}
        aria-controls="post-editor-panel"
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
        id={compact ? 'post-tab-preview-mobile' : 'post-tab-preview'}
        type="button"
        role="tab"
        aria-selected={mode === 'preview'}
        aria-controls="post-editor-panel"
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
    <div
      data-writer-focus={writerFocus ? 'true' : 'false'}
      className="group/writer flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background font-sans"
    >
      {/* 单行融合写作顶栏 */}
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-hair bg-muted/35 px-3 backdrop-blur-md sm:px-4">
        {/* 左区：返回 / 退出专注 + 发布状态 + 保存节律 */}
        <div className="flex min-w-0 items-center gap-2">
          {writerFocus ? (
            <Button
              variant="ghost"
              size="sm"
              className="hit-expand h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setWriterFocus(false)}
            >
              <Minimize2 className="size-3.5" aria-hidden="true" />
              <span>退出专注</span>
            </Button>
          ) : (
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              className="hit-expand size-8 text-muted-foreground hover:text-foreground"
            >
              <Link href="/admin/posts" aria-label="返回文章列表">
                <ArrowLeft className="size-4" />
              </Link>
            </Button>
          )}

          <div className="flex min-w-0 items-center gap-2" aria-live="polite">
            <StatusPill tone={record?.published ? 'ok' : 'muted'} dot>
              {record?.published ? '已发布' : '草稿'}
            </StatusPill>
            {record?.published && record.hasUnpublishedChanges && (
              <StatusPill tone="warn" className="hidden md:inline-flex">
                有未发布修改
              </StatusPill>
            )}
            <span className="truncate">{saveRhythmNode}</span>
          </div>
        </div>

        {/* 中区：视图分段切换（sm+ 融入顶栏） */}
        <div className="hidden shrink-0 sm:flex">{renderModeTabs(false)}</div>

        {/* 右区：大纲、属性、专注、AI 初稿、外部预览、保存、发布 */}
        <div className="flex shrink-0 items-center gap-1">
          {/* 桌面大纲开关 */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant={outlineOpen ? 'secondary' : 'ghost'}
                size="sm"
                aria-label="切换文章大纲"
                aria-pressed={outlineOpen}
                onClick={() => setOutlineOpen((current) => !current)}
                className="hidden h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground lg:inline-flex"
              >
                <ListTree className="size-3.5" aria-hidden="true" />
                <span className="hidden xl:inline">大纲</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent sideOffset={8}>文章大纲</TooltipContent>
          </Tooltip>

          {/* 窄屏大纲浮层 */}
          <PostOutlinePopover
            items={outlineItems}
            activeId={activeOutlineId}
            onSelect={handleSelectOutline}
            className="hit-expand lg:hidden"
          />

          {!writerFocus && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    ref={inspectorButtonRef}
                    variant={inspectorOpen ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => setInspectorOpen((current) => !current)}
                    aria-label="文章属性"
                    aria-expanded={inspectorOpen}
                    className="hit-expand relative h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                    <span className="hidden md:inline">属性</span>
                    {slugMissing && (
                      <span
                        aria-label="待填写文章地址"
                        className="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400"
                      />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent sideOffset={8}>
                  {slugMissing ? '文章属性（待补全文章地址）' : '文章属性'}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setInspectorOpen(false)
                      setWriterFocus(true)
                    }}
                    aria-label="专注写作"
                    aria-pressed={writerFocus}
                    className="hidden h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground sm:inline-flex"
                  >
                    <Maximize2 className="size-3.5" aria-hidden="true" />
                    <span className="hidden xl:inline">专注</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent sideOffset={8}>专注写作 (⌘⇧F)</TooltipContent>
              </Tooltip>

              <PostAiMenu layout="desktop" disabled={busy} onOpen={captureWritingSource} onSelect={openAiAction} />

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    pending={operation === 'preview'}
                    aria-label="保存并外部预览"
                    onClick={() => {
                      void perform('preview')
                    }}
                    className="hidden h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground sm:inline-flex"
                  >
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                    <span className="hidden xl:inline">外部预览</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent sideOffset={8}>保存并外部预览</TooltipContent>
              </Tooltip>
            </>
          )}

          <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-hair sm:inline-block" />

          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            pending={operation === 'save'}
            onClick={() => {
              void perform('save')
            }}
            className="hit-expand h-8 gap-1.5 px-2.5 text-xs"
          >
            <Save className="size-3.5" aria-hidden="true" />
            <span>保存</span>
            <kbd className="hidden font-mono text-[11px] text-muted-foreground 2xl:inline">⌘S</kbd>
          </Button>

          <Button
            ref={publishButtonRef}
            size="sm"
            disabled={busy}
            pending={operation === 'publish'}
            onClick={() => setConfirmPublish(true)}
            className="hit-expand h-8 px-2.5 text-xs sm:px-3"
          >
            {record?.published ? '发布更新' : '发布'}
          </Button>
        </div>
      </header>

      {/* 窄屏 < sm 紧凑二级条：视图切换 + 次要入口，确保 320px 零横向溢出 */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-hair bg-muted/20 px-3 sm:hidden">
        {renderModeTabs(true)}
        {!writerFocus && (
          <div className="flex shrink-0 items-center gap-0.5">
            <PostAiMenu layout="mobile" disabled={busy} onOpen={captureWritingSource} onSelect={openAiAction} />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={busy}
                  pending={operation === 'preview'}
                  onClick={() => {
                    void perform('preview')
                  }}
                  aria-label="保存并外部预览"
                  className="size-8 text-muted-foreground hover:text-foreground"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>保存并外部预览</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    setInspectorOpen(false)
                    setWriterFocus(true)
                  }}
                  aria-label="专注写作"
                  className="size-8 text-muted-foreground hover:text-foreground"
                >
                  <Maximize2 className="size-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>专注写作</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>

      {/* 错误横幅：置顶且不挤压底栏 */}
      {error && (
        <div className="shrink-0 border-b border-hair bg-background px-3 py-2 sm:px-4">
          <AdminCallout tone="error">{error}</AdminCallout>
        </div>
      )}

      {/* 主写作画布：可选左侧大纲轨 + 编辑/可拖拉分栏/预览工作面 */}
      <div className={cn('flex min-h-0 flex-1 overflow-hidden', isDraggingSplit && 'select-none')}>
        {outlineOpen && (
          <PostOutlineRail
            items={outlineItems}
            activeId={activeOutlineId}
            onSelect={handleSelectOutline}
            onClose={() => setOutlineOpen(false)}
          />
        )}

        <div
          id="post-editor-panel"
          role="tabpanel"
          aria-labelledby={`post-tab-${mode}`}
          ref={splitContainerRef}
          className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
        >
          {/* 左侧编辑面（preview 态保持挂载避免丢失 Tiptap 撤销历史与光标） */}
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
              value={doc.content}
              onChange={(value) => setDocument('content', value)}
              disabled={busy}
              scrollRef={editorScrollRef}
              focusMode={writerFocus}
              headerSlot={articleHeader}
              editorHandleRef={editorHandleRef}
              contentClassName={
                mode === 'split'
                  ? 'mx-auto w-full max-w-[46rem] px-5 pt-6 sm:px-7 sm:pt-7'
                  : 'mx-auto w-full max-w-[48rem] px-5 pt-7 sm:px-8 sm:pt-9'
              }
            />
          </div>

          {/* 分栏态可拖拉发丝线分隔条 */}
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

          {/* 右侧实时预览面 */}
          {mode !== 'edit' && (
            <div
              className={cn(
                mode === 'split'
                  ? 'hidden min-h-0 min-w-0 flex-1 flex-col lg:flex'
                  : 'flex min-h-0 min-w-0 flex-1 flex-col',
              )}
            >
              <LiveMdxPreview
                source={doc.content}
                title={doc.title}
                description={doc.description}
                category={doc.category}
                date={doc.date}
                updatedDate={doc.updatedDate}
                tags={doc.tags}
                heroImage={doc.heroImage}
                heroColor={doc.heroColor}
                aiGenerated={doc.aiGenerated}
                scrollRef={previewScrollRef}
                focusMode={writerFocus}
                hideHeader
                contentClassName={
                  mode === 'preview'
                    ? 'mx-auto w-full max-w-3xl px-5 py-7 pb-24 sm:px-8 sm:py-9 sm:pb-28'
                    : 'mx-auto w-full max-w-3xl px-5 py-6 pb-24 sm:px-7 sm:py-7 sm:pb-28'
                }
                onRendered={handlePreviewRendered}
                onStatusChange={setPreviewStatus}
              />
            </div>
          )}
        </div>
      </div>

      {/* 统一底部状态栏 */}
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

      {/* 文章属性按需侧边抽屉 */}
      <SideDrawer open={inspectorOpen} onOpenChange={setInspectorOpen} width="md" title="文章属性">
        <PostPropertiesPanel
          slug={input.slug}
          slugLocked={Boolean(record?.slugLocked)}
          document={doc}
          tagsText={tagsText}
          availableTags={availableTags}
          busy={busy}
          focusTargetRequest={focusTargetRequest}
          onSlugChange={(value) => setInput((current) => ({ ...current, slug: value }))}
          onDocumentChange={setDocument}
          onTagsTextChange={setTagsText}
          onClose={() => setInspectorOpen(false)}
        />
      </SideDrawer>

      <PostGenerateDialog
        open={generateOpen}
        hasExistingContent={Boolean(record) || dirty}
        returnFocusRef={writingButtonRef}
        onGenerate={generateDraft}
        onClose={() => setGenerateOpen(false)}
      />

      {writing.session && (
        <PostWritingDialog
          session={writing.session}
          stale={isWritingSnapshotStale(writing.session.snapshot)}
          returnFocusRef={writingButtonRef}
          onApply={applyWritingSuggestion}
          onClose={writing.close}
          onRetry={(snapshot) => void writing.generate(snapshot)}
        />
      )}

      {pendingNavigation && (
        <PostConfirmDialog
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

      <PostPublishDialog
        open={confirmPublish}
        isPublished={Boolean(record?.published)}
        slug={input.slug}
        document={doc}
        hasUnsavedChanges={dirty || !record}
        busy={busy}
        returnFocusRef={publishButtonRef}
        onConfirm={() => {
          void perform('publish')
        }}
        onClose={() => setConfirmPublish(false)}
        onFocusTitle={() => {
          if (mode === 'preview') setMode('edit')
          window.requestAnimationFrame(() => {
            const el = document.getElementById('post-title')
            if (el) {
              el.focus()
              el.scrollIntoView({ block: 'center' })
            }
          })
        }}
        onFocusDescription={() => {
          if (mode === 'preview') setMode('edit')
          window.requestAnimationFrame(() => {
            descriptionRef.current?.focus()
            descriptionRef.current?.scrollIntoView({ block: 'center' })
          })
        }}
        onFocusInspectorField={(fieldId) => openInspectorAndFocus(fieldId)}
      />
    </div>
  )
}
