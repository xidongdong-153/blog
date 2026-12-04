'use client'

import type { LucideIcon } from 'lucide-react'
import type { AdminShellData } from '@/server/modules/admin/admin.types'
import {
  Activity,
  Bot,
  Briefcase,
  CornerDownLeft,
  ExternalLink,
  FilePlus2,
  FileText,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  Link2,
  ListFilter,
  MessageSquare,
  Monitor,
  Moon,
  NotebookPen,
  Search,
  Settings,
  Sparkles,
  Sun,
  Upload,
  Users,
  X,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { lockOverlayScroll } from '@/app/(site)/_components/site/overlay-scroll-lock'
import { cn } from '@/lib/utils'
import { StatusPill } from '../ui/status-pill'
import { useAdminTheme } from './use-admin-theme'

interface AdminCommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  posts: AdminShellData['commandPosts']
}

interface PaletteItem {
  id: string
  group: 'pages' | 'actions' | 'posts'
  label: string
  hint?: string
  meta?: string
  published?: boolean
  keywords: string
  onSelect: () => void
}

interface PageRouteOption {
  id: string
  label: string
  href: string
  hint: string
  keywords?: string
  icon: LucideIcon
}

const PAGE_ROUTES: PageRouteOption[] = [
  { id: 'page-overview', label: '总览', href: '/admin', hint: '/admin', icon: LayoutDashboard },
  { id: 'page-monitor', label: '实时监控', href: '/admin/monitor', hint: '/admin/monitor', icon: Activity },
  { id: 'page-logs', label: '系统日志', href: '/admin/logs', hint: '/admin/logs', icon: ListFilter },
  {
    id: 'page-posts',
    label: '文章',
    href: '/admin/posts',
    hint: '/admin/posts',
    keywords: '文章管理 posts',
    icon: FileText,
  },
  {
    id: 'page-notes',
    label: '笔记',
    href: '/admin/notes',
    hint: '/admin/notes',
    keywords: '笔记管理 notes',
    icon: NotebookPen,
  },
  {
    id: 'page-projects',
    label: '项目',
    href: '/admin/projects',
    hint: '/admin/projects',
    keywords: '项目管理 projects',
    icon: Briefcase,
  },
  { id: 'page-assets', label: '素材库', href: '/admin/assets', hint: '/admin/assets', icon: FolderOpen },
  {
    id: 'page-comments',
    label: '评论',
    href: '/admin/comments',
    hint: '/admin/comments',
    keywords: '评论管理 comments',
    icon: MessageSquare,
  },
  {
    id: 'page-links',
    label: '友链',
    href: '/admin/links',
    hint: '/admin/links',
    keywords: '友链管理 links',
    icon: Link2,
  },
  {
    id: 'page-users',
    label: '用户',
    href: '/admin/users',
    hint: '/admin/users',
    keywords: '用户与会话 账号 users',
    icon: Users,
  },
  { id: 'page-ai', label: 'AI 工作台', href: '/admin/ai', hint: '/admin/ai', icon: Bot },
  { id: 'page-summaries', label: '摘要缓存', href: '/admin/summaries', hint: '/admin/summaries', icon: Sparkles },
  { id: 'page-mcp', label: 'MCP 授权', href: '/admin/mcp', hint: '/admin/mcp', icon: KeyRound },
  { id: 'page-settings', label: '站点设置', href: '/admin/settings', hint: '/admin/settings', icon: Settings },
  { id: 'page-import', label: '导入文章', href: '/admin/posts/import', hint: '/admin/posts/import', icon: Upload },
]

const FOCUSABLE_SELECTOR =
  'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * 后台全局命令面板（⌘K / Ctrl+K，正文编辑内 ⌘⇧K）：
 * 支持页面直达、文章按标题或 Slug 检索跳转以及快捷操作；
 * 具备 180ms 显隐过渡、捕获阶段 Esc 拦截、Tab 焦点陷阱、ARIA Listbox 语义与键盘滚动跟随。
 */
