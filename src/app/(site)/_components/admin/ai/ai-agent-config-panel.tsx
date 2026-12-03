import type { AiCapabilitySection } from './ai-capability-directory'
import type { ArticleToolDto, SiteAiAgentFields } from '@/lib/ai-article-agent'
import type { AiMcpConnectionDto, AiSkillDto } from '@/lib/ai-capabilities'
import type { AiTextModelDto } from '@/server/modules/ai/text-model/summary-config.types'
import { ChevronDown, RotateCcw } from 'lucide-react'
import {
  AI_MAX_OUTPUT_TOKENS,
  AI_MAX_TOOL_CALLS,
  MAX_AI_AGENT_DESCRIPTION_LENGTH,
  MAX_AI_AGENT_NAME_LENGTH,
  MAX_AI_AGENT_TEMPERATURE,
  MAX_AI_SYSTEM_PROMPT_LENGTH,
  MIN_AI_AGENT_TEMPERATURE,
} from '@/lib/ai-agent'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Switch } from '../ui/switch'
import { Textarea } from '../ui/textarea'
import { AiAgentCapabilities } from './ai-agent-capabilities'

const FOLLOW_DEFAULT = 'follow-default'

export type AiAgentDraft = Omit<SiteAiAgentFields, 'temperature'> & { temperature: string }
export type AiAgentFieldErrors = Partial<Record<keyof AiAgentDraft, string>>

export interface AgentModelProblem {
  status: string
  message: string
  action: string
  modelId?: string
}

