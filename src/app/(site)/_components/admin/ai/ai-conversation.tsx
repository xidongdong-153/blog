'use client'

import type { AiCapabilitySection } from './ai-capability-directory'
import type { AiQuickTaskId, useAiSession } from './use-ai-session'
import type { AiToolId, ArticleToolDto, SiteAiAgentDto } from '@/lib/ai-article-agent'
import type { AiTextModelDto } from '@/server/modules/ai/text-model/summary-config.types'
import { ArrowRight } from 'lucide-react'
import { useRef, useState } from 'react'
import { isAiModelError, MAX_AI_MESSAGES } from '@/lib/ai-agent'
import { WEB_SEARCH_TOOL_NAME } from '@/lib/ai-capability-tools'
import { AgentComposer } from '../../ai/agent-composer'
import { AgentConversation } from '../../ai/agent-conversation'
import { AiAvatar } from '../../ai/ai-avatar'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { AiCapabilityToolMessage, isCapabilityToolPart } from './ai-capability-tool-message'
import { AiCatalogPagination } from './ai-catalog-controls'
import { getAiChatError } from './ai-chat-errors'
import { AiImageToolMessage } from './ai-image-tool-message'
import { AiPostToolMessage, isPostToolPart } from './ai-post-tool-message'
import { AiToolMessage } from './ai-tool-message'
import { isReadyTextModel } from './use-ai-session'

const quickTaskCopy = {
  'post-list': { label: '查找文章', placeholder: '输入文章标题、slug 或搜索条件…' },
  'generate-image': { label: '生成图片', placeholder: '描述画面、风格或要配图的段落…' },
  'post-draft': { label: '生成文章初稿', placeholder: '描述文章选题、核心观点或大纲要点…' },
  'article-summary': { label: '生成文章摘要', placeholder: '指定文章，或粘贴需要提炼摘要的正文…' },
  [WEB_SEARCH_TOOL_NAME]: { label: '联网搜索', placeholder: '输入要搜索的问题…' },
} satisfies Record<AiQuickTaskId, { label: string; placeholder: string }>

function isQuickTask(id: AiToolId): id is AiQuickTaskId & AiToolId {
  return Object.hasOwn(quickTaskCopy, id)
}

const exampleWithArticleSearch = '找出最近发布的 3 篇文章，列出标题和链接。'
const generalExamples = ['帮我把下面的问题拆成可执行的步骤。\n\n', '请提炼以下内容的要点。\n\n']

