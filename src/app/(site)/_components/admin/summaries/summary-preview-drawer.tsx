'use client'

import type { StatusPillTone } from '../ui/status-pill'
import type {
  AdminOrphanedSummaryItem,
  AdminSummaryPostItem,
  AdminSummaryStatus,
} from '@/server/modules/posts/posts-summaries-admin.service'
import { ArrowUpRight, RefreshCw, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { Button } from '../ui/button'
import { SideDrawer } from '../ui/side-drawer'
import { StatusPill } from '../ui/status-pill'

export type SummaryPreviewTarget =
  { kind: 'post'; item: AdminSummaryPostItem } | { kind: 'orphaned'; item: AdminOrphanedSummaryItem }

const STATUS_META: Record<AdminSummaryStatus, { label: string; tone: StatusPillTone }> = {
  fresh: { label: '最新', tone: 'ok' },
  stale: { label: '正文已变更', tone: 'warn' },
  missing: { label: '缺失', tone: 'error' },
  disabled: { label: '已禁用', tone: 'muted' },
}

interface SummaryPreviewDrawerProps {
  target: SummaryPreviewTarget | null
  modelReady: boolean
  busyKey: string | null
  onClose: () => void
  onGenerate: (item: AdminSummaryPostItem) => void
  onRequestDelete: (slug: string, title: string, isOrphaned: boolean) => void
}

export function SummaryPreviewDrawer({
  target,
  modelReady,
  busyKey,
  onClose,
  onGenerate,
  onRequestDelete,
}: SummaryPreviewDrawerProps) {
  const isPost = target?.kind === 'post'
  const postItem = isPost ? target.item : null
  const orphanedItem = target?.kind === 'orphaned' ? target.item : null

  const title = postItem ? postItem.title : orphanedItem ? `孤立缓存：${orphanedItem.slug}` : '摘要详情'
  const description = postItem
    ? `/${postItem.slug}`
    : orphanedItem
      ? '该缓存对应的已发布文章已不存在或已撤回'
      : undefined

  const summaryText = postItem ? postItem.cachedSummary : orphanedItem ? orphanedItem.summary : null
  const model = postItem ? postItem.cachedModel : orphanedItem ? orphanedItem.model : null
  const protocol = postItem ? postItem.cachedProtocol : orphanedItem ? orphanedItem.protocol : null
  const updatedAt = postItem ? postItem.cachedUpdatedAt : orphanedItem ? orphanedItem.updatedAt : null
  const cachedHash = postItem ? postItem.cachedHash : orphanedItem ? orphanedItem.contentHash : null

  const canGenerate = Boolean(postItem && !postItem.disableAiSummary && modelReady)
  const isGenerating = Boolean(postItem && busyKey === `gen:${postItem.postId}`)
  const hasCache = Boolean(postItem ? postItem.cachedSummary !== null || postItem.cachedHash !== null : orphanedItem)

  return (
    <SideDrawer
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={title}
      description={description}
      width="lg"
      footer={
        target ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {postItem && (
                <Button
                  size="sm"
                  disabled={!canGenerate || busyKey !== null}
                  pending={isGenerating}
                  onClick={() => onGenerate(postItem)}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {postItem.cachedSummary ? '重新生成' : '立即生成'}
                </Button>
              )}
              {hasCache && (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busyKey !== null}
                  onClick={() =>
                    onRequestDelete(
                      postItem ? postItem.slug : orphanedItem!.slug,
                      postItem ? postItem.title : orphanedItem!.slug,
                      !postItem,
                    )
                  }
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  {postItem ? '清除缓存' : '清理孤立缓存'}
                </Button>
              )}
            </div>
            <Button variant="outline" size="sm" onClick={onClose}>
              关闭
            </Button>
          </div>
        ) : undefined
      }
    >
      {target && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            {postItem ? (
              <StatusPill tone={STATUS_META[postItem.status].tone} dot>
                {STATUS_META[postItem.status].label}
              </StatusPill>
            ) : (
              <StatusPill tone="warn" dot>
                孤立缓存
              </StatusPill>
            )}
            {postItem && (
              <Button variant="ghost" size="sm" asChild className="h-7 px-2 text-xs">
                <Link href={`/admin/posts/${postItem.postId}/edit`}>
                  编辑文章
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            )}
          </div>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground">已缓存摘要全文</h3>
            {summaryText ? (
              <div className="rounded-lg border border-hair bg-muted/25 p-4 text-sm leading-relaxed text-foreground">
                {summaryText}
                <p className="mt-2.5 text-right text-xs text-muted-foreground tabular-nums">
                  共 {summaryText.length} 字
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-hair px-4 py-8 text-center text-xs text-muted-foreground">
                当前没有缓存的摘要内容
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-foreground">缓存元信息</h3>
            <dl className="grid grid-cols-1 gap-2 rounded-lg border border-hair bg-background/60 p-3.5 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">文章地址 (slug)</dt>
                <dd className="mt-0.5 break-all font-mono text-foreground">
                  {postItem ? postItem.slug : orphanedItem?.slug}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">生成模型</dt>
                <dd className="mt-0.5 font-mono text-foreground">
                  {model ? `${model}${protocol ? ` (${protocol})` : ''}` : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">缓存更新时间</dt>
                <dd className="mt-0.5 tabular-nums text-foreground">
                  {updatedAt ? `${formatRelativeTime(updatedAt)}（${formatDate(updatedAt)}）` : '—'}
                </dd>
              </div>
              {postItem && (
                <div>
                  <dt className="text-muted-foreground">文章发布日期</dt>
                  <dd className="mt-0.5 tabular-nums text-foreground">{formatDate(postItem.date)}</dd>
                </div>
              )}
              {postItem && (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">当前正文哈希</dt>
                  <dd className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">
                    {postItem.contentHash}
                  </dd>
                </div>
              )}
              {cachedHash && (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">缓存正文哈希</dt>
                  <dd className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">{cachedHash}</dd>
                </div>
              )}
            </dl>
          </section>
        </div>
      )}
    </SideDrawer>
  )
}
