'use client'

import type { ManagedProject, ProjectInput, ProjectStatus } from '@/lib/projects'
import { Plus, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { PROJECT_STATUS_LABELS, PROJECT_STATUSES, projectInputSchema } from '@/lib/projects'
import { Button } from '../ui/button'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { SideDrawer } from '../ui/side-drawer'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import { projectAdminRequest } from './project-api'

interface ProjectFormDrawerProps {
  open: boolean
  mode: 'create' | 'edit'
  project: ManagedProject | null
  onOpenChange: (open: boolean) => void
  onSaved: (saved: ManagedProject, mode: 'create' | 'edit') => void
}

interface FormState {
  title: string
  description: string
  tags: string[]
  href: string
  github: string
  period: string
  status: ProjectStatus
  sortOrder: string
  visible: boolean
}

function createInitialState(project: ManagedProject | null, mode: 'create' | 'edit'): FormState {
  if (mode === 'edit' && project) {
    return {
      title: project.title,
      description: project.description,
      tags: [...project.tags],
      href: project.href ?? '',
      github: project.github ?? '',
      period: project.period,
      status: project.status,
      sortOrder: String(project.sortOrder),
      visible: project.visible,
    }
  }
  return {
    title: '',
    description: '',
    tags: [],
    href: '',
    github: '',
    period: String(new Date().getFullYear()),
    status: 'active',
    sortOrder: '0',
    visible: true,
  }
}

export function ProjectFormDrawer({ open, mode, project, onOpenChange, onSaved }: ProjectFormDrawerProps) {
  const formId = useId()
  const [form, setForm] = useState<FormState>(() => createInitialState(project, mode))
  const [tagDraft, setTagDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const isComposingRef = useRef(false)

  useEffect(() => {
    if (open) {
      setForm(createInitialState(project, mode))
      setTagDraft('')
      setError('')
    }
  }, [open, mode, project])

  function commitTags(raw = tagDraft) {
    const parsed = raw
      .split(/[,，]/)
      .map((item) => item.trim().slice(0, 40))
      .filter(Boolean)
    if (parsed.length > 0) {
      setForm((prev) => ({
        ...prev,
        tags: [...new Set([...prev.tags, ...parsed])].slice(0, 20),
      }))
    }
    setTagDraft('')
  }

  function removeTag(target: string) {
    setForm((prev) => ({
      ...prev,
      tags: prev.tags.filter((tag) => tag !== target),
    }))
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return

    const pendingTags = tagDraft.trim()
      ? [
          ...form.tags,
          ...tagDraft
            .split(/[,，]/)
            .map((item) => item.trim().slice(0, 40))
            .filter(Boolean),
        ]
      : form.tags

    const sortOrder = Number.parseInt(form.sortOrder.trim() || '0', 10)
    if (!Number.isInteger(sortOrder) || Math.abs(sortOrder) > 9999) {
      setError('排序权重需为 -9999 到 9999 的整数')
      return
    }

    const parsed = projectInputSchema.safeParse({
      title: form.title,
      description: form.description,
      tags: [...new Set(pendingTags)].slice(0, 20),
      href: form.href.trim() || null,
      github: form.github.trim() || null,
      period: form.period,
      status: form.status,
      sortOrder,
      visible: form.visible,
    })

    if (!parsed.success) {
      setError(parsed.error.issues.map((issue) => issue.message).join('；'))
      return
    }

    const payload: ProjectInput = parsed.data
    setSaving(true)
    setError('')
    try {
      const saved =
        mode === 'create'
          ? await projectAdminRequest<ManagedProject>('', 'POST', payload)
          : await projectAdminRequest<ManagedProject>(`/${encodeURIComponent(project!.id)}`, 'PATCH', payload)
      toast.success(mode === 'create' ? `已新建项目「${saved.title}」` : `已更新项目「${saved.title}」`)
      onOpenChange(false)
      onSaved(saved, mode)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存项目失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next)
      }}
      width="md"
      title={mode === 'create' ? '新建项目' : `编辑「${project?.title ?? ''}」`}
      description={
        mode === 'create'
          ? '填写项目信息与状态，保存后将按排序权重展示在公开项目页。'
          : '修改项目信息、排序或显隐状态。'
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>
            取消
          </Button>
          <Button type="submit" form={formId} size="sm" pending={saving}>
            {mode === 'create' ? '确认新建' : '保存更改'}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {error}
          </p>
        )}

        <FormField label="项目名称" htmlFor="project-title" required>
          <Input
            id="project-title"
            value={form.title}
            maxLength={120}
            required
            placeholder="例如：Pi meme"
            onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="项目状态" htmlFor="project-status">
            <Select
              value={form.status}
              onValueChange={(value) => setForm((prev) => ({ ...prev, status: value as ProjectStatus }))}
            >
              <SelectTrigger id="project-status" className="w-full bg-card">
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
          </FormField>

          <FormField label="时间周期" htmlFor="project-period" hint="例如 2026 或 2024 - 2026">
            <Input
              id="project-period"
              value={form.period}
              maxLength={40}
              placeholder="2026"
              onChange={(e) => setForm((prev) => ({ ...prev, period: e.target.value }))}
            />
          </FormField>
        </div>

        <FormField label="项目简介" htmlFor="project-description" hint={`${form.description.trim().length} / 1000`}>
          <Textarea
            id="project-description"
            value={form.description}
            maxLength={1000}
            rows={4}
            placeholder="简明说明项目定位、核心能力与技术栈"
            onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
          />
        </FormField>

        <FormField label="技术标签" htmlFor="project-tag-input" hint="按回车或逗号添加，最多 20 个标签">
          <div className="space-y-2">
            {form.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {form.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-md border border-hair bg-muted/50 px-2 py-0.5 font-mono text-xs text-foreground"
                  >
                    <span>#{tag}</span>
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      aria-label={`移除标签 ${tag}`}
                      className="cursor-pointer rounded text-muted-foreground transition-colors hover:text-destructive focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2">
              <Input
                id="project-tag-input"
                value={tagDraft}
                maxLength={40}
                placeholder="输入标签后回车，如 TypeScript"
                onCompositionStart={() => {
                  isComposingRef.current = true
                }}
                onCompositionEnd={() => {
                  isComposingRef.current = false
                }}
                onChange={(e) => {
                  const val = e.target.value
                  if (!isComposingRef.current && /[,，]/.test(val)) {
                    commitTags(val)
                  } else {
                    setTagDraft(val)
                  }
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || isComposingRef.current) return
                  if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
                    e.preventDefault()
                    commitTags()
                  }
                }}
                onBlur={() => {
                  if (tagDraft.trim()) commitTags()
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => commitTags()}
                disabled={!tagDraft.trim() || form.tags.length >= 20}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>添加</span>
              </Button>
            </div>
          </div>
        </FormField>

        <FormField label="项目链接" htmlFor="project-href" hint="可选，点击项目标题跳转（支持 https:// 或站内 / 路径）">
          <Input
            id="project-href"
            value={form.href}
            maxLength={500}
            placeholder="https://example.com 或 /blog/intro"
            onChange={(e) => setForm((prev) => ({ ...prev, href: e.target.value }))}
          />
        </FormField>

        <FormField label="源码仓库" htmlFor="project-github" hint="可选，以 http:// 或 https:// 开头">
          <Input
            id="project-github"
            type="url"
            value={form.github}
            maxLength={500}
            placeholder="https://github.com/..."
            onChange={(e) => setForm((prev) => ({ ...prev, github: e.target.value }))}
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="排序权重" htmlFor="project-sort" hint="数字越大越靠前，默认 0">
            <Input
              id="project-sort"
              type="number"
              min={-9999}
              max={9999}
              value={form.sortOrder}
              onChange={(e) => setForm((prev) => ({ ...prev, sortOrder: e.target.value }))}
            />
          </FormField>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-hair bg-muted/25 px-3 py-2.5">
            <div>
              <label htmlFor="project-visible" className="text-xs font-medium text-foreground">
                公开展示
              </label>
              <p className="text-xs text-muted-foreground">关闭后不在 /projects 显示</p>
            </div>
            <Switch
              id="project-visible"
              checked={form.visible}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, visible: checked }))}
            />
          </div>
        </div>
      </form>
    </SideDrawer>
  )
}
