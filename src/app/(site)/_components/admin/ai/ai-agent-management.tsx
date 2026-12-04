'use client'

import type { Dispatch, SetStateAction } from 'react'
import type { AgentModelProblem, AiAgentDraft, AiAgentFieldErrors } from './ai-agent-config-panel'
import type { AiCapabilitySection } from './ai-capability-directory'
import type { ArticleToolDto, SiteAiAgentDto, SiteAiAgentInput } from '@/lib/ai-article-agent'
import type { AiMcpConnectionDto, AiSkillDto } from '@/lib/ai-capabilities'
import type { AiImageConfigDto } from '@/lib/ai-images'
import type { AiTextModelDto } from '@/server/modules/ai/text-model/summary-config.types'
import { Copy, Ellipsis, Play, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { siteAiAgentFieldsSchema } from '@/lib/ai-article-agent'
import { ApiRequestError } from '@/lib/api-error'
import { cn } from '@/lib/utils'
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
import { AdminCallout } from '../ui/callout'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { DirtyBar } from '../ui/form-field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '../ui/select'
import { StatusPill } from '../ui/status-pill'
import { AiAgentConfigPanel } from './ai-agent-config-panel'
import { aiRequest } from './ai-request'

const NEW_AGENT = 'new-agent'
const EMPTY_DRAFT: AiAgentDraft = {
  name: '',
  description: '',
  modelConfigId: null,
  temperature: '',
  systemPrompt: '',
  toolIds: [],
  webSearchEnabled: false,
  mcpConnectionIds: [],
  skillIds: [],
}

interface AiAgentManagementProps {
  active: boolean
  selectedId: string | null
  requestedSelection?: { id: string | null; nonce: number }
  agents: SiteAiAgentDto[]
  tools: ArticleToolDto[]
  models: AiTextModelDto[]
  imageConfig: AiImageConfigDto | null
  mcpConnections: AiMcpConnectionDto[]
  skills: AiSkillDto[]
  webSearchAvailable: boolean
  masterKeyAvailable: boolean
  defaultSystemPrompt: string
  running: boolean
  onSelect: (id: string | null) => void
  onDirtyChange: (dirty: boolean) => void
  onAgentsChange: Dispatch<SetStateAction<SiteAiAgentDto[]>>
  onTryAgent: (agent: SiteAiAgentDto, trigger?: HTMLElement) => void
  onOpenModel: (id?: string) => void
  onOpenCapabilities: (section?: AiCapabilitySection) => void
}

type AgentEdit =
  | { kind: 'create'; returnId: string | null; draft: AiAgentDraft }
  | { kind: 'edit'; id: string; revision: number; draft: AiAgentDraft }

type AgentDestination = { kind: 'select'; id: string | null } | { kind: 'create' }
type AgentAction = AgentDestination | { kind: 'copy' | 'reset' | 'delete' | 'discard' | 'reload' }
type AgentSaveIntent = { kind: 'try'; trigger: HTMLElement } | { kind: 'switch'; destination: AgentDestination }
type AgentOperation = 'save' | 'save-and-try' | 'copy' | 'reset' | 'delete' | 'reload'
interface AgentFeedback {
  tone: 'error' | 'ok'
  text: string
  conflict?: boolean
}

function toDraft(agent: SiteAiAgentDto): AiAgentDraft {
  return {
    name: agent.name,
    description: agent.description,
    modelConfigId: agent.modelConfigId,
    temperature: agent.temperature === null ? '' : String(agent.temperature),
    systemPrompt: agent.systemPrompt,
    toolIds: agent.toolIds,
    webSearchEnabled: agent.webSearchEnabled,
    mcpConnectionIds: agent.mcpConnectionIds,
    skillIds: agent.skillIds,
  }
}

function selectionsDiffer(draft: string[], baseline: string[]): boolean {
  return draft.length !== baseline.length || draft.some((id) => !baseline.includes(id))
}

function differs(draft: AiAgentDraft, baseline: AiAgentDraft): boolean {
  return (
    draft.name !== baseline.name ||
    draft.description !== baseline.description ||
    draft.modelConfigId !== baseline.modelConfigId ||
    draft.temperature !== baseline.temperature ||
    draft.systemPrompt !== baseline.systemPrompt ||
    draft.webSearchEnabled !== baseline.webSearchEnabled ||
    selectionsDiffer(draft.toolIds, baseline.toolIds) ||
    selectionsDiffer(draft.mcpConnectionIds, baseline.mcpConnectionIds) ||
    selectionsDiffer(draft.skillIds, baseline.skillIds)
  )
}

function modelProblemFor(
  binding: string | null,
  model: AiTextModelDto | undefined,
  masterKeyAvailable: boolean,
): AgentModelProblem | undefined {
  if (!model) {
    return {
      status: '模型未配置',
      message: binding ? '绑定的文本模型已移除，请换一个模型。' : '尚未配置全局默认文本模型。配置并验证后即可试跑。',
      action: '前往模型配置',
    }
  }
  if (!masterKeyAvailable) {
    return {
      status: '缺少加密主密钥',
      message: '服务端缺少加密主密钥，当前模型暂不可用。',
      action: '前往模型配置',
      modelId: model.id,
    }
  }
  if (model.status === 'needs_check') {
    return {
      status: '模型待验证',
      message: '当前模型尚未通过连通验证，验证通过后可使用。',
      action: '前往验证',
      modelId: model.id,
    }
  }
  if (!model.hasCredential) {
    return { status: '模型缺少密钥', message: '当前模型缺少 API Key。', action: '前往模型配置', modelId: model.id }
  }
}

function confirmationFor(action: AgentAction, name: string, dirty: boolean) {
  const unsaved = `「${name}」有未保存的更改。`
  switch (action.kind) {
    case 'select':
    case 'create':
      return {
        title: '保存当前 Agent 的更改？',
        description: `${unsaved}可以先保存，也可以放弃更改后继续。`,
        label: '放弃更改',
      }
    case 'copy':
      return {
        title: '放弃更改并复制？',
        description: `${unsaved}继续将使用已保存的配置创建副本。`,
        label: '放弃更改并复制',
      }
    case 'reset':
      return {
        title: '恢复默认配置？',
        description: `将恢复「${name}」的默认说明、模型绑定、温度、提示词和工具与技能授权。${dirty ? '未保存的更改也会丢失。' : ''}`,
        label: '恢复默认配置',
      }
    case 'delete':
      return {
        title: '删除 Agent？',
        description: `「${name}」的配置${dirty ? '和未保存的更改' : ''}将被永久删除。`,
        label: '删除 Agent',
      }
    case 'reload':
      return { title: '载入最新配置？', description: `${unsaved}载入后会丢弃这些更改。`, label: '载入最新配置' }
    default:
      return { title: '放弃未保存的更改？', description: `${unsaved}放弃后无法恢复。`, label: '放弃更改' }
  }
}

export function AiAgentManagement({
  active,
  selectedId,
  requestedSelection,
  agents,
  tools,
  models,
  imageConfig,
  mcpConnections,
  skills,
  webSearchAvailable,
  masterKeyAvailable,
  defaultSystemPrompt,
  running,
  onSelect,
  onDirtyChange,
  onAgentsChange,
  onTryAgent,
  onOpenModel,
  onOpenCapabilities,
}: AiAgentManagementProps) {
  const [edit, setEdit] = useState<AgentEdit | null>(null)
  const [operation, setOperation] = useState<AgentOperation | null>(null)
  const [feedback, setFeedback] = useState<AgentFeedback | null>(null)
  const [fieldErrors, setFieldErrors] = useState<AiAgentFieldErrors>({})
  const [confirmation, setConfirmation] = useState<AgentAction | null>(null)
  const operationLock = useRef(false)
  const lastRequest = useRef<number | undefined>(undefined)
  const dialogOrigin = useRef<HTMLElement | null>(null)
  const menuTrigger = useRef<HTMLButtonElement | null>(null)
  const narrowSelectTrigger = useRef<HTMLButtonElement | null>(null)
  const detail = useRef<HTMLDivElement | null>(null)
  const tryAfterSave = useRef(onTryAgent)

  useLayoutEffect(() => {
    tryAfterSave.current = onTryAgent
  }, [onTryAgent])

  const creating = edit?.kind === 'create'
  const agent = creating ? undefined : (agents.find((item) => item.id === selectedId) ?? agents[0])
  const draftEdit = edit?.kind === 'edit' && edit.id === agent?.id ? edit : undefined
  const baselineDraft = agent ? toDraft(agent) : EMPTY_DRAFT
  const draft = creating ? edit.draft : (draftEdit?.draft ?? (agent ? baselineDraft : undefined))
  const dirty = draft !== undefined && differs(draft, baselineDraft)
  const showTryAction = Boolean(agent || dirty)
  const pending = operation !== null
  const name = agent?.name ?? '新 Agent'
  const defaultModel = models.find((model) => model.isDefault)
  const boundModel = draft?.modelConfigId ? models.find((model) => model.id === draft.modelConfigId) : defaultModel
  const modelProblem = draft ? modelProblemFor(draft.modelConfigId, boundModel, masterKeyAvailable) : undefined
  const revisionChanged = Boolean(dirty && draftEdit && agent && draftEdit.revision !== agent.revision)
  const tryDisabled = running || pending || Boolean(modelProblem) || revisionChanged
  const tryDescription = modelProblem ? 'ai-agent-model-problem' : running ? 'ai-agent-try-pending' : undefined
  const imageReady = Boolean(masterKeyAvailable && imageConfig?.hasCredential && imageConfig.modelId)
  const groups = [
    { label: '内置', agents: agents.filter((item) => item.isBuiltIn) },
    { label: '自定义', agents: agents.filter((item) => !item.isBuiltIn) },
  ]
  const dialog = confirmation && confirmationFor(confirmation, name, dirty)
  const switchDestination = confirmation?.kind === 'select' || confirmation?.kind === 'create' ? confirmation : null
  const switchError = revisionChanged ? '请返回表单，载入最新配置。' : feedback?.tone === 'error' ? feedback.text : null

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])

  const receiveSelection = useEffectEvent((id: string | null) => requestAction({ kind: 'select', id }))
  useEffect(() => {
    if (!active || pending || !requestedSelection || requestedSelection.nonce === lastRequest.current) return
    lastRequest.current = requestedSelection.nonce
    receiveSelection(requestedSelection.id)
  }, [active, pending, requestedSelection])

  function clearDraft() {
    setEdit(null)
    setFieldErrors({})
    setFeedback(null)
  }

  function changeDraft(patch: Partial<AiAgentDraft>) {
    if (!draft || operationLock.current) return
    const next = { ...draft, ...patch }
    if (creating) {
      setEdit({ ...edit, draft: next })
    } else if (agent) {
      const revision = draftEdit?.revision ?? agent.revision
      setEdit(differs(next, baselineDraft) ? { kind: 'edit', id: agent.id, revision, draft: next } : null)
    }
    if (Object.keys(fieldErrors).length > 0) {
      setFieldErrors((previous) => {
        const nextErrors = { ...previous }
        for (const key of Object.keys(patch) as (keyof AiAgentDraft)[]) delete nextErrors[key]
        return nextErrors
      })
    }
    if (!feedback?.conflict) setFeedback(null)
  }

  function requestAction(action: AgentAction, trigger?: HTMLElement | null) {
    if (operationLock.current) return
    if (action.kind === 'select' && !creating && (action.id ?? agents[0]?.id) === agent?.id) {
      onSelect(action.id)
      return
    }
    if (dirty || action.kind === 'delete' || action.kind === 'reset') {
      dialogOrigin.current = trigger ?? null
      setConfirmation(action)
      return
    }
    performAction(action)
  }

  async function runOperation(next: AgentOperation, run: () => Promise<void>) {
    if (operationLock.current) return
    operationLock.current = true
    setOperation(next)
    setFeedback(null)
    try {
      await run()
    } catch (cause) {
      if (
        cause instanceof ApiRequestError &&
        (cause.code === 'AI_REVISION_CONFLICT' || cause.code === 'AI_AGENT_NOT_FOUND')
      ) {
        setFeedback({ tone: 'error', text: '已保存的配置发生了变化。可以载入最新配置。', conflict: true })
      } else {
        setFeedback({ tone: 'error', text: cause instanceof Error ? cause.message : '操作失败，请重试。' })
      }
    } finally {
      operationLock.current = false
      setOperation(null)
    }
  }

  function applySavedAgent(saved: SiteAiAgentDto, destination?: AgentDestination) {
    onAgentsChange((previous) => {
      const current = previous.find((item) => item.id === saved.id)
      if (!current) return [...previous, saved]
      if (current.revision > saved.revision) return previous
      return previous.map((item) => (item.id === saved.id ? saved : item))
    })
    if (destination) {
      setConfirmation(null)
      performAction(destination)
      return
    }
    clearDraft()
    if (agent?.id !== saved.id) onSelect(saved.id)
  }

  function save(intent?: AgentSaveIntent) {
    if (!draft || !dirty || operationLock.current || revisionChanged || (intent?.kind === 'try' && tryDisabled)) return
    const destination = intent?.kind === 'switch' ? intent.destination : undefined
    const parsed = siteAiAgentFieldsSchema.safeParse({
      ...draft,
      temperature: draft.temperature === '' ? null : Number(draft.temperature),
    })
    if (!parsed.success) {
      const errors: AiAgentFieldErrors = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof AiAgentDraft | undefined
        if (key && !errors[key]) errors[key] = issue.message
      }
      setFieldErrors(errors)
      const text = destination ? '请留在此页，检查标记的字段。' : '请检查标记的字段后再保存。'
      setFeedback({ tone: 'error', text })
      if (!destination) {
        requestAnimationFrame(() => detail.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      }
      return
    }

    void runOperation(intent?.kind === 'try' ? 'save-and-try' : 'save', async () => {
      const input: SiteAiAgentInput | null = agent
        ? { ...parsed.data, revision: draftEdit?.revision ?? agent.revision }
        : null
      const saved =
        input && agent
          ? await aiRequest<SiteAiAgentDto>(`/agents/${encodeURIComponent(agent.id)}`, 'PUT', input)
          : await aiRequest<SiteAiAgentDto>('/agents', 'POST', parsed.data)
      applySavedAgent(saved, destination)
      setFeedback({ tone: 'ok', text: destination ? `已保存「${saved.name}」。` : '配置已保存，下次发送消息时生效。' })
      if (intent?.kind === 'try') tryAfterSave.current(saved, intent.trigger)
    })
  }

  function tryAgent(trigger: HTMLElement) {
    if (tryDisabled || operationLock.current) return
    if (dirty) save({ kind: 'try', trigger })
    else if (agent) onTryAgent(agent, trigger)
  }

  function performAction(action: AgentAction) {
    switch (action.kind) {
      case 'select':
        setConfirmation(null)
        clearDraft()
        onSelect(action.id)
        return
      case 'create':
        setConfirmation(null)
        clearDraft()
        setEdit({ kind: 'create', returnId: agent?.id ?? null, draft: EMPTY_DRAFT })
        onSelect(null)
        return
      case 'discard':
        setConfirmation(null)
        clearDraft()
        if (creating) onSelect(edit.returnId)
        return
      case 'reload':
        void runOperation('reload', async () => {
          const saved = await aiRequest<SiteAiAgentDto[]>('/agents')
          onAgentsChange((previous) =>
            saved.map(
              (item) => previous.find((entry) => entry.id === item.id && entry.revision > item.revision) ?? item,
            ),
          )
          clearDraft()
          setConfirmation(null)
          if (agent && !saved.some((item) => item.id === agent.id)) onSelect(saved[0]?.id ?? null)
        })
        return
    }
    if (!agent) return
    const { id, revision } = agent
    const path = `/agents/${encodeURIComponent(id)}`
    if (action.kind === 'delete') {
      void runOperation('delete', async () => {
        await aiRequest<{ id: string }>(path, 'DELETE', { revision })
        onAgentsChange((previous) => previous.filter((item) => item.id !== id))
        clearDraft()
        setConfirmation(null)
        onSelect(agents.find((item) => item.id !== id)?.id ?? null)
        setFeedback({ tone: 'ok', text: `已删除「${agent.name}」。` })
      })
      return
    }
    void runOperation(action.kind, async () => {
      const saved = await aiRequest<SiteAiAgentDto>(`${path}/${action.kind}`, 'POST', { revision })
      applySavedAgent(saved)
      setConfirmation(null)
      setFeedback({ tone: 'ok', text: action.kind === 'reset' ? '已恢复默认配置。' : `已创建「${saved.name}」。` })
    })
  }

  function modelLabel(item: SiteAiAgentDto): string {
    if (item.modelConfigId === null) return '跟随全局默认'
    return models.find((model) => model.id === item.modelConfigId)?.name ?? '绑定模型已移除'
  }

  return (
    <div className="grid min-w-0 items-start gap-4 md:grid-cols-[13.75rem_minmax(0,1fr)] xl:grid-cols-[16.25rem_minmax(0,1fr)]">
      <aside aria-label="选择 Agent" className="min-w-0 rounded-xl border border-hair bg-card/88 md:sticky md:top-16">
        <div className="flex min-w-0 items-center gap-2 p-3 md:justify-between md:px-4">
          <h2 className="hidden text-sm font-semibold md:block">Agent</h2>
          <div className="min-w-0 flex-1 md:hidden">
            <Select
              value={creating ? NEW_AGENT : (agent?.id ?? '')}
              disabled={pending}
              onValueChange={(id) => {
                if (id !== NEW_AGENT) requestAction({ kind: 'select', id }, narrowSelectTrigger.current)
              }}
            >
              <SelectTrigger ref={narrowSelectTrigger} aria-label="选择 Agent" className="w-full">
                <SelectValue placeholder="选择 Agent" />
              </SelectTrigger>
              <SelectContent>
                {groups.map((group) => (
                  <SelectGroup key={group.label}>
                    {group.agents.length > 0 || (creating && group.label === '自定义') ? (
                      <SelectLabel>{group.label}</SelectLabel>
                    ) : null}
                    {group.agents.map((item) => (
                      <SelectItem key={item.id} value={item.id} className="[overflow-wrap:anywhere]">
                        {item.id === agent?.id && dirty ? `${item.name}（未保存）` : item.name}
                      </SelectItem>
                    ))}
                    {creating && group.label === '自定义' ? (
                      <SelectItem value={NEW_AGENT}>{dirty ? '新 Agent（未保存）' : '新 Agent'}</SelectItem>
                    ) : null}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-11"
            disabled={pending || creating}
            onClick={(event) => requestAction({ kind: 'create' }, event.currentTarget)}
          >
            <Plus aria-hidden="true" /> 新建
          </Button>
        </div>
        <div className="hidden max-h-[calc(100dvh-12rem)] overflow-y-auto border-t border-hair px-2 py-2 md:block">
          {groups.map((group) => (
            <div key={group.label} className="space-y-1 px-1 pb-3 last:pb-1">
              <h3 className="px-2.5 pt-1 text-xs font-medium text-muted-foreground">{group.label}</h3>
              <ul className="space-y-0.5">
                {group.agents.map((item) => {
                  const current = item.id === agent?.id
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        disabled={pending}
                        aria-current={current ? 'true' : undefined}
                        className={cn(
                          'w-full cursor-pointer space-y-1 rounded-md px-2.5 py-2.5 text-left text-sm transition-colors duration-(--ui-duration) hover:bg-muted/75 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-wait motion-reduce:transition-none',
                          current && 'bg-primary/9 text-primary hover:bg-primary/12',
                        )}
                        onClick={(event) => requestAction({ kind: 'select', id: item.id }, event.currentTarget)}
                      >
                        <span className="flex items-start justify-between gap-2 font-medium">
                          <span className="min-w-0 [overflow-wrap:anywhere]">{item.name}</span>
                          {current && dirty ? <UnsavedDot /> : null}
                        </span>
                        <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {modelLabel(item)} · {item.toolIds.length} 个工具
                        </span>
                      </button>
                    </li>
                  )
                })}
                {creating && group.label === '自定义' ? (
                  <li
                    aria-current="true"
                    className="flex items-start justify-between gap-2 rounded-md bg-primary/9 px-2.5 py-2.5 text-sm font-medium text-primary"
                  >
                    新 Agent {dirty ? <UnsavedDot /> : null}
                  </li>
                ) : null}
                {group.agents.length === 0 && !(creating && group.label === '自定义') ? (
                  <li className="px-2.5 py-2 text-xs text-muted-foreground">暂无{group.label} Agent</li>
                ) : null}
              </ul>
            </div>
          ))}
        </div>
      </aside>

      {draft ? (
        <div ref={detail} className="min-w-0 space-y-3">
          <section
            aria-labelledby="agent-config-heading"
            aria-busy={pending || undefined}
            className="min-w-0 rounded-xl border border-hair bg-card/88"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-hair px-4 py-3 sm:px-6">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 id="agent-config-heading" className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">
                  {creating ? '新建 Agent' : name}
                </h2>
                {agent?.isBuiltIn ? <StatusPill>内置</StatusPill> : null}
                <StatusPill tone={modelProblem ? 'warn' : 'ok'} dot>
                  {modelProblem?.status ?? '已就绪'}
                </StatusPill>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {showTryAction ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-11"
                    disabled={tryDisabled}
                    pending={operation === 'save-and-try'}
                    aria-describedby={tryDescription}
                    onClick={(event) => tryAgent(event.currentTarget)}
                  >
                    <Play aria-hidden="true" /> {dirty ? '保存并试跑' : '去试跑'}
                  </Button>
                ) : null}
                {agent ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        ref={menuTrigger}
                        variant="ghost"
                        size="icon"
                        aria-label="更多 Agent 操作"
                        disabled={pending}
                      >
                        <Ellipsis aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => requestAction({ kind: 'copy' }, menuTrigger.current)}>
                        <Copy aria-hidden="true" /> 复制为新 Agent
                      </DropdownMenuItem>
                      {agent.isBuiltIn ? (
                        <DropdownMenuItem onSelect={() => requestAction({ kind: 'reset' }, menuTrigger.current)}>
                          <RotateCcw aria-hidden="true" /> 恢复默认配置
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem
                          variant="destructive"
                          onSelect={() => requestAction({ kind: 'delete' }, menuTrigger.current)}
                        >
                          <Trash2 aria-hidden="true" /> 删除 Agent
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
              {showTryAction && running && !modelProblem ? (
                <p id="ai-agent-try-pending" className="basis-full pb-1 text-xs text-muted-foreground">
                  当前会话操作结束后可试跑。
                </p>
              ) : null}
            </div>
            {feedback || revisionChanged ? (
              <div className="px-4 pt-4 sm:px-6">
                <AdminCallout tone={feedback?.tone ?? 'warn'}>
                  <div className="flex flex-wrap items-center justify-between gap-x-3">
                    <p>{feedback?.text ?? '已保存的配置发生了变化。可以载入最新配置。'}</p>
                    {revisionChanged || feedback?.conflict ? (
                      <Button
                        variant="link"
                        size="sm"
                        className="h-11 px-0"
                        disabled={pending}
                        onClick={(event) => requestAction({ kind: 'reload' }, event.currentTarget)}
                      >
                        载入最新配置
                      </Button>
                    ) : null}
                  </div>
                </AdminCallout>
              </div>
            ) : null}
            <AiAgentConfigPanel
              key={agent?.id ?? NEW_AGENT}
              draft={draft}
              fieldErrors={fieldErrors}
              builtIn={agent?.isBuiltIn ?? false}
              creating={creating}
              pending={pending}
              tools={tools}
              models={models}
              defaultModel={defaultModel}
              defaultSystemPrompt={defaultSystemPrompt}
              modelProblem={modelProblem}
              imageReady={imageReady}
              mcpConnections={mcpConnections}
              skills={skills}
              webSearchAvailable={webSearchAvailable}
              masterKeyAvailable={masterKeyAvailable}
              onDraftChange={changeDraft}
              onOpenModel={onOpenModel}
              onOpenCapabilities={onOpenCapabilities}
              onSubmit={() => save()}
            />
          </section>
          <DirtyBar
            visible={dirty}
            message={creating ? '新 Agent 尚未保存' : undefined}
            pending={operation === 'save'}
            saveDisabled={pending || revisionChanged}
            discardLabel="放弃更改"
            onDiscard={
              pending
                ? undefined
                : () => requestAction({ kind: 'discard' }, document.activeElement as HTMLElement | null)
            }
            onSave={() => save()}
            saveLabel="保存"
            extraActions={
              <Button
                variant="outline"
                size="sm"
                disabled={tryDisabled}
                pending={operation === 'save-and-try'}
                aria-describedby={tryDescription}
                onClick={(event) => tryAgent(event.currentTarget)}
              >
                保存并试跑
              </Button>
            }
          />
        </div>
      ) : null}

      <AlertDialog
        open={active && dialog !== null}
        triggerRef={dialogOrigin}
        onOpenChange={(open) => {
          if (!open && !operationLock.current) setConfirmation(null)
        }}
      >
        {dialog && confirmation ? (
          <AlertDialogContent
            onEscapeKeyDown={(event) => {
              if (operationLock.current) event.preventDefault()
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>{dialog.title}</AlertDialogTitle>
              <AlertDialogDescription className="[overflow-wrap:anywhere]">{dialog.description}</AlertDialogDescription>
            </AlertDialogHeader>
            {switchDestination && switchError ? (
              <AdminCallout tone="error">{switchError}</AdminCallout>
            ) : !switchDestination && feedback?.tone === 'error' ? (
              <AdminCallout tone="error">{feedback.text}</AdminCallout>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={pending}>{switchDestination ? '留在此页' : '取消'}</AlertDialogCancel>
              <Button
                variant={switchDestination ? 'outline' : confirmation.kind === 'delete' ? 'destructive' : 'default'}
                disabled={pending}
                pending={pending && operation !== 'save'}
                onClick={() => performAction(confirmation)}
              >
                {dialog.label}
              </Button>
              {switchDestination ? (
                <Button
                  disabled={pending || revisionChanged}
                  pending={operation === 'save'}
                  onClick={() => save({ kind: 'switch', destination: switchDestination })}
                >
                  {switchDestination.kind === 'create' ? '保存并新建' : '保存并切换'}
                </Button>
              ) : null}
            </AlertDialogFooter>
          </AlertDialogContent>
        ) : null}
      </AlertDialog>
    </div>
  )
}

function UnsavedDot() {
  return (
    <>
      <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400" />
      <span className="sr-only">有未保存的更改</span>
    </>
  )
}
