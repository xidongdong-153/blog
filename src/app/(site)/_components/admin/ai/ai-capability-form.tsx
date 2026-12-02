import type { StatusPillTone } from '../ui/status-pill'
import type { AiMcpConnectionDto } from '@/lib/ai-capabilities'
import { ChevronDown } from 'lucide-react'
import { useId } from 'react'
import {
  MAX_AI_CAPABILITY_NAME_LENGTH,
  MAX_AI_MCP_ENDPOINT_LENGTH,
  MAX_AI_MCP_TOKEN_LENGTH,
  MAX_AI_SKILL_DESCRIPTION_LENGTH,
  MAX_AI_SKILL_INSTRUCTIONS_LENGTH,
} from '@/lib/ai-capabilities'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import { ModelCheckedAt } from './ai-model-form-shared'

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

/** 根据保存状态和服务端凭据判断 MCP 能否供 Agent 使用。 */
export function mcpConnectionStatus(
  connection: AiMcpConnectionDto,
  masterKeyAvailable: boolean,
): { label: string; tone: StatusPillTone } {
  if (!connection.enabled) return { label: '已停用', tone: 'muted' }
  if (connection.hasCredential && !masterKeyAvailable) return { label: '缺少加密主密钥', tone: 'warn' }
  if (connection.status === 'needs_check') return { label: '待验证', tone: 'warn' }
  if (connection.tools.length === 0) return { label: '无工具', tone: 'warn' }
  return { label: '已验证', tone: 'ok' }
}

/** 编辑连接或 Skill。验证时间和工具目录来自已保存的连接。 */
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
  const tokenHint = connection?.hasCredential
    ? `已保存 ${connection.credentialMask ?? 'Bearer Token'}。更换地址时，填写新令牌或选择清除。`
    : '服务需要 Bearer Token 时填写。'
  const nameError = error?.field === 'name' ? error.text : null
  const endpointError = error?.field === 'endpoint' ? error.text : null
  const tokenError = error?.field === 'bearerToken' ? error.text : null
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
      <fieldset disabled={pending} className="min-w-0 space-y-4 px-4 py-5 sm:px-6">
        <FormField
          label="名称"
          htmlFor={`${id}-name`}
          required
          error={nameError && <span id={`${id}-name-error`}>{nameError}</span>}
        >
          <Input
            id={`${id}-name`}
            required
            maxLength={MAX_AI_CAPABILITY_NAME_LENGTH}
            value={draft.name}
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? `${id}-name-error` : undefined}
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
          />
        </FormField>
        {draft.kind === 'mcp' ? (
          <>
            <FormField
              label="服务地址"
              htmlFor={`${id}-endpoint`}
              required
              hint={<span id={`${id}-endpoint-hint`}>填写 Streamable HTTP 端点，例如 https://example.com/mcp。</span>}
              error={endpointError && <span id={`${id}-endpoint-error`}>{endpointError}</span>}
            >
              <Input
                id={`${id}-endpoint`}
                type="url"
                required
                maxLength={MAX_AI_MCP_ENDPOINT_LENGTH}
                autoCapitalize="none"
                spellCheck={false}
                value={draft.endpoint}
                aria-invalid={Boolean(endpointError)}
                aria-describedby={endpointError ? `${id}-endpoint-error` : `${id}-endpoint-hint`}
                onChange={(event) => onChange({ ...draft, endpoint: event.target.value })}
              />
            </FormField>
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
                maxLength={MAX_AI_MCP_TOKEN_LENGTH}
                value={draft.bearerToken}
                disabled={pending || draft.clearBearerToken}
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
          </>
        ) : (
          <>
            <FormField label="说明" htmlFor={`${id}-description`} hint="写明 Agent 需要在什么情况下读取此 Skill。">
              <Textarea
                id={`${id}-description`}
                rows={2}
                maxLength={MAX_AI_SKILL_DESCRIPTION_LENGTH}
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
                rows={10}
                maxLength={MAX_AI_SKILL_INSTRUCTIONS_LENGTH}
                value={draft.instructions}
                className="min-h-48 resize-y leading-6 [field-sizing:fixed]"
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
      </fieldset>
      {connection ? <McpDiscovery connection={connection} /> : null}
    </form>
  )
}

function McpDiscovery({ connection }: { connection: AiMcpConnectionDto }) {
  return (
    <div className="border-t border-hair px-4 py-4 text-sm sm:px-6">
      <p className="text-xs text-muted-foreground">
        <ModelCheckedAt value={connection.checkedAt} />
      </p>
      {connection.status === 'ready' ? (
        connection.tools.length > 0 ? (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="group -ml-2 h-11 px-2">
                <ChevronDown aria-hidden="true" className="group-data-[state=open]:rotate-180" />
                {connection.tools.length} 个工具
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="divide-y divide-hair border-t border-hair">
                {connection.tools.map((tool) => (
                  <li key={tool.name} className="min-w-0 space-y-1 py-2.5">
                    <p className="font-medium wrap-anywhere">{tool.name}</p>
                    {tool.description ? (
                      <p className="text-xs wrap-anywhere text-muted-foreground">{tool.description}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        ) : (
          <p className="mt-2 text-muted-foreground">服务端未提供工具。</p>
        )
      ) : null}
    </div>
  )
}
