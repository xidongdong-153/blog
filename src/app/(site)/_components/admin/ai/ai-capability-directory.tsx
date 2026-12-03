import type { AiMcpConnectionDto, AiSkillDto } from '@/lib/ai-capabilities'
import { ChevronRight, Plus } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { StatusPill } from '../ui/status-pill'
import { mcpConnectionStatus } from './ai-capability-form'
import { AiCatalogPagination, AiCatalogSearch } from './ai-catalog-controls'

export type AiCapabilityEntry = { kind: 'mcp'; config: AiMcpConnectionDto } | { kind: 'skill'; config: AiSkillDto }
export type AiCapabilityKind = AiCapabilityEntry['kind']
export type AiCapabilitySection = AiCapabilityKind | 'search'

export const capabilitySectionLabels: Record<AiCapabilitySection, string> = {
  mcp: 'MCP 连接',
  skill: 'Skills',
  search: '联网搜索',
}

const PAGE_SIZE = 8

export function AiCapabilityDirectory({
  kind,
  entries,
  selectedId,
  dirty,
  creating,
  pending,
  masterKeyAvailable,
  onCreate,
  onSelect,
}: {
  kind: AiCapabilityKind
  entries: AiCapabilityEntry[]
  selectedId?: string
  dirty: boolean
  creating: boolean
  pending: boolean
  masterKeyAvailable: boolean
  onCreate: (trigger: HTMLElement) => void
  onSelect: (id: string, trigger: HTMLElement) => void
}) {
  const [query, setQuery] = useState('')
  const [requestedPage, setRequestedPage] = useState(0)
  const search = useDeferredValue(query.trim().toLowerCase())
  const filtered = useMemo(
    () =>
      search
        ? entries.filter((entry) => {
            const description = entry.kind === 'mcp' ? entry.config.endpoint : entry.config.description
            return entry.config.name.toLowerCase().includes(search) || description.toLowerCase().includes(search)
          })
        : entries,
    [entries, search],
  )
  const pageCount = Math.ceil(filtered.length / PAGE_SIZE)
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1))
  const title = capabilitySectionLabels[kind]

  return (
    <>
      <div className="space-y-3 border-b border-hair px-3 py-3 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          <Button
            variant="outline"
            size="sm"
            className="h-11"
            disabled={pending || creating}
            onClick={(event) => onCreate(event.currentTarget)}
          >
            <Plus aria-hidden="true" />
            {kind === 'mcp' ? '新建 MCP 连接' : '新建 Skill'}
          </Button>
        </div>
        {entries.length ? (
          <AiCatalogSearch
            label={kind === 'mcp' ? '搜索连接' : '搜索 Skills'}
            value={query}
            onChange={(value) => {
              setQuery(value)
              setRequestedPage(0)
            }}
          />
        ) : null}
      </div>
      <div className="px-3 pb-1 sm:px-4">
        {creating ? <p className="border-b border-hair py-3 text-sm font-medium text-primary">正在新建</p> : null}
        {filtered.length ? (
          <ul className="divide-y divide-hair">
            {filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((entry) => {
              const current = entry.config.id === selectedId
              const status =
                entry.kind === 'mcp'
                  ? mcpConnectionStatus(entry.config, masterKeyAvailable)
                  : entry.config.enabled
                    ? { label: '可用', tone: 'ok' as const }
                    : { label: '已停用', tone: 'muted' as const }
              return (
                <li key={entry.config.id}>
                  <button
                    type="button"
                    disabled={pending}
                    aria-current={current ? 'true' : undefined}
                    className={cn(
                      'flex min-h-14 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-muted/75 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-wait',
                      current && 'md:bg-primary/7 md:hover:bg-primary/12',
                    )}
                    onClick={(event) => onSelect(entry.config.id, event.currentTarget)}
                  >
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block truncate text-sm font-medium">{entry.config.name}</span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        <StatusPill tone={status.tone} dot>
                          {status.label}
                        </StatusPill>
                        {entry.kind === 'mcp' && entry.config.status === 'ready' ? (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {entry.config.tools.length} 个工具
                          </span>
                        ) : null}
                        {current && dirty ? <span className="text-xs text-primary">未保存</span> : null}
                      </span>
                    </span>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="px-1 py-5 text-sm leading-relaxed text-muted-foreground">
            {search
              ? '没有匹配的配置。'
              : kind === 'mcp'
                ? '添加 Streamable HTTP 服务，验证后查看它提供的工具。'
                : '添加可供 Agent 按需读取的操作说明。'}
          </p>
        )}
        <AiCatalogPagination page={page} pageCount={pageCount} onChange={setRequestedPage} />
      </div>
    </>
  )
}
