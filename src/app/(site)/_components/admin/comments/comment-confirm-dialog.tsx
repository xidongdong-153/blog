'use client'

import type { RefObject } from 'react'
import type { AdminCommentDeleteMode, AdminCommentItem } from '@/server/modules/comments/comments.types'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'

export type CommentConfirmState =
  | {
      kind: 'single'
      mode: AdminCommentDeleteMode
      comment: AdminCommentItem
    }
  | {
      kind: 'batch'
      mode: AdminCommentDeleteMode
      items: AdminCommentItem[]
    }

interface CommentConfirmDialogProps {
  state: CommentConfirmState | null
  busy: boolean
  triggerRef?: RefObject<HTMLElement | null>
  originRectRef?: RefObject<DOMRect | null>
  onConfirm: () => void
  onClose: () => void
}

function summarizeBatchHardDelete(items: AdminCommentItem[]) {
  const selectedTops = items.filter((item) => item.parentId === null)
  const selectedTopIds = new Set(selectedTops.map((item) => item.id))
  const selectedRepliesUnderTop = items.filter(
    (item) => item.parentId !== null && selectedTopIds.has(item.parentId),
  ).length
  const totalRepliesUnderTop = selectedTops.reduce((sum, item) => sum + item.replyCount, 0)
  const extraCascadedCount = Math.max(0, totalRepliesUnderTop - selectedRepliesUnderTop)

  return {
    selectedCount: items.length,
    selectedTopCount: selectedTops.length,
    totalRepliesUnderTop,
    extraCascadedCount,
    totalAffectedCount: items.length + extraCascadedCount,
  }
}

/**
 * 评论删除二次确认弹窗：区分软删除与级联彻底删除，清晰展示被删除对象与额外级联数量。
 */
