import type { ReactNode } from 'react'
import type { StatusPillTone } from '../ui/status-pill'
import type { AiCapabilityEntry, AiCapabilityKind } from './ai-capability-directory'
import type { AiCapabilityDraft, AiCapabilityFormError } from './ai-capability-form'
import type { SiteAiAgentDto } from '@/lib/ai-article-agent'
import type { AiMcpConnectionDto } from '@/lib/ai-capabilities'
import { ArrowRight, ChevronDown, Ellipsis, RefreshCw, Trash2 } from 'lucide-react'
import { useDeferredValue, useId, useMemo, useRef, useState } from 'react'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { StatusPill } from '../ui/status-pill'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { capabilitySectionLabels } from './ai-capability-directory'
import { AiCapabilityForm, mcpConnectionStatus } from './ai-capability-form'
import { AiCatalogPagination, AiCatalogSearch } from './ai-catalog-controls'
import { ModelCheckedAt } from './ai-model-form-shared'
import { AiTextResult } from './ai-text-result'

export type AiCapabilityDetailTab = 'settings' | 'tools' | 'agents'

const PAGE_SIZE = 10

export function AiCapabilityDetail({
  kind,
  entry,
  draft,
  showSave,
  pending,
  checking,
  conflict,
  error,
  masterKeyAvailable,
  agents,
  feedback,
  tab,
  onTabChange,
  onCheck,
  onDelete,
  onOpenAgent,
  onChange,
  onSubmit,
}: {
  kind: AiCapabilityKind
  entry?: AiCapabilityEntry | null
  draft: AiCapabilityDraft | null
  showSave: boolean
  pending: boolean
  checking: boolean
  conflict: boolean
  error: AiCapabilityFormError | null
  masterKeyAvailable: boolean
  agents: SiteAiAgentDto[]
  feedback: ReactNode
  tab: AiCapabilityDetailTab
  onTabChange: (tab: AiCapabilityDetailTab) => void
  onCheck: (connection: AiMcpConnectionDto) => void
  onDelete: (trigger: HTMLElement | null) => void
  onOpenAgent: (id?: string) => void
  onChange: (draft: AiCapabilityDraft) => void
  onSubmit: () => void
}) {
  const menuTrigger = useRef<HTMLButtonElement>(null)

  if (!draft) {
    return (
      <div className="space-y-3 px-4 py-6 sm:px-6">
        <h2 id="ai-capability-heading" tabIndex={-1} className="text-base font-semibold">
          {kind === 'mcp' ? '选择一个连接' : '选择一个 Skill'}
        </h2>
        {feedback}
      </div>
    )
  }

  const status: { label: string; tone: StatusPillTone } | undefined = entry
    ? entry.kind === 'mcp'
      ? mcpConnectionStatus(entry.config, masterKeyAvailable)
      : entry.config.enabled
        ? { label: '可用', tone: 'ok' }
        : { label: '已停用', tone: 'muted' }
    : undefined
  const connection = entry?.kind === 'mcp' ? entry.config : undefined
  const settings = (
    <AiCapabilityForm
      key={`${entry?.config.id ?? 'new'}:${entry?.config.revision ?? 0}`}
      draft={draft}
      connection={connection}
      pending={pending}
      error={error}
      onChange={onChange}
      onSubmit={onSubmit}
    />
  )

  return (
    <>
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-x-5 gap-y-3 border-b border-hair px-4 py-4 sm:px-6">
        <div className="min-w-0 flex-1 basis-48 space-y-1.5">
          <h2
            id="ai-capability-heading"
            tabIndex={-1}
            className="text-lg leading-snug font-semibold wrap-anywhere outline-none"
          >
            {entry?.config.name ?? (draft.kind === 'mcp' ? '新建 MCP 连接' : '新建 Skill')}
          </h2>
          {status ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <StatusPill tone={status.tone} dot>
                {status.label}
              </StatusPill>
              {connection?.checkedAt ? (
                <span className="text-xs text-muted-foreground">
                  <ModelCheckedAt value={connection.checkedAt} />
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
        {entry ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {connection && !showSave ? (
              <Button
                variant={connection.status === 'needs_check' ? 'default' : 'outline'}
                size="sm"
                className="h-11"
                pending={checking}
                disabled={pending || conflict}
                onClick={() => onCheck(connection)}
              >
                <RefreshCw aria-hidden="true" />
                验证连接
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  ref={menuTrigger}
                  variant="ghost"
                  size="icon"
                  aria-label={`更多${capabilitySectionLabels[kind]}操作`}
                  disabled={pending}
                >
                  <Ellipsis aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem variant="destructive" onSelect={() => onDelete(menuTrigger.current)}>
                  <Trash2 aria-hidden="true" />
                  删除 {kind === 'mcp' ? 'MCP 连接' : 'Skill'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </header>
      {feedback ? <div className="px-4 pt-4 sm:px-6">{feedback}</div> : null}
      {entry ? (
        <Tabs
          value={tab}
          activationMode="manual"
          className="min-w-0 gap-0"
          onValueChange={(value) => onTabChange(value as AiCapabilityDetailTab)}
        >
          <TabsList
            variant="line"
            aria-label="配置详情"
            className="w-full min-w-0 justify-start gap-0 border-b border-hair px-2 sm:gap-2 sm:px-4"
          >
            <TabsTrigger value="settings" className="min-h-11 flex-none px-2.5 text-xs sm:px-3 sm:text-sm">
              配置
            </TabsTrigger>
            {connection ? (
              <TabsTrigger value="tools" className="min-h-11 flex-none gap-1.5 px-2.5 text-xs sm:px-3 sm:text-sm">
                工具目录
                {connection.status === 'ready' ? (
                  <span className="text-xs text-muted-foreground tabular-nums">{connection.tools.length}</span>
                ) : null}
              </TabsTrigger>
            ) : null}
            <TabsTrigger value="agents" className="min-h-11 flex-none gap-1.5 px-2.5 text-xs sm:px-3 sm:text-sm">
              Agent 授权 <span className="text-xs text-muted-foreground tabular-nums">{agents.length}</span>
            </TabsTrigger>
          </TabsList>
          <TabsContent value="settings" forceMount className="min-w-0 data-[state=inactive]:hidden">
            {settings}
          </TabsContent>
          {connection ? (
            <TabsContent value="tools" className="min-w-0 px-4 pt-4 pb-5 sm:px-6">
              <McpToolDirectory key={connection.revision} connection={connection} />
            </TabsContent>
          ) : null}
          <TabsContent value="agents" className="min-w-0 px-4 py-4 sm:px-6">
            <AgentReferences agents={agents} onOpenAgent={onOpenAgent} />
          </TabsContent>
        </Tabs>
      ) : (
        settings
      )}
    </>
  )
}

function McpToolDirectory({ connection }: { connection: AiMcpConnectionDto }) {
  const [query, setQuery] = useState('')
  const [requestedPage, setRequestedPage] = useState(0)
  const search = useDeferredValue(query.trim().toLowerCase())
  const tools = connection.tools
  const filtered = useMemo(
    () =>
      search
        ? tools.filter(
            (tool) => tool.name.toLowerCase().includes(search) || tool.description.toLowerCase().includes(search),
          )
        : tools,
    [tools, search],
  )
  const pageCount = Math.ceil(filtered.length / PAGE_SIZE)
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1))

  if (!tools.length) {
    return (
      <p className="py-2 text-sm text-muted-foreground">
        {connection.status === 'ready' ? '此服务没有提供工具。' : '验证连接后即可查看服务提供的工具。'}
      </p>
    )
  }

  return (
    <div className="space-y-3">
      <AiCatalogSearch
        label="搜索工具名称或说明"
        value={query}
        onChange={(value) => {
          setQuery(value)
          setRequestedPage(0)
        }}
      />
      {search ? (
        <p role="status" className="text-xs text-muted-foreground tabular-nums">
          {filtered.length ? `${filtered.length} 个匹配工具` : '没有匹配的工具。'}
        </p>
      ) : null}
      {filtered.length ? (
        <ul className="divide-y divide-hair border-t border-hair">
          {filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((tool) => (
            <li key={tool.name} className="min-w-0">
              <McpToolDescription name={tool.name} description={tool.description} />
            </li>
          ))}
        </ul>
      ) : null}
      <AiCatalogPagination page={page} pageCount={pageCount} onChange={setRequestedPage} />
    </div>
  )
}

function McpToolDescription({ name, description }: { name: string; description: string }) {
  const id = useId()
  const verbose = description.length > 180
  if (!verbose) {
    return (
      <div className="space-y-1 px-1 py-3">
        <p className="font-mono text-sm font-medium wrap-anywhere">{name}</p>
        {description ? (
          <p className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">{description}</p>
        ) : null}
      </div>
    )
  }
  return (
    <Collapsible>
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          className="group h-auto min-h-11 w-full items-start justify-between gap-3 px-1 py-3 text-left whitespace-normal"
          aria-describedby={id}
        >
          <span className="min-w-0 space-y-1">
            <span className="block font-mono text-sm wrap-anywhere">{name}</span>
            <span
              id={id}
              className="block text-xs leading-relaxed font-normal wrap-anywhere text-muted-foreground group-data-[state=open]:hidden"
            >
              {description.slice(0, 180)}…
            </span>
          </span>
          <ChevronDown aria-hidden="true" className="mt-0.5 text-muted-foreground group-data-[state=open]:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pb-3">
        <AiTextResult text={description} label="工具完整说明" downloadName="mcp-tool-description.txt" />
      </CollapsibleContent>
    </Collapsible>
  )
}

function AgentReferences({ agents, onOpenAgent }: { agents: SiteAiAgentDto[]; onOpenAgent: (id?: string) => void }) {
  const [requestedPage, setRequestedPage] = useState(0)
  const pageCount = Math.ceil(agents.length / PAGE_SIZE)
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1))
  return (
    <>
      {agents.length ? (
        <ul className="divide-y divide-hair">
          {agents.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((agent) => (
            <li key={agent.id}>
              <Button
                variant="ghost"
                onClick={() => onOpenAgent(agent.id)}
                className="h-auto min-h-11 w-full justify-between gap-3 px-2 text-left whitespace-normal"
              >
                <span className="min-w-0 wrap-anywhere">{agent.name}</span>
                <ArrowRight aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">暂无 Agent 授权。</p>
          <Button variant="link" onClick={() => onOpenAgent()} className="min-h-11 px-0">
            前往 Agent 管理 <ArrowRight aria-hidden="true" />
          </Button>
        </div>
      )}
      <AiCatalogPagination page={page} pageCount={pageCount} onChange={setRequestedPage} />
    </>
  )
}