export function AdminCommandPalette({ open, onOpenChange, posts }: AdminCommandPaletteProps) {
  const router = useRouter()
  const { theme, applyTheme, toggleLightDark } = useAdminTheme()
  const [mounted, setMounted] = useState(false)
  const [present, setPresent] = useState(open)
  const [entered, setEntered] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const listboxId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const optionRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const shouldScrollActiveRef = useRef(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!mounted) return

    if (open) {
      setPresent(true)
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (reducedMotion) {
        setEntered(true)
        return
      }
      const frame = requestAnimationFrame(() => setEntered(true))
      return () => cancelAnimationFrame(frame)
    }

    setEntered(false)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      setPresent(false)
      return
    }
    const timer = window.setTimeout(setPresent, 180, false)
    return () => window.clearTimeout(timer)
  }, [open, mounted])

  useEffect(() => {
    if (!present) {
      setQuery('')
      setActiveIndex(0)
      return
    }
    return lockOverlayScroll()
  }, [present])

  useEffect(() => {
    if (!mounted) return
    if (open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const frame = requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true })
      })
      return () => cancelAnimationFrame(frame)
    }

    const previous = previousFocusRef.current
    if (previous && previous.isConnected && previous !== document.body) {
      previous.focus({ preventScroll: true })
    }
    previousFocusRef.current = null
  }, [open, mounted])

  const close = useCallback(() => onOpenChange(false), [onOpenChange])

  const navigateTo = useCallback(
    (href: string) => {
      const ev = new CustomEvent('admin:before-navigate', {
        cancelable: true,
        detail: { href },
      })
      if (!window.dispatchEvent(ev)) {
        close()
        return
      }
      close()
      router.push(href)
    },
    [close, router],
  )

  const isVisualDark = mounted ? document.documentElement.classList.contains('dark') : false

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase()
    const tokens = q ? q.split(/\s+/).filter(Boolean) : []
    const matches = (keywords: string) => {
      if (tokens.length === 0) return true
      const lower = keywords.toLowerCase()
      return tokens.every((token) => lower.includes(token))
    }

    const actionItems: PaletteItem[] = (
      [
        {
          id: 'action-new-post',
          group: 'actions',
          label: '新建文章',
          hint: '写新稿件',
          keywords: '新建文章 create post new 写文章',
          onSelect: () => navigateTo('/admin/posts/new'),
        },
        {
          id: 'action-new-note',
          group: 'actions',
          label: '新建笔记',
          hint: '记一条笔记',
          keywords: '新建笔记 create note new 写笔记 备忘',
          onSelect: () => navigateTo('/admin/notes/new'),
        },
        {
          id: 'action-new-project',
          group: 'actions',
          label: '新增项目',
          hint: '添加项目',
          keywords: '新增项目 create project new 项目',
          onSelect: () => navigateTo('/admin/projects?action=new'),
        },
        {
          id: 'action-new-link',
          group: 'actions',
          label: '新增友链',
          hint: '添加友链',
          keywords: '新增友链 add friend link 友链 互链',
          onSelect: () => navigateTo('/admin/links?action=new'),
        },
        {
          id: 'action-toggle-theme',
          group: 'actions',
          label: '切换深浅色',
          hint: isVisualDark ? '切至浅色' : '切至深色',
          keywords: '切换深浅色 theme dark light 主题 夜间 浅色',
          onSelect: () => {
            toggleLightDark()
            close()
          },
        },
        ...(theme !== 'system'
          ? [
              {
                id: 'action-theme-system',
                group: 'actions' as const,
                label: '恢复跟随系统主题',
                hint: '随系统',
                keywords: '恢复跟随系统主题 随系统 system theme auto',
                onSelect: () => {
                  applyTheme('system')
                  close()
                },
              },
            ]
          : []),
        {
          id: 'action-open-site',
          group: 'actions',
          label: '打开前台主站',
          hint: '/',
          keywords: '打开前台主站 home site 返回主站 首页',
          onSelect: () => navigateTo('/'),
        },
      ] satisfies PaletteItem[]
    ).filter((item) => matches(`${item.label} ${item.hint} ${item.keywords}`))

    const pageItems: PaletteItem[] = PAGE_ROUTES.filter((route) =>
      matches(`${route.label} ${route.href} ${route.keywords ?? ''}`),
    ).map((route) => ({
      id: route.id,
      group: 'pages',
      label: route.label,
      hint: route.hint,
      keywords: `${route.label} ${route.href} ${route.keywords ?? ''}`,
      onSelect: () => navigateTo(route.href),
    }))

    const postItems: PaletteItem[] = posts
      .filter((post) => matches(`${post.title} ${post.slug}`))
      .slice(0, q ? 12 : 6)
      .map((post) => ({
        id: `post-${post.id}`,
        group: 'posts',
        label: post.title || '未命名文章',
        meta: post.slug,
        published: post.published,
        keywords: `${post.title} ${post.slug}`,
        onSelect: () => navigateTo(`/admin/posts/${post.id}/edit`),
      }))

    return [...actionItems, ...pageItems, ...postItems]
  }, [query, posts, navigateTo, toggleLightDark, applyTheme, theme, isVisualDark, close])

  const safeActiveIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0
  const activeItem = items[safeActiveIndex]

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    if (!open || !shouldScrollActiveRef.current) return
    shouldScrollActiveRef.current = false
    if (!activeItem) return
    optionRefs.current.get(activeItem.id)?.scrollIntoView({ block: 'nearest' })
  }, [open, activeItem])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return

      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        close()
        return
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.tabIndex !== -1 && el.offsetParent !== null,
        )
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement
        if (!dialogRef.current.contains(active)) {
          event.preventDefault()
          first.focus()
          return
        }
        if (event.shiftKey && active === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && active === last) {
          event.preventDefault()
          first.focus()
        }
        return
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault()
        shouldScrollActiveRef.current = true
        setActiveIndex((prev) => (items.length > 0 ? (Math.min(prev, items.length - 1) + 1) % items.length : 0))
        return
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault()
        shouldScrollActiveRef.current = true
        setActiveIndex((prev) =>
          items.length > 0 ? (Math.min(prev, items.length - 1) - 1 + items.length) % items.length : 0,
        )
        return
      }

      if (event.key === 'Enter' && event.target === inputRef.current && items.length > 0) {
        event.preventDefault()
        items[safeActiveIndex]?.onSelect()
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, items, safeActiveIndex, close])

  if (!mounted || !present) return null

  const actionsGroup = items.filter((item) => item.group === 'actions')
  const pagesGroup = items.filter((item) => item.group === 'pages')
  const postsGroup = items.filter((item) => item.group === 'posts')

  const renderGroupIcon = (item: PaletteItem) => {
    if (item.id === 'action-new-post') return <FilePlus2 className="size-4 text-primary" aria-hidden="true" />
    if (item.id === 'action-new-note') return <NotebookPen className="size-4 text-primary" aria-hidden="true" />
    if (item.id === 'action-new-project') return <Briefcase className="size-4 text-primary" aria-hidden="true" />
    if (item.id === 'action-new-link') return <Link2 className="size-4 text-primary" aria-hidden="true" />
    if (item.id === 'action-theme-system')
      return <Monitor className="size-4 text-muted-foreground" aria-hidden="true" />
    if (item.id === 'action-toggle-theme') {
      return (
        <>
          <Sun className="size-4 text-muted-foreground dark:hidden" aria-hidden="true" />
          <Moon className="hidden size-4 text-muted-foreground dark:inline" aria-hidden="true" />
        </>
      )
    }
    if (item.id === 'action-open-site')
      return <ExternalLink className="size-4 text-muted-foreground" aria-hidden="true" />
    const routeMatch = PAGE_ROUTES.find((route) => route.id === item.id)
    if (routeMatch) {
      const Icon = routeMatch.icon
      return <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
    }
    return <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
  }

  return createPortal(
    <div
      data-slot="admin-command-palette"
      data-open={open ? 'true' : 'false'}
      data-state={entered ? 'open' : 'closed'}
      onClick={close}
      className={cn(
        'fixed inset-0 z-[100] flex items-start justify-center bg-background/60 px-4 pt-[12dvh] pb-4 backdrop-blur-[2px] transition-opacity duration-[180ms] ease-out motion-reduce:transition-none',
        entered ? 'opacity-100' : 'opacity-0',
      )}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="后台命令面板"
        onClick={(event) => event.stopPropagation()}
        className={cn(
          'w-full max-w-xl overflow-hidden rounded-xl border border-hair bg-popover text-popover-foreground shadow-[var(--surface-shadow)] transition-[transform,opacity] duration-[180ms] ease-out motion-reduce:transition-none',
          entered ? 'translate-y-0 scale-100 opacity-100' : '-translate-y-2 scale-[0.98] opacity-0',
        )}
      >
        <div className="flex items-center gap-2.5 border-b border-hair px-3.5 py-2.5">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-activedescendant={activeItem ? `${listboxId}-${activeItem.id}` : undefined}
            aria-autocomplete="list"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="跳转页面、按标题或 Slug 搜文章、执行操作..."
            aria-label="搜索命令或文章"
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清空输入"
              className="hit-expand cursor-pointer rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={close}
            aria-label="关闭命令面板"
            className="hit-expand cursor-pointer rounded border border-hair bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            ESC
          </button>
        </div>

        <div
          id={listboxId}
          role="listbox"
          aria-label="命令与搜索结果"
          className="max-h-[58dvh] overflow-y-auto overscroll-contain p-2"
        >
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              未找到匹配「{query.trim()}」的页面、文章或操作
            </div>
          ) : (
            <div className="space-y-3">
              {[
                { key: 'actions', title: '快捷操作', list: actionsGroup },
                { key: 'pages', title: '工作台页面', list: pagesGroup },
                { key: 'posts', title: '文章直达编辑', list: postsGroup },
              ].map((section) => {
                if (section.list.length === 0) return null
                const groupLabelId = `${listboxId}-group-${section.key}`
                return (
                  <div key={section.key} role="group" aria-labelledby={groupLabelId} className="space-y-1">
                    <div id={groupLabelId} className="px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                      {section.title}
                    </div>
                    {section.list.map((item) => {
                      const flatIndex = items.findIndex((candidate) => candidate.id === item.id)
                      const selected = flatIndex === safeActiveIndex
                      return (
                        <button
                          key={item.id}
                          id={`${listboxId}-${item.id}`}
                          ref={(node) => {
                            if (node) optionRefs.current.set(item.id, node)
                            else optionRefs.current.delete(item.id)
                          }}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          tabIndex={-1}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={item.onSelect}
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                            selected ? 'bg-primary/10 text-foreground' : 'text-foreground/85 hover:bg-muted/60',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {renderGroupIcon(item)}
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">{item.label}</div>
                              {item.meta && (
                                <div className="truncate font-mono text-[11px] text-muted-foreground">{item.meta}</div>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {item.group === 'posts' && (
                              <StatusPill tone={item.published ? 'ok' : 'warn'}>
                                {item.published ? '已发布' : '草稿'}
                              </StatusPill>
                            )}
                            {item.hint && (
                              <span className="font-mono text-[11px] text-muted-foreground">{item.hint}</span>
                            )}
                            {selected && <CornerDownLeft className="size-3.5 text-primary" aria-hidden="true" />}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-hair bg-muted/25 px-3.5 py-2 font-mono text-[11px] text-muted-foreground">
          <span>↑↓ 选择 · ↵ 执行 · ESC 关闭</span>
          <span className="tabular-nums">{items.length} 项</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
