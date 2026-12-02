'use client'

import type { RefObject } from 'react'
import type { PostDocument } from '@/lib/posts'
import { AlertCircle, AlertTriangle, ArrowUpRight, CheckCircle2, CircleDashed } from 'lucide-react'
import { useRef } from 'react'
import { BLOG_CATEGORY_LABELS } from '@/lib/blog-meta'
import { isMediaUrl, postSlugSchema } from '@/lib/posts'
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

type CheckTone = 'ok' | 'warn' | 'error' | 'muted'

interface PreflightItem {
  key: string
  label: string
  tone: CheckTone
  detail: string
  mono?: boolean
  onJump?: () => void
}

function CheckIcon({ tone }: { tone: CheckTone }) {
  switch (tone) {
    case 'ok':
      return (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
      )
    case 'warn':
      return <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
    case 'error':
      return <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-700 dark:text-rose-400" aria-hidden="true" />
    case 'muted':
      return <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
  }
}

/** 发布前就绪检查弹框：核对标题、摘要、文章地址、分类、封面与未保存更改，支持点击跳转定位。 */
export function PostPublishDialog({
  open,
  isPublished,
  slug,
  document: doc,
  hasUnsavedChanges,
  busy,
  returnFocusRef,
  onConfirm,
  onClose,
  onFocusTitle,
  onFocusDescription,
  onFocusInspectorField,
}: {
  open: boolean
  isPublished: boolean
  slug: string
  document: PostDocument
  hasUnsavedChanges: boolean
  busy: boolean
  returnFocusRef: RefObject<HTMLButtonElement | null>
  onConfirm: () => void
  onClose: () => void
  onFocusTitle: () => void
  onFocusDescription: () => void
  onFocusInspectorField: (fieldId: string) => void
}) {
  const pendingJumpRef = useRef<(() => void) | null>(null)

  function triggerJump(action: () => void) {
    pendingJumpRef.current = action
    onClose()
  }

  const trimmedTitle = doc.title.trim()
  const trimmedDescription = doc.description.trim()
  const trimmedSlug = slug.trim()
  const trimmedCover = doc.heroImage.trim()
  const trimmedContent = doc.content.trim()

  const slugValid = postSlugSchema.safeParse(slug).success
  const coverInvalid = Boolean(trimmedCover && !isMediaUrl(trimmedCover))
  const hasBlockingIssues = !trimmedTitle || !slugValid || coverInvalid || !trimmedContent

  const items: PreflightItem[] = [
    {
      key: 'title',
      label: '标题',
      tone: trimmedTitle ? 'ok' : 'error',
      detail: trimmedTitle || '缺少文章标题',
      onJump: () => triggerJump(onFocusTitle),
    },
    {
      key: 'description',
      label: '摘要',
      tone: trimmedDescription ? 'ok' : 'warn',
      detail: trimmedDescription || '未填写摘要（可选）',
      onJump: () => triggerJump(onFocusDescription),
    },
    {
      key: 'slug',
      label: '文章地址',
      tone: slugValid ? 'ok' : 'error',
      mono: slugValid,
      detail: slugValid ? `/blog/${slug}` : trimmedSlug ? '格式无效，仅支持小写字母、数字和连字符' : '未设置文章地址',
      onJump: () => triggerJump(() => onFocusInspectorField('post-slug')),
    },
    {
      key: 'category',
      label: '分类',
      tone: 'ok',
      detail: BLOG_CATEGORY_LABELS[doc.category],
      onJump: () => triggerJump(() => onFocusInspectorField('post-category')),
    },
    {
      key: 'cover',
      label: '封面图',
      tone: coverInvalid ? 'error' : trimmedCover ? 'ok' : 'muted',
      detail: coverInvalid ? '封面 URL 格式无效' : trimmedCover ? '已配置封面图' : '未设置封面图（可选）',
      onJump: () => triggerJump(() => onFocusInspectorField('post-cover')),
    },
    {
      key: 'unsaved',
      label: '未保存更改',
      tone: hasUnsavedChanges ? 'warn' : 'ok',
      detail: hasUnsavedChanges ? '有未保存更改，发布时将自动保存' : '工作稿已保存',
    },
  ]

  return (
    <AlertDialog
      triggerRef={returnFocusRef}
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose()
      }}
    >
      <AlertDialogContent
        className="border-hair bg-card font-sans shadow-[var(--surface-shadow)]"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const jump = pendingJumpRef.current
          pendingJumpRef.current = null
          if (jump) {
            window.requestAnimationFrame(() => jump())
            return
          }
          const target = returnFocusRef.current
          if (target?.isConnected) target.focus()
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{isPublished ? '发布文章更新' : '发布前就绪检查'}</AlertDialogTitle>
          <AlertDialogDescription className="leading-relaxed">
            {hasBlockingIssues ? '存在待修正项，选择对应条目可直接定位。' : '确认检查项无误后，文章将保存并公开。'}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {!trimmedContent && <AdminCallout tone="error">正文内容为空，发布前请先编写文章正文。</AdminCallout>}

        <ul className="divide-y divide-hair overflow-hidden rounded-lg border border-hair bg-muted/25">
          {items.map((item) => {
            const isActionable = Boolean(item.onJump) && !busy
            const rowContent = (
              <div className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left">
                <CheckIcon tone={item.tone} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">{item.label}</span>
                    {isActionable && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 text-[11px] ${
                          item.tone === 'error'
                            ? 'font-medium text-rose-700 dark:text-rose-400'
                            : 'text-muted-foreground'
                        }`}
                      >
                        <span>{item.tone === 'error' ? '去修正' : '定位'}</span>
                        <ArrowUpRight className="size-3" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  <p
                    className={`mt-0.5 truncate text-xs ${
                      item.tone === 'error' ? 'text-rose-700 dark:text-rose-400' : 'text-muted-foreground'
                    } ${item.mono ? 'font-mono' : ''}`}
                  >
                    {item.detail}
                  </p>
                </div>
              </div>
            )

            return (
              <li key={item.key}>
                {isActionable ? (
                  <button
                    type="button"
                    onClick={item.onJump}
                    className="w-full cursor-pointer transition-colors hover:bg-muted/55 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  >
                    {rowContent}
                  </button>
                ) : (
                  rowContent
                )}
              </li>
            )
          })}
        </ul>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
          <Button disabled={hasBlockingIssues || busy} pending={busy} onClick={onConfirm}>
            {isPublished ? '确认发布更新' : '确认发布'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
