'use client'

import type { RefObject } from 'react'
import type { AdminFriendLinkDto, AdminReviewFriendLinkResult } from '@/server/modules/links/links.types'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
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
import { FormField } from '../ui/form-field'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import { linkAdminRequest } from './link-api'

interface LinkReviewDialogProps {
  open: boolean
  link: AdminFriendLinkDto | null
  action: 'approve' | 'reject'
  returnFocusRef?: RefObject<HTMLElement | null>
  originRectRef?: RefObject<DOMRect | null>
  onOpenChange: (open: boolean) => void
  onReviewed: (result: AdminReviewFriendLinkResult) => void
}

const EMAIL_HINT: Record<AdminReviewFriendLinkResult['emailStatus'], string> = {
  sent: '结果邮件已发送给申请者',
  mocked: '结果邮件已模拟发送（未配置邮件服务）',
  skipped: '未发送结果邮件',
  failed: '审核已完成，但结果邮件发送失败',
}

export function LinkReviewDialog({
  open,
  link,
  action,
  returnFocusRef,
  originRectRef,
  onOpenChange,
  onReviewed,
}: LinkReviewDialogProps) {
  const [notifyEmail, setNotifyEmail] = useState(true)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setNotifyEmail(Boolean(link?.email.trim()))
      setReason('')
      setError('')
    }
  }, [open, link, action])

  if (!link) return null

  const isApprove = action === 'approve'
  const hasEmail = Boolean(link.email.trim())

  async function handleConfirm() {
    if (!link || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await linkAdminRequest<AdminReviewFriendLinkResult>(`/${link.id}/review`, 'POST', {
        action,
        notifyEmail: hasEmail ? notifyEmail : false,
        reason: !isApprove && reason.trim() ? reason.trim() : undefined,
      })
      const note = EMAIL_HINT[result.emailStatus]
      if (result.emailStatus === 'failed') {
        toast.warning(`${result.message}（${note}）`)
      } else {
        toast.success(`${result.message}${hasEmail && notifyEmail ? `，${note}` : ''}`)
      }
      onOpenChange(false)
      onReviewed(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '审核操作失败，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog
      triggerRef={returnFocusRef}
      originRectRef={originRectRef}
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
    >
      <AlertDialogContent
        className="border-hair bg-card font-sans shadow-[var(--surface-shadow)]"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault()
        }}
        onCloseAutoFocus={(event) => {
          const target = returnFocusRef?.current
          if (target?.isConnected) {
            event.preventDefault()
            target.focus()
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{isApprove ? `通过「${link.name}」` : `婉拒「${link.name}」`}</AlertDialogTitle>
          <AlertDialogDescription className="break-words leading-relaxed">
            {isApprove
              ? `确认通过「${link.name}」（${link.url}）的友链申请？通过后将立即展示在公开友链页。`
              : `确认将「${link.name}」（${link.url}）标记为未通过？该站点不会在前台公开展示。`}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-3">
          {error && (
            <p
              role="alert"
              className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {error}
            </p>
          )}

          {!isApprove && (
            <FormField label="婉拒原因" htmlFor="link-reject-reason" hint="可选，勾选发送结果邮件时将一并展示给申请者">
              <Textarea
                id="link-reject-reason"
                value={reason}
                maxLength={500}
                rows={3}
                placeholder="例如：暂未找到本站友链入口，或站点当前无法访问"
                onChange={(e) => setReason(e.target.value)}
              />
            </FormField>
          )}

          <div className="flex items-center justify-between gap-3 rounded-lg border border-hair bg-muted/30 px-3 py-2.5">
            <div className="min-w-0">
              <label htmlFor="link-review-notify" className="text-xs font-medium text-foreground">
                发送审核结果邮件
              </label>
              <p className="truncate text-xs text-muted-foreground">
                {hasEmail ? `收件人：${link.email}` : '该记录未填写联系邮箱，无法发送'}
              </p>
            </div>
            <Switch
              id="link-review-notify"
              checked={hasEmail && notifyEmail}
              disabled={!hasEmail || busy}
              onCheckedChange={setNotifyEmail}
            />
          </div>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
          <Button variant={isApprove ? 'default' : 'destructive'} pending={busy} onClick={handleConfirm}>
            {isApprove ? '确认通过' : '确认婉拒'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
