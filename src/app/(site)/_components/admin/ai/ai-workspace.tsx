'use client'

import type { AiQuickTaskId } from './ai-conversation'
import type { DraftImagePlacement, DraftImages } from './ai-image-tool-message'
import type { DraftSaveState } from './ai-tool-message'
import type { AiAgentConfigInput, AiAgentDto, AiAgentMessage, AiToolDto } from '@/lib/ai-agent'
import type { AiImageAsset, AiImageConfigDto } from '@/lib/ai-images'
import type { GeneratedPostDraft } from '@/lib/post-draft'
import type { ManagedPost } from '@/lib/posts'
import type { AiSummaryConfigDto } from '@/server/modules/ai/text-model/summary-config.types'
import { useChat } from '@ai-sdk/react'
import { Avatar, Badge, Box, Callout, Flex, Heading } from '@radix-ui/themes'
import { DefaultChatTransport } from 'ai'
import { Cpu, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useMemo, useRef, useState } from 'react'
import {
  AI_AGENT_ID,
  aiAgentConfigInputSchema,
  MAX_AI_MESSAGE_LENGTH,
  MAX_AI_MESSAGES,
  MAX_AI_REQUEST_BYTES,
} from '@/lib/ai-agent'
import { imageMarkdown, publicImageUrl } from '@/lib/ai-images'
import { ApiRequestError } from '@/lib/api-error'
import { generatedPostDraftSchema } from '@/lib/post-draft'
import { createEmptyPost, postInputSchema } from '@/lib/posts'
import { cn } from '@/lib/utils'
import { postRequest } from '../posts/post-api'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { AiAgentConfigPanel } from './ai-agent-config-panel'
import { fetchAiChat } from './ai-chat-errors'
import { AiConversation } from './ai-conversation'
import { AiImageWorkspace } from './ai-image-workspace'
import { aiRequest } from './ai-request'
import { AiSummarySettingsForm } from './ai-summary-settings-form'
import { useModelSettings } from './use-model-settings'

const ARTICLE_AGENT_PATH = `/agents/${AI_AGENT_ID}`

function buildTaskMessage(task: AiQuickTaskId | null, text: string): string {
  if (task === 'post-list') return `请按以下条件查找或列出文章：\n\n${text}`
  if (task === 'generate-image') return `请使用 generate-image 工具，按以下要求生成图片：\n\n${text}`
  if (task === 'post-draft') {
    return `请调用文章初稿 Tool，根据以下概述生成文章初稿：\n\n${text}`
  }
  if (task === 'article-summary') {
    return `请调用文章摘要 Tool，按以下要求为指定文章或正文生成摘要：\n\n${text}`
  }
  return text
}

