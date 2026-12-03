import type { StatusPillTone } from '../ui/status-pill'
import type { AiMcpConnectionDto } from '@/lib/ai-capabilities'
import { Eye, EyeOff } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import {
  MAX_AI_CAPABILITY_NAME_LENGTH,
  MAX_AI_SKILL_DESCRIPTION_LENGTH,
  MAX_AI_SKILL_INSTRUCTIONS_LENGTH,
} from '@/lib/ai-capabilities'
import { Button } from '../ui/button'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'

interface CommonDraft {
  name: string
  enabled: boolean
}

export type AiCapabilityDraft = CommonDraft &
  (
    | { kind: 'mcp'; endpoint: string; bearerToken: string; clearBearerToken: boolean }
    | { kind: 'skill'; description: string; instructions: string }
  )

export interface AiCapabilityFormError {
  field: 'name' | 'endpoint' | 'bearerToken' | 'instructions'
  text: string
}

export function mcpConnectionStatus(
  connection: AiMcpConnectionDto,
  masterKeyAvailable: boolean,
): { label: string; tone: StatusPillTone } {
  if (!connection.enabled) return { label: '已停用', tone: 'muted' }
  if ((connection.hasCredential || connection.hasEndpointQuery) && !masterKeyAvailable) {
    return { label: '凭据不可用', tone: 'warn' }
  }
  if (connection.status === 'needs_check') return { label: '待验证', tone: 'warn' }
  if (connection.tools.length === 0) return { label: '无工具', tone: 'warn' }
  return { label: '已验证', tone: 'ok' }
}

/** 只校验地址字段的格式。服务端校验目标是否可连接。 */
export function mcpEndpointError(raw: string): string | undefined {
  const value = raw.trim()
  if (!value) return '请填写 MCP 服务地址。'
  try {
    const url = new URL(value)
    if (!/^https?:\/\//i.test(value)) return '请填写以 https:// 或 http:// 开头的完整地址。'
    if (url.username || url.password || value.includes('#')) return '地址不能包含用户名、密码或片段（#）。'
  } catch {
    return '请输入有效的 MCP 服务地址。'
  }
}

export function AiCapabilityForm({
  draft,
  connection,
  pending,
  error,
  onChange,
  onSubmit,
}: {
  draft: AiCapabilityDraft
  connection?: AiMcpConnectionDto
  pending: boolean
  error: AiCapabilityFormError | null
  onChange: (draft: AiCapabilityDraft) => void
  onSubmit: () => void
}) {
  const id = useId()
  const nameError = error?.field === 'name' ? error.text : null
  const instructionsError = error?.field === 'instructions' ? error.text : null

  return (
    <form
      aria-label={draft.kind === 'mcp' ? 'MCP 连接配置' : 'Skill 配置'}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <fieldset disabled={pending} className="min-w-0 space-y-5 px-4 py-5 sm:px-6">
        <FormField
          label="名称"
          htmlFor={`${id}-name`}
          required
          error={nameError && <span id={`${id}-name-error`}>{nameError}</span>}
        >
          <Input
            id={`${id}-name`}
            required
            maxLength={draft.kind === 'skill' ? MAX_AI_CAPABILITY_NAME_LENGTH : undefined}
            autoComplete="off"
            value={draft.name}
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? `${id}-name-error` : undefined}
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
          />
        </FormField>

        {draft.kind === 'mcp' ? (
          <McpConnectionFields draft={draft} connection={connection} error={error} onChange={onChange} />
        ) : (
          <>
            <FormField
              label="说明"
              htmlFor={`${id}-description`}
              hint={<span id={`${id}-description-hint`}>写明 Agent 需要在什么情况下读取此 Skill。</span>}
            >
              <Textarea
                id={`${id}-description`}
                rows={2}
                maxLength={MAX_AI_SKILL_DESCRIPTION_LENGTH}
                aria-describedby={`${id}-description-hint`}
                value={draft.description}
                onChange={(event) => onChange({ ...draft, description: event.target.value })}
                className="min-h-16 resize-y [field-sizing:fixed]"
              />
            </FormField>
            <FormField
              label="正文"
              htmlFor={`${id}-instructions`}
              required
              hint={
                <span id={`${id}-instructions-hint`} className="tabular-nums">
                  {draft.instructions.length} / {MAX_AI_SKILL_INSTRUCTIONS_LENGTH} 字符
                </span>
              }
              error={instructionsError && <span id={`${id}-instructions-error`}>{instructionsError}</span>}
            >
              <Textarea
                id={`${id}-instructions`}
                required
                rows={12}
                maxLength={MAX_AI_SKILL_INSTRUCTIONS_LENGTH}
                value={draft.instructions}
                className="min-h-52 resize-y leading-6 [field-sizing:fixed]"
                aria-invalid={Boolean(instructionsError)}
                aria-describedby={instructionsError ? `${id}-instructions-error` : `${id}-instructions-hint`}
                onChange={(event) => onChange({ ...draft, instructions: event.target.value })}
              />
            </FormField>
          </>
        )}

        <div className="flex min-w-0 items-start justify-between gap-3 border-t border-hair pt-3">
          <div className="space-y-1 py-2">
            <label htmlFor={`${id}-enabled`} className="cursor-pointer text-sm font-medium">
              供已授权的 Agent 使用
            </label>
            <p id={`${id}-enabled-hint`} className="text-xs text-muted-foreground">
              停用后保留 Agent 的授权，重新启用后可继续使用。
            </p>
          </div>
          <div className="flex h-11 shrink-0 items-center px-1.5">
            <Switch
              id={`${id}-enabled`}
              className="hit-expand"
              checked={draft.enabled}
              disabled={pending}
              aria-describedby={`${id}-enabled-hint`}
              onCheckedChange={(enabled) => onChange({ ...draft, enabled })}
            />
          </div>
        </div>
        <button type="submit" hidden>
          {draft.kind === 'mcp' ? '保存并验证' : '保存'}
        </button>
      </fieldset>
    </form>
  )
}

