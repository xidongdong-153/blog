import type { StatusPillTone } from '../ui/status-pill'
import type { AiAgentDraft, AiAgentFieldErrors } from './ai-agent-config-panel'
import type { AiMcpConnectionDto, AiSkillDto } from '@/lib/ai-capabilities'
import { useId } from 'react'
import { MAX_AI_MCP_CONNECTIONS_PER_AGENT, MAX_AI_SKILLS_PER_AGENT } from '@/lib/ai-capabilities'
import { Button } from '../ui/button'
import { StatusPill } from '../ui/status-pill'
import { Switch } from '../ui/switch'
import { mcpConnectionStatus } from './ai-capability-form'

interface BindingRow {
  id: string
  name: string
  description?: string
  status: { label: string; tone: StatusPillTone }
}

/** 显示 Agent 的授权和全局配置状态，改动随 Agent 表单保存。 */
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
  onOpenCapabilities: () => void
}) {
  const headingId = useId()
  const searchId = useId()
  return (
    <section aria-labelledby={headingId} className="space-y-4 px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h3 id={headingId} className="text-sm font-semibold">
          联网搜索、MCP 与 Skills
        </h3>
        <Button variant="link" size="sm" className="h-11 px-0" onClick={onOpenCapabilities}>
          前往工具与技能
        </Button>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-3 border-y border-hair py-2">
        <div className="min-w-0 space-y-1 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={searchId} className="cursor-pointer text-sm font-medium">
              联网搜索
            </label>
            <StatusPill tone={webSearchAvailable ? 'ok' : 'warn'}>
              {webSearchAvailable ? '已配置' : '未配置'}
            </StatusPill>
          </div>
          <p id={`${searchId}-description`} className="text-xs text-muted-foreground">
            {webSearchAvailable ? '用 Tavily 搜索公开网页。' : '服务端配置 Tavily API Key 后可使用。'}
          </p>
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
          empty="暂无 MCP 连接。"
          unavailable="已移除的 MCP 连接"
          items={mcpConnections.map((config) => ({
            id: config.id,
            name: config.name,
            description: config.endpoint,
            status: mcpConnectionStatus(config, masterKeyAvailable),
          }))}
          selected={draft.mcpConnectionIds}
          max={MAX_AI_MCP_CONNECTIONS_PER_AGENT}
          error={fieldErrors.mcpConnectionIds}
          pending={pending}
          onChange={(mcpConnectionIds) => onDraftChange({ mcpConnectionIds })}
        />
        <BindingList
          title="Skills"
          empty="暂无 Skill。"
          unavailable="已移除的 Skill"
          items={skills.map((skill) => ({
            id: skill.id,
            name: skill.name,
            description: skill.description,
            status: skill.enabled ? { label: '可用', tone: 'ok' } : { label: '已停用', tone: 'muted' },
          }))}
          selected={draft.skillIds}
          max={MAX_AI_SKILLS_PER_AGENT}
          error={fieldErrors.skillIds}
          pending={pending}
          onChange={(skillIds) => onDraftChange({ skillIds })}
        />
      </div>
    </section>
  )
}

function BindingList({
  title,
  empty,
  unavailable,
  items,
  selected,
  max,
  error,
  pending,
  onChange,
}: {
  title: string
  empty: string
  unavailable: string
  items: BindingRow[]
  selected: string[]
  max: number
  error?: string
  pending: boolean
  onChange: (ids: string[]) => void
}) {
  const id = useId()
  const rows: BindingRow[] = [
    ...items,
    ...selected
      .filter((itemId) => !items.some((item) => item.id === itemId))
      .map((itemId): BindingRow => ({ id: itemId, name: unavailable, status: { label: '不可用', tone: 'warn' } })),
  ]
  return (
    <div role="group" aria-labelledby={`${id}-heading`} className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2">
        <h4 id={`${id}-heading`} className="text-sm font-medium">
          {title}
        </h4>
        <span className="text-xs text-muted-foreground tabular-nums">
          {selected.length >= max ? `已达授权上限（${max}）` : `已授权 ${selected.length} / ${max}`}
        </span>
      </div>
      {rows.length === 0 ? <p className="text-xs text-muted-foreground">{empty}</p> : null}
      <ul className="divide-y divide-hair border-t border-hair">
        {rows.map((item) => {
          const checked = selected.includes(item.id)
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
                  disabled={pending || (!checked && selected.length >= max)}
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
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
