'use client'

import type { ReactNode, Ref } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { useId, useRef } from 'react'
import { Button } from '../admin/ui/button'
import { Textarea } from '../admin/ui/textarea'

interface AgentComposerProps {
  input: string
  onInputChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  running: boolean
  sendDisabled?: boolean
  maxLength?: number
  placeholder?: string
  inputRef?: Ref<HTMLTextAreaElement>
  notice?: ReactNode
  actions?: ReactNode
}

/** 受控对话输入区，处理中文输入法、快捷发送和停止。 */
export function AgentComposer({
  input,
  onInputChange,
  onSend,
  onStop,
  running,
  sendDisabled,
  maxLength,
  placeholder,
  inputRef,
  notice,
  actions,
}: AgentComposerProps) {
  const id = useId()
  const limitId = `${id}-limit`
  const composing = useRef(false)
  const canSend = !running && !sendDisabled && Boolean(input.trim())
  const overLimit = maxLength !== undefined && input.length > maxLength

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (canSend) onSend()
      }}
      className="flex min-w-0 flex-col gap-2"
    >
      {actions && (
        <div role="group" className="flex min-w-0 flex-wrap items-center gap-x-1" aria-label="快捷任务">
          {actions}
        </div>
      )}
      <label className="sr-only" htmlFor={id}>
        消息
      </label>
      <Textarea
        ref={inputRef}
        id={id}
        value={input}
        maxLength={maxLength}
        rows={2}
        className="max-h-44 min-h-16 resize-none bg-card [field-sizing:content]"
        placeholder={placeholder}
        aria-describedby={limitId}
        aria-invalid={overLimit || undefined}
        onChange={(event) => onInputChange(event.target.value)}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={() => {
          composing.current = false
        }}
        onKeyDown={(event) => {
          if (
            event.key === 'Enter' &&
            (event.ctrlKey || event.metaKey) &&
            !event.nativeEvent.isComposing &&
            !composing.current
          ) {
            event.preventDefault()
            if (canSend) onSend()
          }
        }}
      />
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
        <div aria-live="polite" aria-atomic="true" className="min-w-0 text-xs text-muted-foreground">
          {overLimit ? '当前任务的消息过长，请精简后再发送。' : notice}
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <span id={limitId} className="text-xs text-muted-foreground">
            <span className="hidden sm:inline">Enter 换行 · ⌘ / Ctrl + Enter 发送</span>
            {maxLength !== undefined && input.length > 0 && (
              <span className="font-mono tabular-nums sm:ml-2">
                {input.length}/{maxLength}
              </span>
            )}
          </span>
          {running ? (
            <Button type="button" variant="outline" size="sm" onClick={onStop} className="min-h-11">
              <Square aria-hidden="true" />
              停止生成
            </Button>
          ) : (
            <Button type="submit" size="sm" disabled={!canSend} className="min-h-11">
              <ArrowUp aria-hidden="true" />
              发送
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}
