import type { DraftImagePlacement, DraftImages } from './ai-image-tool-message'
import type { DraftSaveState } from './ai-tool-message'
import type { ArticleAgentMessage, SiteAiAgentDto } from '@/lib/ai-article-agent'
import type { AiImageAsset } from '@/lib/assets'
import type { GeneratedPostDraft } from '@/lib/post-draft'
import type { ManagedPost } from '@/lib/posts'
import type { AiTextModelDto } from '@/server/modules/ai/text-model/summary-config.types'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport } from 'ai'
import { useMemo, useRef, useState } from 'react'
import { MAX_AI_MESSAGE_LENGTH, MAX_AI_MESSAGES, MAX_AI_REQUEST_BYTES } from '@/lib/ai-agent'
import { AI_AGENT_ID } from '@/lib/ai-article-agent'
import { aiChatRequestWithoutMcpPayload } from '@/lib/ai-capability-tools'
import { ApiRequestError } from '@/lib/api-error'
import { imageMarkdown, publicImageUrl } from '@/lib/assets'
import { generatedPostDraftSchema } from '@/lib/post-draft'
import { createEmptyPost, postInputSchema } from '@/lib/posts'
import { postRequest } from '../posts/post-api'
import { fetchAiChat } from './ai-chat-errors'

const taskInstructions = {
  'post-list': '请按以下条件查找或列出文章：\n\n',
  'generate-image': '请使用 generate-image 工具，按以下要求生成图片：\n\n',
  'post-draft': '请调用文章初稿 Tool，根据以下概述生成文章初稿：\n\n',
  'article-summary': '请调用文章摘要 Tool，按以下要求为指定文章或正文生成摘要：\n\n',
  'web-search': '请联网搜索接下来的问题，并给出可核对的来源。\n\n',
}

export type AiQuickTaskId = keyof typeof taskInstructions

interface SubmittedInput {
  text: string
  task: AiQuickTaskId | null
}

export interface AiSessionMarker {
  id: number
  afterMessageId: string
  label: string
  canReset?: boolean
}

/** 判断配置能否用于文字会话。 */
export function isReadyTextModel(model: AiTextModelDto | null | undefined) {
  return Boolean(model?.status === 'ready' && model.hasCredential && model.masterKeyAvailable)
}

