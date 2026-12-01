'use client'

import type { RefObject } from 'react'
import { Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { isAiModelError } from '@/lib/ai-agent'
import { ApiRequestError } from '@/lib/api-error'
import { MAX_DRAFT_OVERVIEW_LENGTH } from '@/lib/post-draft'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { ShinyText } from '../ui/shiny-text'
import { StarBorder } from '../ui/star-border'
import { Textarea } from '../ui/textarea'

/** 输入概述生成初稿；取消或关闭时丢弃尚未完成的生成结果。 */
export function PostGenerateDialog({
  hasExistingContent,
  open,
  returnFocusRef,
  onGenerate,
  onClose,
}: {
  hasExistingContent: boolean
  open: boolean
  returnFocusRef: RefObject<HTMLButtonElement | null>
  onGenerate: (overview: string, signal: AbortSignal) => Promise<void>
  onClose: () => void
}) {
  const [overview, setOverview] = useState('')
  const [replaceConfirmed, setReplaceConfirmed] = useState(false)
  const [submittedEmpty, setSubmittedEmpty] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<{ message: string; code?: string } | null>(null)
  const request = useRef<AbortController | null>(null)
  const overviewRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => () => request.current?.abort(), [])

  useEffect(() => {
    if (!open) return
    setOverview('')
    setReplaceConfirmed(false)
    setSubmittedEmpty(false)
    setError(null)
  }, [open])

  function close() {
    request.current?.abort()
    onClose()
  }

  async function generate() {
    if (request.current) return
    if (!overview.trim()) {
      setSubmittedEmpty(true)
      overviewRef.current?.focus()
      return
    }
    if (hasExistingContent && !replaceConfirmed) return
    const controller = new AbortController()
    request.current = controller
    setGenerating(true)
    setError(null)
    try {
      await onGenerate(overview.trim(), controller.signal)
      if (!controller.signal.aborted) onClose()
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError({
          message: cause instanceof Error ? cause.message : '初稿生成失败，请稍后重试',
          code: cause instanceof ApiRequestError ? cause.code : undefined,
        })
      }
    } finally {
      if (request.current === controller) {
        request.current = null
        setGenerating(false)
      }
    }
  }

  return (
    <AlertDialog
      open={open}
      triggerRef={returnFocusRef}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) close()
      }}
    >
      <AlertDialogContent
        role="dialog"
        className="max-h-[calc(100dvh_-_2rem)] max-w-[calc(100vw_-_2rem)] overflow-y-auto font-sans"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          overviewRef.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef.current?.focus()
        }}
      >
        <form
          noValidate
          className="flex min-w-0 flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void generate()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Sparkles aria-hidden="true" className="size-4 text-primary" />
              <span>AI 生成初稿</span>
            </AlertDialogTitle>
            <AlertDialogDescription>根据内容概述填入文章属性与正文，生成后可继续编辑。</AlertDialogDescription>
          </AlertDialogHeader>

          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="post-draft-overview" className="text-xs font-medium text-foreground">
                内容概述 <span className="text-destructive">*</span>
              </label>
              <span
                id="post-draft-overview-limit"
                className="ml-auto font-mono text-xs tabular-nums text-muted-foreground"
              >
                {overview.length} / {MAX_DRAFT_OVERVIEW_LENGTH}
              </span>
            </div>

            <StarBorder active={generating} contentClassName="p-0.5">
              <Textarea
                ref={overviewRef}
                id="post-draft-overview"
                value={overview}
                maxLength={MAX_DRAFT_OVERVIEW_LENGTH}
                required
                disabled={generating}
                aria-invalid={submittedEmpty && !overview.trim() ? true : undefined}
                aria-describedby="post-draft-overview-limit"
                placeholder="例如：写一篇面向 React 开发者的 Next.js 缓存入门，说明常见误区，并给出代码示例。"
                className="min-h-40 resize-y border-0 bg-transparent shadow-none focus-visible:ring-0 [field-sizing:fixed]"
                onChange={(event) => {
                  setOverview(event.target.value)
                  if (submittedEmpty && event.target.value.trim()) setSubmittedEmpty(false)
                }}
              />
            </StarBorder>

            {submittedEmpty && !overview.trim() && (
              <p role="alert" className="text-xs text-destructive">
                请输入内容概述
              </p>
            )}
          </div>

          {hasExistingContent && (
            <label
              htmlFor="post-draft-replace-confirm"
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-hair bg-muted/35 p-3 text-xs leading-relaxed text-foreground transition-colors hover:bg-muted/50"
            >
              <input
                id="post-draft-replace-confirm"
                type="checkbox"
                checked={replaceConfirmed}
                disabled={generating}
                onChange={(event) => setReplaceConfirmed(event.target.checked)}
                className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-hair accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed"
              />
              <span>替换当前正文及相关文章属性，包括未保存的修改。生成后不会自动保存或发布。</span>
            </label>
          )}

          {error && (
            <AdminCallout tone="error">
              <div className="space-y-1.5">
                <p className="break-words text-foreground">{error.message}</p>
                {isAiModelError(error.code) && (
                  <Button asChild variant="link" size="sm" className="h-auto justify-start p-0 text-xs">
                    <Link href="/admin/ai?tab=models" target="_blank" rel="noopener noreferrer">
                      打开模型配置
                    </Link>
                  </Button>
                )}
              </div>
            </AdminCallout>
          )}

          {generating && (
            <p role="status" className="text-xs">
              <ShinyText>正在生成初稿，请稍候…</ShinyText>
            </p>
          )}

          <AlertDialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {generating ? '取消生成' : '取消'}
            </Button>
            <Button
              type="submit"
              pending={generating}
              disabled={!overview.trim() || (hasExistingContent && !replaceConfirmed)}
            >
              生成并填入
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  )
}
