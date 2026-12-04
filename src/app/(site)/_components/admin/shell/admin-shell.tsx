'use client'

import type { ReactNode } from 'react'
import type { AdminShellData } from '@/server/modules/admin/admin.types'
import { Menu, Search } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { lockOverlayScroll } from '@/app/(site)/_components/site/overlay-scroll-lock'
import { cn } from '@/lib/utils'
import { AdminCommandPalette } from './admin-command-palette'
import { AdminHealthPopover } from './admin-health-popover'
import { AdminSidebar } from './admin-sidebar'

const SIDEBAR_STORAGE_KEY = 'admin-sidebar-collapsed'

const MOBILE_NESTED_OVERLAY_SELECTOR = [
  '[data-slot="admin-command-palette"][data-open="true"]',
  '[data-radix-popper-content-wrapper] > [data-state="open"]:not([data-slot="tooltip-content"])',
  '[role="alertdialog"]:not([data-state="closed"]):not([data-state="closed"] *)',
].join(', ')

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function isEditorRoute(pathname: string): boolean {
  if (pathname === '/admin/posts/new') return true
  return /^\/admin\/posts\/[^/]+\/edit$/.test(pathname)
}

function isAutoCollapseRoute(pathname: string): boolean {
  if (isEditorRoute(pathname)) return true
  if (pathname === '/admin/notes/new' || /^\/admin\/notes\/[^/]+\/edit$/.test(pathname)) return true
  return pathname === '/admin/ai' || pathname.startsWith('/admin/ai/')
}

function resolveRouteLabel(pathname: string): string {
  if (pathname === '/admin') return '总览'
  if (pathname.startsWith('/admin/monitor')) return '实时监控'
  if (pathname.startsWith('/admin/logs')) return '系统日志'
  if (pathname === '/admin/posts/new') return '新建文章'
  if (pathname === '/admin/posts/import') return '导入文章'
  if (/^\/admin\/posts\/[^/]+\/edit$/.test(pathname)) return '编辑文章'
  if (pathname.startsWith('/admin/posts')) return '文章'
  if (pathname === '/admin/notes/new') return '新建笔记'
  if (/^\/admin\/notes\/[^/]+\/edit$/.test(pathname)) return '编辑笔记'
  if (pathname.startsWith('/admin/notes')) return '笔记'
  if (pathname.startsWith('/admin/projects')) return '项目'
  if (pathname.startsWith('/admin/assets')) return '素材库'
  if (pathname.startsWith('/admin/comments')) return '评论'
  if (pathname.startsWith('/admin/links')) return '友链'
  if (pathname.startsWith('/admin/users')) return '用户'
  if (pathname.startsWith('/admin/ai')) return 'AI 工作台'
  if (pathname.startsWith('/admin/summaries')) return '摘要缓存'
  if (pathname.startsWith('/admin/mcp')) return 'MCP 授权'
  if (pathname.startsWith('/admin/settings')) return '站点设置'
  return '工作台'
}

interface AdminShellProps {
  data: AdminShellData
  children: ReactNode
}

/**
 * 方案 A 墨案工作台壳层：
 * - `/admin/.../preview` 保持纯净居中阅读视图；
 * - 文章写作路由隐藏壳层顶栏并切换为全宽全高画布；
 * - 桌面端可折叠左侧轨 + 44px 粘性顶栏 + 内容画布；
 * - `< 768px` 自动切换为滑出抽屉侧栏（支持焦点陷阱、归还焦点与 180ms 过渡）；
 * - 全局 `⌘K` / `Ctrl+K`（正文编辑内 `⌘⇧K`）命令面板与健康探活。
 */
