/* eslint-disable next/no-img-element */
'use client'

import type {
  AdminCommentDeleteMode,
  AdminCommentItem,
  AdminCommentThread,
  AdminReplyResult,
} from '@/server/modules/comments/comments.types'
import {
  ArrowUpRight,
  CornerDownRight,
  LoaderCircle,
  MessageSquareReply,
  Pin,
  PinOff,
  RotateCcw,
  Send,
  Trash2,
} from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { SideDrawer } from '../ui/side-drawer'
import { StatusPill } from '../ui/status-pill'
import { Textarea } from '../ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { commentAdminRequest } from './comment-api'

interface CommentThreadDrawerProps {
  open: boolean
  focusCommentId: number | null
  initialReplyMode?: boolean
  refreshKey: number
  busyId: number | null
  onOpenChange: (open: boolean) => void
  onTogglePin: (comment: AdminCommentItem) => Promise<void>
  onRestore: (comment: AdminCommentItem) => Promise<void>
  onRequestDelete: (comment: AdminCommentItem, mode: AdminCommentDeleteMode, trigger?: HTMLElement | null) => void
  onReplied: () => void
}

function pickReplyTarget(thread: AdminCommentThread, preferredId: number | null): AdminCommentItem | null {
  const all = [thread.root, ...thread.replies]
  if (preferredId !== null) {
    const preferred = all.find((item) => item.id === preferredId && !item.deleted)
    if (preferred) return preferred
  }
  const focused = all.find((item) => item.id === thread.focusId && !item.deleted)
  if (focused) return focused
  return all.find((item) => !item.deleted) ?? null
}

