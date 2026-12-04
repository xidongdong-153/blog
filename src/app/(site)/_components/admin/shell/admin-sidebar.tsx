'use client'

import type { LucideIcon } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import type { AdminShellData } from '@/server/modules/admin/admin.types'
import {
  Activity,
  ArrowUpRight,
  Bot,
  Briefcase,
  FileText,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  Link2,
  ListFilter,
  MessageSquare,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef } from 'react'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { ADMIN_THEME_OPTIONS, useAdminTheme } from './use-admin-theme'

interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  badge?: number
  matchExact?: boolean
}

interface NavGroup {
  label: string
  items: NavItem[]
}

interface AdminSidebarProps {
  data: AdminShellData
  collapsed: boolean
  onToggleCollapse?: () => void
  onNavigate?: () => void
  isMobileDrawer?: boolean
}

/**
 * 后台左侧轨道导航：品牌标识、四组主导航与待办角标、主题切换与主站返回。
 */
export function AdminSidebar({
  data,
  collapsed,
  onToggleCollapse,
  onNavigate,
  isMobileDrawer = false,
}: AdminSidebarProps) {
  const pathname = usePathname()
  const { theme, applyTheme, cycleTheme } = useAdminTheme()
  const themeRadioRefs = useRef<(HTMLButtonElement | null)[]>([])

  const { badges, initialHealth } = data
  const pendingPostTodo = badges.draftPostsCount + badges.unpublishedChangesCount

  const groups: NavGroup[] = [
    {
      label: '工作台',
      items: [
        {
          href: '/admin',
          label: '总览',
          icon: LayoutDashboard,
          matchExact: true,
        },
        {
          href: '/admin/monitor',
          label: '实时监控',
          icon: Activity,
          badge: initialHealth.onlineVisitorsCount > 0 ? initialHealth.onlineVisitorsCount : undefined,
        },
        {
          href: '/admin/logs',
          label: '系统日志',
          icon: ListFilter,
        },
      ],
    },
    {
      label: '内容管理',
      items: [
        {
          href: '/admin/posts',
          label: '文章',
          icon: FileText,
          badge:
            pendingPostTodo > 0 ? pendingPostTodo : badges.totalPostsCount > 0 ? badges.totalPostsCount : undefined,
        },
        {
          href: '/admin/notes',
          label: '笔记',
          icon: NotebookPen,
          badge:
            badges.draftNotesCount > 0
              ? badges.draftNotesCount
              : badges.totalNotesCount > 0
                ? badges.totalNotesCount
                : undefined,
        },
        {
          href: '/admin/projects',
          label: '项目',
          icon: Briefcase,
          badge: badges.totalProjectsCount > 0 ? badges.totalProjectsCount : undefined,
        },
        {
          href: '/admin/assets',
          label: '素材库',
          icon: FolderOpen,
        },
      ],
    },
    {
      label: '社区与互动',
      items: [
        {
          href: '/admin/comments',
          label: '评论',
          icon: MessageSquare,
        },
        {
          href: '/admin/links',
          label: '友链',
          icon: Link2,
          badge: badges.pendingFriendsCount > 0 ? badges.pendingFriendsCount : undefined,
        },
        {
          href: '/admin/users',
          label: '用户',
          icon: Users,
          badge: badges.totalUsersCount > 0 ? badges.totalUsersCount : undefined,
        },
      ],
    },
    {
      label: '能力与集成',
      items: [
        {
          href: '/admin/ai',
          label: 'AI 工作台',
          icon: Bot,
        },
        {
          href: '/admin/summaries',
          label: '摘要缓存',
          icon: Sparkles,
          badge: badges.pendingSummariesCount > 0 ? badges.pendingSummariesCount : undefined,
        },
        {
          href: '/admin/mcp',
          label: 'MCP 授权',
          icon: KeyRound,
          badge: badges.mcpClientsCount > 0 ? badges.mcpClientsCount : undefined,
        },
        {
          href: '/admin/settings',
          label: '站点设置',
          icon: Settings,
        },
      ],
    },
  ]

  const compact = collapsed && !isMobileDrawer

  const handleThemeRadioKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = ADMIN_THEME_OPTIONS.length
    let nextIndex = -1

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % count
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + count) % count
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = count - 1
    }

    if (nextIndex === -1) return
    event.preventDefault()
    const nextOption = ADMIN_THEME_OPTIONS[nextIndex]
    applyTheme(nextOption.key)
    themeRadioRefs.current[nextIndex]?.focus()
  }

  const toggleButton = onToggleCollapse ? (
    <button
      type="button"
      onClick={onToggleCollapse}
      aria-label={isMobileDrawer ? '关闭导航' : compact ? '展开侧栏' : '收起侧栏'}
      className="hit-expand inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {isMobileDrawer ? (
        <X className="size-4" aria-hidden="true" />
      ) : compact ? (
        <PanelLeftOpen className="size-4" aria-hidden="true" />
      ) : (
        <PanelLeftClose className="size-4" aria-hidden="true" />
      )}
    </button>
  ) : null

  const returnLink = (
    <Link
      href="/"
      onClick={onNavigate}
      className={cn(
        'flex min-h-11 items-center rounded-md px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-8',
        compact ? 'justify-center px-0' : 'justify-between',
      )}
    >
      {compact ? (
        <ArrowUpRight className="size-3.5" aria-hidden="true" />
      ) : (
        <>
          <span data-sidebar-expanded-only="">返回主站</span>
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </>
      )}
    </Link>
  )

  return (
    <div className="flex h-full flex-col bg-muted/35 text-foreground select-none">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {/* 顶部品牌栏 */}
        <div
          className={cn(
            'flex h-11 items-center border-b border-hair px-3',
            compact ? 'justify-center' : 'justify-between',
          )}
        >
          {!compact && (
            <Link
              href="/admin"
              onClick={onNavigate}
              data-sidebar-expanded-only=""
              className="truncate rounded-sm text-sm font-semibold tracking-tight text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              喜东东 · Studio
            </Link>
          )}
          {toggleButton &&
            (isMobileDrawer ? (
              toggleButton
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>{toggleButton}</TooltipTrigger>
                <TooltipContent side="right">{compact ? '展开侧栏' : '收起侧栏'}</TooltipContent>
              </Tooltip>
            ))}
        </div>

        {/* 4 组主导航 */}
        <nav aria-label="后台导航" className="space-y-4 p-2 pb-4">
          {groups.map((group) => (
            <div key={group.label} className="space-y-1">
              {!compact && (
                <div
                  data-sidebar-expanded-only=""
                  className="px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                >
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon
                  const active = item.matchExact ? pathname === item.href : pathname.startsWith(item.href)
                  const linkNode = (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      aria-label={compact ? item.label : undefined}
                      className={cn(
                        'flex min-h-11 items-center rounded-md px-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-9',
                        compact ? 'justify-center px-0' : 'justify-between gap-2',
                        active
                          ? 'bg-card font-medium text-foreground shadow-xs ring-1 ring-hair'
                          : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className={cn('size-4 shrink-0', active && 'text-primary')} aria-hidden="true" />
                        {!compact && (
                          <span data-sidebar-expanded-only="" className="truncate">
                            {item.label}
                          </span>
                        )}
                      </span>
                      {!compact && item.badge !== undefined && (
                        <span
                          data-sidebar-expanded-only=""
                          className={cn(
                            'rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums',
                            item.href === '/admin/links'
                              ? 'bg-amber-700/12 text-amber-700 dark:bg-amber-400/15 dark:text-amber-400'
                              : 'bg-muted text-muted-foreground',
                          )}
                        >
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  )

                  if (!compact) return linkNode

                  return (
                    <Tooltip key={item.href}>
                      <TooltipTrigger asChild>{linkNode}</TooltipTrigger>
                      <TooltipContent side="right">
                        <span>{item.label}</span>
                        {item.badge !== undefined && (
                          <span className="ml-1.5 font-mono opacity-80">({item.badge})</span>
                        )}
                      </TooltipContent>
                    </Tooltip>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* 底部固定区：紧凑主题切换 + 返回主站 */}
      <div className="shrink-0 space-y-2 border-t border-hair p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        {compact ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={cycleTheme}
                aria-label="切换明暗主题"
                className="hit-expand flex h-9 w-full cursor-pointer items-center justify-center rounded-md border border-hair bg-background/70 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {theme === 'light' ? '浅' : theme === 'dark' ? '深' : '自'}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              主题：{ADMIN_THEME_OPTIONS.find((item) => item.key === theme)?.label}（点击切换）
            </TooltipContent>
          </Tooltip>
        ) : (
          <div
            data-sidebar-expanded-only=""
            role="radiogroup"
            aria-label="明暗主题"
            className="grid grid-cols-3 gap-0.5 rounded-md border border-hair bg-background/70 p-0.5 text-[11px]"
          >
            {ADMIN_THEME_OPTIONS.map((option, index) => {
              const active = theme === option.key
              return (
                <button
                  key={option.key}
                  ref={(el) => {
                    themeRadioRefs.current[index] = el
                  }}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => applyTheme(option.key)}
                  onKeyDown={(event) => handleThemeRadioKeyDown(event, index)}
                  className={cn(
                    'min-h-9 cursor-pointer rounded-[4px] py-1 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-7',
                    active
                      ? 'bg-card font-medium text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {option.label}
                </button>
              )
            })}
          </div>
        )}

        {compact ? (
          <Tooltip>
            <TooltipTrigger asChild>{returnLink}</TooltipTrigger>
            <TooltipContent side="right">返回主站 ↗</TooltipContent>
          </Tooltip>
        ) : (
          returnLink
        )}
      </div>
    </div>
  )
}
