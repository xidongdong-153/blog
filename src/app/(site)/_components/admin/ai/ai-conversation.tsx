'use client'

import type { UseChatHelpers } from '@ai-sdk/react'
import type { DraftImagePlacement, DraftImages } from './ai-image-tool-message'
import type { DraftSaveState } from './ai-tool-message'
import type { AiToolId, ArticleAgentDto, ArticleAgentMessage, ArticleToolDto } from '@/lib/ai-article-agent'
import type { AiImageAsset } from '@/lib/assets'
import type { GeneratedPostDraft } from '@/lib/post-draft'
import { ArrowRight, FileText, ImageIcon, Sparkles, X } from 'lucide-react'
import { useRef } from 'react'
import { isAiModelError, MAX_AI_MESSAGE_LENGTH, MAX_AI_MESSAGES } from '@/lib/ai-agent'
import { cn } from '@/lib/utils'
import { AgentComposer } from '../../ai/agent-composer'
import { AgentConversation } from '../../ai/agent-conversation'
import { AiAvatar } from '../../ai/ai-avatar'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { getAiChatError } from './ai-chat-errors'
import { AiImageToolMessage } from './ai-image-tool-message'
import { AiPostToolMessage, isPostToolPart } from './ai-post-tool-message'
import { AiToolMessage } from './ai-tool-message'

const TASK_COPY = {
  'post-list': {
    icon: FileText,
    label: '查找文章',
    description: '按标题、地址或发布状态查找文章',
    placeholder: '输入文章标题、slug 或搜索条件…',
  },
  'generate-image': {
    icon: ImageIcon,
    label: '生成图片',
    description: '为文章配封面或插图，也可以单独创作一张图片',
    placeholder: '描述画面、风格或要配图的段落…',
  },
  'post-draft': {
    icon: FileText,
    label: '生成文章初稿',
    description: '从选题或大纲生成可审阅的初稿',
    placeholder: '描述文章选题、核心观点或大纲要点…',
  },
  'article-summary': {
    icon: Sparkles,
    label: '生成文章摘要',
    description: '输入文章标题、slug 或粘贴正文',
    placeholder: '指定文章，或粘贴需要提炼摘要的正文…',
  },
} satisfies Partial<
  Record<AiToolId, { icon: typeof FileText; label: string; description: string; placeholder: string }>
>

export type AiQuickTaskId = keyof typeof TASK_COPY

function isQuickTask(id: AiToolId): id is AiQuickTaskId {
  return Object.hasOwn(TASK_COPY, id)
}

