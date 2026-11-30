'use client'

import type { UseChatHelpers } from '@ai-sdk/react'
import type { DraftImagePlacement, DraftImages } from './ai-image-tool-message'
import type { DraftSaveState } from './ai-tool-message'
import type { AiAgentDto, AiAgentMessage, AiToolDto, AiToolId } from '@/lib/ai-agent'
import type { AiImageAsset } from '@/lib/ai-images'
import type { GeneratedPostDraft } from '@/lib/post-draft'
import * as Form from '@radix-ui/react-form'
import { Avatar, Box, Callout, Flex, Grid, ScrollArea, Text } from '@radix-ui/themes'
import { ArrowDown, ArrowRight, ArrowUp, Check, Copy, FileText, ImageIcon, Sparkles, Square, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isAiModelError, MAX_AI_MESSAGE_LENGTH, MAX_AI_MESSAGES } from '@/lib/ai-agent'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { ShinyText } from '../ui/shiny-text'
import { Textarea } from '../ui/textarea'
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

function hasVisibleAssistantPart(parts: AiAgentMessage['parts']): boolean {
  return parts.some(
    (part) =>
      (part.type === 'text' && part.text.trim().length > 0) ||
      part.type === 'tool-article-summary' ||
      part.type === 'tool-post-draft' ||
      part.type === 'tool-generate-image' ||
      isPostToolPart(part),
  )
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
      // 忽略剪贴板权限拒绝
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={copied ? '已复制' : '复制消息'}
      title={copied ? '已复制' : '复制消息'}
      className={cn(
        'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-opacity duration-(--ui-duration) hover:bg-muted/70 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        copied ? 'text-primary opacity-100' : 'opacity-0 group-hover/bubble:opacity-100',
      )}
    >
      {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
    </button>
  )
}

function ThinkingBubble({ label }: { label: string }) {
  return (
    <Box className="relative isolate overflow-hidden rounded-2xl rounded-tl-sm border border-hair bg-card/95 px-4 py-2.5 shadow-[var(--surface-shadow)] ring-1 ring-inset ring-white/50 dark:bg-[color-mix(in_oklch,hsl(var(--card))_94%,hsl(var(--foreground))_3%)] dark:ring-white/[0.04]">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,color-mix(in_oklch,hsl(var(--primary))_34%,transparent)_0%,transparent_75%)]"
      />
      <Flex align="center" gap="2">
        <span aria-hidden="true" className="inline-flex items-center gap-1">
          <span className="size-1.5 animate-pulse rounded-full bg-primary/75 [animation-delay:0ms] motion-reduce:animate-none" />
          <span className="size-1.5 animate-pulse rounded-full bg-primary/55 [animation-delay:180ms] motion-reduce:animate-none" />
          <span className="size-1.5 animate-pulse rounded-full bg-primary/35 [animation-delay:360ms] motion-reduce:animate-none" />
        </span>
        <ShinyText className="text-sm leading-6">{label}</ShinyText>
      </Flex>
    </Box>
  )
}

