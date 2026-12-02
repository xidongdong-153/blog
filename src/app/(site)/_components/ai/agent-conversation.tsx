'use client'

import type { UIMessage } from 'ai'
import type { ReactNode } from 'react'
import { ArrowDown, Check, Copy } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '../admin/ui/button'
import { ShinyText } from '../admin/ui/shiny-text'
import { AiAvatar } from './ai-avatar'

interface AgentConversationProps<Message extends UIMessage> {
  messages: readonly Message[]
  running: boolean
  label: string
  assistantAvatar: ReactNode
  userAvatar?: ReactNode
  pendingLabels?: { connecting: string; streaming: string }
  renderText?: (text: string, message: Message) => ReactNode
  renderPart?: (part: Message['parts'][number], context: { message: Message; isLast: boolean }) => ReactNode
  emptyState?: ReactNode
  notices?: ReactNode
  children: ReactNode
}

function CopyBubbleButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)
  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [])

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (timerRef.current) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(setCopied, 1600, false)
    } catch {
      // 剪贴板权限不可用时保留消息原文。
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={copied ? '已复制' : '复制消息'}
      title={copied ? '已复制' : '复制消息'}
      className={cn(
        'inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-opacity duration-(--ui-duration) hover:bg-muted/70 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        copied
          ? 'text-primary opacity-100'
          : 'opacity-0 group-hover/bubble:opacity-100 [@media(hover:none)]:opacity-100',
      )}
    >
      {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
    </button>
  )
}

function ThinkingBubble({ label }: { label: string }) {
  return (
    <div className="relative isolate overflow-hidden rounded-2xl rounded-tl-sm border border-hair bg-card px-4 py-2.5 shadow-[var(--surface-shadow)]">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="inline-flex items-center gap-1">
          <span className="size-1.5 animate-pulse rounded-full bg-primary/75 [animation-delay:0ms] motion-reduce:animate-none" />
          <span className="size-1.5 animate-pulse rounded-full bg-primary/55 [animation-delay:180ms] motion-reduce:animate-none" />
          <span className="size-1.5 animate-pulse rounded-full bg-primary/35 [animation-delay:360ms] motion-reduce:animate-none" />
        </span>
        <ShinyText className="text-sm leading-6">{label}</ShinyText>
      </div>
    </div>
  )
}

function TextBubble({ text, user, children }: { text: string; user: boolean; children?: ReactNode }) {
  return (
    <div className="group/bubble flex max-w-full items-end gap-1">
      {user && <CopyBubbleButton text={text} />}
      <div
        className={cn(
          'relative isolate max-w-full overflow-hidden rounded-2xl px-4',
          user
            ? 'rounded-tr-sm bg-primary py-2.5 text-primary-foreground shadow-[0_6px_18px_-6px_color-mix(in_oklch,hsl(var(--primary))_48%,transparent)] dark:border dark:border-primary/30 dark:bg-primary/20 dark:text-foreground dark:shadow-[0_8px_22px_-8px_rgba(0,0,0,0.45)]'
            : 'rounded-tl-sm border border-hair bg-background/60 py-3 text-foreground',
        )}
      >
        {children ?? (
          <p
            className={cn(
              'text-sm break-words whitespace-pre-wrap [overflow-wrap:anywhere]',
              user ? 'leading-6' : 'leading-7',
            )}
          >
            {text}
          </p>
        )}
      </div>
      {!user && <CopyBubbleButton text={text} />}
    </div>
  )
}

/** 受控消息视口，支持注入身份、消息内容、工具结果以及输入区。 */
export function AgentConversation<Message extends UIMessage>({
  messages,
  running,
  label,
  assistantAvatar,
  userAvatar = <AiAvatar fallback="你" tone="primary" className="mt-0.5" />,
  pendingLabels,
  renderText,
  renderPart,
  emptyState,
  notices,
  children,
}: AgentConversationProps<Message>) {
  const viewport = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const [showLatest, setShowLatest] = useState(false)
  const showStandalonePending = running && messages.at(-1)?.role !== 'assistant'

  useEffect(() => {
    const target = viewport.current
    if (target && atBottom.current) target.scrollTop = target.scrollHeight
  }, [messages, running])

  function scrollLatest() {
    const target = viewport.current
    if (target) target.scrollTop = target.scrollHeight
    atBottom.current = true
    setShowLatest(false)
  }

  return (
    <div className="w-full min-w-0 overflow-hidden rounded-xl border border-hair bg-card">
      <div
        ref={viewport}
        onScroll={(event) => {
          const target = event.currentTarget
          atBottom.current = target.scrollHeight - target.scrollTop - target.clientHeight < 80
          setShowLatest(!atBottom.current)
        }}
        role="region"
        aria-label={label}
        tabIndex={0}
        className="h-[min(58dvh,40rem)] min-h-72 w-full min-w-0 overflow-y-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <div className="flex w-full min-w-0 flex-col gap-4 px-4 py-5 pb-6 sm:px-6">
          {messages.length === 0 && emptyState}
          {messages.map((message, messageIndex) => {
            if (message.role === 'system') return null
            const user = message.role === 'user'
            const isLast = messageIndex === messages.length - 1
            const parts = message.parts.flatMap((part, index) => {
              if (part.type === 'text') {
                if (!part.text.trim()) return []
                return [
                  <TextBubble key={index} text={part.text} user={user}>
                    {renderText?.(part.text, message)}
                  </TextBubble>,
                ]
              }
              const rendered = renderPart?.(part, { message, isLast })
              const partKey = 'toolCallId' in part ? part.toolCallId : index
              return rendered ? [<Fragment key={partKey}>{rendered}</Fragment>] : []
            })
            const showInlinePending = !user && isLast && running && parts.length === 0
            if (parts.length === 0 && !showInlinePending) return null

            return (
              <div
                key={message.id}
                className={cn('flex w-full min-w-0 items-start gap-3', user ? 'justify-end' : 'justify-start')}
              >
                {!user && assistantAvatar}
                <div
                  className={cn(
                    'flex min-w-0 flex-col gap-2',
                    user ? 'max-w-[82%] items-end sm:max-w-[72%]' : 'max-w-[86%] flex-1 items-start sm:max-w-[78%]',
                  )}
                >
                  {showInlinePending ? <ThinkingBubble label={pendingLabels?.streaming ?? '正在生成回复…'} /> : parts}
                </div>
                {user && userAvatar}
              </div>
            )
          })}
          {showStandalonePending && (
            <div className="flex w-full min-w-0 items-start justify-start gap-3">
              {assistantAvatar}
              <ThinkingBubble label={pendingLabels?.connecting ?? '正在连接…'} />
            </div>
          )}
        </div>
      </div>
      <div className="border-t border-hair bg-muted/25 px-4 py-3.5 sm:px-5">
        {showLatest && (
          <div className="mb-3 flex justify-center">
            <Button variant="outline" size="sm" onClick={scrollLatest}>
              <ArrowDown aria-hidden="true" />
              回到最新消息
            </Button>
          </div>
        )}
        {notices}
        {children}
      </div>
    </div>
  )
}
