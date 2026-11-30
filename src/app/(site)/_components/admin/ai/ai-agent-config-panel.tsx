'use client'

import type { RefObject } from 'react'
import type { AiAgentConfigInput, AiToolDto } from '@/lib/ai-agent'
import * as Form from '@radix-ui/react-form'
import { ChevronDown, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MAX_AI_SYSTEM_PROMPT_LENGTH } from '@/lib/ai-agent'
import { lockOverlayScroll } from '../../site/overlay-scroll-lock'
import { PaperSurface } from '../../site/paper-surface'
import { useSearchMotion } from '../../site/use-search-motion'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'

/** 文章 Agent 配置弹框：复用站内搜索面板的触发源展开动效、磨砂遮罩与焦点归还。 */
export function AiAgentConfigPanel({
  open,
  triggerRef,
  draft,
  tools,
  defaultSystemPrompt,
  dirty,
  running,
  busy,
  saving,
  error,
  message,
  onDraftChange,
  onSave,
  onDiscard,
  onRestoreDefaultPrompt,
  onClose,
}: {
  open: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
  draft: AiAgentConfigInput
  tools: AiToolDto[]
  defaultSystemPrompt: string
  dirty: boolean
  running: boolean
  busy: boolean
  saving: boolean
  error: string
  message: string
  onDraftChange: (updater: (current: AiAgentConfigInput) => AiAgentConfigInput) => void
  onSave: () => void
  onDiscard: () => void
  onRestoreDefaultPrompt: () => void
  onClose: () => void
}) {
  const [mounted, setMounted] = useState(false)
  const { present, anchorRef, dialogRef, contentRef, backdropRef } = useSearchMotion(open, mounted, triggerRef)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const canRestoreDefault = draft.systemPrompt !== defaultSystemPrompt

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!present) return
    return lockOverlayScroll()
  }, [present])

  useEffect(() => {
    if (!mounted) return
    if (open) {
      if (!previousFocusRef.current) {
        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      }
      dialogRef.current?.focus({ preventScroll: true })
    } else if (previousFocusRef.current) {
      const previous = previousFocusRef.current
      const target = previous.isConnected && previous !== document.body ? previous : triggerRef.current
      target?.focus({ preventScroll: true })
      previousFocusRef.current = null
    }
  }, [open, mounted, triggerRef, dialogRef])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'textarea:not([disabled]), input:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null)
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement
        if (!dialogRef.current.contains(active)) {
          event.preventDefault()
          first.focus()
          return
        }
        if (event.shiftKey && active === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && active === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose, dialogRef])

  if (!mounted) return null

  return createPortal(
    <div
      hidden={!present}
      onClick={open ? onClose : undefined}
      data-state={open ? 'open' : 'closed'}
      className="fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[8dvh] pb-4 data-[state=closed]:pointer-events-none"
    >
      <div ref={backdropRef} className="absolute inset-0 bg-background/60 backdrop-blur-sm" aria-hidden="true" />
      <div ref={anchorRef} className="relative w-full max-w-2xl">
        <div
          id="ai-agent-config-dialog"
          ref={dialogRef}
          role="dialog"
          tabIndex={-1}
          aria-modal={open ? true : undefined}
          aria-labelledby="ai-agent-config-title"
          aria-hidden={!open}
          inert={!open}
          onClick={(event) => event.stopPropagation()}
          className="relative isolate origin-top-left overflow-hidden rounded-xl text-left outline-none"
        >
          <PaperSurface className="bg-popover/96 backdrop-blur-md" />

          {/* 与站内搜索面板一致的松烟墨青顶光与顶脊发丝线 */}
          <span
            aria-hidden="true"
            className="header-card-fx pointer-events-none absolute inset-x-0 top-0 -z-10 h-24 bg-[linear-gradient(180deg,color-mix(in_oklch,hsl(var(--primary))_5%,transparent)_0%,transparent_100%)] dark:bg-[linear-gradient(180deg,color-mix(in_oklch,hsl(var(--primary))_7.5%,transparent)_0%,transparent_100%)]"
          />
          <span
            aria-hidden="true"
            className="header-card-fx pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent_6%,color-mix(in_oklch,hsl(var(--primary))_34%,transparent)_50%,transparent_94%)]"
          />

          <Form.Root
            ref={contentRef as RefObject<HTMLFormElement | null>}
            className="flex max-h-[calc(88dvh-1rem)] flex-col"
            onSubmit={(event) => {
              event.preventDefault()
              onSave()
            }}
          >
            {/* 顶部标题栏 */}
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-hair px-6 py-4">
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal aria-hidden="true" className="size-4 text-primary" />
                <h2
                  id="ai-agent-config-title"
                  className="font-serif text-lg font-medium tracking-tight text-foreground"
                >
                  助手配置
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <kbd className="hidden rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 font-mono text-xs text-muted-foreground sm:inline-block">
                  Esc
                </kbd>
                <Button variant="ghost" size="icon-sm" aria-label="关闭助手配置" onClick={onClose}>
                  <X aria-hidden="true" />
                </Button>
              </div>
            </div>

            {/* 可滚动表单主体 */}
            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
              {/* 系统提示词 */}
              <Form.Field name="systemPrompt" className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Form.Label htmlFor="ai-agent-system-prompt" className="text-sm font-medium text-foreground">
                    系统提示词
                  </Form.Label>
                  <div className="flex items-center gap-3">
                    {canRestoreDefault && (
                      <button
                        type="button"
                        disabled={running || busy}
                        onClick={onRestoreDefaultPrompt}
                        className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                      >
                        <RotateCcw aria-hidden="true" className="size-3.5" />
                        恢复默认
                      </button>
                    )}
                    <span id="ai-agent-prompt-limit" className="font-mono text-xs tabular-nums text-muted-foreground">
                      {draft.systemPrompt.length} / {MAX_AI_SYSTEM_PROMPT_LENGTH}
                    </span>
                  </div>
                </div>
                <Form.Control asChild>
                  <Textarea
                    id="ai-agent-system-prompt"
                    value={draft.systemPrompt}
                    maxLength={MAX_AI_SYSTEM_PROMPT_LENGTH}
                    required
                    disabled={running || busy}
                    rows={8}
                    className="min-h-44 resize-y bg-muted/35 px-3.5 py-3 text-sm leading-6 [field-sizing:fixed]"
                    onChange={(event) => onDraftChange((current) => ({ ...current, systemPrompt: event.target.value }))}
                    aria-describedby="ai-agent-prompt-limit ai-agent-prompt-effect"
                  />
                </Form.Control>
                <p id="ai-agent-prompt-effect" className="text-xs leading-relaxed text-muted-foreground">
                  保存后对下一次发送的消息生效，不影响当前已有对话。
                </p>
              </Form.Field>

              {/* 可用能力（原 Tool 列表） */}
              <div className="space-y-3 border-t border-hair pt-6">
                <h3 className="text-sm font-medium text-foreground">可用能力</h3>
                <div className="space-y-3">
                  {tools.map((tool) => {
                    const enabled = draft.toolIds.includes(tool.id)
                    return (
                      <div key={tool.id} className="rounded-lg border border-hair bg-background/60 px-4 py-3.5">
                        <div className="flex items-center justify-between gap-4">
                          <div className="min-w-0 space-y-1">
                            <label
                              htmlFor={`agent-tool-${tool.id}`}
                              className="block cursor-pointer text-sm font-medium text-foreground"
                            >
                              {tool.name}
                            </label>
                            <p className="text-xs leading-relaxed text-muted-foreground">{tool.description}</p>
                          </div>
                          <Switch
                            id={`agent-tool-${tool.id}`}
                            checked={enabled}
                            disabled={running || busy}
                            onCheckedChange={(checked) =>
                              onDraftChange((current) => ({
                                ...current,
                                toolIds: checked
                                  ? [...current.toolIds, tool.id]
                                  : current.toolIds.filter((id) => id !== tool.id),
                              }))
                            }
                          />
                        </div>

                        <Collapsible>
                          <CollapsibleTrigger asChild>
                            <button
                              type="button"
                              className="group mt-2.5 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                            >
                              输入与输出说明
                              <ChevronDown
                                aria-hidden="true"
                                className="size-3.5 transition-transform duration-(--ui-duration) group-data-[state=open]:rotate-180"
                              />
                            </button>
                          </CollapsibleTrigger>
                          <CollapsibleContent>
                            <dl className="mt-2.5 space-y-1.5 border-t border-border/50 pt-2.5 text-xs text-muted-foreground">
                              <div className="flex gap-2">
                                <dt className="shrink-0 font-medium text-foreground/80">输入</dt>
                                <dd className="min-w-0">{tool.inputDescription}</dd>
                              </div>
                              <div className="flex gap-2">
                                <dt className="shrink-0 font-medium text-foreground/80">输出</dt>
                                <dd className="min-w-0">{tool.outputDescription}</dd>
                              </div>
                            </dl>
                          </CollapsibleContent>
                        </Collapsible>
                      </div>
                    )
                  })}
                </div>
              </div>

              {running && (
                <p className="rounded-lg border border-hair bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
                  回复生成中，结束后可保存配置。
                </p>
              )}
              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs leading-relaxed text-destructive"
                >
                  {error}
                </p>
              )}
              {message && (
                <p
                  role="status"
                  className="rounded-lg border border-primary/25 bg-primary/8 px-3.5 py-2.5 text-xs leading-relaxed text-primary"
                >
                  {message}
                </p>
              )}
            </div>

            {/* 底部固定操作栏 */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-hair bg-muted/25 px-6 py-3.5">
              <div>
                {dirty && (
                  <Button variant="ghost" size="sm" disabled={running || busy} onClick={onDiscard}>
                    放弃修改
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <Button variant="outline" size="sm" onClick={onClose}>
                  关闭
                </Button>
                <Button type="submit" size="sm" pending={saving} disabled={running || busy || !dirty}>
                  保存配置
                </Button>
              </div>
            </div>
          </Form.Root>
        </div>
      </div>
    </div>,
    document.body,
  )
}
