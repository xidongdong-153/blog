'use client'

import type { AdminPendingFriendLink } from '@/server/modules/admin/admin.types'
import { Check, CheckCircle2, ExternalLink, Eye, Globe, Mail, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/app/(site)/_components/admin/ui/button'
import { AdminCallout } from '@/app/(site)/_components/admin/ui/callout'
import { SideDrawer } from '@/app/(site)/_components/admin/ui/side-drawer'
import { StatusPill } from '@/app/(site)/_components/admin/ui/status-pill'
import { formatDate, formatRelativeTime } from '@/lib/date'

interface TriageLinksPanelProps {
  links: AdminPendingFriendLink[]
  totalPendingCount: number
  onReviewed: (id: number) => void
}

/**
 * 友链分诊队列：支持行内就地审核、乐观移除与 SideDrawer 详情审查。
 */
export function TriageLinksPanel({ links, totalPendingCount, onReviewed }: TriageLinksPanelProps) {
  const router = useRouter()
  const [submitting, setSubmitting] = useState<{ id: number; action: 'approve' | 'reject' } | null>(null)
  const [detailItem, setDetailItem] = useState<AdminPendingFriendLink | null>(null)

  const handleReview = async (item: AdminPendingFriendLink, action: 'approve' | 'reject') => {
    if (!item.reviewToken || submitting?.id === item.id) return

    setSubmitting({ id: item.id, action })
    try {
      const response = await fetch('/api/links/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: item.reviewToken, action }),
      })

      const payload = (await response.json().catch(() => null)) as {
        success?: boolean
        message?: string
        error?: string
      } | null

      if (!response.ok || !payload?.success) {
        throw new Error(payload?.error || '审核操作失败，请稍后重试')
      }

      onReviewed(item.id)
      if (detailItem?.id === item.id) {
        setDetailItem(null)
      }
      toast.success(
        payload.message || (action === 'approve' ? `已通过「${item.name}」的友链申请` : `已拒绝「${item.name}」`),
      )
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '审核操作失败，请稍后重试')
    } finally {
      setSubmitting(null)
    }
  }

  if (links.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 py-10 text-center">
        <div className="flex size-10 items-center justify-center rounded-full border border-hair bg-muted/50 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="size-4.5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">暂无待审核友链</p>
          <p className="text-xs text-muted-foreground">新的互链申请会出现在这里等待确认。</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/links">查看全部友链</Link>
        </Button>
      </div>
    )
  }

  return (
    <>
      <div className="divide-y divide-hair">
        {links.map((item) => {
          const isBusy = submitting?.id === item.id
          const isApproving = isBusy && submitting?.action === 'approve'
          const isRejecting = isBusy && submitting?.action === 'reject'

          return (
            <article key={item.id} className="flex flex-col gap-2.5 py-3.5 first:pt-1 last:pb-1">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{item.name}</span>
                    <span className="text-xs text-muted-foreground">{item.ownerName}</span>
                    <StatusPill tone={item.hasAddedUs ? 'ok' : 'muted'}>
                      {item.hasAddedUs ? '已加互链' : '未加互链'}
                    </StatusPill>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-full items-center gap-1 font-mono text-xs text-primary underline-offset-4 hover:underline"
                  >
                    <Globe className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.url}</span>
                    <ExternalLink className="size-2.5 shrink-0 opacity-65" aria-hidden="true" />
                  </a>
                </div>

                <time
                  dateTime={item.createdAt}
                  title={formatDate(item.createdAt)}
                  className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
                >
                  {formatRelativeTime(item.createdAt)}
                </time>
              </div>

              {item.description && (
                <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                {item.reviewToken ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      disabled={isBusy}
                      pending={isApproving}
                      onClick={() => handleReview(item, 'approve')}
                      className="h-8 px-2.5"
                    >
                      <Check className="size-3.5" aria-hidden="true" />
                      通过
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isBusy}
                      pending={isRejecting}
                      onClick={() => handleReview(item, 'reject')}
                      className="h-8 px-2.5"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                      拒绝
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
                    <span>缺少审批凭证，无法就地审核</span>
                    <Link href="/links" className="font-medium underline underline-offset-4 hover:text-primary">
                      前往友链页
                    </Link>
                  </div>
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDetailItem(item)}
                  className="h-8 px-2.5 text-muted-foreground"
                >
                  <Eye className="size-3.5" aria-hidden="true" />
                  详情
                </Button>
              </div>
            </article>
          )
        })}
      </div>

      {totalPendingCount > links.length && (
        <div className="mt-3 flex items-center justify-between border-t border-hair pt-3 text-xs text-muted-foreground">
          <span>
            当前展示最新 {links.length} 条，共 {totalPendingCount} 条待审
          </span>
          <Link href="/links" className="font-medium text-primary underline-offset-4 hover:underline">
            前往友链页查看全部
          </Link>
        </div>
      )}

      <SideDrawer
        open={detailItem !== null}
        onOpenChange={(open) => {
          if (!open) setDetailItem(null)
        }}
        title={detailItem?.name ?? '友链申请详情'}
        description={
          detailItem ? `站长：${detailItem.ownerName} · 提交于 ${formatDate(detailItem.createdAt)}` : undefined
        }
        width="md"
        footer={
          detailItem ? (
            detailItem.reviewToken ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting?.id === detailItem.id}
                  pending={submitting?.id === detailItem.id && submitting.action === 'reject'}
                  onClick={() => handleReview(detailItem, 'reject')}
                >
                  拒绝申请
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={submitting?.id === detailItem.id}
                  pending={submitting?.id === detailItem.id && submitting.action === 'approve'}
                  onClick={() => handleReview(detailItem, 'approve')}
                >
                  通过申请
                </Button>
              </>
            ) : (
              <Button asChild variant="outline" size="sm">
                <Link href="/links">前往友链页处理</Link>
              </Button>
            )
          ) : undefined
        }
      >
        {detailItem && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone={detailItem.hasAddedUs ? 'ok' : 'muted'} dot>
                {detailItem.hasAddedUs ? '已确认添加本站友链' : '暂未确认添加本站'}
              </StatusPill>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {formatRelativeTime(detailItem.createdAt)}
              </span>
            </div>

            {!detailItem.reviewToken && (
              <AdminCallout tone="warn" title="缺少审批令牌">
                该记录未包含可用的 <code className="font-mono">reviewToken</code>，无法直接通过接口完成审核，请前往{' '}
                <Link href="/links" className="font-medium text-primary underline underline-offset-4">
                  友链页
                </Link>{' '}
                确认状态。
              </AdminCallout>
            )}

            <dl className="space-y-3 rounded-lg border border-hair bg-muted/25 p-3.5 text-xs">
              <div className="space-y-1">
                <dt className="text-muted-foreground">站点链接</dt>
                <dd>
                  <a
                    href={detailItem.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 break-all font-mono text-primary underline-offset-4 hover:underline"
                  >
                    <span>{detailItem.url}</span>
                    <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                  </a>
                </dd>
              </div>

              <div className="space-y-1">
                <dt className="text-muted-foreground">站长邮箱</dt>
                <dd className="flex items-center gap-1.5 font-mono text-foreground">
                  <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="break-all">{detailItem.email || '未填写'}</span>
                </dd>
              </div>

              <div className="space-y-1">
                <dt className="text-muted-foreground">站点简介</dt>
                <dd className="leading-relaxed whitespace-pre-wrap text-foreground">
                  {detailItem.description?.trim() || '申请者未填写简介。'}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </SideDrawer>
    </>
  )
}
