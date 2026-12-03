'use client'

import type { Dispatch, SetStateAction } from 'react'
import type { AiCapabilityDetailTab } from './ai-capability-detail'
import type { AiCapabilityEntry, AiCapabilityKind, AiCapabilitySection } from './ai-capability-directory'
import type { AiCapabilityDraft, AiCapabilityFormError } from './ai-capability-form'
import type { SiteAiAgentDto } from '@/lib/ai-article-agent'
import type { AiMcpConnectionDto, AiSkillDto } from '@/lib/ai-capabilities'
import { ArrowLeft, ArrowRight, Globe } from 'lucide-react'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { checkAiMcpConnection } from '@/lib/ai-mcp-check'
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
import { DirtyBar } from '../ui/form-field'
import { StatusPill } from '../ui/status-pill'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { AiCapabilityDetail } from './ai-capability-detail'
import { AiCapabilityDirectory, capabilitySectionLabels } from './ai-capability-directory'
import { mcpEndpointError } from './ai-capability-form'
import { aiRequest } from './ai-request'

type Destination = { section: AiCapabilitySection } | { id: string } | { create: AiCapabilityKind } | 'list'
type Confirmation =
  | { kind: 'switch'; destination: Destination }
  | { kind: 'clear-token'; check: boolean; destination?: Destination }
  | { kind: 'delete' | 'discard' | 'reload' }
type Operation = 'save' | 'save-and-check' | 'check' | 'delete' | 'reload'
interface Feedback {
  tone: 'ok' | 'warn' | 'error'
  text: string
  conflict?: boolean
  refresh?: boolean
}

const configPaths = { mcp: '/mcp-connections', skill: '/skills' }
const entryLabels = { mcp: 'MCP 连接', skill: 'Skill' }
const sections = ['mcp', 'skill', 'search'] as const
const checkProgressLabels = {
  connecting: '正在连接 MCP 服务…',
  listing: '已连接，正在读取工具目录…',
  saving: '正在保存验证结果…',
}

function makeDraft(kind: AiCapabilityKind, entry?: AiCapabilityEntry | null): AiCapabilityDraft {
  const base = { name: entry?.config.name ?? '', enabled: entry?.config.enabled ?? true }
  return kind === 'mcp'
    ? { ...base, kind, endpoint: '', bearerToken: '', clearBearerToken: false }
    : {
        ...base,
        kind,
        description: entry?.kind === 'skill' ? entry.config.description : '',
        instructions: entry?.kind === 'skill' ? entry.config.instructions : '',
      }
}

function differs(next: AiCapabilityDraft, base: AiCapabilityDraft): boolean {
  if (next.name !== base.name || next.enabled !== base.enabled) return true
  if (next.kind === 'mcp') return Boolean(next.endpoint.trim() || next.bearerToken.trim() || next.clearBearerToken)
  return base.kind === 'skill' && (next.description !== base.description || next.instructions !== base.instructions)
}

function feedbackFor(cause: unknown, prefix = ''): Feedback {
  return {
    tone: 'error',
    text: prefix + (cause instanceof ApiRequestError ? cause.message : '操作失败，请重试。'),
    conflict: cause instanceof ApiRequestError && (cause.status === 409 || cause.status === 404),
    refresh: cause instanceof ApiRequestError && cause.code === 'AI_MCP_CHECK_INTERRUPTED',
  }
}

