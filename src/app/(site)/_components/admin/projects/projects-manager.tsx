'use client'

import type { StatusPillTone } from '../ui/status-pill'
import type { AdminProjectListResult, ManagedProject, ProjectStatus } from '@/lib/projects'
import { ArrowDown, ArrowUp, Database, ExternalLink, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { formatDate } from '@/lib/date'
import { PROJECT_STATUS_LABELS, PROJECT_STATUSES } from '@/lib/projects'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { Input } from '../ui/input'
import { AdminPageHeader } from '../ui/page-header'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { StatusPill } from '../ui/status-pill'
import { Switch } from '../ui/switch'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { projectAdminRequest } from './project-api'
import { ProjectFormDrawer } from './project-form-drawer'

type StatusFilter = 'all' | ProjectStatus

const STATUS_PILL_TONE: Record<ProjectStatus, StatusPillTone> = {
  active: 'ok',
  maintained: 'primary',
  experimental: 'warn',
  archived: 'muted',
}

function sortProjects(items: ManagedProject[]): ManagedProject[] {
  return [...items].sort((a, b) => {
    if (b.sortOrder !== a.sortOrder) return b.sortOrder - a.sortOrder
    return b.updatedAt.localeCompare(a.updatedAt)
  })
}

function recomputeData(items: ManagedProject[]): AdminProjectListResult {
  const sorted = sortProjects(items)
  const visible = sorted.filter((item) => item.visible).length
  return {
    projects: sorted,
    counts: {
      all: sorted.length,
      visible,
      hidden: sorted.length - visible,
    },
    isEmpty: sorted.length === 0,
  }
}

export function ProjectsManager({
  initialData,
  initialActionNew = false,
}: {
  initialData: AdminProjectListResult
  initialActionNew?: boolean
}) {
  const router = useRouter()
  const [data, setData] = useState<AdminProjectListResult>(initialData)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [error, setError] = useState('')

  const [drawerOpen, setDrawerOpen] = useState(initialActionNew)
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit'>('create')
  const [editingProject, setEditingProject] = useState<ManagedProject | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<ManagedProject | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [seeding, setSeeding] = useState(false)
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({})
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (initialActionNew) {
      setDrawerMode('create')
      setEditingProject(null)
      setDrawerOpen(true)
    }
  }, [initialActionNew])

  function handleDrawerOpenChange(nextOpen: boolean) {
    setDrawerOpen(nextOpen)
    if (!nextOpen && initialActionNew) {
      router.replace('/admin/projects')
    }
  }

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return data.projects.filter((project) => {
      if (statusFilter !== 'all' && project.status !== statusFilter) return false
      if (!q) return true
      return (
        project.title.toLowerCase().includes(q) ||
        project.description.toLowerCase().includes(q) ||
        project.tags.some((tag) => tag.toLowerCase().includes(q)) ||
        project.period.toLowerCase().includes(q)
      )
    })
  }, [data.projects, statusFilter, searchQuery])

  const isFiltered = statusFilter !== 'all' || Boolean(searchQuery.trim())

  function setItemBusy(id: string, busy: boolean) {
    setBusyIds((prev) => ({ ...prev, [id]: busy }))
  }

  function openCreateDrawer() {
    setDrawerMode('create')
    setEditingProject(null)
    setDrawerOpen(true)
  }

  function openEditDrawer(project: ManagedProject) {
    setDrawerMode('edit')
    setEditingProject(project)
    setDrawerOpen(true)
  }

  function handleSaved(saved: ManagedProject, mode: 'create' | 'edit') {
    setData((prev) => {
      const nextList =
        mode === 'create'
          ? [saved, ...prev.projects]
          : prev.projects.map((item) => (item.id === saved.id ? saved : item))
      return recomputeData(nextList)
    })
    router.refresh()
  }

  async function handleSeedDefaults() {
    if (seeding) return
    setSeeding(true)
    setError('')
    try {
      const result = await projectAdminRequest<{
        inserted: number
        skipped: boolean
        data: AdminProjectListResult
      }>('/seed', 'POST')
      setData(result.data)
      if (result.skipped) {
        toast.info('当前已有项目数据，未重复导入默认种子')
      } else {
        toast.success(`已导入 ${result.inserted} 个默认项目`)
        router.refresh()
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导入默认项目失败，请稍后重试')
    } finally {
      setSeeding(false)
    }
  }

  async function handleToggleVisible(project: ManagedProject, visible: boolean) {
    if (busyIds[project.id]) return
    setItemBusy(project.id, true)
    setError('')
    try {
      const updated = await projectAdminRequest<ManagedProject>(`/${encodeURIComponent(project.id)}`, 'PATCH', {
        visible,
      })
      setData((prev) => recomputeData(prev.projects.map((item) => (item.id === updated.id ? updated : item))))
      toast.success(visible ? `已公开「${updated.title}」` : `已隐藏「${updated.title}」`)
      router.refresh()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '切换显隐状态失败')
    } finally {
      setItemBusy(project.id, false)
    }
  }

  async function handleStatusChange(project: ManagedProject, status: ProjectStatus) {
    if (busyIds[project.id] || project.status === status) return
    setItemBusy(project.id, true)
    setError('')
    try {
      const updated = await projectAdminRequest<ManagedProject>(`/${encodeURIComponent(project.id)}`, 'PATCH', {
        status,
      })
      setData((prev) => recomputeData(prev.projects.map((item) => (item.id === updated.id ? updated : item))))
      toast.success(`「${updated.title}」状态已更新为${PROJECT_STATUS_LABELS[status]}`)
      router.refresh()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '更新项目状态失败')
    } finally {
      setItemBusy(project.id, false)
    }
  }

  async function handleMoveOrder(index: number, direction: 'up' | 'down') {
    const current = data.projects[index]
    const neighborIndex = direction === 'up' ? index - 1 : index + 1
    const neighbor = data.projects[neighborIndex]
    if (!current || !neighbor || busyIds[current.id] || busyIds[neighbor.id]) return

    setItemBusy(current.id, true)
    setItemBusy(neighbor.id, true)
    setError('')

    try {
      const updates: Promise<ManagedProject>[] = []
      if (current.sortOrder !== neighbor.sortOrder) {
        updates.push(
          projectAdminRequest<ManagedProject>(`/${encodeURIComponent(current.id)}`, 'PATCH', {
            sortOrder: neighbor.sortOrder,
          }),
          projectAdminRequest<ManagedProject>(`/${encodeURIComponent(neighbor.id)}`, 'PATCH', {
            sortOrder: current.sortOrder,
          }),
        )
      } else {
        const nextSortOrder = direction === 'up' ? neighbor.sortOrder + 1 : neighbor.sortOrder - 1
        updates.push(
          projectAdminRequest<ManagedProject>(`/${encodeURIComponent(current.id)}`, 'PATCH', {
            sortOrder: nextSortOrder,
          }),
        )
      }

      const updatedItems = await Promise.all(updates)
      const byId = new Map(updatedItems.map((item) => [item.id, item]))
      setData((prev) => recomputeData(prev.projects.map((item) => byId.get(item.id) ?? item)))
      router.refresh()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '调整排序失败')
    } finally {
      setItemBusy(current.id, false)
      setItemBusy(neighbor.id, false)
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    setError('')
    try {
      await projectAdminRequest<{ id: string }>(`/${encodeURIComponent(deleteTarget.id)}`, 'DELETE')
      const removedTitle = deleteTarget.title
      setData((prev) => recomputeData(prev.projects.filter((item) => item.id !== deleteTarget.id)))
      setDeleteTarget(null)
      toast.success(`已删除项目「${removedTitle}」`)
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除项目失败，请稍后重试')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="项目"
        meta={
          <>
            <span className="tabular-nums">共 {data.counts.all} 项</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">公开 {data.counts.visible}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">隐藏 {data.counts.hidden}</span>
          </>
        }
        actions={
          <>
            {data.isEmpty && (
              <Button variant="outline" size="sm" onClick={handleSeedDefaults} pending={seeding}>
                <Database className="size-4" aria-hidden="true" />
                <span>导入默认种子</span>
              </Button>
            )}
            <Button size="sm" onClick={openCreateDrawer}>
              <Plus className="size-4" aria-hidden="true" />
              <span>新建项目</span>
            </Button>
          </>
        }
      />

      {error && (
        <AdminCallout tone="error" title="操作未完成">
          {error}
        </AdminCallout>
      )}

      {data.isEmpty ? (
        <AdminCallout tone="info" title="当前项目库为空">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p>
              数据库暂无项目记录。公开页 <span className="font-mono">/projects</span> 当前正自动展示内置的 2
              个默认项目；你可以一键导入默认种子后编辑，或直接新建项目。
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleSeedDefaults} pending={seeding}>
                <Database className="size-3.5" aria-hidden="true" />
                <span>一键导入默认种子</span>
              </Button>
            </div>
          </div>
        </AdminCallout>
      ) : (
        <>
          {/* 筛选栏 */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Tabs value={statusFilter} onValueChange={(value) => setStatusFilter(value as StatusFilter)}>
              <TabsList className="flex-wrap">
                <TabsTrigger value="all">全部 ({data.counts.all})</TabsTrigger>
                {PROJECT_STATUSES.map((value) => {
                  const count = data.projects.filter((item) => item.status === value).length
                  return (
                    <TabsTrigger key={value} value={value}>
                      {PROJECT_STATUS_LABELS[value]} ({count})
                    </TabsTrigger>
                  )
                })}
              </TabsList>
            </Tabs>

            <div className="relative w-full sm:w-64">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索项目名、标签或简介…"
                aria-label="搜索项目"
                className="h-9 pl-9 pr-8 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="rounded-xl border border-hair bg-card/70 px-6 py-10 text-center text-sm text-muted-foreground">
              <p>没有符合筛选条件的项目。</p>
              {isFiltered && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-3"
                  onClick={() => {
                    setStatusFilter('all')
                    setSearchQuery('')
                  }}
                >
                  清除筛选
                </Button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-hair rounded-xl border border-hair bg-card/75">
              {filteredProjects.map((project) => {
                const fullIndex = data.projects.findIndex((item) => item.id === project.id)
                const isBusy = Boolean(busyIds[project.id])
                const canMoveUp = !isFiltered && fullIndex > 0
                const canMoveDown = !isFiltered && fullIndex >= 0 && fullIndex < data.projects.length - 1

                return (
                  <article
                    key={project.id}
                    className="flex flex-col gap-4 p-4 transition-colors hover:bg-muted/20 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-serif text-lg font-medium text-foreground [overflow-wrap:anywhere]">
                          {project.title}
                        </h2>
                        <StatusPill tone={STATUS_PILL_TONE[project.status]} dot>
                          {PROJECT_STATUS_LABELS[project.status]}
                        </StatusPill>
                        {!project.visible && <StatusPill tone="muted">已隐藏</StatusPill>}
                        {project.period && (
                          <span className="font-mono text-xs tabular-nums text-muted-foreground">{project.period}</span>
                        )}
                        <span className="rounded border border-hair bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                          权重 {project.sortOrder}
                        </span>
                      </div>

                      {project.description && (
                        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {project.description}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                        {project.tags.length > 0 && (
                          <div className="flex flex-wrap gap-x-2 gap-y-1 font-mono text-[11px]">
                            {project.tags.map((tag) => (
                              <span key={tag}>#{tag}</span>
                            ))}
                          </div>
                        )}

                        {project.href && (
                          <a
                            href={project.href}
                            target={project.href.startsWith('/') ? undefined : '_blank'}
                            rel={project.href.startsWith('/') ? undefined : 'noopener noreferrer'}
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-primary hover:underline"
                          >
                            <span>主页</span>
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </a>
                        )}

                        {project.github && (
                          <a
                            href={project.github}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-primary hover:underline"
                          >
                            <span>源码</span>
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </a>
                        )}

                        <span className="font-mono text-[11px] text-muted-foreground/75">
                          更新于 {formatDate(project.updatedAt)}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-t border-hair pt-3 lg:border-t-0 lg:pt-0">
                      <Select
                        value={project.status}
                        disabled={isBusy}
                        onValueChange={(value) => handleStatusChange(project, value as ProjectStatus)}
                      >
                        <SelectTrigger
                          size="sm"
                          aria-label={`切换 ${project.title} 状态`}
                          className="w-28 bg-background"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PROJECT_STATUSES.map((value) => (
                            <SelectItem key={value} value={value}>
                              {PROJECT_STATUS_LABELS[value]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <div className="flex items-center gap-2 rounded-md border border-hair bg-background/60 px-2.5 py-1.5">
                        <span className="text-xs text-muted-foreground">公开</span>
                        <Switch
                          checked={project.visible}
                          disabled={isBusy}
                          aria-label={`切换 ${project.title} 公开状态`}
                          onCheckedChange={(checked) => handleToggleVisible(project, checked)}
                        />
                      </div>

                      <div className="flex items-center gap-1">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span
                              tabIndex={!canMoveUp || isBusy ? 0 : undefined}
                              className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            >
                              <Button
                                variant="outline"
                                size="icon-sm"
                                aria-label={`上移 ${project.title}`}
                                disabled={!canMoveUp || isBusy}
                                onClick={() => handleMoveOrder(fullIndex, 'up')}
                              >
                                <ArrowUp className="size-3.5" aria-hidden="true" />
                              </Button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>
                            {isFiltered
                              ? '筛选状态下请先清除筛选再调整排序'
                              : fullIndex === 0
                                ? '已在第一位'
                                : '上移一位'}
                          </TooltipContent>
                        </Tooltip>

                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span
                              tabIndex={!canMoveDown || isBusy ? 0 : undefined}
                              className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            >
                              <Button
                                variant="outline"
                                size="icon-sm"
                                aria-label={`下移 ${project.title}`}
                                disabled={!canMoveDown || isBusy}
                                onClick={() => handleMoveOrder(fullIndex, 'down')}
                              >
                                <ArrowDown className="size-3.5" aria-hidden="true" />
                              </Button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>
                            {isFiltered
                              ? '筛选状态下请先清除筛选再调整排序'
                              : fullIndex === data.projects.length - 1
                                ? '已在最后一位'
                                : '下移一位'}
                          </TooltipContent>
                        </Tooltip>
                      </div>

                      <Button variant="outline" size="sm" disabled={isBusy} onClick={() => openEditDrawer(project)}>
                        <Pencil className="size-3.5" aria-hidden="true" />
                        <span>编辑</span>
                      </Button>

                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`删除 ${project.title}`}
                            disabled={isBusy}
                            className="text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
                            onClick={(event) => {
                              deleteTriggerRef.current = event.currentTarget
                              setDeleteTarget(project)
                            }}
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>删除项目</TooltipContent>
                      </Tooltip>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}

      <ProjectFormDrawer
        open={drawerOpen}
        mode={drawerMode}
        project={editingProject}
        onOpenChange={handleDrawerOpenChange}
        onSaved={handleSaved}
      />

      <AlertDialog
        triggerRef={deleteTriggerRef}
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next && !deleting) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除项目「{deleteTarget?.title ?? ''}」</AlertDialogTitle>
            <AlertDialogDescription className="break-words leading-relaxed">
              确认删除项目「{deleteTarget?.title ?? ''}」？此操作不可撤销，删除后公开项目页{' '}
              <span className="font-mono">/projects</span> 将不再展示该项目（若清空所有项目则回退默认示例）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <Button variant="destructive" pending={deleting} onClick={handleDeleteConfirm}>
              确认删除
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