/** 站长 AI 工作台，提供文章 Agent、默认模型配置和图片生成。 */
export function AiWorkspace({
  initialAgents,
  initialModelConfig,
  initialImageConfig,
  tools,
  defaultSystemPrompt,
  masterKeyAvailable,
}: {
  initialAgents: AiAgentDto[]
  initialModelConfig: AiSummaryConfigDto | null
  initialImageConfig: AiImageConfigDto | null
  tools: AiToolDto[]
  defaultSystemPrompt: string
  masterKeyAvailable: boolean
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab')
  const showingImages = tabParam === 'images'
  const tab = showingImages || tabParam === 'models' || tabParam === 'model' ? 'models' : 'agents'

  const [agent, setAgent] = useState(initialAgents.find((item) => item.id === AI_AGENT_ID) ?? null)
  const [configOpen, setConfigOpen] = useState(false)
  const [agentDraft, setAgentDraft] = useState<AiAgentConfigInput>({
    revision: agent?.revision ?? 0,
    modelConfigId: 'default',
    systemPrompt: agent?.systemPrompt ?? '',
    toolIds: agent?.toolIds ?? [],
  })
  const [modelConfig, setModelConfig] = useState(initialModelConfig)
  const model = useModelSettings({
    initialConfig: initialModelConfig,
    masterKeyAvailable,
    onConfigChange: setModelConfig,
  })
  const [agentSaving, setAgentSaving] = useState(false)
  const agentSavingRef = useRef(false)
  const [agentError, setAgentError] = useState('')
  const [agentMessage, setAgentMessage] = useState('')
  const [input, setInput] = useState('')
  const [selectedTask, setSelectedTask] = useState<AiQuickTaskId | null>(null)
  const [notice, setNotice] = useState('')
  const [session, setSession] = useState(0)
  const [clearOpen, setClearOpen] = useState(false)
  const clearTriggerRef = useRef<HTMLButtonElement | null>(null)
  const configTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [clearing, setClearing] = useState(false)
  const [saves, setSaves] = useState<Record<string, DraftSaveState>>({})
  const [draftImages, setDraftImages] = useState<Record<string, DraftImages>>({})
  const saveLocks = useRef(new Set<string>())
  const savedPosts = useRef(new Map<string, string>())
  const unknownSaves = useRef(new Set<string>())
  const sendLock = useRef(false)
  const runEpoch = useRef(0)

  const transport = useMemo(
    () => new DefaultChatTransport<AiAgentMessage>({ api: `/api/ai${ARTICLE_AGENT_PATH}/chat`, fetch: fetchAiChat }),
    [],
  )
  const chat = useChat<AiAgentMessage>({
    id: `${AI_AGENT_ID}-${session}`,
    transport,
    throttle: 60,
    onFinish: ({ isAbort, isDisconnect, isError }) => {
      setNotice(
        isAbort
          ? '已停止生成，保留已收到的内容。'
          : isDisconnect || isError
            ? '本次回复未完成，可调整消息后重新发送。'
            : '',
      )
    },
  })

  const running = chat.status === 'submitted' || chat.status === 'streaming'
  const modelReady = Boolean(
    modelConfig?.status === 'ready' && modelConfig.hasCredential && modelConfig.masterKeyAvailable,
  )
  const agentDirty = Boolean(
    agent &&
    (agentDraft.systemPrompt !== agent.systemPrompt ||
      agentDraft.toolIds.length !== agent.toolIds.length ||
      agentDraft.toolIds.some((id) => !agent.toolIds.includes(id))),
  )
  const configurationBusy = agentSaving || Boolean(model.operation)
  const effectiveSelectedTask = selectedTask && agent?.toolIds.includes(selectedTask) ? selectedTask : null

  function selectTab(value: string) {
    const url = new URL(window.location.href)
    if (value === 'models' || value === 'images') url.searchParams.set('tab', value)
    else url.searchParams.delete('tab')
    url.searchParams.delete('agent')
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  }

  async function send() {
    if (sendLock.current || running || clearing || configurationBusy || !modelReady || !input.trim()) return
    if (chat.messages.length >= MAX_AI_MESSAGES - 1) {
      setNotice('当前对话已达到消息上限，请新建对话后继续。')
      return
    }
    const rawText = input.trim()
    const payloadText = buildTaskMessage(effectiveSelectedTask, rawText)
    if (payloadText.length > MAX_AI_MESSAGE_LENGTH) {
      setNotice('消息过长，请精简后再发送。')
      return
    }
    if (
      new TextEncoder().encode(
        JSON.stringify({
          messages: [...chat.messages, { role: 'user', parts: [{ type: 'text', text: payloadText }] }],
        }),
      ).length >
      MAX_AI_REQUEST_BYTES - 1024
    ) {
      setNotice('本次对话上下文过长，请新建对话后重新发送。')
      return
    }
    sendLock.current = true
    const epoch = ++runEpoch.current
    setInput('')
    setSelectedTask(null)
    setNotice('')
    chat.clearError()
    try {
      await chat.sendMessage({ text: payloadText })
    } catch (cause) {
      if (runEpoch.current === epoch) setNotice(cause instanceof Error ? cause.message : '消息发送失败，请重新发送。')
    } finally {
      if (runEpoch.current === epoch) sendLock.current = false
    }
  }

  async function stop() {
    await chat.stop()
    sendLock.current = false
    setNotice('已停止生成，保留已收到的内容。')
  }

  async function clearConversation() {
    if (clearing || saveLocks.current.size > 0) return
    setClearing(true)
    await chat.stop()
    runEpoch.current += 1
    sendLock.current = false
    chat.setMessages([])
    chat.clearError()
    setSession((value) => value + 1)
    setInput('')
    setSelectedTask(null)
    setSaves({})
    setDraftImages({})
    savedPosts.current.clear()
    unknownSaves.current.clear()
    setNotice('')
    setClearOpen(false)
    setClearing(false)
  }

  async function saveAgent() {
    if (!agent || running || configurationBusy || agentSavingRef.current) return
    const parsed = aiAgentConfigInputSchema.safeParse(agentDraft)
    if (!parsed.success) {
      setAgentError(parsed.error.issues[0]?.message ?? '配置无效')
      return
    }
    agentSavingRef.current = true
    setAgentSaving(true)
    setAgentError('')
    setAgentMessage('')
    try {
      const next = await aiRequest<AiAgentDto>(ARTICLE_AGENT_PATH, 'PUT', parsed.data)
      setAgent(next)
      setAgentDraft({
        revision: next.revision,
        modelConfigId: next.modelConfigId,
        systemPrompt: next.systemPrompt,
        toolIds: next.toolIds,
      })
      if (selectedTask && !next.toolIds.includes(selectedTask)) {
        setSelectedTask(null)
      }
      setAgentMessage('配置已保存，下一次发送的消息将使用新配置。')
    } catch (cause) {
      setAgentError(
        cause instanceof ApiRequestError && cause.status === 409
          ? '配置已在其他页面更新。请先复制未保存的提示词，刷新页面后再修改。'
          : cause instanceof Error
            ? cause.message
            : '配置保存失败，请重试',
      )
    } finally {
      agentSavingRef.current = false
      setAgentSaving(false)
    }
  }

  function discardAgentDraft() {
    if (!agent) return
    setAgentDraft({
      revision: agent.revision,
      modelConfigId: agent.modelConfigId,
      systemPrompt: agent.systemPrompt,
      toolIds: agent.toolIds,
    })
    setAgentError('')
    setAgentMessage('')
  }

  function restoreDefaultPrompt() {
    setAgentDraft((current) => ({ ...current, systemPrompt: defaultSystemPrompt }))
    setAgentError('')
    setAgentMessage('已填入默认提示词，点击「保存配置」后生效。')
  }

  function toggleDraftImage(key: string, image: AiImageAsset, placement: DraftImagePlacement) {
    if (saveLocks.current.has(key) || savedPosts.current.has(key) || unknownSaves.current.has(key)) return
    setDraftImages((previous) => {
      const current = previous[key] ?? { illustrations: [] }
      if (placement === 'cover') {
        return {
          ...previous,
          [key]: { ...current, cover: current.cover?.assetId === image.assetId ? undefined : image },
        }
      }
      const illustrations = current.illustrations.some((item) => item.assetId === image.assetId)
        ? current.illustrations.filter((item) => item.assetId !== image.assetId)
        : [...current.illustrations, image]
      return { ...previous, [key]: { ...current, illustrations } }
    })
  }

  async function saveDraft(key: string, candidate: GeneratedPostDraft, slug: string) {
    const existingId = savedPosts.current.get(key)
    if (existingId) {
      router.push(`/admin/posts/${existingId}/edit`)
      return
    }
    if (saveLocks.current.has(key) || unknownSaves.current.has(key)) return
    const parsed = generatedPostDraftSchema.safeParse(candidate)
    if (!parsed.success) {
      setSaves((current) => ({ ...current, [key]: { slug, status: 'error', error: '初稿格式无效，请重新生成。' } }))
      return
    }
    const empty = createEmptyPost()
    const { slug: generatedSlug, ...fields } = parsed.data
    const images = draftImages[key]
    const illustrations = images?.illustrations ?? []
    const inputResult = postInputSchema.safeParse({
      slug: slug.trim() || generatedSlug,
      document: {
        ...empty.document,
        ...fields,
        aiGenerated: true,
        content: [fields.content, ...illustrations.map((image) => imageMarkdown(image))].join('\n\n'),
        heroImage: images?.cover ? publicImageUrl(images.cover.assetId) : '',
      },
    })
    if (!inputResult.success) {
      setSaves((current) => ({
        ...current,
        [key]: { slug, status: 'error', error: inputResult.error.issues[0]?.message ?? '请检查文章地址' },
      }))
      return
    }
    saveLocks.current.add(key)
    setSaves((current) => ({ ...current, [key]: { slug, status: 'saving' } }))
    try {
      const post = await postRequest<ManagedPost>('', 'POST', inputResult.data)
      savedPosts.current.set(key, post.id)
      setSaves((current) => ({ ...current, [key]: { slug: post.slug, status: 'saved', postId: post.id } }))
      router.push(`/admin/posts/${post.id}/edit`)
    } catch (cause) {
      const knownFailure = cause instanceof ApiRequestError && cause.status >= 400 && cause.status < 500
      if (!knownFailure) unknownSaves.current.add(key)
      setSaves((current) => ({
        ...current,
        [key]: {
          slug,
          status: knownFailure ? 'error' : 'unknown',
          error:
            cause instanceof ApiRequestError && cause.status === 409
              ? '文章地址已存在，请修改地址后重新保存。'
              : knownFailure
                ? cause.message
                : '保存结果暂时无法确认。请先到文章列表核对，避免重复创建。',
        },
      }))
    } finally {
      saveLocks.current.delete(key)
    }
  }

  if (!agent) {
    return (
      <Callout.Root color="red" role="alert">
        <Callout.Text>文章 Agent 暂不可用，请刷新页面重试。</Callout.Text>
      </Callout.Root>
    )
  }

  return (
    <Box className="min-w-0 pb-10">
      <Flex align="center" justify="between" gap="3" wrap="wrap" className="mb-5">
        <Heading as="h1" size="7" className="font-serif tracking-tight">
          AI 工作台
        </Heading>
      </Flex>

      <Tabs value={tab} onValueChange={selectTab} className="min-w-0 gap-5">
        <TabsList variant="line" aria-label="AI 工作台" className="max-w-full flex-wrap border-b border-border pb-1">
          <TabsTrigger value="agents">
            文章 Agent
            {agentDirty && <Badge color="gray">未保存</Badge>}
          </TabsTrigger>
          <TabsTrigger value="models">模型配置</TabsTrigger>
        </TabsList>

        <TabsContent value="agents" className="min-w-0">
          <Flex direction="column" gap="4" className="py-2">
            {/* 单行工作台顶栏：身份、模型直达入口、新建对话、助手配置开关 */}
            <Flex
              align="center"
              justify="between"
              gap="3"
              wrap="wrap"
              className="rounded-xl border border-hair bg-card/88 px-4 py-2.5"
            >
              <Flex align="center" gap="3" wrap="wrap" className="min-w-0">
                <Flex align="center" gap="2" className="min-w-0">
                  <Avatar src={agent.avatar} alt={agent.name} fallback="写" radius="full" size="2" />
                  <Heading as="h2" size="3" className="font-serif">
                    {agent.name}
                  </Heading>
                </Flex>
                <button
                  type="button"
                  onClick={() => selectTab('models')}
                  className={cn(
                    'inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    modelReady
                      ? 'border-border bg-background/70 text-muted-foreground hover:border-primary/40 hover:text-foreground'
                      : 'border-amber-500/40 bg-amber-500/10 font-medium text-amber-800 hover:bg-amber-500/15 dark:text-amber-300',
                  )}
                >
                  <Cpu aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate font-mono">
                    {modelReady && modelConfig?.modelId ? modelConfig.modelId : '未配置默认模型 · 前往配置'}
                  </span>
                </button>
              </Flex>

              <Flex align="center" gap="2" wrap="wrap">
                <Button
                  ref={clearTriggerRef}
                  variant="ghost"
                  size="sm"
                  disabled={chat.messages.length === 0 && !input && !effectiveSelectedTask}
                  onClick={() => {
                    if (chat.messages.length === 0) {
                      setInput('')
                      setSelectedTask(null)
                      setNotice('')
                    } else {
                      setClearOpen(true)
                    }
                  }}
                  className="h-8 px-2.5 text-xs text-muted-foreground"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                  新建对话
                </Button>
                <Button
                  ref={configTriggerRef}
                  variant="outline"
                  size="sm"
                  aria-haspopup="dialog"
                  aria-expanded={configOpen}
                  aria-controls="ai-agent-config-dialog"
                  onClick={() => setConfigOpen(true)}
                  className="h-8 gap-1.5 px-3 text-xs"
                >
                  <SlidersHorizontal aria-hidden="true" className="size-3.5" />
                  助手配置
                  {agentDirty && <span aria-label="有未保存修改" className="size-1.5 rounded-full bg-primary" />}
                </Button>
              </Flex>
            </Flex>

            <AiConversation
              agent={agent}
              tools={tools}
              chat={chat}
              input={input}
              selectedTask={effectiveSelectedTask}
              onSelectTask={setSelectedTask}
              onInputChange={setInput}
              onSend={() => void send()}
              onStop={() => void stop()}
              onOpenModels={() => selectTab('models')}
              onOpenImages={() => selectTab('images')}
              draftImages={draftImages}
              onToggleImage={toggleDraftImage}
              modelReady={modelReady}
              configurationBusy={configurationBusy || clearing}
              notice={notice}
              saves={saves}
              onSave={(key, draft, slug) => void saveDraft(key, draft, slug)}
              onSlugChange={(key, slug) => setSaves((current) => ({ ...current, [key]: { slug, status: 'idle' } }))}
            />

            <AiAgentConfigPanel
              open={configOpen}
              triggerRef={configTriggerRef}
              draft={agentDraft}
              tools={tools}
              defaultSystemPrompt={defaultSystemPrompt}
              dirty={agentDirty}
              running={running}
              busy={configurationBusy}
              saving={agentSaving}
              error={agentError}
              message={agentMessage}
              onDraftChange={(updater) => {
                setAgentDraft(updater)
                setAgentMessage('')
                setAgentError('')
              }}
              onSave={() => void saveAgent()}
              onDiscard={discardAgentDraft}
              onRestoreDefaultPrompt={restoreDefaultPrompt}
              onClose={() => setConfigOpen(false)}
            />
          </Flex>
        </TabsContent>

        <TabsContent value="models" forceMount hidden={tab !== 'models'} className="min-w-0">
          <Tabs value={showingImages ? 'images' : 'models'} onValueChange={selectTab} className="min-w-0 gap-4">
            <TabsList aria-label="模型类型" className="max-w-full self-start">
              <TabsTrigger value="models">
                默认模型
                {model.dirty ? (
                  <Badge color="gray">未保存</Badge>
                ) : !modelReady ? (
                  <Badge color="amber">待配置</Badge>
                ) : null}
              </TabsTrigger>
              <TabsTrigger value="images">图片生成</TabsTrigger>
            </TabsList>
            <TabsContent value="models" className="min-w-0">
              {tab === 'models' && <AiSummarySettingsForm state={model} running={running} />}
            </TabsContent>
            <TabsContent value="images" forceMount hidden={!showingImages} className="min-w-0">
              <AiImageWorkspace initialConfig={initialImageConfig} masterKeyAvailable={masterKeyAvailable} />
            </TabsContent>
          </Tabs>
        </TabsContent>
      </Tabs>

      <AlertDialog
        triggerRef={clearTriggerRef}
        open={clearOpen}
        onOpenChange={(open) => {
          if (!clearing) setClearOpen(open)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>开始新对话？</AlertDialogTitle>
            <AlertDialogDescription>
              将清空当前对话和未保存的初稿预览。已保存的工作稿和图片可在文章或素材中继续使用。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>取消</AlertDialogCancel>
            <Button
              variant="destructive"
              pending={clearing}
              disabled={Object.values(saves).some((item) => item.status === 'saving')}
              onClick={() => void clearConversation()}
            >
              确认清空
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Box>
  )
}