/** 文章 Agent 的对话视图与输入区。 */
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
  agent: AiAgentDto
  tools: AiToolDto[]
  chat: UseChatHelpers<AiAgentMessage>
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
  const running = chat.status === 'submitted' || chat.status === 'streaming'
  const viewport = useRef<HTMLDivElement>(null)
  const messageInputRef = useRef<HTMLTextAreaElement>(null)
  const atBottom = useRef(true)
  const [showLatest, setShowLatest] = useState(false)
  const composing = useRef(false)
  const error = chat.error ? getAiChatError(chat.error) : null
  const limitReached = chat.messages.length >= MAX_AI_MESSAGES - 1
  const quickTasks = agent.toolIds.filter(isQuickTask)
  const previousParts = [...chat.messages].reverse().find((message) => message.role === 'user')?.parts ?? []
  const previousInput = previousParts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n')

  useEffect(() => {
    const target = viewport.current
    if (target && atBottom.current) target.scrollTop = target.scrollHeight
  }, [chat.messages])

  function scrollLatest() {
    const target = viewport.current
    if (target) target.scrollTop = target.scrollHeight
    atBottom.current = true
    setShowLatest(false)
  }

  function handleSelectTask(toolId: AiQuickTaskId) {
    const next = selectedTask === toolId ? null : toolId
    onSelectTask(next)
    if (next) {
      requestAnimationFrame(() => {
        messageInputRef.current?.focus()
      })
    }
  }

  const draftTargets = chat.messages.flatMap((message) =>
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
      const status = saves[key]?.status
      return status === 'saving' || status === 'saved' || status === 'unknown'
        ? []
        : [{ key, title: part.output.draft.title }]
    }),
  )
  const SelectedTaskIcon = selectedTask ? TASK_COPY[selectedTask].icon : null
  const activePlaceholder = selectedTask
    ? TASK_COPY[selectedTask].placeholder
    : '输入文章标题、要改的内容，或选择下方快捷任务…'

  const lastMessage = chat.messages[chat.messages.length - 1]
  const showStandalonePending = running && lastMessage?.role !== 'assistant'

  return (
    <Box className="w-full min-w-0 overflow-hidden rounded-xl border border-hair bg-card/88">
      {/* 对话消息视口 */}
      <ScrollArea
        ref={viewport}
        type="auto"
        scrollbars="vertical"
        className="h-[min(58dvh,40rem)] min-h-72 w-full min-w-0 max-w-full [&_[data-radix-scroll-area-viewport]>div]:!block [&_[data-radix-scroll-area-viewport]>div]:!w-full [&_[data-radix-scroll-area-viewport]>div]:!min-w-0 [&_[data-radix-scroll-area-viewport]>div]:!max-w-full"
        onScroll={(event) => {
          const target = event.currentTarget
          atBottom.current = target.scrollHeight - target.scrollTop - target.clientHeight < 80
          setShowLatest(!atBottom.current)
        }}
        aria-label="与文章 Agent 的对话"
        tabIndex={0}
      >
        <Flex direction="column" gap="4" className="w-full min-w-0 max-w-full px-4 py-5 pb-6 sm:px-6">
          {chat.messages.length === 0 &&
            (!modelReady ? (
              <Flex direction="column" align="center" justify="center" gap="4" className="min-h-64 py-8 text-center">
                <Flex direction="column" align="center" gap="2" className="max-w-md">
                  <Text size="4" weight="medium" className="font-serif">
                    先配置默认模型
                  </Text>
                  <Text size="2" color="gray" className="leading-relaxed">
                    模型启用后，可在这里查找和编辑文章、生成摘要或配图。
                  </Text>
                </Flex>
                <Button onClick={onOpenModels}>
                  前往模型配置
                  <ArrowRight aria-hidden="true" />
                </Button>
              </Flex>
            ) : (
              <Flex direction="column" align="center" justify="center" gap="5" className="min-h-64 py-6">
                <Flex direction="column" align="center" gap="2" className="text-center">
                  <Avatar src={agent.avatar} fallback="写" size="4" radius="full" alt={agent.name} />
                  <Text size="4" weight="medium" className="font-serif">
                    你想处理哪篇文章？
                  </Text>
                </Flex>
                {quickTasks.length > 0 && (
                  <Grid columns={{ initial: '1', sm: '2' }} gap="3" className="w-full max-w-xl">
                    {quickTasks.map((id) => {
                      const copy = TASK_COPY[id]
                      const Icon = copy.icon
                      const selected = selectedTask === id
                      return (
                        <button
                          key={id}
                          type="button"
                          disabled={running}
                          onClick={() => handleSelectTask(id)}
                          className={cn(
                            'flex w-full flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
                            selected
                              ? 'border-primary/60 bg-primary/8'
                              : 'border-border/80 bg-background/80 hover:border-primary/40 hover:bg-background',
                          )}
                        >
                          <Flex align="center" gap="2">
                            <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
                            <Text size="2" weight="medium">
                              {copy.label}
                            </Text>
                          </Flex>
                          <Text size="1" color="gray" className="leading-relaxed">
                            {copy.description}
                          </Text>
                        </button>
                      )
                    })}
                  </Grid>
                )}
              </Flex>
            ))}

          {chat.messages.map((message, messageIndex) => {
            const isUser = message.role === 'user'
            if (isUser) {
              const userTextParts = message.parts.filter(
                (part): part is Extract<typeof part, { type: 'text' }> =>
                  part.type === 'text' && part.text.trim().length > 0,
              )
              if (userTextParts.length === 0) return null
              return (
                <Flex key={message.id} justify="end" align="start" gap="3" className="w-full min-w-0">
                  <Flex direction="column" align="end" gap="2" className="min-w-0 max-w-[82%] sm:max-w-[72%]">
                    {userTextParts.map((part, partIndex) => (
                      <Flex
                        key={`${message.id}-text-${partIndex}`}
                        align="end"
                        gap="1"
                        className="group/bubble max-w-full"
                      >
                        <CopyBubbleButton text={part.text} />
                        <Box className="relative isolate max-w-full overflow-hidden rounded-2xl rounded-tr-sm bg-[linear-gradient(155deg,hsl(var(--primary))_0%,color-mix(in_oklch,hsl(var(--primary))_82%,black)_100%)] px-4 py-2.5 text-primary-foreground shadow-[0_6px_18px_-6px_color-mix(in_oklch,hsl(var(--primary))_48%,transparent)] ring-1 ring-inset ring-white/15 dark:border dark:border-primary/30 dark:bg-[linear-gradient(155deg,color-mix(in_oklch,hsl(var(--primary))_24%,hsl(var(--card)))_0%,color-mix(in_oklch,hsl(var(--primary))_13%,hsl(var(--background)))_100%)] dark:text-foreground dark:shadow-[0_8px_22px_-8px_rgba(0,0,0,0.55)] dark:ring-white/[0.06]">
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent_12%,rgba(255,255,255,0.28)_55%,transparent_96%)] dark:bg-[linear-gradient(90deg,transparent_12%,color-mix(in_oklch,hsl(var(--primary))_42%,transparent)_55%,transparent_96%)]"
                          />
                          <Text
                            as="p"
                            size="2"
                            className="leading-6 whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                          >
                            {part.text}
                          </Text>
                        </Box>
                      </Flex>
                    ))}
                  </Flex>
                  <Avatar
                    fallback="你"
                    size="2"
                    radius="full"
                    color="jade"
                    className="mt-0.5 shrink-0 ring-1 ring-hair shadow-xs"
                  />
                </Flex>
              )
            }

            const isLast = messageIndex === chat.messages.length - 1
            const hasVisible = hasVisibleAssistantPart(message.parts)
            const showInlinePending = isLast && running && !hasVisible
            if (!hasVisible && !showInlinePending) return null

            return (
              <Flex key={message.id} justify="start" align="start" gap="3" className="w-full min-w-0">
                <Avatar
                  src={agent.avatar}
                  fallback="写"
                  size="2"
                  radius="full"
                  alt={agent.name}
                  className="mt-0.5 shrink-0 ring-1 ring-hair shadow-xs"
                />
                <Flex direction="column" align="start" gap="2" className="min-w-0 flex-1 max-w-[86%] sm:max-w-[78%]">
                  {showInlinePending ? (
                    <ThinkingBubble label={chat.status === 'submitted' ? '正在连接文章 Agent…' : '正在思考…'} />
                  ) : (
                    message.parts.map((part, partIndex) => {
                      if (part.type === 'text' && part.text.trim().length > 0) {
                        return (
                          <Flex
                            key={`${message.id}-text-${partIndex}`}
                            align="end"
                            gap="1"
                            className="group/bubble max-w-full"
                          >
                            <Box className="relative isolate max-w-full overflow-hidden rounded-2xl rounded-tl-sm border border-hair bg-card/95 px-4 py-3 shadow-[var(--surface-shadow)] ring-1 ring-inset ring-white/50 dark:bg-[color-mix(in_oklch,hsl(var(--card))_94%,hsl(var(--foreground))_3%)] dark:ring-white/[0.04]">
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-16 bg-[linear-gradient(180deg,color-mix(in_oklch,hsl(var(--primary))_4.5%,transparent)_0%,transparent_100%)] dark:bg-[linear-gradient(180deg,color-mix(in_oklch,hsl(var(--primary))_6.5%,transparent)_0%,transparent_100%)]"
                              />
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,color-mix(in_oklch,hsl(var(--primary))_32%,transparent)_0%,transparent_72%)]"
                              />
                              <Text
                                as="p"
                                size="2"
                                className="leading-7 whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                              >
                                {part.text}
                              </Text>
                            </Box>
                            <CopyBubbleButton text={part.text} />
                          </Flex>
                        )
                      }
                      if (part.type === 'tool-generate-image') {
                        return (
                          <Box key={part.toolCallId} className="w-full min-w-0">
                            <AiImageToolMessage
                              part={part}
                              active={chat.status === 'streaming' && isLast}
                              draftTargets={draftTargets}
                              draftImages={draftImages}
                              onToggle={onToggleImage}
                              onOpenImages={onOpenImages}
                            />
                          </Box>
                        )
                      }
                      if (isPostToolPart(part)) {
                        return (
                          <AiPostToolMessage
                            key={part.toolCallId}
                            part={part}
                            active={chat.status === 'streaming' && isLast}
                          />
                        )
                      }
                      if (part.type === 'tool-article-summary' || part.type === 'tool-post-draft') {
                        const key = `${message.id}:${part.toolCallId}`
                        return (
                          <Box key={key} className="w-full min-w-0">
                            <AiToolMessage
                              part={part}
                              tools={tools}
                              active={chat.status === 'streaming' && isLast}
                              images={draftImages[key]}
                              saveState={saves[key]}
                              onSlugChange={(slug) => onSlugChange(key, slug)}
                              onSave={(draft, slug) => onSave(key, draft, slug)}
                            />
                          </Box>
                        )
                      }
                      return null
                    })
                  )}
                </Flex>
              </Flex>
            )
          })}

          {showStandalonePending && (
            <Flex justify="start" align="start" gap="3" className="w-full min-w-0">
              <Avatar
                src={agent.avatar}
                fallback="写"
                size="2"
                radius="full"
                alt={agent.name}
                className="mt-0.5 shrink-0 ring-1 ring-hair shadow-xs"
              />
              <ThinkingBubble label="正在连接文章 Agent…" />
            </Flex>
          )}
        </Flex>
      </ScrollArea>

      {/* 底部输入区 */}
      <Box className="border-t border-border/80 bg-background/70 px-4 py-3.5 sm:px-5">
        {showLatest && (
          <Flex justify="center" mb="3">
            <Button variant="outline" size="sm" onClick={scrollLatest}>
              <ArrowDown aria-hidden="true" />
              回到最新消息
            </Button>
          </Flex>
        )}
        {!modelReady && chat.messages.length > 0 && (
          <Callout.Root color="amber" mb="3">
            <Callout.Text>
              当前模型未就绪，暂时无法继续发送。
              <Button variant="link" className="ml-1 h-auto px-1 py-0" onClick={onOpenModels}>
                前往模型配置
              </Button>
            </Callout.Text>
          </Callout.Root>
        )}
        {error && (
          <Callout.Root color="red" mb="3" role="alert">
            <Callout.Text>
              {error.message}
              {previousInput && (
                <Button
                  variant="link"
                  className="ml-1 h-auto px-1 py-0"
                  disabled={Boolean(input.trim())}
                  onClick={() => onInputChange(previousInput)}
                >
                  取回上条输入
                </Button>
              )}
              {isAiModelError(error.code) && (
                <Button variant="link" className="ml-1 h-auto px-1 py-0" onClick={onOpenModels}>
                  检查模型配置
                </Button>
              )}
            </Callout.Text>
          </Callout.Root>
        )}
        {limitReached && (
          <Callout.Root color="amber" mb="3">
            <Callout.Text>本次对话已达到消息上限，请点击右上角「新建对话」继续。</Callout.Text>
          </Callout.Root>
        )}

        <Form.Root
          onSubmit={(event) => {
            event.preventDefault()
            onSend()
          }}
        >
          <Form.Field name="message">
            <Flex direction="column" gap="3">
              {/* 当前选中的任务模式标签 */}
              {selectedTask && (
                <Flex align="center" gap="2" wrap="wrap">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                    {SelectedTaskIcon && <SelectedTaskIcon aria-hidden="true" className="size-3.5" />}
                    当前任务：{TASK_COPY[selectedTask].label}
                    <button
                      type="button"
                      aria-label="取消当前任务"
                      onClick={() => onSelectTask(null)}
                      className="ml-0.5 rounded-full p-0.5 hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <X aria-hidden="true" className="size-3" />
                    </button>
                  </span>
                </Flex>
              )}

              <Form.Label className="sr-only" htmlFor="ai-article-message">
                消息
              </Form.Label>
              <Form.Control asChild>
                <Textarea
                  ref={messageInputRef}
                  id="ai-article-message"
                  value={input}
                  maxLength={MAX_AI_MESSAGE_LENGTH}
                  rows={3}
                  disabled={!modelReady}
                  className="min-h-24 resize-y [field-sizing:fixed]"
                  placeholder={modelReady ? activePlaceholder : '请先完成默认模型配置'}
                  aria-describedby="ai-message-limit"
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
                      onSend()
                    }
                  }}
                />
              </Form.Control>

              <Flex justify="between" align="center" gap="2" wrap="wrap">
                <Flex align="center" gap="2" wrap="wrap" className="min-w-0">
                  {quickTasks.map((id) => {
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
                  <Box aria-live="polite" aria-atomic="true" className="min-w-0">
                    {running ? (
                      <ShinyText className="text-xs">正在回复，可随时停止</ShinyText>
                    ) : notice ? (
                      <Text size="1" color="gray">
                        {notice}
                      </Text>
                    ) : null}
                  </Box>
                </Flex>

                <Flex align="center" gap="3" wrap="wrap" className="ml-auto">
                  <Text id="ai-message-limit" size="1" color="gray" className="font-mono tabular-nums">
                    ⌘ / Ctrl + Enter 发送
                    {input.length > 0 ? ` · ${input.length} / ${MAX_AI_MESSAGE_LENGTH}` : ''}
                  </Text>
                  {running ? (
                    <Button variant="outline" size="sm" onClick={onStop}>
                      <Square aria-hidden="true" />
                      停止生成
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      size="sm"
                      disabled={!input.trim() || !modelReady || configurationBusy || limitReached}
                    >
                      <ArrowUp aria-hidden="true" />
                      发送
                    </Button>
                  )}
                </Flex>
              </Flex>
            </Flex>
          </Form.Field>
        </Form.Root>
      </Box>
    </Box>
  )
}
