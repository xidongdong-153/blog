import type { StatusPillTone } from '../ui/status-pill'
import type { AiAgentDraft, AiAgentFieldErrors } from './ai-agent-config-panel'
import type { AiCapabilitySection } from './ai-capability-directory'
import type { AiMcpConnectionDto, AiSkillDto } from '@/lib/ai-capabilities'
import { ArrowUpRight } from 'lucide-react'
import { useDeferredValue, useId, useMemo, useState } from 'react'
import { MAX_AI_SKILLS_PER_AGENT } from '@/lib/ai-capabilities'
import { Button } from '../ui/button'
import { StatusPill } from '../ui/status-pill'
import { Switch } from '../ui/switch'
import { mcpConnectionStatus } from './ai-capability-form'
import { AiCatalogPagination, AiCatalogSearch } from './ai-catalog-controls'

interface BindingRow {
  id: string
  name: string
  description?: string
  status: { label: string; tone: StatusPillTone }
}

const PAGE_SIZE = 6

/** 工具授权随 Agent 配置一起保存。 */
export function AiAgentCapabilities({
  draft,
  fieldErrors,
  mcpConnections,
  skills,
  webSearchAvailable,
  masterKeyAvailable,
  pending,
  onDraftChange,
  onOpenCapabilities,
}: {
  draft: AiAgentDraft
  fieldErrors: AiAgentFieldErrors
  mcpConnections: AiMcpConnectionDto[]
  skills: AiSkillDto[]
  webSearchAvailable: boolean
  masterKeyAvailable: boolean
  pending: boolean
  onDraftChange: (patch: Partial<AiAgentDraft>) => void
  onOpenCapabilities: (section?: AiCapabilitySection) => void
}) {
  const headingId = useId()
  const searchId = useId()
  const connections = useMemo(
    () =>
      mcpConnections.map((config) => ({
        id: config.id,
        name: config.name,
        description: config.endpoint,
        status: mcpConnectionStatus(config, masterKeyAvailable),
      })),
    [mcpConnections, masterKeyAvailable],
  )
  const skillRows = useMemo<BindingRow[]>(
    () =>
      skills.map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        status: skill.enabled ? { label: '可用', tone: 'ok' } : { label: '已停用', tone: 'muted' },
      })),
    [skills],
  )

  return (
    <section aria-labelledby={headingId} className="space-y-5 px-4 py-5 sm:px-6">
      <h3 id={headingId} className="text-sm font-semibold">
        工具与技能授权
      </h3>
      <div className="flex items-start justify-between gap-3 border-y border-hair py-2.5">
        <div className="min-w-0 space-y-1 py-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <label htmlFor={searchId} className="cursor-pointer text-sm font-medium">
              联网搜索
            </label>
            <StatusPill tone={webSearchAvailable ? 'ok' : 'warn'}>{webSearchAvailable ? '可用' : '未配置'}</StatusPill>
          </div>
          <p id={`${searchId}-description`} className="text-xs text-muted-foreground">
            {webSearchAvailable ? '使用 Tavily 搜索公开网页。' : '服务端配置 Tavily API Key 后可用。'}
          </p>
          {!webSearchAvailable ? (
            <Button variant="link" size="sm" className="min-h-11 px-0" onClick={() => onOpenCapabilities('search')}>
              配置联网搜索 <ArrowUpRight aria-hidden="true" />
            </Button>
          ) : null}
        </div>
        <div className="flex h-11 shrink-0 items-center px-1.5">
          <Switch
            id={searchId}
            className="hit-expand"
            checked={draft.webSearchEnabled}
            disabled={pending}
            aria-describedby={`${searchId}-description`}
            onCheckedChange={(webSearchEnabled) => onDraftChange({ webSearchEnabled })}
          />
        </div>
      </div>
      <div className="grid min-w-0 gap-6 xl:grid-cols-2">
        <BindingList
          title="MCP 连接"
          manageLabel="管理 MCP 连接"
          empty="暂无 MCP 连接。"
          unavailable="已移除的 MCP 连接"
          items={connections}
          selected={draft.mcpConnectionIds}
          error={fieldErrors.mcpConnectionIds}
          pending={pending}
          onManage={() => onOpenCapabilities('mcp')}
          onChange={(mcpConnectionIds) => onDraftChange({ mcpConnectionIds })}
        />
        <BindingList
          title="Skills"
          manageLabel="管理 Skills"
          empty="暂无 Skills。"
          unavailable="已移除的 Skill"
          items={skillRows}
          selected={draft.skillIds}
          max={MAX_AI_SKILLS_PER_AGENT}
          error={fieldErrors.skillIds}
          pending={pending}
          onManage={() => onOpenCapabilities('skill')}
          onChange={(skillIds) => onDraftChange({ skillIds })}
        />
      </div>
    </section>
  )
}

