'use client'

import type { ModelOperation, ModelSettingsState } from './use-model-settings'
import type { SummaryProtocol } from '@/server/modules/ai/text-model/summary-config.types'
import { Check, ChevronDown, CircleAlert, LoaderCircle, RefreshCw, Search, ShieldCheck, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { formatRelativeTime } from '@/lib/date'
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
import { DirtyBar, FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { StatusPill } from '../ui/status-pill'
import { MODEL_PROTOCOL_OPTIONS, MODEL_PROVIDER_PRESETS } from './use-model-settings'

const PROTOCOL_SHORT_LABELS: Record<SummaryProtocol, string> = {
  'openai-completions': 'OpenAI Completions',
  'openai-responses': 'OpenAI Responses',
  'anthropic-messages': 'Anthropic Messages',
}

const SHARED_CAPABILITIES = [
  { name: '文章 Agent 对话', note: '/admin/ai 实时对话与工具调用' },
  { name: '文章初稿生成', note: '文章编辑器与文章 Agent' },
  { name: '公开摘要同步', note: 'pnpm summary:sync 批量生成' },
] as const

type ConnectivityStepState = 'pending' | 'active' | 'done' | 'error'

function resolveConnectivitySteps(
  operation: ModelOperation,
  message: string,
  error: string,
): { visible: boolean; steps: { id: string; label: string; state: ConnectivityStepState }[] } {
  const isSaving = operation === 'save_and_check_saving'
  const isChecking = operation === 'save_and_check_checking'
  const checkPassed = !operation && message.includes('连通性测试通过')
  const checkFailed = !operation && error.includes('连通性测试未通过')

  if (!isSaving && !isChecking && !checkPassed && !checkFailed) {
    return { visible: false, steps: [] }
  }

  return {
    visible: true,
    steps: [
      {
        id: 'save',
        label: '1. 加密保存凭据',
        state: isSaving ? 'active' : 'done',
      },
      {
        id: 'format',
        label: '2. 校验服务商格式',
        state: isSaving ? 'pending' : 'done',
      },
      {
        id: 'probe',
        label: '3. 探测模型响应',
        state: isSaving ? 'pending' : isChecking ? 'active' : checkPassed ? 'done' : 'error',
      },
    ],
  }
}

function StepIndicator({ state }: { state: ConnectivityStepState }) {
  if (state === 'active') {
    return (
      <LoaderCircle
        aria-hidden="true"
        className="size-3.5 shrink-0 animate-spin text-primary motion-reduce:animate-none"
      />
    )
  }
  if (state === 'done') {
    return <Check aria-hidden="true" className="size-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
  }
  if (state === 'error') {
    return <CircleAlert aria-hidden="true" className="size-3.5 shrink-0 text-rose-700 dark:text-rose-400" />
  }
  return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-muted-foreground/45" />
}

function parseHost(url: string | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** 维护文章 Agent、文章初稿与公开摘要共用的默认模型配置；桌面端左表单、右实时状态摘要。 */
export function AiSummarySettingsForm({ state, running }: { state: ModelSettingsState; running: boolean }) {
  const busy = Boolean(state.operation) || running
  const clearTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [modelPickerOpen, setModelPickerOpen] = useState(false)
  const [modelSearch, setModelSearch] = useState('')

  const currentProtocol =
    MODEL_PROTOCOL_OPTIONS.find((item) => item.value === state.protocol) ?? MODEL_PROTOCOL_OPTIONS[0]

  const filteredModels = useMemo(() => {
    const keyword = modelSearch.trim().toLowerCase()
    if (!keyword) return state.models
    return state.models.filter(
      (item) => item.id.toLowerCase().includes(keyword) || item.displayName.toLowerCase().includes(keyword),
    )
  }, [modelSearch, state.models])

  const isReady = state.config?.status === 'ready' && state.config.hasCredential && state.masterKeyAvailable
  const canFetchModels = Boolean(state.baseUrl.trim() && state.hasUsableKey && !state.originChangedNeedsKey)
  const canSaveDraft = Boolean(state.masterKeyAvailable && state.baseUrl.trim() && state.modelId.trim())
  const canSaveAndCheck = Boolean(canSaveDraft && state.hasUsableKey && !state.originChangedNeedsKey)

  const primaryPending = state.operation === 'save_and_check_saving' || state.operation === 'save_and_check_checking'

  const primaryLabel =
    state.operation === 'save_and_check_saving'
      ? '正在保存配置…'
      : state.operation === 'save_and_check_checking'
        ? '正在测试连通性…'
        : state.dirty || !state.config
          ? '保存并测试启用'
          : isReady
            ? '重新测试连接'
            : '测试连通性并启用'

  const checkedText = state.config?.checkedAt
    ? formatRelativeTime(new Date(state.config.checkedAt).toISOString())
    : null
  const activeHost = parseHost(state.config?.baseUrl)
  const connectivity = resolveConnectivitySteps(state.operation, state.message, state.error)

  return (
    <div className="w-full min-w-0 space-y-5 py-1">
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* 左栏：分步配置表单 */}
        <section
          aria-labelledby="ai-default-model-heading"
          className="w-full min-w-0 rounded-xl border border-hair bg-card p-5 sm:p-6"
        >
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hair pb-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 id="ai-default-model-heading" className="text-base font-semibold tracking-tight text-foreground">
                  默认模型
                </h2>
                {state.dirty && (
                  <StatusPill tone="warn" dot>
                    有未保存修改
                  </StatusPill>
                )}
              </div>

              <div
                role="group"
                aria-label="常见服务商预设"
                className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-hair bg-muted/55 p-0.5"
              >
                {MODEL_PROVIDER_PRESETS.map((preset) => {
                  const active =
                    state.protocol === preset.protocol && state.baseUrl.trim().replace(/\/+$/, '') === preset.baseUrl
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={busy}
                      aria-pressed={active}
                      onClick={() => state.applyPreset(preset)}
                      className={cn(
                        'cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
                        active
                          ? 'border-hair bg-card text-foreground shadow-xs'
                          : 'border-transparent text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {preset.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {!state.masterKeyAvailable && (
              <AdminCallout tone="error" title="主密钥未配置">
                服务端凭据加密主密钥未配置或无效，暂时无法保存或使用 API Key。
              </AdminCallout>
            )}

            <form
              onSubmit={(event) => {
                event.preventDefault()
                if (!busy && canSaveAndCheck) void state.saveAndCheck()
              }}
              className="flex flex-col gap-6"
            >
              {/* 第 1 部分：连接与凭据 */}
              <div className="flex flex-col gap-4">
                <h3 className="text-sm font-semibold text-foreground">1. 连接与凭据</h3>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <FormField label="接口协议" htmlFor="ai-model-protocol" required>
                    <Select
                      value={state.protocol}
                      onValueChange={(value) => state.setProtocol(value as SummaryProtocol)}
                      disabled={busy}
                    >
                      <SelectTrigger id="ai-model-protocol" className="h-10 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MODEL_PROTOCOL_OPTIONS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>

                  <FormField
                    label="服务地址（Base URL）"
                    htmlFor="ai-model-base-url"
                    required
                    hint={`例如 ${currentProtocol.placeholder}`}
                  >
                    <Input
                      id="ai-model-base-url"
                      type="url"
                      required
                      maxLength={2048}
                      value={state.baseUrl}
                      disabled={busy}
                      onChange={(event) => state.setBaseUrl(event.target.value)}
                      placeholder={currentProtocol.placeholder}
                      className="font-mono text-xs"
                    />
                  </FormField>
                </div>

                <FormField
                  label={
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span>API Key</span>
                      {state.config?.hasCredential && !state.originChangedNeedsKey && (
                        <code className="rounded border border-hair bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground">
                          已保存 {state.config.credentialMask}
                        </code>
                      )}
                    </span>
                  }
                  htmlFor="ai-model-api-key"
                  required={!state.config?.hasCredential || state.originChangedNeedsKey}
                  hint={
                    state.originChangedNeedsKey
                      ? undefined
                      : state.config?.hasCredential
                        ? '未更换域名时留空即可沿用现有凭据。'
                        : undefined
                  }
                >
                  <div className="flex gap-2">
                    <Input
                      id="ai-model-api-key"
                      type="password"
                      autoComplete="new-password"
                      value={state.apiKey}
                      disabled={busy || !state.masterKeyAvailable}
                      onChange={(event) => state.setApiKey(event.target.value)}
                      placeholder={
                        state.originChangedNeedsKey
                          ? '请输入新服务商的 API Key'
                          : state.config?.hasCredential
                            ? '留空则沿用已保存的凭据'
                            : '输入 API Key'
                      }
                      className="font-mono text-xs"
                    />
                    {state.config?.hasCredential && (
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-10 shrink-0"
                        disabled={busy}
                        aria-label="清除已保存的 API Key"
                        title="清除已保存的 API Key"
                        ref={clearTriggerRef}
                        onClick={() => state.setClearOpen(true)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </FormField>

                {state.originChangedNeedsKey && (
                  <AdminCallout tone="warn" title="服务域名已更换">
                    已更换服务域名，为避免凭据外泄，保存时不会沿用旧 Key，请重新输入新服务商的 API Key。
                  </AdminCallout>
                )}
              </div>

              {/* 第 2 部分：选择模型 */}
              <div className="flex flex-col gap-3 border-t border-hair pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-foreground">2. 选择模型</h3>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || !canFetchModels}
                    pending={state.operation === 'models'}
                    onClick={async () => {
                      await state.fetchModels()
                    }}
                  >
                    <RefreshCw aria-hidden="true" />
                    {state.models.length > 0 ? `刷新列表 (${state.models.length})` : '获取可用模型'}
                  </Button>
                </div>

                <FormField
                  label="模型 ID"
                  htmlFor="ai-model-id"
                  required
                  hint={
                    !canFetchModels
                      ? '先填好服务地址和 API Key 即可拉取模型列表；也可以直接手动填写模型 ID。'
                      : state.models.length > 0
                        ? `已拉取 ${state.models.length} 个模型，可点击右侧「从列表挑选」或直接修改输入框。`
                        : undefined
                  }
                >
                  <div className="flex items-center gap-2">
                    <Input
                      id="ai-model-id"
                      required
                      maxLength={240}
                      value={state.modelId}
                      disabled={busy}
                      onChange={(event) => state.setModelId(event.target.value)}
                      placeholder="输入模型 ID，或点击上方获取列表后选择"
                      className="min-w-0 flex-1 font-mono text-xs"
                    />
                    {state.models.length > 0 && (
                      <Popover
                        open={modelPickerOpen}
                        onOpenChange={(open) => {
                          setModelPickerOpen(open)
                          if (!open) setModelSearch('')
                        }}
                      >
                        <PopoverTrigger asChild>
                          <Button variant="outline" size="default" disabled={busy} className="h-10 shrink-0">
                            从列表挑选
                            <ChevronDown aria-hidden="true" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-80 p-2 sm:w-96">
                          <div className="flex flex-col gap-2">
                            <div className="flex items-center gap-2 border-b border-hair px-1 pb-2">
                              <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                              <input
                                type="text"
                                value={modelSearch}
                                onChange={(event) => setModelSearch(event.target.value)}
                                placeholder={`筛选 ${state.models.length} 个模型…`}
                                aria-label="筛选模型"
                                className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                              />
                            </div>
                            <div className="max-h-60 overflow-y-auto">
                              {filteredModels.length === 0 ? (
                                <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                                  未找到匹配模型，可直接手动输入 ID
                                </p>
                              ) : (
                                <div className="flex flex-col gap-1">
                                  {filteredModels.map((item) => {
                                    const selected = item.id === state.modelId.trim()
                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => {
                                          state.setModelId(item.id)
                                          setModelPickerOpen(false)
                                          setModelSearch('')
                                        }}
                                        className={cn(
                                          'flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors hover:bg-accent',
                                          selected && 'bg-accent font-medium text-primary',
                                        )}
                                      >
                                        <span className="min-w-0 truncate font-mono">
                                          {item.displayName !== item.id ? `${item.displayName} (${item.id})` : item.id}
                                        </span>
                                        {selected && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
                                      </button>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        </PopoverContent>
                      </Popover>
                    )}
                  </div>
                </FormField>
              </div>

              {/* 就近反馈与未修改时的连通性测试按钮 */}
              {(running || state.error || state.message || !state.dirty) && (
                <div className="flex flex-col gap-3 border-t border-hair pt-5">
                  {running && (
                    <p className="text-xs text-muted-foreground">文章 Agent 正在回复中，结束后可修改模型配置。</p>
                  )}
                  {state.error && (
                    <AdminCallout tone="error">
                      <span>{state.error}</span>
                      {state.error.includes('重新修改') && (
                        <Button
                          variant="link"
                          size="sm"
                          className="ml-1 h-auto px-1 py-0"
                          onClick={() => void state.refresh()}
                        >
                          重新加载最新配置
                        </Button>
                      )}
                    </AdminCallout>
                  )}
                  {state.message && <AdminCallout tone="ok">{state.message}</AdminCallout>}

                  {!state.dirty && (
                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        type="submit"
                        variant={isReady ? 'outline' : 'default'}
                        disabled={busy || !canSaveAndCheck}
                        aria-busy={primaryPending || undefined}
                      >
                        {primaryPending && (
                          <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
                        )}
                        {primaryLabel}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </form>
          </div>
        </section>

        {/* 右栏：活体生效状态与 3 步连通反馈 */}
        <aside
          aria-label="当前生效配置"
          className="flex min-w-0 flex-col gap-5 rounded-xl border border-hair bg-card p-5 lg:sticky lg:top-16"
        >
          <div className="flex items-center justify-between gap-2 border-b border-hair pb-3.5">
            <h3 className="text-sm font-semibold text-foreground">生效状态</h3>
            <StatusPill tone={isReady ? 'ok' : state.config ? 'warn' : 'muted'} dot>
              {isReady ? '已启用' : state.config ? '待验证' : '未配置'}
            </StatusPill>
          </div>

          {connectivity.visible && (
            <div aria-live="polite" className="space-y-2 rounded-lg border border-hair bg-muted/35 p-3">
              <p className="text-xs font-medium text-foreground">连通性检测进度</p>
              <ol className="space-y-2">
                {connectivity.steps.map((step) => (
                  <li key={step.id} className="flex items-center gap-2 text-xs">
                    <span className="inline-flex size-4 shrink-0 items-center justify-center">
                      <StepIndicator state={step.state} />
                    </span>
                    <span
                      className={cn(
                        step.state === 'active'
                          ? 'font-medium text-foreground'
                          : step.state === 'done'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : step.state === 'error'
                              ? 'font-medium text-rose-700 dark:text-rose-400'
                              : 'text-muted-foreground',
                      )}
                    >
                      {step.label}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <dl className="flex flex-col divide-y divide-hair text-xs">
            <div className="flex items-start justify-between gap-3 py-2.5 first:pt-0">
              <dt className="shrink-0 text-muted-foreground">当前模型</dt>
              <dd className="min-w-0 text-right font-mono break-all text-foreground">
                {state.config?.modelId || '未设置'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3 py-2.5">
              <dt className="shrink-0 text-muted-foreground">接口协议</dt>
              <dd className="min-w-0 text-right text-foreground">
                {state.config ? PROTOCOL_SHORT_LABELS[state.config.protocol] : '未设置'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3 py-2.5">
              <dt className="shrink-0 text-muted-foreground">服务域名</dt>
              <dd className="min-w-0 text-right font-mono break-all text-foreground">{activeHost || '未设置'}</dd>
            </div>
            <div className="flex items-start justify-between gap-3 py-2.5">
              <dt className="shrink-0 text-muted-foreground">凭据状态</dt>
              <dd className="min-w-0 text-right font-mono text-foreground">
                {state.config?.hasCredential ? state.config.credentialMask : '未配置'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3 py-2.5 last:pb-0">
              <dt className="shrink-0 text-muted-foreground">上次验证</dt>
              <dd className="min-w-0 text-right font-mono text-foreground tabular-nums">
                {checkedText && isReady ? checkedText : '尚未通过验证'}
              </dd>
            </div>
          </dl>

          <div className="flex flex-col gap-2 border-t border-hair pt-4">
            <h4 className="text-xs font-semibold text-foreground">共用范围</h4>
            <ul className="flex flex-col gap-2">
              {SHARED_CAPABILITIES.map((item) => (
                <li key={item.name} className="flex items-start gap-2.5 text-xs">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-1.5 size-1.5 shrink-0 rounded-full',
                      isReady ? 'bg-primary' : 'bg-muted-foreground/40',
                    )}
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">{item.name}</div>
                    <div className="text-muted-foreground">{item.note}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-2 border-t border-hair pt-4 text-xs text-muted-foreground">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
            <p className="leading-relaxed">
              API Key 使用 AES-256-GCM 加密存储在服务端；连通性测试仅验证基础文本调用，修改配置后需重新测试生效。
            </p>
          </div>
        </aside>
      </div>

      <DirtyBar
        visible={state.dirty}
        message="默认模型配置有未保存修改"
        onDiscard={() => {
          if (!busy) state.discard()
        }}
        discardLabel="放弃修改"
        extraActions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || !canSaveDraft}
            pending={state.operation === 'save_only'}
            onClick={() => void state.saveOnly()}
          >
            保存草稿
          </Button>
        }
        onSave={() => void state.saveAndCheck()}
        saveLabel={
          state.operation === 'save_and_check_saving'
            ? '正在保存配置…'
            : state.operation === 'save_and_check_checking'
              ? '正在测试连通性…'
              : '保存并测试启用'
        }
        pending={primaryPending}
        saveDisabled={busy || !canSaveAndCheck}
      />

      <AlertDialog
        triggerRef={clearTriggerRef}
        open={state.clearOpen}
        onOpenChange={(open) => {
          if (!state.operation) state.setClearOpen(open)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清除已保存的 API Key？</AlertDialogTitle>
            <AlertDialogDescription>
              清除后默认模型会立即停用，文章 Agent、文章初稿与公开摘要都将暂停，直到重新输入 Key 并验证通过。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
            <Button
              variant="destructive"
              pending={state.operation === 'clear'}
              disabled={busy}
              onClick={() => void state.clearCredential()}
            >
              确认清除
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