/** 管理一次内存会话、逐轮请求和由工具生成的文章初稿。 */
export function useAiSession({
  agents,
  models,
  webSearchAvailable,
  onOpenDraft,
}: {
  agents: SiteAiAgentDto[]
  models: AiTextModelDto[]
  webSearchAvailable: boolean
  onOpenDraft: (postId: string, draftKey: string) => void
}) {
  const [agentId, setAgentId] = useState(
    () => agents.find((item) => item.id === AI_AGENT_ID)?.id ?? agents[0]?.id ?? '',
  )
  const [modelOverride, setModelOverride] = useState<string | null>(null)
  const [sessionNumber, setSessionNumber] = useState(0)
  const [input, setInput] = useState('')
  const [selectedTask, setSelectedTask] = useState<AiQuickTaskId | null>(null)
  const [lastInput, setLastInput] = useState<SubmittedInput | null>(null)
  const [notice, setNotice] = useState('')
  const [markers, setMarkers] = useState<AiSessionMarker[]>([])
  const [saves, setSaves] = useState<Record<string, DraftSaveState>>({})
  const [draftImages, setDraftImages] = useState<Record<string, DraftImages>>({})
  const sendLock = useRef(false)
  const saveLocks = useRef(new Set<string>())
  const savedPosts = useRef(new Map<string, string>())
  const unknownSaves = useRef(new Set<string>())
  const markerSequence = useRef(0)
  const agent = agents.find((item) => item.id === agentId)
  const agentModel = agent?.modelConfigId
    ? models.find((model) => model.id === agent.modelConfigId)
    : models.find((model) => model.isDefault)
  const model = modelOverride === null ? agentModel : models.find((item) => item.id === modelOverride)
  const lastAgentRevision = useRef(agent?.revision)
  const lastModelId = useRef(model?.id)
  const modelReady = Boolean(agent) && isReadyTextModel(model)
  const task = selectedTask && hasQuickTask(selectedTask) ? selectedTask : null
  const prefix = task ? taskInstructions[task] : ''
  const inputLimit = MAX_AI_MESSAGE_LENGTH - prefix.length

  function hasQuickTask(task: AiQuickTaskId) {
    return task === 'web-search'
      ? webSearchAvailable && Boolean(agent?.webSearchEnabled)
      : Boolean(agent?.toolIds.includes(task))
  }

  const transport = useMemo(
    () =>
      new DefaultChatTransport<ArticleAgentMessage>({
        fetch: fetchAiChat,
        prepareSendMessagesRequest: ({ id, messages, body, trigger, messageId }) => {
          const agentId = typeof body?.agentId === 'string' ? body.agentId : AI_AGENT_ID
          return {
            api: `/api/ai/agents/${encodeURIComponent(agentId)}/chat`,
            body: { id, messages, trigger, messageId, modelConfigId: body?.modelConfigId },
          }
        },
      }),
    [],
  )
  const chat = useChat<ArticleAgentMessage>({
    id: `temporary-${sessionNumber}`,
    transport,
    throttle: 60,
    onFinish: ({ isAbort, isDisconnect, isError }) => {
      setNotice(
        isAbort
          ? '已停止生成，保留已收到的内容。'
          : isDisconnect || isError
            ? '本次回复未完成，可取回输入后重新发送。'
            : '',
      )
    },
  })
  const running = chat.status === 'submitted' || chat.status === 'streaming'
  const draftOutputs = useMemo(
    () =>
      chat.messages.flatMap((message) =>
        message.parts.flatMap((part) =>
          part.type === 'tool-post-draft' &&
          part.state === 'output-available' &&
          !part.preliminary &&
          part.output.draft?.title
            ? [{ key: `${message.id}:${part.toolCallId}`, title: part.output.draft.title }]
            : [],
        ),
      ),
    [chat.messages],
  )
  const savingDraft = Object.values(saves).some((item) => item.status === 'saving')
  const unsavedDrafts = draftOutputs.filter(({ key }) => saves[key]?.status !== 'saved')
  const draftTargets = unsavedDrafts.filter(({ key }) => !['saving', 'unknown'].includes(saves[key]?.status ?? ''))
  const hasContent = Boolean(chat.messages.length || input || task)
  const cannotReset = running || savingDraft

  function addMarker(label: string, canReset = false) {
    const afterMessageId = chat.messages.at(-1)?.id
    if (!afterMessageId) return
    const marker = { id: ++markerSequence.current, afterMessageId, label, canReset }
    setMarkers((current) => [...current, marker])
  }

  function noteAgentConfig(next: SiteAiAgentDto) {
    if (lastAgentRevision.current !== next.revision) {
      addMarker('已更新 Agent 配置，下条消息生效', true)
      lastAgentRevision.current = next.revision
    }
  }

  function noteModelConfig(next: AiTextModelDto | undefined) {
    if (lastModelId.current !== next?.id) {
      addMarker(next ? `已切换模型为 ${next.name}` : '已改为跟随 Agent')
      lastModelId.current = next?.id
    }
  }

  function selectModel(nextId: string | null) {
    if (running || sendLock.current || nextId === modelOverride) return
    const next = nextId === null ? agentModel : models.find((item) => item.id === nextId)
    if (nextId !== null && !isReadyTextModel(next)) return
    setModelOverride(nextId)
    noteModelConfig(next)
  }

  function reset(nextAgent?: SiteAiAgentDto) {
    if (cannotReset || sendLock.current || saveLocks.current.size) return false
    chat.setMessages([])
    chat.clearError()
    setSessionNumber((value) => value + 1)
    setInput('')
    setSelectedTask(null)
    setLastInput(null)
    setMarkers([])
    setNotice('')
    setSaves({})
    setDraftImages({})
    savedPosts.current.clear()
    unknownSaves.current.clear()
    if (nextAgent) {
      setAgentId(nextAgent.id)
      setModelOverride(null)
    }
    lastAgentRevision.current = (nextAgent ?? agent)?.revision
    return true
  }

  function restoreLastInput() {
    if (!lastInput || input.trim()) return
    setInput(lastInput.text)
    setSelectedTask(lastInput.task && hasQuickTask(lastInput.task) ? lastInput.task : null)
    chat.clearError()
    setNotice('')
  }

  async function send() {
    if (!agent || sendLock.current || running || !modelReady || !input.trim()) return
    if (chat.messages.length >= MAX_AI_MESSAGES - 1) {
      setNotice('已达到消息上限，请清空会话后继续。')
      return
    }
    const text = input.trim()
    const payloadText = `${prefix}${text}`
    if (payloadText.length > MAX_AI_MESSAGE_LENGTH) {
      setNotice('消息过长，请精简后再发送。')
      return
    }
    const requestBody = { agentId: agent.id, modelConfigId: modelOverride ?? undefined }
    const limitedRequest = aiChatRequestWithoutMcpPayload({
      ...requestBody,
      messages: [...chat.messages, { role: 'user', parts: [{ type: 'text', text: payloadText }] }],
    })
    if (new TextEncoder().encode(JSON.stringify(limitedRequest)).length > MAX_AI_REQUEST_BYTES - 1024) {
      setNotice('本次会话上下文过长，请清空后重新发送。')
      return
    }
    sendLock.current = true
    noteAgentConfig(agent)
    noteModelConfig(model)
    setLastInput({ text, task })
    setInput('')
    setSelectedTask(null)
    setNotice('')
    chat.clearError()
    try {
      await chat.sendMessage({ text: payloadText }, { body: requestBody })
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : '消息发送失败，请重新发送。')
    } finally {
      sendLock.current = false
    }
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
      onOpenDraft(existingId, key)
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
      onOpenDraft(post.id, key)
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

  return {
    agent,
    agentId,
    agentModel,
    model,
    modelReady,
    modelOverride,
    selectModel,
    running,
    cannotReset,
    hasContent,
    reset,
    noteAgentConfig,
    chat,
    input,
    setInput,
    task,
    setSelectedTask,
    inputLimit,
    lastInput,
    restoreLastInput,
    send,
    notice,
    markers,
    saves,
    unsavedDrafts,
    draftTargets,
    draftImages,
    toggleDraftImage,
    saveDraft,
    changeDraftSlug: (key: string, slug: string) => {
      setSaves((current) => ({ ...current, [key]: { slug, status: 'idle' } }))
    },
  }
}