function BindingList({
  title,
  manageLabel,
  empty,
  unavailable,
  items,
  selected,
  max,
  error,
  pending,
  onManage,
  onChange,
}: {
  title: string
  manageLabel: string
  empty: string
  unavailable: string
  items: BindingRow[]
  selected: string[]
  max?: number
  error?: string
  pending: boolean
  onManage: () => void
  onChange: (ids: string[]) => void
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const [requestedPage, setRequestedPage] = useState(0)
  const search = useDeferredValue(query.trim().toLowerCase())
  const selectedIds = useMemo(() => new Set(selected), [selected])
  const existingIds = useMemo(() => new Set(items.map((item) => item.id)), [items])
  const rows = useMemo(
    () => [
      ...items,
      ...selected
        .filter((itemId) => !existingIds.has(itemId))
        .map((itemId): BindingRow => ({
          id: itemId,
          name: unavailable,
          status: { label: '不可用', tone: 'warn' },
        })),
    ],
    [items, selected, existingIds, unavailable],
  )
  const filtered = useMemo(
    () =>
      rows.filter(
        (row) =>
          (!onlySelected || selectedIds.has(row.id)) &&
          (!search || row.name.toLowerCase().includes(search) || row.description?.toLowerCase().includes(search)),
      ),
    [rows, search, onlySelected, selectedIds],
  )
  const pageCount = Math.ceil(filtered.length / PAGE_SIZE)
  const page = Math.min(requestedPage, Math.max(0, pageCount - 1))
  const atLimit = max !== undefined && selected.length >= max

  return (
    <div
      role="group"
      tabIndex={error ? -1 : undefined}
      aria-labelledby={`${id}-heading`}
      aria-describedby={error ? `${id}-error` : undefined}
      aria-invalid={Boolean(error)}
      className="min-w-0 space-y-2"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3">
        <h4 id={`${id}-heading`} className="flex flex-wrap items-baseline gap-2 text-sm font-semibold">
          {title}
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            已授权 {selected.length}
            {max === undefined ? '' : ` / ${max}`}
          </span>
        </h4>
        <Button variant="link" size="sm" className="min-h-11 px-0" onClick={onManage}>
          {manageLabel} <ArrowUpRight aria-hidden="true" />
        </Button>
      </div>
      {rows.length ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-32">
            <AiCatalogSearch
              label={`搜索${title}`}
              value={query}
              onChange={(value) => {
                setQuery(value)
                setRequestedPage(0)
              }}
            />
          </div>
          <Button
            variant={onlySelected ? 'secondary' : 'ghost'}
            size="sm"
            className="min-h-11"
            aria-label={`仅看已授权的${title}`}
            aria-pressed={onlySelected}
            onClick={() => {
              setOnlySelected(!onlySelected)
              setRequestedPage(0)
            }}
          >
            仅看已授权
          </Button>
        </div>
      ) : null}
      {atLimit ? <p className="text-xs text-muted-foreground">已达授权上限，取消一项后可继续添加。</p> : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {filtered.length ? (
        <ul className="divide-y divide-hair border-t border-hair">
          {filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((item) => {
            const checked = selectedIds.has(item.id)
            const switchId = `${id}-${item.id}`
            return (
              <li key={item.id} className="flex min-w-0 items-start justify-between gap-3 py-2">
                <div className="min-w-0 space-y-1 py-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <label htmlFor={switchId} className="min-w-0 cursor-pointer text-sm font-medium wrap-anywhere">
                      {item.name}
                    </label>
                    <StatusPill tone={item.status.tone}>{item.status.label}</StatusPill>
                  </div>
                  {item.description ? (
                    <p id={`${switchId}-description`} className="text-xs wrap-anywhere text-muted-foreground">
                      {item.description}
                    </p>
                  ) : null}
                </div>
                <div className="flex h-11 shrink-0 items-center px-1.5">
                  <Switch
                    id={switchId}
                    className="hit-expand"
                    checked={checked}
                    disabled={pending || (!checked && atLimit)}
                    aria-describedby={item.description ? `${switchId}-description` : undefined}
                    onCheckedChange={(next) =>
                      onChange(next ? [...selected, item.id] : selected.filter((itemId) => itemId !== item.id))
                    }
                  />
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p role="status" className="border-t border-hair py-3 text-xs text-muted-foreground">
          {rows.length ? (search ? '没有匹配的配置。' : '尚未授权。') : empty}
        </p>
      )}
      <AiCatalogPagination page={page} pageCount={pageCount} onChange={setRequestedPage} />
    </div>
  )
}