export function AdminShell({ data, children }: AdminShellProps) {
  const pathname = usePathname()
  const [hydrated, setHydrated] = useState(false)
  const [transitionReady, setTransitionReady] = useState(false)
  const [persistedCollapsed, setPersistedCollapsed] = useState(false)
  const [focusOverride, setFocusOverride] = useState<{ path: string; collapsed: boolean } | null>(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [mobilePresent, setMobilePresent] = useState(false)
  const [mobileEntered, setMobileEntered] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const mobileTriggerRef = useRef<HTMLButtonElement>(null)
  const mobileDrawerRef = useRef<HTMLElement>(null)
  const previousMobileFocusRef = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    let stored = false
    try {
      stored = localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true'
    } catch {
      stored = false
    }
    setPersistedCollapsed(stored)
    document.documentElement.dataset.adminSidebar = stored ? 'collapsed' : 'expanded'
    setHydrated(true)
    const frame = requestAnimationFrame(() => setTransitionReady(true))
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!hydrated) return

    if (mobileOpen) {
      setMobilePresent(true)
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (reducedMotion) {
        setMobileEntered(true)
        return
      }
      const frame = requestAnimationFrame(() => setMobileEntered(true))
      return () => cancelAnimationFrame(frame)
    }

    setMobileEntered(false)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      setMobilePresent(false)
      return
    }
    const timer = window.setTimeout(setMobilePresent, 180, false)
    return () => window.clearTimeout(timer)
  }, [mobileOpen, hydrated])

  useEffect(() => {
    if (!mobilePresent) return
    return lockOverlayScroll()
  }, [mobilePresent])

  useEffect(() => {
    if (!hydrated) return

    if (mobileOpen) {
      previousMobileFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : mobileTriggerRef.current
      const frame = requestAnimationFrame(() => {
        const panel = mobileDrawerRef.current
        if (!panel) return
        const firstFocusable = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
        ;(firstFocusable ?? panel).focus({ preventScroll: true })
      })
      return () => cancelAnimationFrame(frame)
    }

    const previous = previousMobileFocusRef.current
    if (previous && previous.isConnected && previous !== document.body) {
      previous.focus({ preventScroll: true })
    }
    previousMobileFocusRef.current = null
  }, [mobileOpen, hydrated])

  useEffect(() => {
    if (!mobileOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return

      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        if (document.querySelector(MOBILE_NESTED_OVERLAY_SELECTOR)) return
        event.preventDefault()
        event.stopPropagation()
        setMobileOpen(false)
        return
      }

      if (event.key === 'Tab' && mobileDrawerRef.current) {
        if (document.querySelector(MOBILE_NESTED_OVERLAY_SELECTOR)) return
        const focusables = Array.from(mobileDrawerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null,
        )
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement
        if (!mobileDrawerRef.current.contains(active)) {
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
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [mobileOpen])

  useEffect(() => {
    if (pathname.endsWith('/preview')) return

    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.defaultPrevented) return
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        const targetEl =
          event.target instanceof HTMLElement
            ? event.target
            : event.target instanceof Node
              ? event.target.parentElement
              : null
        const isInMdxEditor = Boolean(targetEl && (targetEl.isContentEditable || targetEl.closest('[data-mdx-editor]')))
        if (!event.shiftKey && isInMdxEditor) {
          return
        }
        event.preventDefault()
        setPaletteOpen((prev) => !prev)
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [pathname])

  const autoCollapsed = isAutoCollapseRoute(pathname)
  const collapsed = autoCollapsed
    ? focusOverride?.path === pathname
      ? focusOverride.collapsed
      : true
    : persistedCollapsed

  const toggleCollapse = useCallback(() => {
    if (autoCollapsed) {
      setFocusOverride((prev) => {
        const current = prev?.path === pathname ? prev.collapsed : true
        return { path: pathname, collapsed: !current }
      })
      return
    }
    setPersistedCollapsed((prev) => {
      const next = !prev
      document.documentElement.dataset.adminSidebar = next ? 'collapsed' : 'expanded'
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next))
      } catch {
        // 忽略 localStorage 禁用异常
      }
      return next
    })
  }, [autoCollapsed, pathname])

  if (pathname.endsWith('/preview')) {
    return (
      <div
        data-slot="admin-preview-shell"
        className="min-h-dvh bg-background px-4 py-6 text-foreground sm:px-6 lg:px-8"
      >
        {children}
      </div>
    )
  }

  const editorRoute = isEditorRoute(pathname)
  const routeLabel = resolveRouteLabel(pathname)

  return (
    <div
      data-slot="admin-shell"
      className={
        editorRoute
          ? 'flex h-dvh overflow-hidden bg-background font-sans text-foreground'
          : 'flex min-h-dvh bg-background font-sans text-foreground'
      }
    >
      {/* 桌面端固定左侧轨 */}
      <aside
        data-slot="admin-sidebar"
        data-hydrated={hydrated ? 'true' : 'false'}
        data-auto-collapsed={autoCollapsed ? 'true' : 'false'}
        aria-label="后台侧边栏"
        className={cn(
          'hidden shrink-0 overflow-hidden border-r border-hair bg-muted/35 md:sticky md:top-0 md:block',
          transitionReady && 'transition-[width] duration-[180ms] ease-out motion-reduce:transition-none',
          editorRoute ? 'md:h-full' : 'md:h-dvh',
          collapsed ? 'w-14' : 'w-[220px]',
        )}
      >
        <AdminSidebar data={data} collapsed={collapsed} onToggleCollapse={toggleCollapse} />
      </aside>

      {/* 移动端滑出抽屉 */}
      {mobilePresent && (
        <div
          data-slot="admin-mobile-drawer"
          data-state={mobileEntered ? 'open' : 'closed'}
          className="fixed inset-0 z-[90] flex md:hidden"
        >
          <div
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
            className={cn(
              'fixed inset-0 bg-background/60 backdrop-blur-[2px] transition-opacity duration-[180ms] ease-out motion-reduce:transition-none',
              mobileEntered ? 'opacity-100' : 'opacity-0',
            )}
          />
          <aside
            ref={mobileDrawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="后台导航菜单"
            tabIndex={-1}
            className={cn(
              'relative z-10 h-full w-[240px] border-r border-hair bg-popover text-popover-foreground shadow-[var(--surface-shadow)] outline-none transition-[transform,opacity] duration-[180ms] ease-out motion-reduce:transition-none',
              mobileEntered ? 'translate-x-0 opacity-100' : '-translate-x-full opacity-0',
            )}
          >
            <AdminSidebar
              data={data}
              collapsed={false}
              isMobileDrawer
              onToggleCollapse={() => setMobileOpen(false)}
              onNavigate={() => setMobileOpen(false)}
            />
          </aside>
        </div>
      )}

      {/* 右侧主区域 */}
      <div
        className={
          editorRoute ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden' : 'flex min-w-0 flex-1 flex-col'
        }
      >
        {!editorRoute && (
          <header
            data-slot="admin-topbar"
            className="sticky top-0 z-30 flex h-11 shrink-0 items-center justify-between gap-3 border-b border-hair bg-muted/35 px-4 backdrop-blur-md sm:px-6"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                ref={mobileTriggerRef}
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="打开导航菜单"
                aria-expanded={mobileOpen}
                className="hit-expand inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:hidden"
              >
                <Menu className="size-4" aria-hidden="true" />
              </button>
              <span className="truncate text-xs font-medium text-muted-foreground">工作台</span>
              <span aria-hidden="true" className="text-xs text-muted-foreground/50">
                /
              </span>
              <span className="truncate text-xs font-semibold text-foreground">{routeLabel}</span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="打开命令面板"
                className="hit-expand inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-hair bg-background/80 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Search className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">命令与检索</span>
                <kbd className="hidden rounded border border-hair bg-muted/60 px-1 py-0.5 font-mono text-[10px] leading-none sm:inline">
                  ⌘K
                </kbd>
              </button>

              <AdminHealthPopover initialHealth={data.initialHealth} />
            </div>
          </header>
        )}

        <main
          className={
            editorRoute
              ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'
              : 'mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 lg:px-8'
          }
        >
          {children}
        </main>
      </div>

      <AdminCommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} posts={data.commandPosts} />
    </div>
  )
}
