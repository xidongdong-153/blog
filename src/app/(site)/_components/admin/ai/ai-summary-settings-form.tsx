'use client'

import type { MouseEvent } from 'react'
import type { ModelSettingsState } from './use-model-settings'
import type {
  AiTextModelAgentReference,
  AiTextModelDto,
  SummaryProtocol,
} from '@/server/modules/ai/text-model/summary-config.types'
import { ChevronDown, Search } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '../ui/button'
import { DirtyBar, FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { StatusPill } from '../ui/status-pill'
import { ModelCheckedAt, ModelFeedback, modelOrigin, modelStatus, ModelStatusPill } from './ai-model-form-shared'
import { MODEL_PROTOCOL_OPTIONS, MODEL_PROVIDER_PRESETS } from './use-model-settings'

const TEXT_MODEL_NAME_LIMIT = 80
const TEXT_MODEL_ID_LIMIT = 256
const TEXT_MODEL_URL_LIMIT = 2048
const TEXT_MODEL_KEY_LIMIT = 4096

export function AiTextModelForm({
  active,
  model,
  state,
  masterKeyAvailable,
  references,
  onOpenAgent,
  onConfirm,
  onReload,
}: {
  active: boolean
  model: AiTextModelDto | null
  state: ModelSettingsState
  masterKeyAvailable: boolean
  references: AiTextModelAgentReference[]
  onOpenAgent: (id: string) => void
  onConfirm: (kind: 'delete' | 'clear-text', trigger: HTMLElement) => void
  onReload: () => void
}) {
  const form = useRef<HTMLFormElement>(null)
  const { fields, fieldErrors, dirty, operation, conflicted } = state
  const busy = Boolean(operation)
  const status = modelStatus(model, masterKeyAvailable)
  const canCheck = masterKeyAvailable && state.hasUsableKey && !conflicted
  const defaultHint = dirty
    ? '保存或放弃修改后可设为全局默认。'
    : status !== '已就绪'
      ? '需先通过连通验证。'
      : undefined
  const savingAndChecking = operation === 'save-and-check' || operation === 'check-after-save'
  const saveMessage =
    operation === 'save-and-check' ? '正在保存配置…' : operation === 'check-after-save' ? '正在验证连通…' : undefined

  async function save(test: boolean) {
    if (await state.writeDraft(test, true)) return
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
  }

  function confirm(kind: 'delete' | 'clear-text', event: MouseEvent<HTMLButtonElement>) {
    onConfirm(kind, event.currentTarget)
  }

  return (
    <form
      ref={form}
      className="min-w-0 space-y-4"
      aria-labelledby="ai-text-model-heading"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (dirty && !busy && !conflicted) void save(canCheck)
      }}
    >
      <div className="min-w-0 divide-y divide-hair rounded-xl border border-hair bg-card/88">
        <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h2 id="ai-text-model-heading" tabIndex={-1} className="text-base font-semibold wrap-anywhere">
              {model?.name ?? '新建文本模型'}
            </h2>
            {model?.isDefault ? <StatusPill tone="primary">全局默认</StatusPill> : null}
            <ModelStatusPill status={status} />
          </div>
          {model ? (
            <div className="flex min-w-0 flex-col items-start gap-1 sm:items-end">
              <div className="flex flex-wrap items-center gap-2">
                {!model.isDefault ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    disabled={Boolean(defaultHint) || busy || conflicted}
                    aria-describedby={defaultHint ? 'ai-model-default-hint' : undefined}
                    pending={operation === 'default'}
                    onClick={() => void state.setDefault()}
                  >
                    设为全局默认
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-11 text-destructive"
                  disabled={busy || dirty || conflicted}
                  onClick={(event) => confirm('delete', event)}
                >
                  删除模型
                </Button>
              </div>
              {!model.isDefault && defaultHint ? (
                <p id="ai-model-default-hint" className="text-xs text-muted-foreground">
                  {defaultHint}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <section className="grid min-w-0 gap-4 px-4 py-5 sm:px-6" aria-labelledby="ai-text-model-connection">
          <h3 id="ai-text-model-connection" className="text-sm font-semibold">
            连接与凭据
          </h3>
          <div role="group" aria-label="服务商预设" className="flex min-w-0 flex-wrap items-center gap-1.5">
            {MODEL_PROVIDER_PRESETS.map((preset) => {
              const selected =
                fields.protocol === preset.protocol && fields.baseUrl.trim().replace(/\/+$/, '') === preset.baseUrl
              return (
                <Button
                  key={preset.id}
                  variant={selected ? 'secondary' : 'outline'}
                  size="sm"
                  className="min-h-11"
                  aria-pressed={selected}
                  disabled={busy}
                  onClick={() => state.applyPreset(preset)}
                >
                  {preset.label}
                </Button>
              )
            })}
          </div>
          <div className="grid min-w-0 gap-4 xl:grid-cols-2">
            <FormField label="配置名称" htmlFor="ai-text-model-name" required error={fieldErrors.name}>
              <Input
                id="ai-text-model-name"
                required
                maxLength={TEXT_MODEL_NAME_LIMIT}
                value={fields.name}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.name) || undefined}
                onChange={(event) => state.setField('name', event.target.value)}
              />
            </FormField>
            <FormField label="协议" htmlFor="ai-text-model-protocol" required>
              <Select
                value={fields.protocol}
                disabled={busy}
                onValueChange={(value) => state.setField('protocol', value as SummaryProtocol)}
              >
                <SelectTrigger id="ai-text-model-protocol" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MODEL_PROTOCOL_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <FormField label="服务地址（Base URL）" htmlFor="ai-text-model-url" required error={fieldErrors.baseUrl}>
            <Input
              id="ai-text-model-url"
              type="url"
              required
              maxLength={TEXT_MODEL_URL_LIMIT}
              value={fields.baseUrl}
              disabled={busy}
              aria-invalid={Boolean(fieldErrors.baseUrl) || undefined}
              spellCheck={false}
              onChange={(event) => state.setField('baseUrl', event.target.value)}
              className="font-mono"
            />
          </FormField>
          <FormField
            label="API Key"
            htmlFor="ai-text-model-key"
            required={state.originChanged}
            error={fieldErrors.apiKey}
            hint={
              state.originChanged
                ? '服务来源已更换，请填写新服务的 API Key。'
                : model?.hasCredential
                  ? '留空可沿用已保存的密钥。'
                  : '验证需要 API Key，仅保存草稿可留空。'
            }
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
              <Input
                id="ai-text-model-key"
                type="password"
                autoComplete="new-password"
                maxLength={TEXT_MODEL_KEY_LIMIT}
                value={fields.apiKey}
                disabled={busy || !masterKeyAvailable}
                spellCheck={false}
                aria-invalid={Boolean(fieldErrors.apiKey) || undefined}
                placeholder={state.originChanged ? undefined : (model?.credentialMask ?? undefined)}
                onChange={(event) => state.setField('apiKey', event.target.value)}
                className="min-w-0 flex-1 font-mono"
              />
              {model?.hasCredential ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-11"
                  disabled={dirty || busy || conflicted}
                  onClick={(event) => confirm('clear-text', event)}
                >
                  清除密钥
                </Button>
              ) : null}
            </div>
          </FormField>
        </section>

        <section className="grid min-w-0 gap-3 px-4 py-5 sm:px-6" aria-labelledby="ai-text-model-id-heading">
          <h3 id="ai-text-model-id-heading" className="text-sm font-semibold">
            模型标识
          </h3>
          <FormField label="模型 ID" htmlFor="ai-text-model-id" required error={fieldErrors.modelId}>
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
              <Input
                id="ai-text-model-id"
                required
                maxLength={TEXT_MODEL_ID_LIMIT}
                value={fields.modelId}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors.modelId) || undefined}
                spellCheck={false}
                onChange={(event) => state.setField('modelId', event.target.value)}
                className="min-w-0 flex-1 font-mono"
              />
              <UpstreamModelPicker active={active} state={state} masterKeyAvailable={masterKeyAvailable} />
            </div>
          </FormField>
        </section>

        {model ? (
          <section className="grid min-w-0 gap-3 px-4 py-5 sm:px-6" aria-labelledby="ai-text-model-references">
            <h3 id="ai-text-model-references" className="text-sm font-semibold">
              验证与引用
            </h3>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <p className="text-sm text-muted-foreground">
                <ModelCheckedAt value={model.checkedAt} />
              </p>
              {!dirty && !savingAndChecking ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  pending={operation === 'check'}
                  disabled={!canCheck || busy}
                  onClick={() => void state.check()}
                >
                  {status === '已就绪' ? '重新测试连通' : '测试连通并启用'}
                </Button>
              ) : null}
              {!dirty && !model.hasCredential ? (
                <span className="text-xs text-muted-foreground">请填写并保存 API Key。</span>
              ) : null}
            </div>
            {model.isDefault ? (
              <p className="text-sm text-muted-foreground">
                全局默认用于编辑器 AI 写作、公开摘要同步及跟随默认的 Agent。
              </p>
            ) : null}
            {references.length ? (
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                <span className="text-muted-foreground">引用 Agent</span>
                {references.map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => onOpenAgent(agent.id)}
                    className="min-h-11 max-w-full cursor-pointer rounded-sm text-left wrap-anywhere text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {agent.name}
                  </button>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>

      <ModelFeedback
        error={state.error}
        message={state.message}
        conflicted={conflicted}
        busy={busy}
        onReload={onReload}
      />
      <DirtyBar
        visible={dirty || savingAndChecking}
        className="[&>*:last-child]:max-w-full sm:[&>*:last-child]:shrink"
        message={saveMessage}
        onSave={() => void save(true)}
        saveLabel="保存并测试启用"
        pending={savingAndChecking}
        saveDisabled={!canCheck || busy}
        extraActions={
          <>
            <Button variant="ghost" size="sm" className="min-h-11" disabled={busy} onClick={state.discard}>
              放弃修改
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              pending={operation === 'save'}
              disabled={busy || conflicted}
              onClick={() => void save(false)}
            >
              仅保存草稿
            </Button>
          </>
        }
      />
      <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
    </form>
  )
}

function UpstreamModelPicker({
  active,
  state,
  masterKeyAvailable,
}: {
  active: boolean
  state: ModelSettingsState
  masterKeyAvailable: boolean
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const models = state.upstreamModels?.filter(
    (item) => !query || item.id.toLowerCase().includes(query) || item.displayName.toLowerCase().includes(query),
  )
  const canList = Boolean(
    modelOrigin(state.fields.baseUrl) && state.hasUsableKey && masterKeyAvailable && !state.conflicted,
  )
  const ready = state.upstreamModels !== null
  const disabled = !canList || Boolean(state.operation)
  const hint =
    !modelOrigin(state.fields.baseUrl) || !state.hasUsableKey
      ? '填写有效的服务地址与 API Key 后可拉取列表。'
      : undefined

  async function load() {
    if (await state.listModels()) {
      setSearch('')
      setOpen(true)
    }
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <Popover open={active && ready && open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            disabled={disabled}
            pending={state.operation === 'list'}
            aria-describedby={hint && !canList ? 'ai-model-list-hint' : undefined}
            onClick={(event) => {
              if (!ready) {
                event.preventDefault()
                void load()
              }
            }}
          >
            {ready ? '选择模型' : '拉取模型列表'}
            {ready ? <ChevronDown aria-hidden="true" /> : null}
          </Button>
        </PopoverTrigger>
        {ready ? (
          <PopoverContent
            align="end"
            className="w-[min(22rem,calc(100vw-2rem))] space-y-3 p-3"
            aria-label="服务商模型列表"
          >
            <div className="flex items-center gap-2">
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">搜索模型</span>
                <Search
                  aria-hidden="true"
                  className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="搜索模型"
                  className="pl-8"
                />
              </label>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-11"
                pending={state.operation === 'list'}
                onClick={() => void load()}
              >
                重新拉取
              </Button>
            </div>
            {models?.length ? (
              <ul className="max-h-64 space-y-1 overflow-y-auto">
                {models.map((item) => (
                  <li key={item.id}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="block h-auto min-h-11 w-full text-left wrap-anywhere whitespace-normal"
                      aria-pressed={state.fields.modelId === item.id}
                      disabled={Boolean(state.operation)}
                      onClick={() => {
                        state.setField('modelId', item.id)
                        setOpen(false)
                      }}
                    >
                      {item.displayName || item.id}
                      {item.displayName && item.displayName !== item.id ? (
                        <span className="block font-mono text-xs text-muted-foreground">{item.id}</span>
                      ) : null}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status" className="px-1 text-sm text-muted-foreground">
                {query ? '没有匹配的模型。' : '服务商未返回模型，可手动输入模型 ID。'}
              </p>
            )}
          </PopoverContent>
        ) : null}
      </Popover>
      {hint && !canList ? (
        <p id="ai-model-list-hint" className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