export function AiCapabilityManagement({
  active,
  requestedSection,
  agents,
  mcpConnections,
  skills,
  webSearchAvailable,
  masterKeyAvailable,
  onMcpConnectionsChange,
  onSkillsChange,
  onRefreshAgents,
  onDirtyChange,
  onOpenAgent,
}: {
  active: boolean
  requestedSection?: { section: AiCapabilitySection; nonce: number }
  agents: SiteAiAgentDto[]
  mcpConnections: AiMcpConnectionDto[]
  skills: AiSkillDto[]
  webSearchAvailable: boolean
  masterKeyAvailable: boolean
  onMcpConnectionsChange: Dispatch<SetStateAction<AiMcpConnectionDto[]>>
  onSkillsChange: Dispatch<SetStateAction<AiSkillDto[]>>
  onRefreshAgents: () => Promise<void>
  onDirtyChange: (dirty: boolean) => void
  onOpenAgent: (id?: string) => void
}) {
  const [section, setSection] = useState<AiCapabilitySection>('mcp')
  const [selection, setSelection] = useState<Partial<Record<AiCapabilityKind, string>>>({})
  const [mobileDetail, setMobileDetail] = useState(false)
  const [detailTab, setDetailTab] = useState<AiCapabilityDetailTab>('settings')
  const [edit, setEdit] = useState<{ base: AiCapabilityEntry | null; draft: AiCapabilityDraft } | null>(null)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [checkProgress, setCheckProgress] = useState<keyof typeof checkProgressLabels>('connecting')
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [error, setError] = useState<AiCapabilityFormError | null>(null)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const operationLock = useRef(false)
  const checkController = useRef<AbortController>(null)
  const dialogTrigger = useRef<HTMLElement>(null)
  const lastRequest = useRef<number>(null)
  const directory = useRef<HTMLElement>(null)
  const backButton = useRef<HTMLButtonElement>(null)
  const sectionTabs = useRef<HTMLDivElement>(null)
  const detail = useRef<HTMLElement>(null)

  const connectionEntries = useMemo(
    () => mcpConnections.map((config) => ({ kind: 'mcp' as const, config })),
    [mcpConnections],
  )
  const skillEntries = useMemo(() => skills.map((config) => ({ kind: 'skill' as const, config })), [skills])
  const entries = section === 'mcp' ? connectionEntries : skillEntries
  const selected =
    section === 'search' ? undefined : (entries.find((entry) => entry.config.id === selection[section]) ?? entries[0])
  const saved = edit ? edit.base : selected
  const draft = edit?.draft ?? (saved ? makeDraft(saved.kind, saved) : null)
  const dirty = Boolean(edit && differs(edit.draft, makeDraft(edit.draft.kind, edit.base)))
  const creating = edit?.base === null
  const pending = operation !== null
  const showSave = creating || dirty
  const name = saved?.config.name ?? (draft ? `新建 ${entryLabels[draft.kind]}` : '')
  const savedKind = saved?.kind
  const savedId = saved?.config.id
  const references = useMemo(
    () =>
      savedId
        ? agents.filter((agent) => (savedKind === 'mcp' ? agent.mcpConnectionIds : agent.skillIds).includes(savedId))
        : [],
    [agents, savedKind, savedId],
  )

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => () => checkController.current?.abort(), [])
  const receiveSection = useEffectEvent((kind: AiCapabilitySection) => {
    select({ section: kind }, document.activeElement instanceof HTMLElement ? document.activeElement : null)
  })
  useEffect(() => {
    if (!active || pending || !requestedSection || lastRequest.current === requestedSection.nonce) return
    lastRequest.current = requestedSection.nonce
    receiveSection(requestedSection.section)
  }, [active, pending, requestedSection])

  function focusDetail(selector: string, mobileOnly = false) {
    requestAnimationFrame(() => {
      if (mobileOnly && !backButton.current?.getClientRects().length) return
      const target = detail.current?.querySelector<HTMLElement>(selector)
      if (target?.getClientRects().length) target.focus()
    })
  }

  function focusDirectory() {
    requestAnimationFrame(() => {
      const aside = directory.current
      const button = aside?.querySelector<HTMLElement>('[aria-current="true"]') ?? aside?.querySelector('button')
      button?.focus()
    })
  }

  function showDestination(destination: Destination) {
    setFeedback(null)
    setError(null)
    setConfirmation(null)
    setEdit(null)
    if (destination === 'list') {
      setMobileDetail(false)
      focusDirectory()
      return
    }
    setDetailTab('settings')
    if ('section' in destination) {
      setSection(destination.section)
      setMobileDetail(false)
      return
    }
    setMobileDetail(true)
    if ('id' in destination) {
      if (section !== 'search') setSelection((previous) => ({ ...previous, [section]: destination.id }))
      focusDetail('#ai-capability-heading', true)
    } else {
      setEdit({ base: null, draft: makeDraft(destination.create) })
      focusDetail('input')
    }
  }

  function ask(action: Confirmation, trigger: HTMLElement | null) {
    dialogTrigger.current = trigger
    setConfirmation(action)
  }

  function select(destination: Destination, trigger: HTMLElement | null) {
    if (operationLock.current) return
    if (destination !== 'list') {
      if ('section' in destination && destination.section === section) return
      if ('id' in destination && destination.id === savedId) {
        setMobileDetail(true)
        focusDetail('#ai-capability-heading', true)
        return
      }
    }
    if (dirty) ask({ kind: 'switch', destination }, trigger)
    else showDestination(destination)
  }

  function change(next: AiCapabilityDraft) {
    if (operationLock.current) return
    setEdit({ base: saved ?? null, draft: next })
    if (error) setError(null)
    if (!feedback?.conflict) setFeedback(null)
  }

  function showFieldError(problem: AiCapabilityFormError) {
    setError(problem)
    setDetailTab('settings')
    if (!confirmation) {
      requestAnimationFrame(() => detail.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
    }
  }

  async function run(next: Operation, work: () => Promise<void>) {
    if (operationLock.current) return
    operationLock.current = true
    setOperation(next)
    setFeedback(null)
    try {
      await work()
    } catch (cause) {
      const result = feedbackFor(cause)
      const field =
        cause instanceof ApiRequestError && (next === 'save' || next === 'save-and-check')
          ? cause.code === 'AI_MCP_INVALID_ENDPOINT'
            ? 'endpoint'
            : cause.code === 'AI_MCP_CREDENTIAL_REQUIRED'
              ? 'bearerToken'
              : null
          : null
      if (field) showFieldError({ field, text: result.text })
      else setFeedback(result)
    } finally {
      operationLock.current = false
      setOperation(null)
    }
  }

  function updateConnection(config: AiMcpConnectionDto) {
    onMcpConnectionsChange((previous) =>
      previous.some((entry) => entry.id === config.id)
        ? previous.map((entry) => (entry.id === config.id ? config : entry))
        : [...previous, config],
    )
  }

  function updateSkill(config: AiSkillDto) {
    onSkillsChange((previous) =>
      previous.some((entry) => entry.id === config.id)
        ? previous.map((entry) => (entry.id === config.id ? config : entry))
        : [...previous, config],
    )
  }

  async function verify(connection: AiMcpConnectionDto) {
    const controller = new AbortController()
    checkController.current = controller
    setOperation('check')
    setCheckProgress('connecting')
    try {
      const checked = await checkAiMcpConnection(connection.id, connection.revision, {
        signal: controller.signal,
        onProgress: setCheckProgress,
      })
      updateConnection(checked)
      setEdit(null)
      setDetailTab('tools')
      setFeedback({ tone: 'ok', text: `连接验证通过，发现 ${checked.tools.length} 个工具。` })
      focusDetail('[role="tab"][aria-selected="true"]')
    } catch (cause) {
      if (!controller.signal.aborted) throw cause
      setFeedback({ tone: 'warn', text: '已停止等待验证。可以重新验证或载入最新配置。', refresh: true })
    } finally {
      checkController.current = null
    }
  }

  function requestSave(check = false, destination?: Destination) {
    if (!draft || !showSave || operationLock.current || feedback?.conflict) return
    let problem: AiCapabilityFormError | undefined
    if (!draft.name.trim()) {
      problem = { field: 'name', text: '请填写名称。' }
    } else if (draft.kind === 'mcp') {
      const endpointError = !saved || draft.endpoint.trim() ? mcpEndpointError(draft.endpoint) : undefined
      const token = draft.bearerToken.trim()
      if (endpointError) {
        problem = { field: 'endpoint', text: endpointError }
      } else if (!draft.clearBearerToken && token && !/^[\x21-\x7E]+$/.test(token)) {
        problem = { field: 'bearerToken', text: 'Bearer Token 含有空格或无效字符。' }
      }
    } else if (!draft.instructions.trim()) {
      problem = { field: 'instructions', text: '请填写 Skill 正文。' }
    }
    if (problem) {
      showFieldError(problem)
      return
    }
    setError(null)
    if (draft.kind === 'mcp' && draft.clearBearerToken) {
      ask(
        { kind: 'clear-token', check, destination },
        document.activeElement instanceof HTMLElement ? document.activeElement : null,
      )
      return
    }
    save(check, destination)
  }

  function save(check: boolean, destination?: Destination) {
    if (!draft) return
    const path = `${configPaths[draft.kind]}${saved ? `/${encodeURIComponent(saved.config.id)}` : ''}`
    const method = saved ? 'PUT' : 'POST'
    const fields = { name: draft.name, enabled: draft.enabled, revision: saved?.config.revision }
    void run(check ? 'save-and-check' : 'save', async () => {
      if (draft.kind === 'mcp') {
        const config = await aiRequest<AiMcpConnectionDto>(path, method, {
          ...fields,
          endpoint: draft.endpoint.trim() || undefined,
          bearerToken: draft.clearBearerToken ? null : draft.bearerToken.trim() || undefined,
        })
        updateConnection(config)
        setSelection((previous) => ({ ...previous, mcp: config.id }))
        setEdit(null)
        setConfirmation(null)
        if (check) {
          try {
            await verify(config)
          } catch (cause) {
            setFeedback(feedbackFor(cause, '配置已保存，验证未通过。'))
          }
          return
        }
      } else {
        const config = await aiRequest<AiSkillDto>(path, method, {
          ...fields,
          description: draft.description,
          instructions: draft.instructions,
        })
        updateSkill(config)
        setSelection((previous) => ({ ...previous, skill: config.id }))
        setEdit(null)
        setConfirmation(null)
      }
      if (destination) showDestination(destination)
      else focusDetail('#ai-capability-heading')
      setFeedback({ tone: 'ok', text: `已保存「${draft.name.trim()}」。` })
    })
  }

  function deleteEntry() {
    if (!saved) return
    const { id, revision } = saved.config
    void run('delete', async () => {
      await aiRequest(`${configPaths[saved.kind]}/${encodeURIComponent(id)}`, 'DELETE', { revision })
      if (saved.kind === 'mcp') onMcpConnectionsChange((previous) => previous.filter((entry) => entry.id !== id))
      else onSkillsChange((previous) => previous.filter((entry) => entry.id !== id))
      setEdit(null)
      setSelection((previous) => ({ ...previous, [saved.kind]: undefined }))
      setConfirmation(null)
      setDetailTab('settings')
      setMobileDetail(false)
      try {
        await onRefreshAgents()
        setFeedback({ tone: 'ok', text: `已删除「${saved.config.name}」。` })
      } catch {
        setFeedback({ tone: 'warn', text: `已删除「${saved.config.name}」。重新打开工作台可查看最新的 Agent 授权。` })
      }
      focusDirectory()
    })
  }

  function reload() {
    // 请求失败时保留 revision 冲突和未保存编辑，允许重试读取。
    const wasConflicted = feedback?.conflict
    void run('reload', async () => {
      try {
        const [connections, latestSkills] = await Promise.all([
          aiRequest<AiMcpConnectionDto[]>(configPaths.mcp),
          aiRequest<AiSkillDto[]>(configPaths.skill),
        ])
        onMcpConnectionsChange(connections)
        onSkillsChange(latestSkills)
        await onRefreshAgents()
        setEdit(null)
        setError(null)
        setConfirmation(null)
        setDetailTab('settings')
        setFeedback({ tone: 'ok', text: '已载入最新配置。' })
      } catch (cause) {
        setFeedback({ ...feedbackFor(cause), conflict: wasConflicted, refresh: true })
      }
    })
  }

  function confirm() {
    switch (confirmation?.kind) {
      case 'switch':
        showDestination(confirmation.destination)
        break
      case 'clear-token':
        save(confirmation.check, confirmation.destination)
        break
      case 'delete':
        deleteEntry()
        break
      case 'reload':
        reload()
        break
      default:
        if (creating) {
          showDestination('list')
        } else {
          setEdit(null)
          setError(null)
          if (!feedback?.conflict) setFeedback(null)
          setConfirmation(null)
        }
    }
  }

  const dialog =
    confirmation?.kind === 'switch'
      ? { title: '保存当前配置的更改？', description: `「${name}」有未保存的更改。`, label: '放弃更改' }
      : confirmation?.kind === 'clear-token'
        ? {
            title: '清除 Bearer Token？',
            description: `保存后将移除「${name}」的令牌。服务要求授权时，需要重新填写令牌并验证。`,
            label: '清除并保存',
          }
        : confirmation?.kind === 'delete'
          ? {
              title: `删除${saved ? ` ${entryLabels[saved.kind]}` : '配置'}？`,
              description: `将永久删除「${name}」，并移除该配置的全部 Agent 授权。${dirty ? '未保存的更改也将丢失。' : ''}`,
              label: '确认删除',
            }
          : confirmation?.kind === 'reload'
            ? { title: '载入最新配置？', description: '载入后将丢弃当前未保存的更改。', label: '载入最新配置' }
            : { title: '放弃未保存的更改？', description: `「${name}」未保存的更改将丢失。`, label: '放弃更改' }
  const destructive = confirmation?.kind === 'delete' || confirmation?.kind === 'clear-token'
  const switching = confirmation?.kind === 'switch'
  const switchLabel =
    switching && confirmation.destination !== 'list' && 'create' in confirmation.destination
      ? '保存并新建'
      : switching && confirmation.destination === 'list'
        ? '保存并返回'
        : '保存并切换'
  const checking = operation === 'check'
  const feedbackContent =
    feedback || checking ? (
      <AdminCallout tone={feedback?.tone ?? 'info'}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3">
          <p className="min-w-0 wrap-anywhere">{feedback?.text ?? checkProgressLabels[checkProgress]}</p>
          {checking ? (
            <Button variant="link" size="sm" className="min-h-11 px-0" onClick={() => checkController.current?.abort()}>
              停止验证
            </Button>
          ) : feedback?.conflict || feedback?.refresh ? (
            <Button
              variant="link"
              size="sm"
              className="min-h-11 px-0"
              disabled={pending}
              onClick={(event) => (dirty ? ask({ kind: 'reload' }, event.currentTarget) : reload())}
            >
              载入最新配置
            </Button>
          ) : null}
        </div>
      </AdminCallout>
    ) : null

  return (
    <>
      <Tabs
        value={section}
        activationMode="manual"
        className="min-w-0 gap-4"
        onValueChange={(value) =>
          select(
            { section: value as AiCapabilitySection },
            sectionTabs.current?.querySelector('[aria-selected="true"]') ?? null,
          )
        }
      >
        <TabsList
          ref={sectionTabs}
          aria-label="工具与技能分类"
          className="grid w-full min-w-0 grid-cols-3 sm:flex sm:w-fit"
        >
          {sections.map((kind) => (
            <TabsTrigger
              key={kind}
              value={kind}
              disabled={pending}
              className="min-h-11 min-w-0 px-1.5 text-xs sm:px-4 sm:text-sm"
            >
              {capabilitySectionLabels[kind]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={section} className="min-w-0">
          {section === 'search' ? (
            <div className="space-y-3">
              {feedbackContent}
              <WebSearchSettings available={webSearchAvailable} onOpenAgent={() => onOpenAgent()} />
            </div>
          ) : (
            <div className="grid min-w-0 items-start gap-4 md:grid-cols-[minmax(14.5rem,0.9fr)_minmax(0,2fr)]">
              <aside
                ref={directory}
                aria-label={capabilitySectionLabels[section]}
                className={cn(
                  'min-w-0 rounded-xl border border-hair bg-card/88 md:sticky md:top-16',
                  mobileDetail && 'hidden md:block',
                )}
              >
                <AiCapabilityDirectory
                  key={section}
                  kind={section}
                  entries={entries}
                  selectedId={savedId}
                  dirty={dirty}
                  creating={creating}
                  pending={pending}
                  masterKeyAvailable={masterKeyAvailable}
                  onCreate={(trigger) => select({ create: section }, trigger)}
                  onSelect={(id, trigger) => select({ id }, trigger)}
                />
                {!mobileDetail && feedbackContent ? <div className="px-3 pb-3 md:hidden">{feedbackContent}</div> : null}
              </aside>
              <div className={cn('min-w-0 space-y-3', !mobileDetail && 'hidden md:block')}>
                <Button
                  ref={backButton}
                  variant="ghost"
                  className="px-2 text-muted-foreground md:hidden"
                  disabled={pending}
                  onClick={(event) => select('list', event.currentTarget)}
                >
                  <ArrowLeft aria-hidden="true" />
                  返回{capabilitySectionLabels[section]}
                </Button>
                <section
                  ref={detail}
                  aria-labelledby="ai-capability-heading"
                  className="min-w-0 rounded-xl border border-hair bg-card/88"
                >
                  <AiCapabilityDetail
                    key={savedId ?? section}
                    kind={section}
                    entry={saved}
                    draft={draft}
                    showSave={showSave}
                    pending={pending}
                    checking={checking}
                    conflict={Boolean(feedback?.conflict)}
                    error={error}
                    masterKeyAvailable={masterKeyAvailable}
                    agents={references}
                    feedback={feedbackContent}
                    tab={detailTab}
                    onTabChange={setDetailTab}
                    onCheck={(connection) => void run('check', () => verify(connection))}
                    onDelete={(trigger) => ask({ kind: 'delete' }, trigger)}
                    onOpenAgent={onOpenAgent}
                    onChange={change}
                    onSubmit={() => requestSave(draft?.kind === 'mcp')}
                  />
                </section>
                <DirtyBar
                  visible={showSave}
                  className="[&>div:last-child]:shrink [&>div>button]:min-h-11"
                  message={creating ? '新配置尚未保存' : undefined}
                  pending={operation === (draft?.kind === 'mcp' ? 'save-and-check' : 'save')}
                  saveDisabled={pending || feedback?.conflict}
                  onDiscard={
                    pending
                      ? undefined
                      : () =>
                          dirty
                            ? ask(
                                { kind: 'discard' },
                                document.activeElement instanceof HTMLElement ? document.activeElement : null,
                              )
                            : showDestination('list')
                  }
                  onSave={() => requestSave(draft?.kind === 'mcp')}
                  saveLabel={draft?.kind === 'mcp' ? '保存并验证' : '保存'}
                  extraActions={
                    draft?.kind === 'mcp' ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={pending || feedback?.conflict}
                        pending={operation === 'save'}
                        onClick={() => requestSave()}
                      >
                        仅保存
                      </Button>
                    ) : null
                  }
                />
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>
      <AlertDialog
        open={active && confirmation !== null}
        triggerRef={dialogTrigger}
        onOpenChange={(open) => {
          if (!open && !operationLock.current) setConfirmation(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dialog.title}</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">{dialog.description}</AlertDialogDescription>
          </AlertDialogHeader>
          {error || (feedback?.tone === 'error' && confirmation?.kind !== 'discard') ? (
            <AdminCallout tone="error">{error?.text ?? feedback?.text}</AdminCallout>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{switching ? '留在此页' : '取消'}</AlertDialogCancel>
            <Button
              variant={destructive ? 'destructive' : 'outline'}
              disabled={pending || (destructive && feedback?.conflict)}
              onClick={confirm}
            >
              {dialog.label}
            </Button>
            {switching ? (
              <Button
                disabled={pending || feedback?.conflict}
                pending={operation === 'save'}
                onClick={() => requestSave(false, confirmation.destination)}
              >
                {switchLabel}
              </Button>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function WebSearchSettings({ available, onOpenAgent }: { available: boolean; onOpenAgent: () => void }) {
  return (
    <section aria-labelledby="ai-web-search-heading" className="min-w-0 rounded-xl border border-hair bg-card/88">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hair px-4 py-4 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Globe aria-hidden="true" className="size-5 shrink-0 text-primary" />
          <h2 id="ai-web-search-heading" className="text-base font-semibold">
            联网搜索
          </h2>
          <StatusPill tone={available ? 'ok' : 'warn'} dot>
            {available ? '已配置' : '未配置'}
          </StatusPill>
        </div>
        <Button variant="outline" onClick={onOpenAgent} size="sm" className="h-11">
          前往 Agent 管理 <ArrowRight aria-hidden="true" />
        </Button>
      </header>
      <div className="px-4 py-5 sm:px-6">
        <p className="text-sm leading-relaxed wrap-anywhere text-muted-foreground">
          {available ? (
            '在 Agent 管理中启用联网搜索，即可通过 Tavily 搜索公开网页。'
          ) : (
            <>
              在服务端设置 <code className="font-mono text-foreground">TAVILY_API_KEY</code>，重启服务后即可启用。
            </>
          )}
        </p>
      </div>
    </section>
  )
}
