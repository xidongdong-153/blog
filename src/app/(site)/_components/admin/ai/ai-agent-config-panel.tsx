'use client'

import type { RefObject } from 'react'
import type { ArticleAgentConfigInput, ArticleToolDto } from '@/lib/ai-article-agent'
import { ChevronDown, RotateCcw } from 'lucide-react'
import { MAX_AI_SYSTEM_PROMPT_LENGTH } from '@/lib/ai-agent'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { SideDrawer } from '../ui/side-drawer'
import { StatusPill } from '../ui/status-pill'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'

/** 文章 Agent 配置抽屉：右侧全高展开，便于对照左侧对话编辑系统提示词与能力开关。 */
export function AiAgentConfigPanel({
  open,
  triggerRef: _triggerRef,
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
  triggerRef?: RefObject<HTMLButtonElement | null>
  draft: ArticleAgentConfigInput
  tools: ArticleToolDto[]
  defaultSystemPrompt: string
  dirty: boolean
  running: boolean
  busy: boolean
  saving: boolean
  error: string
  message: string
  onDraftChange: (updater: (current: ArticleAgentConfigInput) => ArticleAgentConfigInput) => void
  onSave: () => void
  onDiscard: () => void
  onRestoreDefaultPrompt: () => void
  onClose: () => void
}) {
  const canRestoreDefault = draft.systemPrompt !== defaultSystemPrompt

  return (
    <SideDrawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose()
      }}
      title="助手配置"
      description="配置文章 Agent 的系统提示词与可用工具能力，保存后对下一次发送的消息生效。"
      width="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {dirty && (
              <>
                <StatusPill tone="warn" dot>
                  有未保存更改
                </StatusPill>
                <Button variant="ghost" size="sm" disabled={running || busy} onClick={onDiscard}>
                  放弃修改
                </Button>
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              关闭
            </Button>
            <Button
              type="submit"
              form="ai-agent-config-form"
              size="sm"
              pending={saving}
              disabled={running || busy || !dirty}
            >
              保存配置
            </Button>
          </div>
        </div>
      }
    >
      <form
        id="ai-agent-config-form"
        onSubmit={(event) => {
          event.preventDefault()
          onSave()
        }}
        className="space-y-6"
      >
        {/* 系统提示词 */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="ai-agent-system-prompt" className="text-xs font-medium text-foreground">
              系统提示词
              <span aria-hidden="true" className="ml-1 text-destructive">
                *
              </span>
            </label>
            <div className="flex items-center gap-3">
              {canRestoreDefault && (
                <button
                  type="button"
                  disabled={running || busy}
                  onClick={onRestoreDefaultPrompt}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  恢复默认
                </button>
              )}
              <span id="ai-agent-prompt-limit" className="font-mono text-xs text-muted-foreground tabular-nums">
                {draft.systemPrompt.length} / {MAX_AI_SYSTEM_PROMPT_LENGTH}
              </span>
            </div>
          </div>

          <Textarea
            id="ai-agent-system-prompt"
            value={draft.systemPrompt}
            maxLength={MAX_AI_SYSTEM_PROMPT_LENGTH}
            required
            disabled={running || busy}
            rows={14}
            className="min-h-72 resize-y bg-muted/35 px-3.5 py-3 text-sm leading-6 [field-sizing:fixed]"
            onChange={(event) => onDraftChange((current) => ({ ...current, systemPrompt: event.target.value }))}
            aria-describedby="ai-agent-prompt-limit ai-agent-prompt-effect"
          />
          <p id="ai-agent-prompt-effect" className="text-xs leading-relaxed text-muted-foreground">
            保存后对下一次发送的消息生效，不影响当前已有对话。
          </p>
        </div>

        {/* 可用能力（原 Tool 列表） */}
        <div className="space-y-3 border-t border-hair pt-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wide text-foreground">可用能力</h3>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              已启用 {draft.toolIds.length} / {tools.length}
            </span>
          </div>
          <div className="space-y-2.5">
            {tools.map((tool) => {
              const enabled = draft.toolIds.includes(tool.id)
              return (
                <div key={tool.id} className="rounded-xl border border-hair bg-background/60 px-4 py-3.5">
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
                        className="group mt-2.5 inline-flex cursor-pointer items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                      >
                        输入与输出说明
                        <ChevronDown
                          aria-hidden="true"
                          className="size-3.5 transition-transform duration-(--ui-duration) group-data-[state=open]:rotate-180"
                        />
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <dl className="mt-2.5 space-y-1.5 border-t border-hair pt-2.5 text-xs text-muted-foreground">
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

        {running && <AdminCallout tone="info">回复生成中，结束后可保存配置。</AdminCallout>}
        {error && <AdminCallout tone="error">{error}</AdminCallout>}
        {message && <AdminCallout tone="ok">{message}</AdminCallout>}
      </form>
    </SideDrawer>
  )
}
