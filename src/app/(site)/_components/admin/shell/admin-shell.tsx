'use client'

import type { ReactNode } from 'react'
import type { AdminShellData } from '@/server/modules/admin/admin.types'
import { Menu, PenLine, Search } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'
import { lockOverlayScroll } from '@/app/(site)/_components/site/overlay-scroll-lock'
import { Button } from '../ui/button'
import { AdminCommandPalette } from './admin-command-palette'
import { AdminHealthPopover } from './admin-health-popover'
import { AdminSidebar } from './admin-sidebar'

const SIDEBAR_STORAGE_KEY = 'admin-sidebar-collapsed'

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
  if (pathname.startsWith('/admin/users')) return '用户与会话'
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
 * - `< 768px` 自动切换为滑出抽屉侧栏；
 * - 全局 `⌘K` / `Ctrl+K`（正文编辑内 `⌘⇧K`）命令面板与健康探活。
 */
export function AdminShell({ data, children }: AdminShellProps) {
  const pathname = usePathname()
  const [persistedCollapsed, setPersistedCollapsed] = useState(false)
  const [focusOverride, setFocusOverride] = useState<{ path: string; collapsed: boolean } | null>(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => {
    try {
      setPersistedCollapsed(localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true')
    } catch {
      setPersistedCollapsed(false)
    }
  }, [])

  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!mobileOpen) return
    const release = lockOverlayScroll()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      release()
      window.removeEventListener('keydown', handleKeyDown)
    }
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
        className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6 lg:px-8"
      >
        {children}
      </div>
    )
  }

  const editorRoute = isEditorRoute(pathname)
  const routeLabel = resolveRouteLabel(pathname)
  const showQuickWrite = pathname !== '/admin/posts/new'

  return (
    <div
      data-slot="admin-shell"
      className={
        editorRoute
          ? 'flex h-dvh overflow-hidden bg-background font-sans text-foreground'
          : 'flex min-h-screen bg-background font-sans text-foreground'
      }
    >
      {/* 桌面端固定左侧轨 */}
      <aside
        data-slot="admin-sidebar"
        aria-label="后台侧边栏"
        className={`hidden shrink-0 border-r border-hair bg-muted/35 transition-[width] duration-[180ms] ease-out motion-reduce:transition-none md:sticky md:top-0 md:block ${
          editorRoute ? 'md:h-full' : 'md:h-screen'
        } ${collapsed ? 'w-14' : 'w-[220px]'}`}
      >
        <AdminSidebar data={data} collapsed={collapsed} onToggleCollapse={toggleCollapse} />
      </aside>

      {/* 移动端滑出抽屉 */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[90] flex md:hidden">
          <div
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-background/60 backdrop-blur-[2px]"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="后台导航菜单"
            className="relative z-10 h-full w-[240px] border-r border-hair bg-card shadow-[var(--surface-shadow)]"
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
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="打开导航菜单"
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring md:hidden"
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
                className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-hair bg-background/80 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Search className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">命令与检索</span>
                <kbd className="hidden rounded border border-hair bg-muted/60 px-1 py-0.5 font-mono text-[10px] leading-none sm:inline">
                  ⌘K
                </kbd>
              </button>

              <AdminHealthPopover initialHealth={data.initialHealth} />

              {showQuickWrite && (
                <Button asChild size="sm" className="h-8 px-2.5">
                  <Link href="/admin/posts/new">
                    <PenLine className="size-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">新建文章</span>
                  </Link>
                </Button>
              )}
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
