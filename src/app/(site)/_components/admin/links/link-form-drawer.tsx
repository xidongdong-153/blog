'use client'

import type {
  AdminFriendLinkDto,
  AdminFriendLinkFields,
  AdminFriendLinkStatus,
} from '@/server/modules/links/links.types'
import { useEffect, useId, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '../ui/button'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { SideDrawer } from '../ui/side-drawer'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import { linkAdminRequest } from './link-api'

interface LinkFormDrawerProps {
  open: boolean
  mode: 'create' | 'edit'
  link: AdminFriendLinkDto | null
  onOpenChange: (open: boolean) => void
  onSaved: (saved: AdminFriendLinkDto, mode: 'create' | 'edit') => void
}

interface FormState {
  name: string
  url: string
  description: string
  avatarUrl: string
  ownerName: string
  email: string
  status: AdminFriendLinkStatus
  sortOrder: string
  hasAddedUs: boolean
  isBroken: boolean
}

function initialState(link: AdminFriendLinkDto | null, mode: 'create' | 'edit'): FormState {
  if (mode === 'edit' && link) {
    return {
      name: link.name,
      url: link.url,
      description: link.description,
      avatarUrl: link.avatarUrl ?? '',
      ownerName: link.ownerName,
      email: link.email,
      status: link.status,
      sortOrder: String(link.sortOrder),
      hasAddedUs: link.hasAddedUs,
      isBroken: link.isBroken,
    }
  }
  return {
    name: '',
    url: '',
    description: '',
    avatarUrl: '',
    ownerName: '',
    email: '',
    status: 'approved',
    sortOrder: '0',
    hasAddedUs: true,
    isBroken: false,
  }
}

export function LinkFormDrawer({ open, mode, link, onOpenChange, onSaved }: LinkFormDrawerProps) {
  const formId = useId()
  const [form, setForm] = useState<FormState>(() => initialState(link, mode))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setForm(initialState(link, mode))
      setError('')
    }
  }, [open, mode, link])

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (saving) return

    const sortOrder = Number.parseInt(form.sortOrder.trim() || '0', 10)
    if (!Number.isInteger(sortOrder) || Math.abs(sortOrder) > 9999) {
      setError('排序权重需为 -9999 到 9999 的整数')
      return
    }

    const payload: AdminFriendLinkFields = {
      name: form.name.trim(),
      url: form.url.trim(),
      description: form.description.trim(),
      avatarUrl: form.avatarUrl.trim() || null,
      ownerName: form.ownerName.trim(),
      email: form.email.trim(),
      status: mode === 'edit' && link?.status === form.status ? undefined : form.status,
      sortOrder,
      hasAddedUs: form.hasAddedUs,
      isBroken: form.isBroken,
    }

    setSaving(true)
    setError('')
    try {
      const saved =
        mode === 'create'
          ? await linkAdminRequest<AdminFriendLinkDto>('', 'POST', payload)
          : await linkAdminRequest<AdminFriendLinkDto>(`/${link!.id}`, 'PATCH', payload)
      toast.success(mode === 'create' ? `已新增友链「${saved.name}」` : `已保存「${saved.name}」`)
      onOpenChange(false)
      onSaved(saved, mode)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，请稍后重试')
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
      title={mode === 'create' ? '新增友链' : `编辑「${link?.name ?? ''}」`}
      description={
        mode === 'create' ? '手动添加的友链默认直接通过并展示在前台，不发送邮件。' : '修改站点信息、权重与展示状态。'
      }
      footer={
        <>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>
            取消
          </Button>
          <Button type="submit" form={formId} size="sm" pending={saving}>
            {mode === 'create' ? '确认新增' : '保存更改'}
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

        <FormField label="站点名称" htmlFor="link-name" required>
          <Input
            id="link-name"
            value={form.name}
            maxLength={50}
            required
            placeholder="例如：喜东东的小站"
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
          />
        </FormField>

        <FormField label="站点网址" htmlFor="link-url" required>
          <Input
            id="link-url"
            type="url"
            value={form.url}
            maxLength={200}
            required
            placeholder="https://example.com"
            onChange={(e) => setForm((prev) => ({ ...prev, url: e.target.value }))}
          />
        </FormField>

        <FormField
          label="站点简介"
          htmlFor="link-description"
          required
          hint={`${form.description.trim().length} / 150`}
        >
          <Textarea
            id="link-description"
            value={form.description}
            maxLength={150}
            required
            rows={3}
            placeholder="一句话介绍站点内容或风格"
            onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
          />
        </FormField>

        <FormField label="头像链接" htmlFor="link-avatar" hint="可选，需以 http:// 或 https:// 开头">
          <Input
            id="link-avatar"
            type="url"
            value={form.avatarUrl}
            maxLength={300}
            placeholder="https://example.com/avatar.png"
            onChange={(e) => setForm((prev) => ({ ...prev, avatarUrl: e.target.value }))}
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="站长称呼" htmlFor="link-owner">
            <Input
              id="link-owner"
              value={form.ownerName}
              maxLength={32}
              placeholder="可选"
              onChange={(e) => setForm((prev) => ({ ...prev, ownerName: e.target.value }))}
            />
          </FormField>

          <FormField label="联系邮箱" htmlFor="link-email">
            <Input
              id="link-email"
              type="email"
              value={form.email}
              maxLength={100}
              placeholder="可选"
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
            />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="审核状态" htmlFor="link-status">
            <Select
              value={form.status}
              onValueChange={(value) => setForm((prev) => ({ ...prev, status: value as AdminFriendLinkStatus }))}
            >
              <SelectTrigger id="link-status" className="w-full bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="approved">已通过</SelectItem>
                <SelectItem value="pending">待审核</SelectItem>
                <SelectItem value="rejected">已婉拒</SelectItem>
              </SelectContent>
            </Select>
          </FormField>

          <FormField label="排序权重" htmlFor="link-sort" hint="数字越大越靠前，默认 0">
            <Input
              id="link-sort"
              type="number"
              min={-9999}
              max={9999}
              value={form.sortOrder}
              onChange={(e) => setForm((prev) => ({ ...prev, sortOrder: e.target.value }))}
            />
          </FormField>
        </div>

        <div className="space-y-3 rounded-lg border border-hair bg-muted/25 p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <label htmlFor="link-added-us" className="text-xs font-medium text-foreground">
                对方已添加本站
              </label>
              <p className="text-xs text-muted-foreground">用于记录互链确认状态</p>
            </div>
            <Switch
              id="link-added-us"
              checked={form.hasAddedUs}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, hasAddedUs: checked }))}
            />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-hair pt-3">
            <div>
              <label htmlFor="link-broken" className="text-xs font-medium text-foreground">
                标记为掉链
              </label>
              <p className="text-xs text-muted-foreground">掉链站点不会在前台公开展示</p>
            </div>
            <Switch
              id="link-broken"
              checked={form.isBroken}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, isBroken: checked }))}
            />
          </div>
        </div>
      </form>
    </SideDrawer>
  )
}