export function CommentConfirmDialog({
  state,
  busy,
  triggerRef,
  originRectRef,
  onConfirm,
  onClose,
}: CommentConfirmDialogProps) {
  const isHard = state?.mode === 'hard'

  let title = ''
  let confirmLabel = ''
  if (state?.kind === 'single') {
    title = state.mode === 'hard' ? '确认彻底删除这条评论？' : '确认软删除这条评论？'
    confirmLabel = state.mode === 'hard' ? '彻底删除' : '确认软删除'
  } else if (state?.kind === 'batch') {
    title =
      state.mode === 'hard'
        ? `确认彻底删除所选 ${state.items.length} 条评论？`
        : `确认批量软删除所选 ${state.items.length} 条评论？`
    confirmLabel = state.mode === 'hard' ? '确认彻底删除' : '确认软删除'
  }

  const batchSummary = state?.kind === 'batch' && state.mode === 'hard' ? summarizeBatchHardDelete(state.items) : null
  const batchSoftActiveCount =
    state?.kind === 'batch' && state.mode === 'soft' ? state.items.filter((item) => !item.deleted).length : 0

  return (
    <AlertDialog
      triggerRef={triggerRef}
      originRectRef={originRectRef}
      open={state !== null}
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <AlertDialogContent
        className="border-hair bg-card font-sans shadow-[var(--surface-shadow)]"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
              {state?.kind === 'single' && state.mode === 'soft' && (
                <>
                  <p>
                    确认后将对{' '}
                    <strong className="font-medium text-foreground">{state.comment.author.name || '访客'}</strong>{' '}
                    的评论执行软删除并从公开文章页隐藏{state.comment.isPinned ? '，同时取消置顶状态' : ''}
                    。原正文将保留在后台，可随时恢复。
                  </p>
                  <div className="rounded-lg border border-hair bg-muted/35 p-3 text-foreground">
                    <div className="mb-1 text-[11px] font-medium text-muted-foreground">
                      所属文章：{state.comment.postTitle}
                    </div>
                    <p className="line-clamp-3 break-words text-xs">
                      {state.comment.content.trim() ? `“${state.comment.content}”` : '（空正文记录）'}
                    </p>
                  </div>
                </>
              )}

              {state?.kind === 'single' && state.mode === 'hard' && (
                <>
                  <p>
                    确认后将从数据库中永久移除{' '}
                    <strong className="font-medium text-foreground">{state.comment.author.name || '访客'}</strong>{' '}
                    的这条评论，该操作不可恢复。
                  </p>
                  {state.comment.parentId === null && state.comment.replyCount > 0 ? (
                    <div className="rounded-lg border border-rose-600/30 bg-rose-600/8 p-3 text-rose-700 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-400">
                      这是一条顶级评论，其下还包含{' '}
                      <strong className="font-semibold tabular-nums">{state.comment.replyCount}</strong>{' '}
                      条子回复。彻底删除后将一并级联删除全部子回复（合计{' '}
                      <strong className="font-semibold tabular-nums">{state.comment.replyCount + 1}</strong> 条记录）。
                    </div>
                  ) : (
                    state.comment.parentId !== null && (
                      <p>如果楼层内有其他回复曾 @ 该评论，彻底删除后会自动解除引用，不影响同楼层其他回复。</p>
                    )
                  )}
                  <div className="rounded-lg border border-hair bg-muted/35 p-3 text-foreground">
                    <div className="mb-1 text-[11px] font-medium text-muted-foreground">
                      所属文章：{state.comment.postTitle}
                    </div>
                    <p className="line-clamp-3 break-words text-xs">
                      {state.comment.content.trim() ? `“${state.comment.content}”` : '（历史删除已清空正文）'}
                    </p>
                  </div>
                </>
              )}

              {state?.kind === 'batch' && state.mode === 'soft' && (
                <>
                  <p>
                    当前共选中 <strong className="font-medium text-foreground">{state.items.length}</strong>{' '}
                    条评论，其中 <strong className="font-medium text-foreground">{batchSoftActiveCount}</strong>{' '}
                    条未删除记录将被软删除并取消置顶（已软删除记录保持不变）。
                  </p>
                  <p>软删除后会保留评论原正文，后续可在“已软删”视图中逐条恢复。</p>
                </>
              )}

              {batchSummary && (
                <>
                  <p>
                    即将从数据库永久删除所选{' '}
                    <strong className="font-medium text-foreground tabular-nums">{batchSummary.selectedCount}</strong>{' '}
                    条评论记录，操作不可恢复。
                  </p>
                  {batchSummary.extraCascadedCount > 0 ? (
                    <div className="rounded-lg border border-rose-600/30 bg-rose-600/8 p-3 text-rose-700 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-400">
                      所选评论包含{' '}
                      <strong className="font-semibold tabular-nums">{batchSummary.selectedTopCount}</strong>{' '}
                      条顶级评论，还将额外级联彻底删除{' '}
                      <strong className="font-semibold tabular-nums">{batchSummary.extraCascadedCount}</strong>{' '}
                      条未选中的子回复，合计永久移除{' '}
                      <strong className="font-semibold tabular-nums">{batchSummary.totalAffectedCount}</strong> 条记录。
                    </div>
                  ) : batchSummary.totalRepliesUnderTop > 0 ? (
                    <div className="rounded-lg border border-rose-600/30 bg-rose-600/8 p-3 text-rose-700 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-400">
                      所选包含 <strong className="font-semibold tabular-nums">{batchSummary.selectedTopCount}</strong>{' '}
                      条顶级评论，其下{' '}
                      <strong className="font-semibold tabular-nums">{batchSummary.totalRepliesUnderTop}</strong>{' '}
                      条子回复均已在选中范围内，将一并永久移除。
                    </div>
                  ) : (
                    <p>所选评论均不包含未选中的子回复。</p>
                  )}
                </>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
          <AlertDialogAction
            variant={isHard ? 'destructive' : 'default'}
            disabled={busy}
            onClick={(event) => {
              event.preventDefault()
              onConfirm()
            }}
          >
            {busy ? '正在处理…' : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
