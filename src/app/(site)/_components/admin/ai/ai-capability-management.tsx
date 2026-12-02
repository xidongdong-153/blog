'use client'

import type { Dispatch, SetStateAction } from 'react'
import type { AiCapabilityDraft, AiCapabilityFormError } from './ai-capability-form'
import type { SiteAiAgentDto } from '@/lib/ai-article-agent'
import type { AiMcpConnectionDto, AiSkillDto } from '@/lib/ai-capabilities'
import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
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
import { AiCapabilityForm, mcpConnectionStatus } from './ai-capability-form'
import { modelServiceUrlError } from './ai-model-form-shared'
import { aiRequest } from './ai-request'

type Entry = { kind: 'mcp'; config: AiMcpConnectionDto } | { kind: 'skill'; config: AiSkillDto }
type EntryKind = Entry['kind']
type Destination = { entryKey: string } | { newKind: EntryKind }
type Confirmation =
  | { kind: 'switch'; destination: Destination }
  | { kind: 'clear-token'; check: boolean; destination?: Destination }
  | { kind: 'delete' | 'discard' | 'reload' }
type Operation = 'save' | 'save-and-check' | 'check' | 'delete' | 'reload'
interface Feedback {
  tone: 'ok' | 'warn' | 'error'
  text: string
  conflict?: boolean
}

const NEW_ENTRY = 'new-entry'
const configPaths = { mcp: '/mcp-connections', skill: '/skills' }
const entryLabels = { mcp: 'MCP 连接', skill: 'Skill' }

function entryKey(entry: Entry): string {
  return `${entry.kind}:${entry.config.id}`
}

function makeDraft(kind: EntryKind, entry?: Entry | null): AiCapabilityDraft {
  const base = { name: entry?.config.name ?? '', enabled: entry?.config.enabled ?? true }
  return kind === 'mcp'
    ? {
        ...base,
        kind,
        endpoint: entry?.kind === 'mcp' ? entry.config.endpoint : '',
        bearerToken: '',
        clearBearerToken: false,
      }
    : {
        ...base,
        kind,
        description: entry?.kind === 'skill' ? entry.config.description : '',
        instructions: entry?.kind === 'skill' ? entry.config.instructions : '',
      }
}

function differs(next: AiCapabilityDraft, base: AiCapabilityDraft): boolean {
  if (next.name !== base.name || next.enabled !== base.enabled) return true
  if (next.kind === 'mcp' && base.kind === 'mcp') {
    return (
      next.endpoint !== base.endpoint ||
      next.bearerToken !== base.bearerToken ||
      next.clearBearerToken !== base.clearBearerToken
    )
  }
  return (
    next.kind === 'skill' &&
    base.kind === 'skill' &&
    (next.description !== base.description || next.instructions !== base.instructions)
  )
}

function messageOf(cause: unknown): string {
  return cause instanceof ApiRequestError ? cause.message : '操作失败，请重试。'
}

