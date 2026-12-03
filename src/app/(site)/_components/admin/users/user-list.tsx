/* eslint-disable next/no-img-element */
'use client'

import type {
  AdminUserList,
  AdminUserListCounts,
  AdminUserListItem,
  AdminUserRoleFilter,
} from '@/server/modules/users/users.types'
import { ChevronRight, LoaderCircle, MessageSquare, Monitor, Search, Users, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { formatDate } from '@/lib/date'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { AdminPageHeader } from '../ui/page-header'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { StatusPill } from '../ui/status-pill'
import { UserDetailDrawer } from './user-detail-drawer'
import { formatProviderLabel } from './users-api'

interface AdminUserListViewProps {
  data: AdminUserList
  role: AdminUserRoleFilter
  provider: string
  query: string
}

const ROLE_TABS: { value: AdminUserRoleFilter; label: string; countKey: keyof AdminUserListCounts }[] = [
  { value: 'all', label: '全部', countKey: 'all' },
  { value: 'admin', label: '站长', countKey: 'admin' },
  { value: 'member', label: '普通用户', countKey: 'member' },
]

function buildUsersUrl({
  role,
  provider,
  query,
  page,
}: {
  role: AdminUserRoleFilter
  provider: string
  query: string
  page?: number
}) {
  const params = new URLSearchParams()
  if (role && role !== 'all') params.set('role', role)
  if (provider && provider !== 'all') params.set('provider', provider)
  if (query.trim()) params.set('q', query.trim())
  if (page && page > 1) params.set('page', String(page))
  const search = params.toString()
  return search ? `/admin/users?${search}` : '/admin/users'
}

export function AdminUserListView({ data, role, provider, query }: AdminUserListViewProps) {
  const router = useRouter()
  const [searchValue, setSearchValue] = useState(query)
  const [filtering, startFilter] = useTransition()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [drawerRefreshKey, setDrawerRefreshKey] = useState(0)
  const debounceRef = useRef<number | null>(null)

  useEffect(() => {
    setSearchValue(query)
  }, [query])

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current)
    }
  }, [])

  function navigate(next: Partial<{ role: AdminUserRoleFilter; provider: string; query: string; page: number }>) {
    const url = buildUsersUrl({
      role: next.role ?? role,
      provider: next.provider ?? provider,
      query: next.query ?? searchValue,
      page: next.page ?? 1,
    })
    startFilter(() => {
      router.replace(url)
    })
  }

  function handleSearchChange(value: string) {
    setSearchValue(value)
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current)
    debounceRef.current = window.setTimeout(() => {
      navigate({ query: value, page: 1 })
    }, 280)
  }

  function openUserDetail(item: AdminUserListItem) {
    setSelectedUserId(item.id)
    setDrawerOpen(true)
    setDrawerRefreshKey((k) => k + 1)
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="用户管理"
        meta={
          <>
            <span className="tabular-nums">共 {data.counts.all} 位用户</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">站长 {data.counts.admin}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">普通用户 {data.counts.member}</span>
          </>
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex w-fit flex-wrap items-center gap-1 rounded-lg border border-hair bg-muted/40 p-1">
          {ROLE_TABS.map((tab) => {
            const active = role === tab.value
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => navigate({ role: tab.value, page: 1 })}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  active ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span>{tab.label}</span>
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                  {data.counts[tab.countKey]}
                </span>
              </button>
            )
          })}
        </div>

        <div className="flex flex-1 flex-wrap items-center gap-2 lg:justify-end">
          <div className="w-40">
            <Select value={provider || 'all'} onValueChange={(value) => navigate({ provider: value, page: 1 })}>
              <SelectTrigger aria-label="按登录渠道筛选">
                <SelectValue placeholder="全部渠道" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部登录渠道</SelectItem>
                {data.availableProviders.map((item) => (
                  <SelectItem key={item} value={item}>
                    {formatProviderLabel(item)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={searchValue}
              onChange={(event) => handleSearchChange(event.target.value)}
              placeholder="搜索名称或邮箱…"
              aria-label="搜索用户名称或邮箱"
              className="pr-8 pl-9"
            />
            {searchValue && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => {
                  setSearchValue('')
                  navigate({ query: '', page: 1 })
                }}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {filtering && <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />}
        </div>
      </div>

      {data.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-hair py-16 text-center">
          <Users className="size-8 text-muted-foreground/50" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">没有匹配的用户</p>
          <p className="text-xs text-muted-foreground">尝试调整搜索关键词或身份/登录渠道筛选条件</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-hair bg-card">
          <div className="divide-y divide-hair">
            {data.items.map((item) => {
              const initial = (item.name || item.email || '?').charAt(0).toUpperCase()
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between"
                >
                  <button
                    type="button"
                    onClick={() => openUserDetail(item)}
                    className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hair bg-muted text-xs font-semibold text-foreground">
                      {item.image ? (
                        <img src={item.image} alt={item.name} className="size-full object-cover" />
                      ) : (
                        <span>{initial}</span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-foreground">{item.name}</span>
                        {item.isAdmin && <StatusPill tone="primary">站长</StatusPill>}
                        {item.isCurrentUser && <StatusPill tone="ok">当前</StatusPill>}
                        <StatusPill tone={item.emailVerified ? 'ok' : 'warn'}>
                          {item.emailVerified ? '已验证' : '未验证'}
                        </StatusPill>
                        {item.providers.map((prov) => (
                          <StatusPill key={prov} tone="muted">
                            {formatProviderLabel(prov)}
                          </StatusPill>
                        ))}
                      </div>
                      <p className="truncate font-mono text-xs text-muted-foreground">{item.email}</p>
                    </div>
                  </button>

                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-4 pl-12 sm:justify-end sm:pl-0">
                    <div className="flex items-center gap-4 text-xs text-muted-foreground tabular-nums">
                      <span className="inline-flex items-center gap-1" title="评论数">
                        <MessageSquare className="size-3.5" aria-hidden="true" />
                        {item.commentCount}
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1',
                          item.activeSessionCount > 0 && 'text-foreground',
                        )}
                        title="活跃会话数"
                      >
                        <Monitor className="size-3.5" aria-hidden="true" />
                        {item.activeSessionCount} 活跃
                      </span>
                      <span className="hidden md:inline" title="注册时间">
                        {formatDate(item.createdAt)}
                      </span>
                    </div>

                    <Button variant="ghost" size="sm" onClick={() => openUserDetail(item)}>
                      详情
                      <ChevronRight className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {data.totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted-foreground tabular-nums">
          <span>
            第 {data.page} / {data.totalPages} 页 · 共 {data.total} 条
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={data.page <= 1}
              onClick={() => navigate({ page: data.page - 1 })}
            >
              上一页
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={data.page >= data.totalPages}
              onClick={() => navigate({ page: data.page + 1 })}
            >
              下一页
            </Button>
          </div>
        </div>
      )}

      <UserDetailDrawer
        open={drawerOpen}
        userId={selectedUserId}
        refreshKey={drawerRefreshKey}
        onOpenChange={setDrawerOpen}
        onChanged={() => {
          router.refresh()
        }}
        onDeleted={() => {
          setDrawerOpen(false)
          setSelectedUserId(null)
          router.refresh()
        }}
      />
    </div>
  )
}