/** 将文章助手的快捷任务、配置提示和工具卡片接入通用对话界面。 */
export function AiConversation({
  agent,
  tools,
  chat,
  input,
  selectedTask,
  onSelectTask,
  onInputChange,
  onSend,
  onStop,
  onOpenModels,
  onOpenImages,
  draftImages,
  onToggleImage,
  modelReady,
  configurationBusy,
  notice,
  saves,
  onSave,
  onSlugChange,
}: {
  agent: ArticleAgentDto
  tools: ArticleToolDto[]
  chat: UseChatHelpers<ArticleAgentMessage>
  input: string
  selectedTask: AiQuickTaskId | null
  onSelectTask: (task: AiQuickTaskId | null) => void
  onInputChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  onOpenModels: () => void
  onOpenImages: () => void
  draftImages: Record<string, DraftImages>
  onToggleImage: (key: string, image: AiImageAsset, placement: DraftImagePlacement) => void
  modelReady: boolean
  configurationBusy: boolean
  notice: string
  saves: Record<string, DraftSaveState>
  onSave: (key: string, draft: GeneratedPostDraft, slug: string) => void
  onSlugChange: (key: string, slug: string) => void
}) {
  const { messages, status } = chat
  const running = status === 'submitted' || status === 'streaming'
  const messageInputRef = useRef<HTMLTextAreaElement>(null)
  const error = chat.error ? getAiChatError(chat.error) : null
  const limitReached = messages.length >= MAX_AI_MESSAGES - 1
  const quickTasks = agent.toolIds.filter(isQuickTask)
  const task = selectedTask ? TASK_COPY[selectedTask] : null
  const SelectedTaskIcon = task?.icon
  const previousMessage = error ? messages.findLast((message) => message.role === 'user') : undefined
  const previousParts = previousMessage?.parts ?? []
  const previousInput = previousParts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n')

  function handleSelectTask(toolId: AiQuickTaskId) {
    const next = selectedTask === toolId ? null : toolId
    onSelectTask(next)
    if (next) requestAnimationFrame(() => messageInputRef.current?.focus())
  }

  const draftTargets = messages.flatMap((message) =>
    message.parts.flatMap((part) => {
      if (
        part.type !== 'tool-post-draft' ||
        part.state !== 'output-available' ||
        part.preliminary ||
        !part.output?.draft?.title
      ) {
        return []
      }
      const key = `${message.id}:${part.toolCallId}`
      const saveStatus = saves[key]?.status
      return saveStatus === 'saving' || saveStatus === 'saved' || saveStatus === 'unknown'
        ? []
        : [{ key, title: part.output.draft.title }]
    }),
  )

  const emptyState = !modelReady ? (
    <div className="flex min-h-64 flex-col items-center justify-center gap-4 py-8 text-center">
      <div className="flex max-w-md flex-col items-center gap-2">
        <h3 className="text-base font-semibold tracking-tight text-foreground">先配置默认模型</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">
          模型启用后，可在这里查找和编辑文章、生成摘要或配图。
        </p>
      </div>
      <Button size="sm" onClick={onOpenModels}>
        前往模型配置
        <ArrowRight aria-hidden="true" />
      </Button>
    </div>
  ) : (
    <div className="flex min-h-64 flex-col items-center justify-center gap-5 py-6">
      <div className="flex flex-col items-center gap-2.5 text-center">
        <AiAvatar src={agent.avatar} alt={agent.name} fallback="写" size="lg" />
        <h3 className="text-base font-semibold tracking-tight text-foreground">你想处理哪篇文章？</h3>
      </div>
      {quickTasks.length > 0 && (
        <div className="grid w-full max-w-xl grid-cols-1 gap-3 sm:grid-cols-2">
          {quickTasks.map((id) => {
            const copy = TASK_COPY[id]
            const Icon = copy.icon
            const selected = selectedTask === id
            return (
              <button
                key={id}
                type="button"
                disabled={running}
                aria-pressed={selected}
                onClick={() => handleSelectTask(id)}
                className={cn(
                  'flex w-full cursor-pointer flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
                  selected
                    ? 'border-primary/60 bg-primary/8'
                    : 'border-hair bg-muted/30 hover:border-primary/40 hover:bg-muted/55',
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
                  <span className="text-sm font-medium text-foreground">{copy.label}</span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{copy.description}</p>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )

  return (
    <AgentConversation
      messages={messages}
      running={running}
      label="与文章 Agent 的对话"
      assistantAvatar={<AiAvatar src={agent.avatar} alt={agent.name} fallback="写" className="mt-0.5" />}
      pendingLabels={{
        connecting: '正在连接文章 Agent…',
        streaming: status === 'submitted' ? '正在连接文章 Agent…' : '正在思考…',
      }}
      emptyState={emptyState}
      renderPart={(part, { message, isLast }) => {
        if (message.role !== 'assistant') return null
        const active = status === 'streaming' && isLast
        if (part.type === 'tool-generate-image') {
          return (
            <div className="w-full min-w-0">
              <AiImageToolMessage
                part={part}
                active={active}
                draftTargets={draftTargets}
                draftImages={draftImages}
                onToggle={onToggleImage}
                onOpenImages={onOpenImages}
              />
            </div>
          )
        }
        if (isPostToolPart(part)) return <AiPostToolMessage part={part} active={active} />
        if (part.type === 'tool-article-summary' || part.type === 'tool-post-draft') {
          const key = `${message.id}:${part.toolCallId}`
          return (
            <div className="w-full min-w-0">
              <AiToolMessage
                part={part}
                tools={tools}
                active={active}
                images={draftImages[key]}
                saveState={saves[key]}
                onSlugChange={(slug) => onSlugChange(key, slug)}
                onSave={(draft, slug) => onSave(key, draft, slug)}
              />
            </div>
          )
        }
        return null
      }}
      notices={
        <>
          {!modelReady && messages.length > 0 && (
            <AdminCallout tone="warn" className="mb-3">
              <span>当前模型未就绪，暂时无法继续发送。</span>
              <Button variant="link" size="sm" className="ml-1 h-auto px-1 py-0" onClick={onOpenModels}>
                前往模型配置
              </Button>
            </AdminCallout>
          )}
          {error && (
            <AdminCallout tone="error" className="mb-3">
              <span>{error.message}</span>
              {previousInput && (
                <Button
                  variant="link"
                  size="sm"
                  className="ml-1 h-auto px-1 py-0"
                  disabled={Boolean(input.trim())}
                  onClick={() => onInputChange(previousInput)}
                >
                  取回上条输入
                </Button>
              )}
              {isAiModelError(error.code) && (
                <Button variant="link" size="sm" className="ml-1 h-auto px-1 py-0" onClick={onOpenModels}>
                  检查模型配置
                </Button>
              )}
            </AdminCallout>
          )}
          {limitReached && (
            <AdminCallout tone="warn" className="mb-3">
              本次对话已达到消息上限，请点击右上角「新建对话」继续。
            </AdminCallout>
          )}
        </>
      }
    >
      <AgentComposer
        input={input}
        inputRef={messageInputRef}
        onInputChange={onInputChange}
        onSend={onSend}
        onStop={onStop}
        running={running}
        disabled={!modelReady}
        sendDisabled={configurationBusy || limitReached}
        maxLength={MAX_AI_MESSAGE_LENGTH}
        placeholder={
          modelReady ? (task?.placeholder ?? '输入文章标题、要改的内容，或选择下方快捷任务…') : '请先完成默认模型配置'
        }
        notice={notice}
        actions={quickTasks.map((id) => {
          const active = selectedTask === id
          const Icon = TASK_COPY[id].icon
          return (
            <Button
              key={id}
              variant={active ? 'secondary' : 'outline'}
              size="sm"
              disabled={running || !modelReady}
              aria-pressed={active}
              onClick={() => handleSelectTask(id)}
              className="h-8 gap-1.5 px-2.5 text-xs"
            >
              <Icon aria-hidden="true" className="size-3.5" />
              {TASK_COPY[id].label}
            </Button>
          )
        })}
      >
        {task && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
              {SelectedTaskIcon && <SelectedTaskIcon aria-hidden="true" className="size-3.5" />}
              当前任务：{task.label}
              <button
                type="button"
                aria-label="取消当前任务"
                onClick={() => onSelectTask(null)}
                className="ml-0.5 cursor-pointer rounded-full p-0.5 hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            </span>
          </div>
        )}
      </AgentComposer>
    </AgentConversation>
  )
}