/** 维护全局 MCP 连接和 Skills，离开标签时保留当前编辑。 */
export function AiCapabilityManagement({
  active,
  agents,
  mcpConnections,
  skills,
  webSearchAvailable,
  masterKeyAvailable,
  onMcpConnectionsChange,
  onSkillsChange,
  onRefreshAgents,
  onDirtyChange,
}: {
  active: boolean
  agents: SiteAiAgentDto[]
  mcpConnections: AiMcpConnectionDto[]
  skills: AiSkillDto[]
  webSearchAvailable: boolean
  masterKeyAvailable: boolean
  onMcpConnectionsChange: Dispatch<SetStateAction<AiMcpConnectionDto[]>>
  onSkillsChange: Dispatch<SetStateAction<AiSkillDto[]>>
  onRefreshAgents: () => Promise<void>
  onDirtyChange: (dirty: boolean) => void
}) {
  const [selection, setSelection] = useState<string>()
  const [edit, setEdit] = useState<{ base: Entry | null; draft: AiCapabilityDraft } | null>(null)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [error, setError] = useState<AiCapabilityFormError | null>(null)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const operationLock = useRef(false)
  const dialogTrigger = useRef<HTMLElement>(null)
  const newTrigger = useRef<HTMLButtonElement>(null)
  const narrowTrigger = useRef<HTMLButtonElement>(null)
  const detail = useRef<HTMLElement>(null)

  const entries: Entry[] = [
    ...mcpConnections.map((config) => ({ kind: 'mcp' as const, config })),
    ...skills.map((config) => ({ kind: 'skill' as const, config })),
  ]
  const groups = [
    { kind: 'mcp' as const, label: 'MCP 连接', entries: entries.filter((entry) => entry.kind === 'mcp') },
    { kind: 'skill' as const, label: 'Skills', entries: entries.filter((entry) => entry.kind === 'skill') },
  ]
  const selected = entries.find((entry) => entryKey(entry) === selection) ?? entries[0]
  const saved = edit ? edit.base : selected
  const draft = edit?.draft ?? (saved ? makeDraft(saved.kind, saved) : null)
  const dirty = Boolean(edit && differs(edit.draft, makeDraft(edit.draft.kind, edit.base)))
  const creating = edit?.base === null
  const currentKey = saved ? entryKey(saved) : creating ? NEW_ENTRY : ''
  const pending = operation !== null
  const name = saved?.config.name ?? (draft ? `新 ${entryLabels[draft.kind]}` : '')
  const status =
    saved?.kind === 'mcp'
      ? mcpConnectionStatus(saved.config, masterKeyAvailable)
      : saved?.config.enabled
        ? { label: '可用', tone: 'ok' as const }
        : { label: '已停用', tone: 'muted' as const }
  const referenceCount = saved
    ? agents.filter((agent) =>
        (saved.kind === 'mcp' ? agent.mcpConnectionIds : agent.skillIds).includes(saved.config.id),
      ).length
    : 0

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])

  function showDestination(destination: Destination) {
    setFeedback(null)
    setError(null)
    setConfirmation(null)
    if ('entryKey' in destination) {
      setSelection(destination.entryKey)
      setEdit(null)
    } else {
      setEdit({ base: null, draft: makeDraft(destination.newKind) })
      requestAnimationFrame(() => detail.current?.querySelector('input')?.focus())
    }
  }

  function ask(action: Confirmation, trigger: HTMLElement | null) {
    dialogTrigger.current = trigger
    setConfirmation(action)
  }

  function select(destination: Destination, trigger: HTMLElement | null) {
    if (operationLock.current || ('entryKey' in destination && destination.entryKey === currentKey)) return
    if (dirty) ask({ kind: 'switch', destination }, trigger)
    else showDestination(destination)
  }

  function change(next: AiCapabilityDraft) {
    if (operationLock.current) return
    setEdit({ base: saved ?? null, draft: next })
    if (error) setError(null)
    if (!feedback?.conflict) setFeedback(null)
  }

  async function run(operation: Operation, work: () => Promise<void>) {
    if (operationLock.current) return
    operationLock.current = true
    setOperation(operation)
    setFeedback(null)
    try {
      await work()
    } catch (cause) {
      const conflict = cause instanceof ApiRequestError && (cause.status === 409 || cause.status === 404)
      setFeedback({ tone: 'error', text: messageOf(cause), conflict })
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
    const checked = await aiRequest<AiMcpConnectionDto>(
      `/mcp-connections/${encodeURIComponent(connection.id)}/check`,
      'POST',
      { revision: connection.revision },
    )
    updateConnection(checked)
    setEdit(null)
    setFeedback({ tone: 'ok', text: `连接验证通过，发现 ${checked.tools.length} 个工具。` })
  }

  function requestSave(check = false, destination?: Destination) {
    if (!draft || (!creating && !dirty) || operationLock.current || feedback?.conflict) return
    let problem: AiCapabilityFormError | undefined
    if (!draft.name.trim()) {
      problem = { field: 'name', text: '请填写名称。' }
    } else if (draft.kind === 'mcp') {
      const endpointError = modelServiceUrlError(draft.endpoint)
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
      setError(problem)
      if (!confirmation)
        requestAnimationFrame(() => detail.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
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
          endpoint: draft.endpoint,
          bearerToken: draft.clearBearerToken ? null : draft.bearerToken.trim() || undefined,
        })
        updateConnection(config)
        setSelection(entryKey({ kind: 'mcp', config }))
        setEdit(null)
        setConfirmation(null)
        if (check) {
          setOperation('check')
          try {
            await verify(config)
          } catch (cause) {
            const conflict = cause instanceof ApiRequestError && (cause.status === 409 || cause.status === 404)
            setFeedback({ tone: 'error', text: `配置已保存，验证未通过。${messageOf(cause)}`, conflict })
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
        setSelection(entryKey({ kind: 'skill', config }))
        setEdit(null)
        setConfirmation(null)
      }
      if (destination) showDestination(destination)
      setFeedback({ tone: 'ok', text: '配置已保存。' })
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
      setSelection(undefined)
      setConfirmation(null)
      try {
        await onRefreshAgents()
        setFeedback({ tone: 'ok', text: `已删除「${saved.config.name}」。` })
      } catch {
        setFeedback({ tone: 'warn', text: `已删除「${saved.config.name}」。重新打开工作台可查看最新的 Agent 授权。` })
      }
    })
  }

  function reload() {
    void run('reload', async () => {
      const [connections, latestSkills] = await Promise.all([
        aiRequest<AiMcpConnectionDto[]>(configPaths.mcp),
        aiRequest<AiSkillDto[]>(configPaths.skill),
      ])
      onMcpConnectionsChange(connections)
      onSkillsChange(latestSkills)
      setEdit(null)
      setError(null)
      setConfirmation(null)
    })
  }

  function confirm() {
    if (confirmation?.kind === 'switch') {
      showDestination(confirmation.destination)
    } else if (confirmation?.kind === 'clear-token') {
      save(confirmation.check, confirmation.destination)
    } else if (confirmation?.kind === 'delete') {
      deleteEntry()
    } else if (confirmation?.kind === 'reload') {
      reload()
    } else {
      setEdit(null)
      setError(null)
      if (!feedback?.conflict) setFeedback(null)
      setConfirmation(null)
    }
  }

  const dialog =
    confirmation?.kind === 'switch'
      ? {
          title: '保存当前配置的更改？',
          description: `「${name}」有未保存的更改。`,
          label: '放弃更改',
        }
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
            ? {
                title: '载入最新配置？',
                description: '载入后将丢弃当前未保存的更改。',
                label: '载入最新配置',
              }
            : {
                title: '放弃未保存的更改？',
                description: `「${name}」未保存的更改将丢失。`,
                label: '放弃更改',
              }
  const destructive = confirmation?.kind === 'delete' || confirmation?.kind === 'clear-token'
  const showSave = creating || dirty

  return (
    <div className="space-y-4">
      <section
        aria-labelledby="ai-web-search-heading"
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-hair bg-card/88 px-4 py-3 sm:px-6"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 id="ai-web-search-heading" className="text-sm font-semibold">
            联网搜索
          </h2>
          <StatusPill tone={webSearchAvailable ? 'ok' : 'warn'} dot>
            {webSearchAvailable ? '已配置' : '未配置'}
          </StatusPill>
        </div>
        <p className="text-xs wrap-anywhere text-muted-foreground">
          {webSearchAvailable ? '在 Agent 管理中启用 Tavily 网页搜索。' : '在服务端设置 TAVILY_API_KEY，重启后可用。'}
        </p>
      </section>
      <div className="grid min-w-0 items-start gap-4 md:grid-cols-[13.75rem_minmax(0,1fr)] xl:grid-cols-[16.25rem_minmax(0,1fr)]">
        <aside
          aria-label="选择 MCP 连接或 Skill"
          className="min-w-0 rounded-xl border border-hair bg-card/88 md:sticky md:top-16"
        >
          <div className="flex min-w-0 items-center justify-end gap-2 p-3">
            <div className="min-w-0 flex-1 md:hidden">
              <Select
                value={currentKey}
                disabled={pending || !entries.length}
                onValueChange={(entryKey) => select({ entryKey }, narrowTrigger.current)}
              >
                <SelectTrigger ref={narrowTrigger} aria-label="选择配置" className="w-full">
                  <SelectValue placeholder="选择配置">{name || undefined}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {groups
                    .filter((group) => group.entries.length > 0)
                    .map((group) => (
                      <SelectGroup key={group.kind}>
                        <SelectLabel>{group.label}</SelectLabel>
                        {group.entries.map((entry) => (
                          <SelectItem key={entryKey(entry)} value={entryKey(entry)} className="wrap-anywhere">
                            {entry.config.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  {creating ? (
                    <SelectItem value={NEW_ENTRY} disabled>
                      {name}
                    </SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button ref={newTrigger} variant="outline" size="sm" className="h-11" disabled={pending}>
                  <Plus aria-hidden="true" /> 新建
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => select({ newKind: 'mcp' }, newTrigger.current)}>
                  新建 MCP 连接
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => select({ newKind: 'skill' }, newTrigger.current)}>
                  新建 Skill
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="hidden max-h-[calc(100dvh-12rem)] overflow-y-auto border-t border-hair px-2 py-2 md:block">
            {groups.map((group) => (
              <div key={group.kind} className="space-y-1 px-1 pb-3 last:pb-1">
                <h3 className="px-2.5 pt-1 text-xs font-medium text-muted-foreground">{group.label}</h3>
                <ul className="space-y-0.5">
                  {group.entries.map((entry) => {
                    const key = entryKey(entry)
                    const isSelected = key === currentKey
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          disabled={pending}
                          aria-current={isSelected ? 'true' : undefined}
                          className={cn(
                            'w-full cursor-pointer rounded-md px-2.5 py-2.5 text-left text-sm wrap-anywhere hover:bg-muted/75 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-wait',
                            isSelected && 'bg-primary/9 text-primary hover:bg-primary/12',
                          )}
                          onClick={(event) => select({ entryKey: key }, event.currentTarget)}
                        >
                          {entry.config.name}
                          {isSelected && dirty ? <span className="ml-2 text-xs">未保存</span> : null}
                        </button>
                      </li>
                    )
                  })}
                  {creating && draft?.kind === group.kind ? (
                    <li aria-current="true" className="rounded-md bg-primary/9 px-2.5 py-2.5 text-sm text-primary">
                      {name}
                    </li>
                  ) : null}
                  {group.entries.length === 0 && draft?.kind !== group.kind ? (
                    <li className="px-2.5 py-2 text-xs text-muted-foreground">暂无{entryLabels[group.kind]}</li>
                  ) : null}
                </ul>
              </div>
            ))}
          </div>
        </aside>
        <div className="min-w-0 space-y-3">
          <section
            ref={detail}
            aria-labelledby="ai-capability-heading"
            aria-busy={pending || undefined}
            className="min-w-0 rounded-xl border border-hair bg-card/88"
          >
            {draft ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-hair px-4 py-3 sm:px-6">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <h2 id="ai-capability-heading" className="min-w-0 text-base font-semibold wrap-anywhere">
                      {creating ? `新建 ${entryLabels[draft.kind]}` : name}
                    </h2>
                    {saved ? (
                      <StatusPill tone={status.tone} dot>
                        {status.label}
                      </StatusPill>
                    ) : null}
                    {referenceCount > 0 ? (
                      <span className="text-xs text-muted-foreground">{referenceCount} 个 Agent 已授权</span>
                    ) : null}
                  </div>
                  {saved ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {saved.kind === 'mcp' && !showSave ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-11"
                          pending={operation === 'check'}
                          disabled={pending || feedback?.conflict}
                          onClick={() => void run('check', () => verify(saved.config))}
                        >
                          验证连接
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`删除 ${entryLabels[draft.kind]}`}
                        disabled={pending}
                        onClick={(event) => ask({ kind: 'delete' }, event.currentTarget)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  ) : null}
                </div>
                <AiCapabilityForm
                  draft={draft}
                  connection={saved?.kind === 'mcp' ? saved.config : undefined}
                  pending={pending}
                  error={error}
                  onChange={change}
                  onSubmit={() => requestSave(draft.kind === 'mcp')}
                />
              </>
            ) : (
              <div className="px-4 py-8 sm:px-6">
                <h2 id="ai-capability-heading" className="text-base font-semibold">
                  暂无配置
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">新建 MCP 连接或 Skill 后，可在 Agent 管理中授权。</p>
              </div>
            )}
            {feedback || operation === 'check' ? (
              <div className="px-4 pb-4 sm:px-6">
                <AdminCallout tone={feedback?.tone ?? 'info'}>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3">
                    <p className="min-w-0 wrap-anywhere">{feedback?.text ?? '正在验证连接并读取工具…'}</p>
                    {feedback?.conflict ? (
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
              </div>
            ) : null}
          </section>
          <DirtyBar
            visible={showSave}
            className="[&>div:last-child]:min-w-0 [&>div>button]:min-h-11"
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
                      : setEdit(null)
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
            <AlertDialogCancel disabled={pending}>
              {confirmation?.kind === 'switch' ? '留在此页' : '取消'}
            </AlertDialogCancel>
            <Button
              variant={destructive ? 'destructive' : 'outline'}
              disabled={pending || (destructive && feedback?.conflict)}
              onClick={confirm}
            >
              {dialog.label}
            </Button>
            {confirmation?.kind === 'switch' ? (
              <Button
                disabled={pending || feedback?.conflict}
                pending={operation === 'save'}
                onClick={() => requestSave(false, confirmation.destination)}
              >
                {'newKind' in confirmation.destination ? '保存并新建' : '保存并切换'}
              </Button>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
