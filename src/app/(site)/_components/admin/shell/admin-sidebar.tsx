'use client'

import type { LucideIcon } from 'lucide-react'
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
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { ADMIN_THEME_OPTIONS, useAdminTheme } from './use-admin-theme'

interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  badge?: number
  badgeTitle?: string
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

const HEALTH_DOT_CLASS = {
  ok: 'bg-emerald-600 dark:bg-emerald-400',
  warn: 'bg-amber-600 dark:bg-amber-400',
  error: 'bg-rose-600 dark:bg-rose-400',
} as const

const HEALTH_LABEL = {
  ok: '运行正常',
  warn: '需要检查',
  error: '连接异常',
} as const

/**
 * 后台左侧轨道导航：品牌标识、四组主导航与待办角标、健康入口、主题切换与主站返回。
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
          badgeTitle: `在线访客 ${initialHealth.onlineVisitorsCount}`,
        },
        {
          href: '/admin/logs',
          label: '系统日志',
          icon: ListFilter,
        },
      ],
    },
    {
      label: '内容与资产',
      items: [
        {
          href: '/admin/posts',
          label: '文章',
          icon: FileText,
          badge:
            pendingPostTodo > 0 ? pendingPostTodo : badges.totalPostsCount > 0 ? badges.totalPostsCount : undefined,
          badgeTitle: `共 ${badges.totalPostsCount} 篇 · 草稿 ${badges.draftPostsCount} · 未发布改动 ${badges.unpublishedChangesCount}`,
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
          badgeTitle: `共 ${badges.totalNotesCount} 条 · 草稿 ${badges.draftNotesCount}`,
        },
        {
          href: '/admin/projects',
          label: '项目',
          icon: Briefcase,
          badge: badges.totalProjectsCount > 0 ? badges.totalProjectsCount : undefined,
          badgeTitle: `共 ${badges.totalProjectsCount} 个项目`,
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
          badgeTitle: `待审友链 ${badges.pendingFriendsCount}`,
        },
        {
          href: '/admin/users',
          label: '用户',
          icon: Users,
          badge: badges.totalUsersCount > 0 ? badges.totalUsersCount : undefined,
          badgeTitle: `注册用户 ${badges.totalUsersCount}`,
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
          badgeTitle: `待同步摘要 ${badges.pendingSummariesCount}`,
        },
        {
          href: '/admin/mcp',
          label: 'MCP 授权',
          icon: KeyRound,
          badge: badges.mcpClientsCount > 0 ? badges.mcpClientsCount : undefined,
          badgeTitle: `已授权客户端 ${badges.mcpClientsCount}`,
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

  return (
    <div className="flex h-full flex-col justify-between bg-muted/35 text-foreground select-none">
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
              className="truncate text-sm font-semibold tracking-tight text-foreground transition-colors hover:text-primary"
            >
              喜东东 · Studio
            </Link>
          )}
          {onToggleCollapse && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label={isMobileDrawer ? '关闭导航' : compact ? '展开侧栏' : '收起侧栏'}
                  className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {isMobileDrawer ? (
                    <X className="size-4" aria-hidden="true" />
                  ) : compact ? (
                    <PanelLeftOpen className="size-4" aria-hidden="true" />
                  ) : (
                    <PanelLeftClose className="size-4" aria-hidden="true" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{compact ? '展开侧栏' : '收起侧栏'}</TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* 4 组主导航 */}
        <nav aria-label="后台导航" className="space-y-4 p-2">
          {groups.map((group) => (
            <div key={group.label} className="space-y-1">
              {!compact && (
                <div className="px-2.5 py-1 text-[11px] font-medium text-muted-foreground">{group.label}</div>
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
                      title={item.badgeTitle}
                      className={cn(
                        'flex h-9 items-center rounded-md px-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                        compact ? 'justify-center px-0' : 'justify-between gap-2',
                        active
                          ? 'bg-card font-medium text-foreground shadow-xs ring-1 ring-hair'
                          : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className={cn('size-4 shrink-0', active && 'text-primary')} aria-hidden="true" />
                        {!compact && <span className="truncate">{item.label}</span>}
                      </span>
                      {!compact && item.badge !== undefined && (
                        <span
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

      {/* 底部固定区：健康状态条 + 紧凑主题切换 + 返回主站 */}
      <div className="shrink-0 space-y-2 border-t border-hair p-2.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/admin/monitor"
              onClick={onNavigate}
              className={cn(
                'flex items-center rounded-md border border-hair bg-card/75 px-2.5 py-1.5 text-xs transition-colors hover:bg-card focus-visible:outline-2 focus-visible:outline-ring',
                compact ? 'justify-center px-0' : 'justify-between gap-2',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn('size-2 shrink-0 rounded-full', HEALTH_DOT_CLASS[initialHealth.overall])}
                />
                {!compact && <span className="truncate font-medium">{HEALTH_LABEL[initialHealth.overall]}</span>}
              </span>
              {!compact && (
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {initialHealth.dbLatencyMs >= 0 ? `${initialHealth.dbLatencyMs}ms` : '--'}
                </span>
              )}
            </Link>
          </TooltipTrigger>
          {compact && (
            <TooltipContent side="right">
              {HEALTH_LABEL[initialHealth.overall]} ·{' '}
              {initialHealth.dbLatencyMs >= 0 ? `${initialHealth.dbLatencyMs}ms` : '--'}
            </TooltipContent>
          )}
        </Tooltip>

        {compact ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={cycleTheme}
                aria-label="切换明暗主题"
                className="flex h-8 w-full cursor-pointer items-center justify-center rounded-md border border-hair bg-background/70 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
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
            role="radiogroup"
            aria-label="明暗主题"
            className="grid grid-cols-3 gap-0.5 rounded-md border border-hair bg-background/70 p-0.5 text-[11px]"
          >
            {ADMIN_THEME_OPTIONS.map((option) => {
              const active = theme === option.key
              return (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => applyTheme(option.key)}
                  className={cn(
                    'cursor-pointer rounded-[4px] py-1 text-center transition-colors focus-visible:outline-2 focus-visible:outline-ring',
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

        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/"
              onClick={onNavigate}
              className={cn(
                'flex h-8 items-center rounded-md px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
                compact ? 'justify-center px-0' : 'justify-between',
              )}
            >
              {compact ? (
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              ) : (
                <>
                  <span>返回主站</span>
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </>
              )}
            </Link>
          </TooltipTrigger>
          {compact && <TooltipContent side="right">返回主站 ↗</TooltipContent>}
        </Tooltip>
      </div>
    </div>
  )
}
