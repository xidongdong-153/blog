/* eslint-disable next/no-img-element */
'use client'

import type { AdminRecentComment } from '@/server/modules/admin/admin.types'
import type { ApiResponse } from '@/server/shared/response'
import { ArrowUpRight, MessageSquare, Pin, PinOff, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/app/(site)/_components/admin/ui/alert-dialog'
import { Button } from '@/app/(site)/_components/admin/ui/button'
import { StatusPill } from '@/app/(site)/_components/admin/ui/status-pill'
import { formatDate, formatRelativeTime } from '@/lib/date'

interface TriageCommentsPanelProps {
  comments: AdminRecentComment[]
  onTogglePinned: (id: number, isPinned: boolean) => void
  onDeleted: (id: number) => void
}

/**
 * 最新评论分诊队列：支持顶级评论置顶/取消置顶、AlertDialog 确认软删除与锚点直达。
 */
export function TriageCommentsPanel({ comments, onTogglePinned, onDeleted }: TriageCommentsPanelProps) {
  const router = useRouter()
  const [pinningId, setPinningId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AdminRecentComment | null>(null)
  const [deleting, setDeleting] = useState(false)
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null)

  const handleTogglePin = async (comment: AdminRecentComment) => {
    if (!comment.isTopLevel || pinningId === comment.id || deleting) return

    setPinningId(comment.id)
    try {
      const response = await fetch(`/api/comments/${comment.id}/pin`, {
        method: 'PATCH',
      })
      const payload = (await response.json().catch(() => null)) as ApiResponse<{
        id: number
        isPinned: boolean
      }> | null

      if (!response.ok || !payload?.success || !payload.data) {
        throw new Error(payload?.error || '更新置顶状态失败')
      }

      onTogglePinned(comment.id, payload.data.isPinned)
      toast.success(payload.data.isPinned ? '已置顶该评论' : '已取消置顶')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新置顶状态失败')
    } finally {
      setPinningId(null)
    }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return

    const target = deleteTarget
    setDeleting(true)
    try {
      const response = await fetch(`/api/comments/${target.id}`, {
        method: 'DELETE',
      })
      const payload = (await response.json().catch(() => null)) as ApiResponse<{ success: boolean }> | null

      if (!response.ok || !payload?.success) {
        throw new Error(payload?.error || '删除评论失败')
      }

      onDeleted(target.id)
      setDeleteTarget(null)
      toast.success('评论已软删除')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除评论失败')
    } finally {
      setDeleting(false)
    }
  }

  if (comments.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 py-10 text-center">
        <div className="flex size-10 items-center justify-center rounded-full border border-hair bg-muted/50 text-muted-foreground">
          <MessageSquare className="size-4.5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">暂无最新评论</p>
          <p className="text-xs text-muted-foreground">读者发表的评论与回复会显示在这里。</p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href="/admin/comments">前往评论管理</Link>
        </Button>
      </div>
    )
  }

  return (
    <>
      <div className="divide-y divide-hair">
        {comments.map((comment) => {
          const fallbackInitial = (comment.authorName || '访客').charAt(0).toUpperCase()
          const anchorHref = comment.postSlug ? `/blog/${comment.postSlug}#comment-${comment.id}` : null
          const isPinning = pinningId === comment.id

          return (
            <article key={comment.id} className="flex flex-col gap-2 py-3.5 first:pt-1 last:pb-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hair bg-muted text-xs font-medium text-foreground">
                    {comment.authorImage ? (
                      <img src={comment.authorImage} alt={comment.authorName} className="size-full object-cover" />
                    ) : (
                      <span>{fallbackInitial}</span>
                    )}
                  </div>
                  <span className="truncate text-xs font-semibold text-foreground">{comment.authorName}</span>
                  {comment.isPinned && (
                    <StatusPill tone="primary">
                      <Pin className="size-2.5" aria-hidden="true" />
                      置顶
                    </StatusPill>
                  )}
                  {!comment.isTopLevel && <StatusPill tone="muted">回复</StatusPill>}
                </div>

                <time
                  dateTime={comment.createdAt}
                  title={formatDate(comment.createdAt)}
                  className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
                >
                  {formatRelativeTime(comment.createdAt)}
                </time>
              </div>

              <p className="line-clamp-2 pl-8 text-xs leading-relaxed text-foreground/85">{comment.contentSnippet}</p>

              <div className="flex flex-wrap items-center justify-between gap-2 pl-8">
                {anchorHref ? (
                  <Link
                    href={anchorHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
                  >
                    <span className="max-w-[14rem] truncate sm:max-w-xs">{comment.postTitle}</span>
                    <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
                  </Link>
                ) : (
                  <span className="truncate text-xs text-muted-foreground">{comment.postTitle}</span>
                )}

                <div className="flex items-center gap-1">
                  {comment.isTopLevel && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isPinning || deleting}
                      pending={isPinning}
                      onClick={() => handleTogglePin(comment)}
                      className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                    >
                      {comment.isPinned ? (
                        <>
                          <PinOff className="size-3.5" aria-hidden="true" />
                          取消置顶
                        </>
                      ) : (
                        <>
                          <Pin className="size-3.5" aria-hidden="true" />
                          置顶
                        </>
                      )}
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isPinning || deleting}
                    onClick={(event) => {
                      deleteTriggerRef.current = event.currentTarget
                      setDeleteTarget(comment)
                    }}
                    className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-600/10 hover:text-rose-600 dark:text-rose-400 dark:hover:bg-rose-400/10 dark:hover:text-rose-400"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    删除
                  </Button>
                </div>
              </div>
            </article>
          )
        })}
      </div>

      <AlertDialog
        triggerRef={deleteTriggerRef}
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认软删除这条评论？</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
                <p>
                  确认后将对{' '}
                  <strong className="font-medium text-foreground">{deleteTarget?.authorName || '访客'}</strong>{' '}
                  的评论执行软删除并从公开文章评论区隐藏，同时取消置顶状态。如需恢复或彻底删除，可前往评论管理页处理。
                </p>
                {deleteTarget && (
                  <div className="rounded-lg border border-hair bg-muted/35 p-3 text-foreground">
                    <div className="mb-1 font-medium text-muted-foreground">所属文章：{deleteTarget.postTitle}</div>
                    <p className="line-clamp-3 text-xs text-foreground">“{deleteTarget.contentSnippet}”</p>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault()
                void handleConfirmDelete()
              }}
            >
              {deleting ? '正在删除…' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