function McpConnectionFields({
  draft,
  connection,
  error,
  onChange,
}: {
  draft: Extract<AiCapabilityDraft, { kind: 'mcp' }>
  connection?: AiMcpConnectionDto
  error: AiCapabilityFormError | null
  onChange: (draft: AiCapabilityDraft) => void
}) {
  const id = useId()
  const [editingEndpoint, setEditingEndpoint] = useState(false)
  const [endpointVisible, setEndpointVisible] = useState(false)
  const endpointInput = useRef<HTMLInputElement>(null)
  const endpointError = error?.field === 'endpoint' ? error.text : null
  const tokenError = error?.field === 'bearerToken' ? error.text : null
  const showEndpointInput = !connection || editingEndpoint || Boolean(draft.endpoint) || Boolean(endpointError)
  const tokenHint = connection?.hasCredential
    ? `已保存 ${connection.credentialMask ?? 'Bearer Token'}。留空沿用。`
    : '服务需要 Bearer Token 时填写。'

  return (
    <>
      {connection ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-y border-hair py-2.5">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-medium">已保存的服务地址</p>
            <p className="font-mono text-xs wrap-anywhere text-muted-foreground">{connection.endpoint}</p>
            {connection.hasEndpointQuery ? <p className="text-xs text-muted-foreground">查询参数已隐藏</p> : null}
          </div>
          {showEndpointInput ? null : (
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => {
                setEditingEndpoint(true)
                requestAnimationFrame(() => endpointInput.current?.focus())
              }}
            >
              更换地址
            </Button>
          )}
        </div>
      ) : null}
      {showEndpointInput ? (
        <FormField
          label={connection ? '新服务地址' : '服务地址'}
          htmlFor={`${id}-endpoint`}
          required={!connection}
          hint={
            <span id={`${id}-endpoint-hint`} className="wrap-anywhere">
              {connection
                ? '粘贴完整地址（含查询参数）。留空沿用已保存的地址。'
                : '粘贴 Streamable HTTP 完整端点，例如 https://example.com/mcp。支持查询参数。'}
            </span>
          }
          error={endpointError && <span id={`${id}-endpoint-error`}>{endpointError}</span>}
        >
          <div className="flex items-center gap-2">
            <Input
              ref={endpointInput}
              id={`${id}-endpoint`}
              type={endpointVisible ? 'url' : 'password'}
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required={!connection}
              value={draft.endpoint}
              aria-invalid={Boolean(endpointError)}
              aria-describedby={endpointError ? `${id}-endpoint-error` : `${id}-endpoint-hint`}
              onChange={(event) => onChange({ ...draft, endpoint: event.target.value })}
            />
            <Button
              variant="outline"
              size="icon"
              aria-label={endpointVisible ? '隐藏服务地址' : '显示服务地址'}
              aria-controls={`${id}-endpoint`}
              onClick={() => setEndpointVisible(!endpointVisible)}
            >
              {endpointVisible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </Button>
          </div>
        </FormField>
      ) : null}
      <div className="space-y-1.5">
        <FormField
          label="Bearer Token"
          htmlFor={`${id}-token`}
          hint={<span id={`${id}-token-hint`}>{tokenHint}</span>}
          error={tokenError && <span id={`${id}-token-error`}>{tokenError}</span>}
        >
          <Input
            id={`${id}-token`}
            type="password"
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            value={draft.bearerToken}
            disabled={draft.clearBearerToken}
            aria-invalid={Boolean(tokenError)}
            aria-describedby={tokenError ? `${id}-token-error` : `${id}-token-hint`}
            onChange={(event) => onChange({ ...draft, bearerToken: event.target.value })}
          />
        </FormField>
        {connection?.hasCredential ? (
          <label
            htmlFor={`${id}-clear-token`}
            className="flex min-h-11 w-fit cursor-pointer items-center gap-2.5 text-sm"
          >
            <input
              id={`${id}-clear-token`}
              type="checkbox"
              className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              checked={draft.clearBearerToken}
              onChange={(event) => onChange({ ...draft, clearBearerToken: event.target.checked })}
            />
            保存时清除已保存的 Bearer Token
          </label>
        ) : null}
      </div>
    </>
  )
}
