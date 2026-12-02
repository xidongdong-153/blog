import type { RefObject } from 'react'
import type { MarkdownSourceSnapshot } from './markdown-editor'
import { Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { isAiModelError } from '@/lib/ai-agent'
import { ApiRequestError } from '@/lib/api-error'
import { cn } from '@/lib/utils'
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
import { postRequest } from './post-api'

export type PostWritingAction = 'summary' | 'polish'

export type PostWritingSnapshot =
  { action: 'summary'; content: string; description: string } | ({ action: 'polish' } & MarkdownSourceSnapshot)

type PostWritingSession = { snapshot: PostWritingSnapshot; open: boolean } & (
  { status: 'pending' } | { status: 'ready'; candidate: string } | { status: 'error'; message: string; code?: string }
)

/** 从菜单操作发起可取消的生成请求，只有当前请求可以更新候选。 */
export function usePostWritingAssistance() {
  const requestRef = useRef<AbortController | null>(null)
  const [session, setSession] = useState<PostWritingSession | null>(null)

  useEffect(() => () => requestRef.current?.abort(), [])

  function close() {
    requestRef.current?.abort()
    requestRef.current = null
    setSession((current) => (current ? { ...current, open: false } : null))
  }

  async function generate(snapshot: PostWritingSnapshot) {
    if (requestRef.current) return
    const controller = new AbortController()
    requestRef.current = controller
    const base = { snapshot, open: true }
    const { action, content } = snapshot
    const body = action === 'polish' ? { action, content, range: snapshot.range } : { action, content }
    setSession({ ...base, status: 'pending' })

    try {
      const result = await postRequest<{ summary?: unknown; replacement?: unknown }>(
        '/writing-assistance',
        'POST',
        body,
        controller.signal,
      )
      if (controller.signal.aborted) return
      const candidate = action === 'summary' ? result?.summary : result?.replacement
      if (typeof candidate !== 'string' || !candidate.trim() || (action === 'summary' && candidate.length > 1000)) {
        setSession({ ...base, status: 'error', message: '模型返回的内容无效，请重试。' })
        return
      }
      setSession({ ...base, status: 'ready', candidate })
    } catch (cause) {
      if (!controller.signal.aborted) {
        setSession({
          ...base,
          status: 'error',
          message: cause instanceof ApiRequestError ? cause.message : '生成失败，请稍后重试。',
          code: cause instanceof ApiRequestError ? cause.code : undefined,
        })
      }
    } finally {
      if (requestRef.current === controller) requestRef.current = null
    }
  }

  return { session, generate, close }
}

function WritingPreview({ label, text, source }: { label: string; text: string; source: boolean }) {
  return (
    <section className="min-w-0">
      <h3 className="mb-2 text-xs font-medium text-muted-foreground">{label}</h3>
      <p
        className={cn(
          'rounded-md border border-hair bg-background px-3.5 py-3 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]',
          source && 'font-mono',
        )}
      >
        {text}
      </p>
    </section>
  )
}

/** 展示原文与候选，确认后向编辑器应用一次本地修改。 */
export function PostWritingDialog({
  session,
  stale,
  returnFocusRef,
  onApply,
  onClose,
  onRetry,
}: {
  session: PostWritingSession
  stale: boolean
  returnFocusRef: RefObject<HTMLButtonElement | null>
  onApply: (snapshot: PostWritingSnapshot, candidate: string) => boolean
  onClose: () => void
  onRetry: (snapshot: PostWritingSnapshot) => void
}) {
  const { snapshot, open } = session
  const summary = snapshot.action === 'summary'
  const range = summary ? undefined : snapshot.range
  const original = summary
    ? snapshot.description
    : range
      ? snapshot.content.slice(range.from, range.to)
      : snapshot.content
  const scope = range ? '选中内容' : '整篇正文'
  const title = summary ? '生成摘要' : '润色正文'
  const applyLabel = summary ? '填入导语' : range ? '替换选中内容' : '替换正文'
  const cancelRef = useRef<HTMLButtonElement>(null)
  const [failedSnapshot, setFailedSnapshot] = useState<PostWritingSnapshot | null>(null)
  const applyFailed = failedSnapshot === snapshot

  return (
    <AlertDialog open={open} triggerRef={returnFocusRef} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <AlertDialogContent
        role="dialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          requestAnimationFrame(() => cancelRef.current?.focus({ preventScroll: true }))
        }}
        className={cn(
          'flex max-h-[calc(100dvh_-_2rem)] min-w-0 flex-col gap-4 overflow-hidden border-hair bg-card p-4 font-sans shadow-[var(--surface-shadow)] sm:p-6',
          summary ? 'sm:max-w-xl' : 'sm:max-w-3xl',
        )}
      >
        <AlertDialogHeader className="shrink-0 place-items-start text-left">
          <AlertDialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            {title}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {summary
              ? '根据当前正文生成摘要，确认后填入导语。'
              : `将润色${scope}。确认替换后可用编辑器的撤销恢复原文。`}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {session.status === 'pending' && (
          <div className="rounded-md border border-hair bg-muted/35 p-4" role="status">
            <p className="text-sm text-muted-foreground">
              {summary ? '正在根据当前正文生成摘要…' : `正在润色${scope}…`}
            </p>
            <div aria-hidden="true" className="mt-3 grid animate-pulse gap-2 motion-reduce:animate-none">
              <div className="h-2 w-5/6 rounded-full bg-muted-foreground/15" />
              <div className="h-2 w-2/3 rounded-full bg-muted-foreground/15" />
            </div>
          </div>
        )}
        {session.status === 'error' && (
          <AdminCallout tone="error" className="min-h-0 overflow-y-auto">
            {session.message}
            {isAiModelError(session.code) && (
              <Button asChild variant="link" size="sm" className="ml-1 h-auto px-1 py-0">
                <Link href="/admin/ai?tab=models" target="_blank" rel="noreferrer">
                  检查模型配置
                </Link>
              </Button>
            )}
          </AdminCallout>
        )}
        {session.status === 'ready' && (
          <div
            role="region"
            aria-label="写作结果预览"
            tabIndex={0}
            className={cn(
              'grid min-h-0 min-w-0 items-start gap-4 overflow-y-auto overscroll-contain rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
              !summary && 'sm:grid-cols-2',
            )}
          >
            {original && (
              <WritingPreview
                label={summary ? '当前导语' : range ? '选中原文' : '当前正文'}
                text={original}
                source={!summary}
              />
            )}
            <WritingPreview label={summary ? '候选导语' : '润色结果'} text={session.candidate} source={!summary} />
          </div>
        )}
        {(stale || applyFailed) && (
          <AdminCallout tone="warn" className="shrink-0">
            {applyFailed && !stale
              ? '当前无法应用候选，请关闭窗口后重新生成。'
              : '生成时的内容已变更，请返回编辑器后重新生成。'}
          </AdminCallout>
        )}
        <AlertDialogFooter className="shrink-0">
          <AlertDialogCancel ref={cancelRef}>{session.status === 'pending' ? '停止生成' : '取消'}</AlertDialogCancel>
          {session.status === 'error' && !stale && <Button onClick={() => onRetry(snapshot)}>重新生成</Button>}
          {session.status === 'ready' && (
            <Button
              disabled={stale || applyFailed}
              onClick={() => {
                if (onApply(snapshot, session.candidate)) onClose()
                else setFailedSnapshot(snapshot)
              }}
            >
              {applyLabel}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
