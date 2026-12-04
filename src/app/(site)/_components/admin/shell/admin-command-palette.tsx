'use client'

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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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

const PAGE_ROUTES = [
  { id: 'page-overview', label: '总览', href: '/admin', hint: '/admin', icon: LayoutDashboard },
  { id: 'page-monitor', label: '实时监控', href: '/admin/monitor', hint: '/admin/monitor', icon: Activity },
  { id: 'page-logs', label: '系统日志', href: '/admin/logs', hint: '/admin/logs', icon: ListFilter },
  { id: 'page-posts', label: '文章管理', href: '/admin/posts', hint: '/admin/posts', icon: FileText },
  { id: 'page-notes', label: '笔记管理', href: '/admin/notes', hint: '/admin/notes', icon: NotebookPen },
  { id: 'page-projects', label: '项目管理', href: '/admin/projects', hint: '/admin/projects', icon: Briefcase },
  { id: 'page-assets', label: '素材库', href: '/admin/assets', hint: '/admin/assets', icon: FolderOpen },
  { id: 'page-comments', label: '评论管理', href: '/admin/comments', hint: '/admin/comments', icon: MessageSquare },
  { id: 'page-links', label: '友链管理', href: '/admin/links', hint: '/admin/links', icon: Link2 },
  { id: 'page-users', label: '用户与会话', href: '/admin/users', hint: '/admin/users', icon: Users },
  { id: 'page-ai', label: 'AI 工作台', href: '/admin/ai', hint: '/admin/ai', icon: Bot },
  { id: 'page-summaries', label: '摘要缓存', href: '/admin/summaries', hint: '/admin/summaries', icon: Sparkles },
  { id: 'page-mcp', label: 'MCP 授权', href: '/admin/mcp', hint: '/admin/mcp', icon: KeyRound },
  { id: 'page-settings', label: '站点设置', href: '/admin/settings', hint: '/admin/settings', icon: Settings },
  { id: 'page-import', label: '导入文章', href: '/admin/posts/import', hint: '/admin/posts/import', icon: Upload },
] as const

/**
 * 后台全局命令面板（⌘K / Ctrl+K，正文编辑内 ⌘⇧K）：支持页面直达、文章按标题或 Slug 检索跳转以及快捷操作。
 */
export function AdminCommandPalette({ open, onOpenChange, posts }: AdminCommandPaletteProps) {
  const router = useRouter()
  const { toggleLightDark } = useAdminTheme()
  const [mounted, setMounted] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!open) {
      setQuery('')
      setActiveIndex(0)
      return
    }
    return lockOverlayScroll()
  }, [open])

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
          hint: '添加项目展示',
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
          hint: '明暗主题',
          keywords: '切换深浅色 theme dark light 主题 夜间 浅色',
          onSelect: () => {
            toggleLightDark()
            close()
          },
        },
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

    const pageItems: PaletteItem[] = PAGE_ROUTES.filter((route) => matches(`${route.label} ${route.href}`)).map(
      (route) => ({
        id: route.id,
        group: 'pages',
        label: route.label,
        hint: route.hint,
        keywords: `${route.label} ${route.href}`,
        onSelect: () => navigateTo(route.href),
      }),
    )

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
  }, [query, posts, navigateTo, toggleLightDark, close])

  const safeActiveIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return

      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
        return
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActiveIndex((prev) => (items.length > 0 ? (Math.min(prev, items.length - 1) + 1) % items.length : 0))
        return
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault()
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

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, items, safeActiveIndex, close])

  if (!mounted || !open) return null

  const actionsGroup = items.filter((item) => item.group === 'actions')
  const pagesGroup = items.filter((item) => item.group === 'pages')
  const postsGroup = items.filter((item) => item.group === 'posts')

  const renderGroupIcon = (item: PaletteItem) => {
    if (item.id === 'action-new-post') return <FilePlus2 className="size-4 text-primary" aria-hidden="true" />
    if (item.id === 'action-new-note') return <NotebookPen className="size-4 text-primary" aria-hidden="true" />
    if (item.id === 'action-new-project') return <Briefcase className="size-4 text-primary" aria-hidden="true" />
    if (item.id === 'action-new-link') return <Link2 className="size-4 text-primary" aria-hidden="true" />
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
      onClick={close}
      className="fixed inset-0 z-[100] flex items-start justify-center bg-background/60 px-4 pt-[12dvh] pb-4 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="后台命令面板"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-lg border border-hair bg-card text-card-foreground shadow-[var(--surface-shadow)]"
      >
        <div className="flex items-center gap-2.5 border-b border-hair px-3.5 py-2.5">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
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
              className="rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={close}
            aria-label="关闭命令面板"
            className="rounded border border-hair bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            ESC
          </button>
        </div>

        <div className="max-h-[58dvh] overflow-y-auto overscroll-contain p-2">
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
                return (
                  <div key={section.key} className="space-y-1">
                    <div className="px-2.5 py-1 text-[11px] font-medium text-muted-foreground">{section.title}</div>
                    {section.list.map((item) => {
                      const flatIndex = items.findIndex((candidate) => candidate.id === item.id)
                      const selected = flatIndex === safeActiveIndex
                      return (
                        <button
                          key={item.id}
                          type="button"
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