/** 临时会话内选择 Agent 和模型，并展示回复、工具产物与配置变更。 */
export function AiConversation({
  active,
  session,
  agents,
  models,
  tools,
  imageReady,
  webSearchAvailable,
  onSelectAgent,
  onOpenAgent,
  onOpenModel,
  onOpenCapabilities,
  onClear,
}: {
  active: boolean
  session: ReturnType<typeof useAiSession>
  agents: SiteAiAgentDto[]
  models: AiTextModelDto[]
  tools: ArticleToolDto[]
  imageReady: boolean
  webSearchAvailable: boolean
  onSelectAgent: (agent: SiteAiAgentDto, trigger?: HTMLElement | null) => void
  onOpenAgent: (id?: string) => void
  onOpenModel: (id?: string) => void
  onOpenCapabilities: (section?: AiCapabilitySection) => void
  onClear: (trigger: HTMLElement) => void
}) {
  const { agent, agentId, agentModel, model, modelReady, modelOverride, running, chat, input } = session
  const { messages, status } = chat
  const agentSelect = useRef<HTMLButtonElement>(null)
  const messageInput = useRef<HTMLTextAreaElement>(null)
  const error = chat.error ? getAiChatError(chat.error) : null
  const limitReached = messages.length >= MAX_AI_MESSAGES - 1
  const quickTasks: AiQuickTaskId[] = agent?.toolIds.filter(isQuickTask) ?? []
  if (agent?.webSearchEnabled) quickTasks.push(WEB_SEARCH_TOOL_NAME)
  const selectedTask = session.task ? quickTaskCopy[session.task] : null
  const agentName = agent?.name ?? (agentId ? 'Agent 已删除' : '选择 Agent')
  const modelName =
    modelOverride === null
      ? agentModel
        ? `跟随 Agent · ${agentModel.name}`
        : '跟随 Agent'
      : model
        ? `${model.name} · 临时覆盖`
        : '临时模型已删除'
  const problem = !agent
    ? { text: agentId ? '当前 Agent 已删除，请选择其他 Agent。' : '请先选择 Agent。', action: '前往 Agent 管理' }
    : !model
      ? {
          text: modelOverride ? '会话选用的模型已删除，请切换模型。' : '尚未配置可用文本模型。',
          action: '前往模型配置',
        }
      : !model.masterKeyAvailable
        ? { text: '服务端未配置凭据加密主密钥。', action: '检查模型配置' }
        : !model.hasCredential
          ? { text: '当前模型尚未填写 API Key。', action: '前往模型配置' }
          : model.status === 'needs_check'
            ? { text: '当前模型待验证，通过连通性验证后可发送消息。', action: '前往验证' }
            : null
  const openCurrentModel = () => onOpenModel(model?.id)
  const openProblem = () => (agent ? openCurrentModel() : onOpenAgent())
  const examples = quickTasks.includes('post-list') ? [exampleWithArticleSearch, generalExamples[0]] : generalExamples

  function prefill(text: string) {
    if (input.trim()) return
    session.setInput(text)
    session.setSelectedTask(null)
    messageInput.current?.focus()
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="grid min-w-0 grid-cols-2 items-center gap-x-2 gap-y-1.5 border-b border-hair pb-2.5 sm:flex">
        <Select
          value={agentId}
          disabled={session.cannotReset || !agents.length}
          onValueChange={(id) => {
            const next = agents.find((item) => item.id === id)
            if (next) onSelectAgent(next, agentSelect.current)
          }}
        >
          <SelectTrigger
            ref={agentSelect}
            aria-label="会话 Agent"
            title={agentName}
            className="w-full min-w-0 sm:max-w-56 sm:flex-1"
          >
            <SelectValue placeholder="选择 Agent">{agentName}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {agentId && !agent && (
              <SelectItem value={agentId} disabled>
                Agent 已删除
              </SelectItem>
            )}
            {agents.map((item) => (
              <SelectItem key={item.id} value={item.id} className="[overflow-wrap:anywhere]">
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={modelOverride === null ? 'follow' : `model:${modelOverride}`}
          disabled={running || !agent}
          onValueChange={(value) => session.selectModel(value === 'follow' ? null : value.slice('model:'.length))}
        >
          <SelectTrigger
            aria-label="会话模型"
            title={model ? `${modelName} (${model.modelId})` : modelName}
            className="w-full min-w-0 sm:max-w-72 sm:flex-[1.3]"
          >
            <SelectValue>{modelName}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="follow" className="[overflow-wrap:anywhere]">
              {agentModel ? `跟随 Agent · ${agentModel.name}` : '跟随 Agent'}
            </SelectItem>
            {modelOverride && !isReadyTextModel(model) && (
              <SelectItem value={`model:${modelOverride}`} disabled className="[overflow-wrap:anywhere]">
                {model ? `${model.name} · 暂不可用` : '临时模型已删除'}
              </SelectItem>
            )}
            {models.filter(isReadyTextModel).map((item) => (
              <SelectItem
                key={item.id}
                value={`model:${item.id}`}
                title={item.modelId}
                className="[overflow-wrap:anywhere]"
              >
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {agent && (
          <Button
            variant="ghost"
            onClick={() => onOpenAgent(agent.id)}
            className="min-h-11 shrink-0 justify-self-start px-2.5"
          >
            编辑 Agent
          </Button>
        )}
        <div className="col-start-2 flex shrink-0 items-center justify-end gap-1.5 sm:ml-auto sm:gap-2">
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {messages.length > 0 && (
              <span
                className="font-mono tabular-nums"
                aria-label={`${messages.length} 条消息，最多 ${MAX_AI_MESSAGES} 条`}
              >
                {messages.length}/{MAX_AI_MESSAGES}
              </span>
            )}
            <span>刷新即清空</span>
          </p>
          <Button
            variant="ghost"
            disabled={!session.hasContent || session.cannotReset}
            onClick={(event) => onClear(event.currentTarget)}
            className="min-h-11 shrink-0 px-2.5 text-muted-foreground"
          >
            清空
          </Button>
        </div>
      </div>

      <AgentConversation
        key={chat.id}
        active={active}
        messages={messages}
        running={running}
        label={`与${agent?.name ?? ' Agent '}的对话`}
        assistantAvatar={
          <AiAvatar
            src={agent?.avatar}
            alt={agent?.name ?? ''}
            fallback={agent?.name.slice(0, 1) || 'AI'}
            className="mt-0.5"
          />
        }
        pendingLabels={{
          connecting: '正在准备会话…',
          streaming: status === 'submitted' ? '正在准备会话…' : '正在思考…',
        }}
        emptyState={
          problem ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center">
              <p className="text-sm text-foreground">{problem.text}</p>
              <Button onClick={openProblem} className="min-h-11">
                {problem.action}
                <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 py-8 text-center">
              {agent?.description && (
                <p className="max-w-prose text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                  {agent.description}
                </p>
              )}
              {!input.trim() && (
                <div className="flex max-w-md flex-col items-start divide-y divide-hair">
                  {examples.map((example) => (
                    <Button
                      variant="ghost"
                      key={example}
                      onClick={() => prefill(example)}
                      className="min-h-11 w-full justify-start px-2.5 text-left whitespace-normal text-muted-foreground"
                    >
                      {example.trim()}
                      <ArrowRight aria-hidden="true" />
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )
        }
        renderAfterMessage={(message) => (
          <>
            {message.role === 'assistant' && message.metadata?.capabilityWarnings?.length ? (
              <CapabilityWarnings warnings={message.metadata.capabilityWarnings} />
            ) : null}
            {session.markers
              .filter((marker) => marker.afterMessageId === message.id)
              .map((marker) => (
                <div
                  key={marker.id}
                  className="flex min-w-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-hair pt-2 text-xs text-muted-foreground [overflow-wrap:anywhere]"
                >
                  <span>{marker.label}</span>
                  {marker.canReset && (
                    <Button
                      variant="link"
                      size="sm"
                      disabled={session.cannotReset}
                      onClick={(event) => onClear(event.currentTarget)}
                      className="min-h-11 px-1"
                    >
                      清空重测
                    </Button>
                  )}
                </div>
              ))}
          </>
        )}
        renderPart={(part, { message, isLast }) => {
          if (message.role !== 'assistant') return null
          const runningPart = status === 'streaming' && isLast
          if (isCapabilityToolPart(part)) return <AiCapabilityToolMessage part={part} active={runningPart} />
          if (part.type === 'tool-generate-image') {
            return (
              <div className="w-full min-w-0">
                <AiImageToolMessage
                  part={part}
                  active={runningPart}
                  draftTargets={session.draftTargets}
                  draftImages={session.draftImages}
                  onToggle={session.toggleDraftImage}
                  onOpenImages={() => onOpenModel('images')}
                />
              </div>
            )
          }
          if (isPostToolPart(part)) return <AiPostToolMessage part={part} active={runningPart} />
          if (part.type === 'tool-article-summary' || part.type === 'tool-post-draft') {
            const key = `${message.id}:${part.toolCallId}`
            return (
              <div className="w-full min-w-0">
                <AiToolMessage
                  part={part}
                  tools={tools}
                  active={runningPart}
                  images={session.draftImages[key]}
                  saveState={session.saves[key]}
                  onSlugChange={(slug) => session.changeDraftSlug(key, slug)}
                  onSave={(draft, slug) => void session.saveDraft(key, draft, slug)}
                />
              </div>
            )
          }
          return null
        }}
        notices={
          <>
            {problem && messages.length > 0 && (
              <AdminCallout tone="warn" className="mb-2">
                {problem.text}
                <Button variant="link" size="sm" className="ml-1 px-1" onClick={openProblem}>
                  {problem.action}
                </Button>
              </AdminCallout>
            )}
            {error && (
              <AdminCallout tone="error" className="mb-2">
                {error.message}
                {session.lastInput && (
                  <Button
                    variant="link"
                    size="sm"
                    className="ml-1 px-1"
                    disabled={Boolean(input.trim())}
                    onClick={() => {
                      session.restoreLastInput()
                      messageInput.current?.focus()
                    }}
                  >
                    取回上条输入
                  </Button>
                )}
                {isAiModelError(error.code) && !problem && (
                  <Button variant="link" size="sm" className="ml-1 px-1" onClick={openCurrentModel}>
                    检查模型配置
                  </Button>
                )}
              </AdminCallout>
            )}
            {limitReached && (
              <AdminCallout tone="warn" className="mb-2">
                本次会话已达到消息上限，清空后可继续。
              </AdminCallout>
            )}
          </>
        }
      >
        <AgentComposer
          input={input}
          inputRef={messageInput}
          onInputChange={session.setInput}
          onSend={() => void session.send()}
          onStop={() => void chat.stop()}
          running={running}
          sendDisabled={!modelReady || limitReached || input.length > session.inputLimit}
          maxLength={session.inputLimit}
          placeholder={selectedTask?.placeholder ?? '输入消息…'}
          notice={error ? undefined : session.notice}
          actions={
            modelReady && quickTasks.length > 0
              ? quickTasks.map((id) => {
                  const selected = session.task === id
                  if (id === WEB_SEARCH_TOOL_NAME && !webSearchAvailable) {
                    return (
                      <Button
                        variant="link"
                        key={id}
                        onClick={() => onOpenCapabilities('search')}
                        className="min-h-11 px-2.5"
                      >
                        配置联网搜索
                      </Button>
                    )
                  }
                  if (id === 'generate-image' && !imageReady) {
                    return (
                      <Button variant="link" key={id} onClick={() => onOpenModel('images')} className="min-h-11 px-2.5">
                        配置生图模型
                      </Button>
                    )
                  }
                  return (
                    <Button
                      key={id}
                      variant={selected ? 'secondary' : 'ghost'}
                      size="sm"
                      disabled={running}
                      aria-pressed={selected}
                      onClick={() => {
                        session.setSelectedTask(selected ? null : id)
                        messageInput.current?.focus()
                      }}
                      className="min-h-11 px-2.5 text-xs"
                    >
                      {quickTaskCopy[id].label}
                    </Button>
                  )
                })
              : undefined
          }
        />
      </AgentConversation>
    </div>
  )
}

function CapabilityWarnings({ warnings }: { warnings: string[] }) {
  const [requestedPage, setRequestedPage] = useState(0)
  const messages = [...new Set(warnings)]
  const pageSize = 4
  const pageCount = Math.ceil(messages.length / pageSize)
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1))
  return (
    <AdminCallout tone="warn" title={pageCount > 1 ? `${messages.length} 条工具提示` : undefined}>
      <ul className="min-w-0 space-y-1 wrap-anywhere">
        {messages.slice(page * pageSize, (page + 1) * pageSize).map((warning) => (
          <li key={warning}>{warning}</li>
        ))}
      </ul>
      <AiCatalogPagination page={page} pageCount={pageCount} onChange={setRequestedPage} />
    </AdminCallout>
  )
}