export function AiAgentConfigPanel({
  draft,
  fieldErrors,
  builtIn,
  creating,
  pending,
  tools,
  models,
  defaultModel,
  defaultSystemPrompt,
  modelProblem,
  imageReady,
  mcpConnections,
  skills,
  webSearchAvailable,
  masterKeyAvailable,
  onDraftChange,
  onOpenModel,
  onOpenCapabilities,
  onSubmit,
}: {
  draft: AiAgentDraft
  fieldErrors: AiAgentFieldErrors
  builtIn: boolean
  creating: boolean
  pending: boolean
  tools: readonly ArticleToolDto[]
  models: readonly AiTextModelDto[]
  defaultModel?: AiTextModelDto
  defaultSystemPrompt: string
  modelProblem?: AgentModelProblem
  imageReady: boolean
  mcpConnections: AiMcpConnectionDto[]
  skills: AiSkillDto[]
  webSearchAvailable: boolean
  masterKeyAvailable: boolean
  onDraftChange: (patch: Partial<AiAgentDraft>) => void
  onOpenModel: (id?: string) => void
  onOpenCapabilities: (section?: AiCapabilitySection) => void
  onSubmit: () => void
}) {
  const selectedModelMissing = draft.modelConfigId !== null && !models.some((model) => model.id === draft.modelConfigId)
  const temperature = Number(draft.temperature)
  const lowerTemperature = MIN_AI_AGENT_TEMPERATURE
  const upperTemperature = MAX_AI_AGENT_TEMPERATURE
  const sliderValue = draft.temperature
    ? Math.min(upperTemperature, Math.max(lowerTemperature, temperature))
    : (lowerTemperature + upperTemperature) / 2

  return (
    <form
      aria-label="Agent 配置"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <fieldset disabled={pending} className="min-w-0 divide-y divide-hair">
        <section aria-labelledby="agent-identity-heading" className="space-y-4 px-4 py-5 sm:px-6">
          <h3 id="agent-identity-heading" className="text-sm font-semibold">
            基本信息
          </h3>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <FormField
              label="名称"
              htmlFor="ai-agent-name"
              locked={builtIn}
              required={!builtIn}
              error={fieldErrors.name && <span id="ai-agent-name-error">{fieldErrors.name}</span>}
            >
              <Input
                id="ai-agent-name"
                value={draft.name}
                readOnly={builtIn}
                autoFocus={creating}
                required={!builtIn}
                maxLength={MAX_AI_AGENT_NAME_LENGTH}
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? 'ai-agent-name-error' : undefined}
                onChange={(event) => onDraftChange({ name: event.target.value })}
              />
            </FormField>
            <FormField
              label="说明"
              htmlFor="ai-agent-description"
              error={fieldErrors.description && <span id="ai-agent-description-error">{fieldErrors.description}</span>}
            >
              <Textarea
                id="ai-agent-description"
                value={draft.description}
                maxLength={MAX_AI_AGENT_DESCRIPTION_LENGTH}
                rows={2}
                className="min-h-10 resize-y [field-sizing:fixed]"
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? 'ai-agent-description-error' : undefined}
                onChange={(event) => onDraftChange({ description: event.target.value })}
              />
            </FormField>
          </div>
        </section>

        <section aria-labelledby="agent-model-heading" className="space-y-4 px-4 py-5 sm:px-6">
          <h3 id="agent-model-heading" className="text-sm font-semibold">
            模型与推理
          </h3>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)]">
            <FormField
              label="使用模型"
              htmlFor="ai-agent-model"
              error={fieldErrors.modelConfigId && <span id="ai-agent-model-error">{fieldErrors.modelConfigId}</span>}
            >
              <Select
                value={draft.modelConfigId ?? FOLLOW_DEFAULT}
                disabled={pending}
                onValueChange={(id) => onDraftChange({ modelConfigId: id === FOLLOW_DEFAULT ? null : id })}
              >
                <SelectTrigger
                  id="ai-agent-model"
                  className="w-full"
                  aria-invalid={Boolean(fieldErrors.modelConfigId)}
                  aria-describedby={
                    [
                      fieldErrors.modelConfigId ? 'ai-agent-model-error' : null,
                      modelProblem ? 'ai-agent-model-problem' : null,
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FOLLOW_DEFAULT} className="[overflow-wrap:anywhere]">
                    {defaultModel ? `跟随全局默认（${defaultModel.name}）` : '跟随全局默认'}
                  </SelectItem>
                  {selectedModelMissing && draft.modelConfigId ? (
                    <SelectItem value={draft.modelConfigId} disabled>
                      已移除的模型
                    </SelectItem>
                  ) : null}
                  {models.map((model) => (
                    <SelectItem key={model.id} value={model.id} className="[overflow-wrap:anywhere]">
                      {model.status === 'needs_check' ? `${model.name}（待验证）` : model.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              label="温度"
              htmlFor="ai-agent-temperature"
              error={fieldErrors.temperature && <span id="ai-agent-temperature-error">{fieldErrors.temperature}</span>}
            >
              <div className="flex min-w-0 items-center gap-3">
                <input
                  type="range"
                  min={lowerTemperature}
                  max={upperTemperature}
                  step={0.01}
                  value={sliderValue}
                  aria-label="调整温度"
                  aria-valuetext={draft.temperature === '' ? '模型默认' : undefined}
                  aria-describedby="ai-agent-temperature-hint"
                  className="h-11 min-w-0 flex-1 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed"
                  onChange={(event) => onDraftChange({ temperature: event.target.value })}
                />
                <Input
                  id="ai-agent-temperature"
                  type="number"
                  inputMode="decimal"
                  min={lowerTemperature}
                  max={upperTemperature}
                  step="any"
                  placeholder="默认"
                  className="h-11 w-24 tabular-nums"
                  value={draft.temperature}
                  aria-invalid={Boolean(fieldErrors.temperature)}
                  aria-describedby={
                    fieldErrors.temperature ? 'ai-agent-temperature-error' : 'ai-agent-temperature-hint'
                  }
                  onChange={(event) => onDraftChange({ temperature: event.target.value })}
                />
              </div>
              <p id="ai-agent-temperature-hint" className="text-xs leading-relaxed text-muted-foreground">
                {lowerTemperature} 到 {upperTemperature}。留空使用模型默认值。
              </p>
            </FormField>
          </div>
          {modelProblem ? (
            <AdminCallout tone="warn" className="items-center [&_svg]:mt-0">
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <p id="ai-agent-model-problem">{modelProblem.message}</p>
                <Button
                  variant="link"
                  size="sm"
                  className="h-11 px-0"
                  onClick={() => onOpenModel(modelProblem.modelId)}
                >
                  {modelProblem.action}
                </Button>
              </div>
            </AdminCallout>
          ) : null}
          <p className="text-xs leading-relaxed text-muted-foreground">
            每次输出最多 {AI_MAX_OUTPUT_TOKENS.toLocaleString('zh-CN')} token，每轮最多调用 {AI_MAX_TOOL_CALLS} 次工具。
          </p>
        </section>

        <section aria-labelledby="ai-agent-prompt-label" className="space-y-2 px-4 py-5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <h3 id="ai-agent-prompt-label" className="text-sm font-semibold">
              <label htmlFor="ai-agent-system-prompt">
                系统提示词{' '}
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
              </label>
            </h3>
            <div className="flex flex-wrap items-center gap-x-3">
              {builtIn ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-11 px-2"
                  disabled={draft.systemPrompt === defaultSystemPrompt}
                  onClick={() => onDraftChange({ systemPrompt: defaultSystemPrompt })}
                >
                  <RotateCcw aria-hidden="true" />
                  恢复默认提示词
                </Button>
              ) : null}
              <span id="ai-agent-prompt-limit" className="font-mono text-xs text-muted-foreground tabular-nums">
                {draft.systemPrompt.length} / {MAX_AI_SYSTEM_PROMPT_LENGTH}
              </span>
            </div>
          </div>
          <Textarea
            id="ai-agent-system-prompt"
            value={draft.systemPrompt}
            maxLength={MAX_AI_SYSTEM_PROMPT_LENGTH}
            required
            rows={10}
            className="min-h-52 resize-y px-3.5 py-3 text-sm leading-6 [field-sizing:fixed]"
            aria-invalid={Boolean(fieldErrors.systemPrompt)}
            aria-describedby={
              fieldErrors.systemPrompt
                ? 'ai-agent-prompt-error ai-agent-prompt-limit ai-agent-prompt-rules'
                : 'ai-agent-prompt-limit ai-agent-prompt-rules'
            }
            onChange={(event) => onDraftChange({ systemPrompt: event.target.value })}
          />
          {fieldErrors.systemPrompt ? (
            <p id="ai-agent-prompt-error" role="alert" className="text-xs text-destructive">
              {fieldErrors.systemPrompt}
            </p>
          ) : null}
          <p id="ai-agent-prompt-rules" className="text-xs leading-relaxed text-muted-foreground">
            运行时会附加服务规则，例如写入文章前须有明确指示。服务规则优先于系统提示词。
          </p>
        </section>

        <section aria-labelledby="agent-tools-heading" className="space-y-3 px-4 py-5 sm:px-6">
          <div className="flex items-center justify-between gap-2">
            <h3 id="agent-tools-heading" className="text-sm font-semibold">
              工具能力
            </h3>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              已启用 {draft.toolIds.length} / {tools.length}
            </span>
          </div>
          <ul className="grid gap-x-6 xl:grid-cols-2">
            {tools.map((tool) => {
              const descriptionId = `ai-agent-tool-description-${tool.id}`
              const unavailable = tool.id === 'generate-image' && !imageReady
              const dependencyId = unavailable ? 'ai-agent-image-dependency' : undefined
              return (
                <li key={tool.id} className="min-w-0 border-t border-hair py-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1 py-2">
                      <label htmlFor={`ai-agent-tool-${tool.id}`} className="block cursor-pointer text-sm font-medium">
                        {tool.name}
                      </label>
                      <p id={descriptionId} className="text-xs leading-relaxed text-muted-foreground">
                        {tool.description}
                      </p>
                    </div>
                    <div className="flex h-11 shrink-0 items-center justify-center px-1.5">
                      <Switch
                        id={`ai-agent-tool-${tool.id}`}
                        className="hit-expand"
                        checked={draft.toolIds.includes(tool.id)}
                        disabled={pending}
                        aria-describedby={dependencyId ? `${descriptionId} ${dependencyId}` : descriptionId}
                        onCheckedChange={(checked) =>
                          onDraftChange({
                            toolIds: checked
                              ? [...draft.toolIds, tool.id]
                              : draft.toolIds.filter((id) => id !== tool.id),
                          })
                        }
                      />
                    </div>
                  </div>
                  {unavailable ? (
                    <div className="flex flex-wrap items-center gap-x-2.5">
                      <p id={dependencyId} className="text-xs text-amber-800 dark:text-amber-400">
                        使用前需配置生图模型
                      </p>
                      <Button variant="link" size="sm" className="h-11 px-0" onClick={() => onOpenModel('images')}>
                        前往生图配置
                      </Button>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
          {fieldErrors.toolIds ? (
            <p role="alert" className="text-xs text-destructive">
              {fieldErrors.toolIds}
            </p>
          ) : null}
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="group h-11 px-0">
                <ChevronDown
                  aria-hidden="true"
                  className="transition-transform duration-(--ui-duration) group-data-[state=open]:rotate-180 motion-reduce:transition-none"
                />
                查看工具输入与输出
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <dl className="divide-y divide-hair border-t border-hair text-xs leading-relaxed">
                {tools.map((tool) => (
                  <div
                    key={tool.id}
                    className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[minmax(5rem,auto)_minmax(0,1fr)]"
                  >
                    <dt className="font-medium">{tool.name}</dt>
                    <dd className="min-w-0 space-y-1 text-muted-foreground">
                      <p>输入 · {tool.inputDescription}</p>
                      <p>输出 · {tool.outputDescription}</p>
                    </dd>
                  </div>
                ))}
              </dl>
            </CollapsibleContent>
          </Collapsible>
        </section>
        <AiAgentCapabilities
          draft={draft}
          fieldErrors={fieldErrors}
          mcpConnections={mcpConnections}
          skills={skills}
          webSearchAvailable={webSearchAvailable}
          masterKeyAvailable={masterKeyAvailable}
          pending={pending}
          onDraftChange={onDraftChange}
          onOpenCapabilities={onOpenCapabilities}
        />
      </fieldset>
    </form>
  )
}