function ThreadCommentCard({
  item,
  isRoot,
  isFocused,
  isReplyTarget,
  busy,
  onSelectReply,
  onTogglePin,
  onRestore,
  onRequestDelete,
}: {
  item: AdminCommentItem
  isRoot: boolean
  isFocused: boolean
  isReplyTarget: boolean
  busy: boolean
  onSelectReply: (comment: AdminCommentItem) => void
  onTogglePin: (comment: AdminCommentItem) => void
  onRestore: (comment: AdminCommentItem) => void
  onRequestDelete: (comment: AdminCommentItem, mode: AdminCommentDeleteMode, trigger?: HTMLElement | null) => void
}) {
  const fallbackInitial = (item.author.name || '访客').charAt(0).toUpperCase()
  const hasContent = item.content.trim().length > 0

  return (
    <article
      className={cn(
        'rounded-lg border p-3.5 transition-colors',
        isFocused ? 'border-primary/50 bg-primary/[0.04]' : 'border-hair bg-background/60',
        item.deleted && 'border-dashed',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <div className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hair bg-muted text-xs font-medium text-foreground">
            {item.author.image ? (
              <img src={item.author.image} alt={item.author.name} className="size-full object-cover" />
            ) : (
              <span>{fallbackInitial}</span>
            )}
          </div>
          <span className="truncate text-xs font-semibold text-foreground">{item.author.name}</span>
          {item.author.isOwner && <StatusPill tone="primary">站长</StatusPill>}
          <StatusPill tone="muted">{isRoot ? '主楼' : '回复'}</StatusPill>
          {item.isPinned && (
            <StatusPill tone="primary">
              <Pin className="size-2.5" aria-hidden="true" />
              置顶
            </StatusPill>
          )}
          {item.deleted && (
            <StatusPill tone="error" dot>
              已软删
            </StatusPill>
          )}
          {isFocused && <StatusPill tone="primary">当前定位</StatusPill>}
          {isReplyTarget && !item.deleted && <StatusPill tone="ok">回复对象</StatusPill>}
        </div>

        <time
          dateTime={item.createdAt}
          title={formatDate(item.createdAt)}
          className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground"
        >
          {formatRelativeTime(item.createdAt)}
        </time>
      </div>

      {!isRoot && item.replyToUser && (
        <div className="mt-1.5 flex items-center gap-1 text-[11px] text-muted-foreground">
          <CornerDownRight className="size-3 shrink-0" aria-hidden="true" />
          <span>回复 @{item.replyToUser.name}</span>
        </div>
      )}

      <div className="mt-2 space-y-1.5">
        {hasContent ? (
          <p
            className={cn(
              'whitespace-pre-wrap break-words text-xs leading-relaxed',
              item.deleted ? 'text-muted-foreground' : 'text-foreground',
            )}
          >
            {item.content}
          </p>
        ) : (
          <p className="text-xs italic text-muted-foreground">（历史删除已清空正文，无法恢复）</p>
        )}

        {item.deleted && item.deletedAt && (
          <p className="text-[11px] text-muted-foreground">
            软删除时间：{formatDate(item.deletedAt)}（{formatRelativeTime(item.deletedAt)}）
            {!item.canRestore && ' · 历史空正文不可恢复'}
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hair/60 pt-2">
        <span className="truncate font-mono text-[11px] text-muted-foreground">
          #{item.id} · {item.author.email}
        </span>

        <div className="flex flex-wrap items-center gap-1">
          {!item.deleted && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onSelectReply(item)}
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <MessageSquareReply className="size-3.5" aria-hidden="true" />
              回复
            </Button>
          )}

          {!item.deleted && isRoot && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => onTogglePin(item)}
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              {item.isPinned ? (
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

          {item.deleted ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  tabIndex={busy || !item.canRestore ? 0 : undefined}
                  className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy || !item.canRestore}
                    onClick={() => onRestore(item)}
                    className="h-7 px-2 text-xs text-emerald-700 hover:bg-emerald-700/10 hover:text-emerald-700 dark:text-emerald-400 dark:hover:bg-emerald-400/10 dark:hover:text-emerald-400"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    恢复
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {item.canRestore ? '恢复这条评论到公开评论区' : '历史删除已清空正文，无法恢复'}
              </TooltipContent>
            </Tooltip>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={(event) => onRequestDelete(item, 'soft', event.currentTarget)}
              className="h-7 px-2 text-xs text-amber-700 hover:bg-amber-700/10 hover:text-amber-700 dark:text-amber-400 dark:hover:bg-amber-400/10 dark:hover:text-amber-400"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              软删除
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={(event) => onRequestDelete(item, 'hard', event.currentTarget)}
            className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-600/10 hover:text-rose-600 dark:text-rose-400 dark:hover:bg-rose-400/10 dark:hover:text-rose-400"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            彻底删除
          </Button>
        </div>
      </div>
    </article>
  )
}

/**
 * 楼层上下文与站长直接回复抽屉。
 */
export function CommentThreadDrawer({
  open,
  focusCommentId,
  initialReplyMode = false,
  refreshKey,
  busyId,
  onOpenChange,
  onTogglePin,
  onRestore,
  onRequestDelete,
  onReplied,
}: CommentThreadDrawerProps) {
  const [thread, setThread] = useState<AdminCommentThread | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [replyTargetId, setReplyTargetId] = useState<number | null>(null)
  const [replyContent, setReplyContent] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [localReloadKey, setLocalReloadKey] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!open || !focusCommentId) {
      return
    }

    const controller = new AbortController()
    setLoading(true)
    setError('')

    commentAdminRequest<AdminCommentThread>(`/${focusCommentId}/thread`, 'GET', undefined, controller.signal)
      .then((data) => {
        setThread(data)
        setReplyTargetId((prev) => {
          const picked = pickReplyTarget(data, prev ?? focusCommentId)
          return picked?.id ?? null
        })
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setError(err instanceof Error ? err.message : '加载楼层上下文失败')
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })

    return () => controller.abort()
  }, [open, focusCommentId, refreshKey, localReloadKey])

  useEffect(() => {
    if (!open) {
      setReplyContent('')
      setReplyTargetId(null)
      setError('')
    }
  }, [open])

  useEffect(() => {
    if (open && initialReplyMode && thread && replyTargetId !== null) {
      const frame = requestAnimationFrame(() => {
        textareaRef.current?.focus()
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [open, initialReplyMode, thread, replyTargetId])

  const allComments = thread ? [thread.root, ...thread.replies] : []
  const replyTarget = allComments.find((item) => item.id === replyTargetId && !item.deleted) ?? null
  const trimmedLength = replyContent.trim().length

  async function submitReply() {
    if (!replyTarget || submitting) return
    if (trimmedLength < 1 || trimmedLength > 1000) {
      toast.error('回复内容去除首尾空白后需在 1 到 1000 字之间')
      return
    }

    setSubmitting(true)
    try {
      await commentAdminRequest<AdminReplyResult>(`/${replyTarget.id}/reply`, 'POST', {
        content: replyContent,
      })
      setReplyContent('')
      toast.success('回复已发布')
      setLocalReloadKey((value) => value + 1)
      onReplied()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '发送回复失败')
    } finally {
      setSubmitting(false)
    }
  }

  const description = thread
    ? `${thread.postTitle} · 主楼 1 条，共 ${thread.replies.length} 条回复`
    : '查看完整楼层脉络并直接以站长身份回复'

  const footer = thread ? (
    <form
      className="w-full space-y-2.5"
      onSubmit={(event) => {
        event.preventDefault()
        void submitReply()
      }}
    >
      {replyTarget ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">
              正在以站长身份回复 <strong className="font-medium text-foreground">@{replyTarget.author.name}</strong>
              <span className="ml-1 font-mono text-[11px]">(#{replyTarget.id})</span>
            </span>
            <span
              className={cn(
                'font-mono text-[11px] tabular-nums',
                trimmedLength > 1000 ? 'text-rose-600 dark:text-rose-400' : 'text-muted-foreground',
              )}
            >
              {trimmedLength} / 1000
            </span>
          </div>
          <Textarea
            ref={textareaRef}
            value={replyContent}
            disabled={submitting}
            rows={3}
            placeholder={`回复 @${replyTarget.author.name}（不会发送邮件通知，也不受频控限制）…`}
            className="min-h-20 bg-card text-xs"
            onChange={(event) => setReplyContent(event.target.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                void submitReply()
              }
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">
              点击上方任意未删除评论的“回复”可切换回复目标，Ctrl/Cmd + Enter 发送
            </span>
            <Button
              type="submit"
              size="sm"
              pending={submitting}
              disabled={submitting || trimmedLength < 1 || trimmedLength > 1000}
            >
              <Send className="size-3.5" aria-hidden="true" />
              发送回复
            </Button>
          </div>
        </>
      ) : (
        <AdminCallout tone="warn">当前楼层内的评论均已软删除，无法直接回复；请先恢复目标评论后再回复。</AdminCallout>
      )}
    </form>
  ) : undefined

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title="楼层上下文"
      description={description}
      width="lg"
      footer={footer}
    >
      {loading && !thread && (
        <div className="flex items-center justify-center gap-2 py-16 text-xs text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
          <span>正在加载楼层上下文…</span>
        </div>
      )}

      {error && (
        <AdminCallout tone="error" title="加载楼层失败">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => setLocalReloadKey((value) => value + 1)}>
              重试
            </Button>
          </div>
        </AdminCallout>
      )}

      {thread && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hair bg-muted/30 px-3.5 py-2.5 text-xs">
            <span className="min-w-0 truncate font-medium text-foreground">{thread.postTitle}</span>
            {thread.postSlug && (
              <Link
                href={`/blog/${thread.postSlug}#comment-${thread.focusId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-primary underline-offset-4 hover:underline"
              >
                <span>公开页面定位</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>

          <ThreadCommentCard
            item={thread.root}
            isRoot
            isFocused={thread.root.id === thread.focusId}
            isReplyTarget={replyTarget?.id === thread.root.id}
            busy={busyId === thread.root.id || submitting}
            onSelectReply={(comment) => {
              setReplyTargetId(comment.id)
              textareaRef.current?.focus()
            }}
            onTogglePin={(comment) => void onTogglePin(comment)}
            onRestore={(comment) => void onRestore(comment)}
            onRequestDelete={onRequestDelete}
          />

          {thread.replies.length > 0 ? (
            <div className="space-y-2.5 border-l border-hair pl-3.5">
              {thread.replies.map((reply) => (
                <ThreadCommentCard
                  key={reply.id}
                  item={reply}
                  isRoot={false}
                  isFocused={reply.id === thread.focusId}
                  isReplyTarget={replyTarget?.id === reply.id}
                  busy={busyId === reply.id || submitting}
                  onSelectReply={(comment) => {
                    setReplyTargetId(comment.id)
                    textareaRef.current?.focus()
                  }}
                  onTogglePin={(comment) => void onTogglePin(comment)}
                  onRestore={(comment) => void onRestore(comment)}
                  onRequestDelete={onRequestDelete}
                />
              ))}
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-muted-foreground">该顶级评论暂无回复</p>
          )}
        </div>
      )}
    </SideDrawer>
  )
}
