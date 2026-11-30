'use client'

import type { ModelSettingsState } from './use-model-settings'
import type { SummaryProtocol } from '@/server/modules/ai/text-model/summary-config.types'
import * as Form from '@radix-ui/react-form'
import { Badge, Box, Callout, Code, Flex, Grid, Heading, Text } from '@radix-ui/themes'
import { AlertCircle, Check, ChevronDown, LoaderCircle, RefreshCw, Search, ShieldCheck, Trash2 } from 'lucide-react'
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
import { Input } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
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

  return (
    <Box className="w-full min-w-0 py-3">
      <Box className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* 左栏：分步配置表单 */}
        <Box className="w-full min-w-0 rounded-xl border border-hair bg-card/88 p-5 sm:p-6">
          <Flex direction="column" gap="6">
            <Flex align="center" justify="between" gap="3" wrap="wrap" className="border-b border-hair pb-4">
              <Flex align="center" gap="3" wrap="wrap">
                <Heading as="h2" size="5" className="font-serif">
                  默认模型
                </Heading>
                {state.dirty && <Badge color="gray">有未保存修改</Badge>}
              </Flex>
              <Flex align="center" gap="1" wrap="wrap" role="group" aria-label="常见服务商预设">
                {MODEL_PROVIDER_PRESETS.map((preset) => {
                  const active =
                    state.protocol === preset.protocol && state.baseUrl.trim().replace(/\/+$/, '') === preset.baseUrl
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={busy}
                      onClick={() => state.applyPreset(preset)}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
                        active
                          ? 'border-primary/50 bg-primary/10 font-medium text-primary'
                          : 'border-border bg-background/60 text-muted-foreground hover:border-border/80 hover:text-foreground',
                      )}
                    >
                      {preset.label}
                    </button>
                  )
                })}
              </Flex>
            </Flex>

            {!state.masterKeyAvailable && (
              <Callout.Root color="amber" role="alert">
                <Callout.Icon>
                  <AlertCircle />
                </Callout.Icon>
                <Callout.Text>服务端凭据加密主密钥未配置或无效，暂时无法保存或使用 API Key。</Callout.Text>
              </Callout.Root>
            )}

            <Form.Root
              onSubmit={(event) => {
                event.preventDefault()
                if (!busy && canSaveAndCheck) void state.saveAndCheck()
              }}
            >
              <Flex direction="column" gap="6">
                {/* 第 1 部分：连接与凭据 */}
                <Flex direction="column" gap="4">
                  <Heading as="h3" size="3" className="font-medium">
                    1. 连接与凭据
                  </Heading>

                  <Grid columns={{ initial: '1', md: '2' }} gap="4">
                    <Form.Field name="protocol">
                      <Flex direction="column" gap="2">
                        <Form.Label htmlFor="ai-model-protocol" className="text-sm font-medium">
                          接口协议
                        </Form.Label>
                        <Select
                          value={state.protocol}
                          onValueChange={(value) => state.setProtocol(value as SummaryProtocol)}
                          disabled={busy}
                        >
                          <SelectTrigger id="ai-model-protocol" className="w-full">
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
                      </Flex>
                    </Form.Field>

                    <Form.Field name="baseUrl">
                      <Flex direction="column" gap="2">
                        <Form.Label htmlFor="ai-model-base-url" className="text-sm font-medium">
                          服务地址（Base URL）
                        </Form.Label>
                        <Form.Control asChild>
                          <Input
                            id="ai-model-base-url"
                            type="url"
                            required
                            maxLength={2048}
                            value={state.baseUrl}
                            disabled={busy}
                            aria-describedby="ai-model-base-url-hint"
                            onChange={(event) => state.setBaseUrl(event.target.value)}
                            placeholder={currentProtocol.placeholder}
                            className="font-mono text-xs"
                          />
                        </Form.Control>
                        <Text id="ai-model-base-url-hint" size="1" color="gray">
                          例如 {currentProtocol.placeholder}
                        </Text>
                      </Flex>
                    </Form.Field>
                  </Grid>

                  <Form.Field name="apiKey">
                    <Flex direction="column" gap="2">
                      <Flex justify="between" align="center" gap="2" wrap="wrap">
                        <Form.Label htmlFor="ai-model-api-key" className="text-sm font-medium">
                          API Key
                        </Form.Label>
                        {state.config?.hasCredential && !state.originChangedNeedsKey && (
                          <Code variant="soft" size="1" className="font-mono">
                            已保存 {state.config.credentialMask}
                          </Code>
                        )}
                      </Flex>
                      <Flex gap="2">
                        <Form.Control asChild>
                          <Input
                            id="ai-model-api-key"
                            type="password"
                            autoComplete="new-password"
                            value={state.apiKey}
                            disabled={busy || !state.masterKeyAvailable}
                            aria-describedby="ai-model-api-key-hint"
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
                        </Form.Control>
                        {state.config?.hasCredential && (
                          <Button
                            variant="outline"
                            size="icon"
                            disabled={busy}
                            aria-label="清除已保存的 API Key"
                            title="清除已保存的 API Key"
                            ref={clearTriggerRef}
                            onClick={() => state.setClearOpen(true)}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        )}
                      </Flex>
                      {state.originChangedNeedsKey ? (
                        <Text id="ai-model-api-key-hint" size="1" color="amber" role="status">
                          已更换服务域名，为避免凭据外泄，保存时不会沿用旧 Key，请重新输入。
                        </Text>
                      ) : state.config?.hasCredential ? (
                        <Text id="ai-model-api-key-hint" size="1" color="gray">
                          未更换域名时留空即可沿用现有凭据。
                        </Text>
                      ) : null}
                    </Flex>
                  </Form.Field>
                </Flex>

                {/* 第 2 部分：选择模型 */}
                <Flex direction="column" gap="3" className="border-t border-hair pt-5">
                  <Flex justify="between" align="center" gap="3" wrap="wrap">
                    <Heading as="h3" size="3" className="font-medium">
                      2. 选择模型
                    </Heading>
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
                  </Flex>

                  <Form.Field name="modelId">
                    <Flex direction="column" gap="2">
                      <Form.Label htmlFor="ai-model-id" className="text-sm font-medium">
                        模型 ID
                      </Form.Label>
                      <Flex gap="2" align="center">
                        <Form.Control asChild>
                          <Input
                            id="ai-model-id"
                            required
                            maxLength={240}
                            value={state.modelId}
                            disabled={busy}
                            aria-describedby="ai-model-id-hint"
                            onChange={(event) => state.setModelId(event.target.value)}
                            placeholder="输入模型 ID，或点击上方获取列表后选择"
                            className="min-w-0 flex-1 font-mono text-xs"
                          />
                        </Form.Control>
                        {state.models.length > 0 && (
                          <Popover
                            open={modelPickerOpen}
                            onOpenChange={(open) => {
                              setModelPickerOpen(open)
                              if (!open) setModelSearch('')
                            }}
                          >
                            <PopoverTrigger asChild>
                              <Button variant="outline" size="default" disabled={busy} className="shrink-0">
                                从列表挑选
                                <ChevronDown aria-hidden="true" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-80 p-2 sm:w-96">
                              <Flex direction="column" gap="2">
                                <Flex align="center" gap="2" className="border-b border-border px-1 pb-2">
                                  <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                                  <input
                                    type="text"
                                    value={modelSearch}
                                    onChange={(event) => setModelSearch(event.target.value)}
                                    placeholder={`筛选 ${state.models.length} 个模型…`}
                                    aria-label="筛选模型"
                                    className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                                  />
                                </Flex>
                                <Box className="max-h-60 overflow-y-auto">
                                  {filteredModels.length === 0 ? (
                                    <Text size="1" color="gray" className="block px-2 py-4 text-center">
                                      未找到匹配模型，可直接手动输入 ID
                                    </Text>
                                  ) : (
                                    <Flex direction="column" gap="1">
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
                                              'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors hover:bg-accent',
                                              selected && 'bg-accent font-medium text-primary',
                                            )}
                                          >
                                            <span className="min-w-0 truncate font-mono">
                                              {item.displayName !== item.id
                                                ? `${item.displayName} (${item.id})`
                                                : item.id}
                                            </span>
                                            {selected && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
                                          </button>
                                        )
                                      })}
                                    </Flex>
                                  )}
                                </Box>
                              </Flex>
                            </PopoverContent>
                          </Popover>
                        )}
                      </Flex>
                      {!canFetchModels ? (
                        <Text id="ai-model-id-hint" size="1" color="gray">
                          先填好服务地址和 API Key 即可拉取模型列表；也可以直接手动填写模型 ID。
                        </Text>
                      ) : state.models.length > 0 ? (
                        <Text id="ai-model-id-hint" size="1" color="gray">
                          已拉取 {state.models.length} 个模型，可点击右侧「从列表挑选」或直接修改输入框。
                        </Text>
                      ) : null}
                    </Flex>
                  </Form.Field>
                </Flex>

                {/* 就近反馈与操作区 */}
                <Flex direction="column" gap="3" className="border-t border-hair pt-5">
                  {running && (
                    <Text size="2" color="gray">
                      文章 Agent 正在回复中，结束后可修改模型配置。
                    </Text>
                  )}
                  {state.error && (
                    <Callout.Root color="red" role="alert">
                      <Callout.Text>
                        {state.error}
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
                      </Callout.Text>
                    </Callout.Root>
                  )}
                  {state.message && (
                    <Callout.Root color="jade" role="status">
                      <Callout.Text>{state.message}</Callout.Text>
                    </Callout.Root>
                  )}

                  <Flex align="center" gap="3" wrap="wrap">
                    <Button
                      type="submit"
                      variant={isReady && !state.dirty ? 'outline' : 'default'}
                      disabled={busy || !canSaveAndCheck}
                      aria-busy={primaryPending || undefined}
                    >
                      {primaryPending && (
                        <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
                      )}
                      {primaryLabel}
                    </Button>
                    {state.dirty && (
                      <>
                        <Button
                          variant="outline"
                          disabled={busy || !canSaveDraft}
                          pending={state.operation === 'save_only'}
                          onClick={() => void state.saveOnly()}
                        >
                          仅保存
                        </Button>
                        <Button variant="ghost" disabled={busy} onClick={() => state.discard()}>
                          放弃修改
                        </Button>
                      </>
                    )}
                  </Flex>
                </Flex>
              </Flex>
            </Form.Root>
          </Flex>
        </Box>

        {/* 右栏：当前生效配置摘要与影响范围 */}
        <aside
          aria-label="当前生效配置"
          className="flex min-w-0 flex-col gap-5 rounded-xl border border-hair bg-card/88 p-5 lg:sticky lg:top-6"
        >
          <Flex align="center" justify="between" gap="2" className="border-b border-hair pb-3.5">
            <Heading as="h3" size="4" className="font-serif">
              生效状态
            </Heading>
            <Badge color={isReady ? 'jade' : state.config ? 'amber' : 'gray'}>
              {isReady ? '已启用' : state.config ? '待验证' : '未配置'}
            </Badge>
          </Flex>

          <dl className="flex flex-col divide-y divide-border/60 text-xs">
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
              <dd className="min-w-0 text-right tabular-nums text-foreground">
                {checkedText && isReady ? checkedText : '尚未通过验证'}
              </dd>
            </div>
          </dl>

          <Flex direction="column" gap="2" className="border-t border-hair pt-4">
            <Text size="2" weight="medium">
              共用范围
            </Text>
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
          </Flex>

          <Flex align="start" gap="2" className="border-t border-hair pt-4 text-xs text-muted-foreground">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
            <Text size="1" color="gray" className="leading-relaxed">
              API Key 使用 AES-256-GCM 加密存储在服务端；连通性测试仅验证基础文本调用，修改配置后需重新测试生效。
            </Text>
          </Flex>
        </aside>
      </Box>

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
    </Box>
  )
}
