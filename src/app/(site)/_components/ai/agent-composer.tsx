'use client'

import type { ReactNode, Ref } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { useId, useRef } from 'react'
import { Button } from '../admin/ui/button'
import { ShinyText } from '../admin/ui/shiny-text'
import { Textarea } from '../admin/ui/textarea'

interface AgentComposerProps {
  input: string
  onInputChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  running: boolean
  disabled?: boolean
  sendDisabled?: boolean
  maxLength?: number
  placeholder?: string
  inputRef?: Ref<HTMLTextAreaElement>
  notice?: ReactNode
  children?: ReactNode
  actions?: ReactNode
}

/** 受控对话输入区，处理中文输入法、快捷发送和停止，不负责请求传输。 */
export function AgentComposer({
  input,
  onInputChange,
  onSend,
  onStop,
  running,
  disabled,
  sendDisabled,
  maxLength,
  placeholder,
  inputRef,
  notice,
  children,
  actions,
}: AgentComposerProps) {
  const id = useId()
  const limitId = `${id}-limit`
  const composing = useRef(false)
  const canSend = !running && !disabled && !sendDisabled && Boolean(input.trim())

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (canSend) onSend()
      }}
      className="flex flex-col gap-3"
    >
      {children}
      <label className="sr-only" htmlFor={id}>
        消息
      </label>
      <Textarea
        ref={inputRef}
        id={id}
        value={input}
        maxLength={maxLength}
        rows={3}
        disabled={disabled}
        className="min-h-24 resize-y bg-card [field-sizing:fixed]"
        placeholder={placeholder}
        aria-describedby={limitId}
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {actions}
          <div aria-live="polite" aria-atomic="true" className="min-w-0">
            {running ? (
              <ShinyText className="text-xs">正在回复，可随时停止</ShinyText>
            ) : notice ? (
              <span className="text-xs text-muted-foreground">{notice}</span>
            ) : null}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <span id={limitId} className="font-mono text-xs text-muted-foreground tabular-nums">
            ⌘ / Ctrl + Enter 发送
            {maxLength !== undefined && input.length > 0 ? ` · ${input.length} / ${maxLength}` : ''}
          </span>
          {running ? (
            <Button variant="outline" size="sm" onClick={onStop}>
              <Square aria-hidden="true" />
              停止生成
            </Button>
          ) : (
            <Button type="submit" size="sm" disabled={!canSend}>
              <ArrowUp aria-hidden="true" />
              发送
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}
