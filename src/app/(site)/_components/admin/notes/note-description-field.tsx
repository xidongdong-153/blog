import type { RefObject } from 'react'
import type { NoteInput } from '@/lib/notes'
import { LoaderCircle, RotateCw, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isAiModelError } from '@/lib/ai-agent'
import { ApiRequestError } from '@/lib/api-error'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { noteRequest } from './note-api'

type Source = Pick<NoteInput, 'title' | 'content' | 'description'>
type Suggestion = { source: Source } & (
  { status: 'pending' } | { status: 'ready'; text: string } | { status: 'error'; message: string; code?: string }
)

/** 生成结果仅供预览，明确采用后才通过编辑器的普通字段更新流程填入简介。 */
export function NoteDescriptionField({
  inputRef,
  title,
  content,
  description,
  disabled,
  onChange,
}: Source & {
  inputRef: RefObject<HTMLTextAreaElement | null>
  disabled: boolean
  onChange: (value: string) => void
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const request = useRef<AbortController | null>(null)
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null)
  // 修改后再撤销也不恢复旧候选。手写简介仅用于识别改稿，不发给模型。
  const source = useMemo(() => ({ title, content, description }), [title, content, description])
  const current = suggestion?.source === source ? suggestion : null
  const pending = current?.status === 'pending'
  const hasContent = Boolean(content.trim())

  useEffect(() => {
    return () => {
      request.current?.abort()
      request.current = null
    }
  }, [source])

  function dismiss() {
    request.current?.abort()
    request.current = null
    setSuggestion(null)
    triggerRef.current?.focus({ preventScroll: true })
  }

  async function generate() {
    if (request.current || disabled || !hasContent) return
    const controller = new AbortController()
    request.current = controller
    setSuggestion({ source, status: 'pending' })
    try {
      const result = await noteRequest<{ description: unknown }>(
        '/generate-description',
        'POST',
        { title, content },
        controller.signal,
      )
      if (controller.signal.aborted) return
      if (typeof result?.description !== 'string' || !result.description.trim() || result.description.length > 1000) {
        setSuggestion({ source, status: 'error', message: '未收到有效的简介，请重新生成' })
        return
      }
      setSuggestion({ source, status: 'ready', text: result.description })
    } catch (cause) {
      if (controller.signal.aborted) return
      setSuggestion({
        source,
        status: 'error',
        message: cause instanceof ApiRequestError ? cause.message : '生成简介失败，请稍后重试',
        code: cause instanceof ApiRequestError ? cause.code : undefined,
      })
    } finally {
      if (request.current === controller) request.current = null
    }
  }

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-start gap-2">
        <label htmlFor="note-description" className="sr-only">
          笔记简介
        </label>
        <textarea
          ref={inputRef}
          id="note-description"
          rows={1}
          maxLength={1000}
          disabled={disabled}
          value={description}
          placeholder="添加简介，留空时摘录正文"
          onChange={(event) => onChange(event.target.value)}
          className="min-w-0 flex-1 resize-none [field-sizing:content] border-0 bg-transparent px-0 py-1.5 text-sm leading-relaxed text-muted-foreground caret-primary selection:bg-primary/20 placeholder:text-muted-foreground focus:outline-none"
        />
        <Button
          ref={triggerRef}
          size="sm"
          variant="ghost"
          className="-mr-2 gap-1.5 px-2 text-primary"
          disabled={!pending && (disabled || !hasContent)}
          title={
            pending ? '停止生成' : hasContent ? '使用默认文本模型，根据当前标题和正文生成简介' : '请先填写笔记正文'
          }
          onClick={pending ? dismiss : generate}
        >
          {pending ? (
            <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          ) : current ? (
            <RotateCw aria-hidden="true" />
          ) : (
            <Sparkles aria-hidden="true" />
          )}
          {pending ? '停止生成' : current ? '重新生成' : 'AI 生成简介'}
        </Button>
      </div>

      <div aria-live="polite" className="empty:hidden">
        {pending && <span className="sr-only">正在生成简介</span>}
        {current?.status === 'error' && (
          <AdminCallout tone="error">
            {current.message}
            {isAiModelError(current.code) && (
              <Button asChild variant="link" size="sm" className="ml-1 h-auto px-1 py-0">
                <Link href="/admin/ai?tab=models" target="_blank" rel="noreferrer">
                  检查模型配置
                </Link>
              </Button>
            )}
          </AdminCallout>
        )}
        {current?.status === 'ready' && (
          <section aria-label="AI 简介预览" className="space-y-2 rounded-lg bg-muted/50 px-3 py-2.5">
            <p className="text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">{current.text}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="flex-1 whitespace-nowrap text-xs text-muted-foreground">AI 建议</span>
              <Button size="sm" variant="ghost" onClick={dismiss}>
                取消
              </Button>
              <Button
                size="sm"
                disabled={disabled}
                onClick={() => {
                  onChange(current.text)
                  setSuggestion(null)
                  inputRef.current?.focus({ preventScroll: true })
                }}
              >
                {description.trim() ? '替换简介' : '填入简介'}
              </Button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
