'use client'

import type { Dispatch, SetStateAction } from 'react'
import type { SiteAiAgentDto } from '@/lib/ai-article-agent'
import type { AiImageConfigDto } from '@/lib/ai-images'
import type { AiTextModelDto } from '@/server/modules/ai/text-model/summary-config.types'
import { Plus } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { toast } from 'sonner'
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
import { FormField } from '../ui/form-field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '../ui/select'
import { StatusPill } from '../ui/status-pill'
import { AiImageWorkspace } from './ai-image-workspace'
import { modelStatus, ModelStatusPill } from './ai-model-form-shared'
import { AiTextModelForm } from './ai-summary-settings-form'
import { useImageModelSettings } from './use-image-model-settings'
import { useModelSettings } from './use-model-settings'

const NEW_TEXT = 'new'
const IMAGE_SLOT = 'images'

type ModelAction = 'delete' | 'clear-text' | 'clear-image' | 'reset-image'
type Confirmation =
  | { kind: 'switch'; id: string | null }
  | { kind: 'delete'; replacementId: string; final: boolean }
  | { kind: Exclude<ModelAction, 'delete'> }

interface AiModelManagementProps {
  active: boolean
  selectedId: string | null
  requestedSelection?: { id: string | null; nonce: number }
  models: AiTextModelDto[]
  agents: SiteAiAgentDto[]
  imageConfig: AiImageConfigDto | null
  masterKeyAvailable: boolean
  onSelect: (id: string | null) => void
  onDirtyChange: (dirty: boolean) => void
  onModelsChange: Dispatch<SetStateAction<AiTextModelDto[]>>
  onImageConfigChange: (config: AiImageConfigDto | null) => void
  onRefreshAgents: () => Promise<void>
  onOpenAgent: (id: string) => void
}

function visibleSelection(id: string | null, models: AiTextModelDto[]) {
  if (id && (id === NEW_TEXT || id === IMAGE_SLOT || models.some((model) => model.id === id))) return id
  return models.find((model) => model.isDefault)?.id ?? models[0]?.id ?? NEW_TEXT
}

function isVerified(model?: AiTextModelDto | null) {
  return model?.status === 'ready' && model.hasCredential
}

export function AiModelManagement({
  active,
  selectedId,
  requestedSelection,
  models,
  agents,
  imageConfig,
  masterKeyAvailable,
  onSelect,
  onDirtyChange,
  onModelsChange,
  onImageConfigChange,
  onRefreshAgents,
  onOpenAgent,
}: AiModelManagementProps) {
  const selection = visibleSelection(selectedId, models)
  const imagesSelected = selection === IMAGE_SLOT
  const model = models.find((entry) => entry.id === selection) ?? null
  const defaultModel = models.find((entry) => entry.isDefault) ?? null
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [switchSaveFailed, setSwitchSaveFailed] = useState(false)
  const mobileSelector = useRef<HTMLButtonElement>(null)
  const dialogOrigin = useRef<HTMLElement | null>(null)
  const detail = useRef<HTMLDivElement>(null)
  const lastRequest = useRef<number | undefined>(undefined)
  const focusDetailAfterDialog = useRef(false)

  const text = useModelSettings({
    model,
    defaultModelId: defaultModel?.id ?? null,
    masterKeyAvailable,
    onModelSaved(next, select) {
      onModelsChange((previous) =>
        previous.some((entry) => entry.id === next.id)
          ? previous.map((entry) => (entry.id === next.id && entry.revision <= next.revision ? next : entry))
          : [...previous, next],
      )
      if (select) onSelect(next.id)
    },
    onModelsLoaded: onModelsChange,
    onModelMissing: (keepDraft) => onSelect(keepDraft ? NEW_TEXT : null),
  })
  const image = useImageModelSettings({ config: imageConfig, masterKeyAvailable, onConfigChange: onImageConfigChange })
  const current = imagesSelected ? image : text
  const busy = Boolean(image.operation || text.operation)
  const dirty = image.dirty || text.dirty
  const explicitAgents = model ? agents.filter((agent) => agent.modelConfigId === model.id) : []
  const followingAgents = agents.filter((agent) => agent.modelConfigId === null)
  const modelAgents = model?.isDefault ? [...explicitAgents, ...followingAgents] : explicitAgents
  const imageAgents = agents.filter((agent) => agent.toolIds.includes('generate-image'))
  const deleteImpact = Boolean(model?.isDefault || explicitAgents.length)
  const keepsDefault = Boolean(!model?.isDefault && explicitAgents.length && isVerified(defaultModel))
  const replacements =
    deleteImpact && !keepsDefault ? models.filter((entry) => entry.id !== model?.id && isVerified(entry)) : []
  const withoutReplacement = deleteImpact && !keepsDefault && !replacements.length
  const changesDefault = Boolean(model?.isDefault || replacements.length)
  const dialogCanFocus = active && Boolean(confirmation)

  function focusDetail() {
    detail.current?.querySelector<HTMLElement>('[data-selected-model] h2')?.focus({ preventScroll: true })
  }

  function switchTo(id: string | null, fromDialog = false) {
    current.discard()
    onSelect(id)
    if (fromDialog) focusDetailAfterDialog.current = true
    else requestAnimationFrame(focusDetail)
  }

  function requestSelection(id: string | null, trigger?: HTMLElement | null) {
    if (busy) return
    if (visibleSelection(id, models) === selection) {
      onSelect(id)
      return
    }
    if (!dirty) {
      switchTo(id)
      setConfirmation(null)
      return
    }
    dialogOrigin.current = trigger ?? null
    setSwitchSaveFailed(false)
    setConfirmation({ kind: 'switch', id })
  }

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  const receiveSelection = useEffectEvent((id: string | null) => requestSelection(id))
  useEffect(() => {
    if (!active || busy || !requestedSelection || requestedSelection.nonce === lastRequest.current) return
    lastRequest.current = requestedSelection.nonce
    receiveSelection(requestedSelection.id)
  }, [active, busy, requestedSelection])

  function confirm(kind: ModelAction, trigger: HTMLElement) {
    dialogOrigin.current = trigger
    current.clearFeedback()
    setSwitchSaveFailed(false)
    setConfirmation(kind === 'delete' ? { kind, replacementId: '', final: false } : { kind })
  }

  async function refreshAgents() {
    try {
      await onRefreshAgents()
    } catch {
      toast.error('Agent 清单读取失败，请稍后重新读取配置。')
    }
  }

  async function reloadTextModels() {
    if (!(await text.refresh())) return
    setConfirmation(null)
    await refreshAgents()
  }

  async function saveAndSwitch(id: string | null) {
    setSwitchSaveFailed(false)
    const saved = await (imagesSelected ? image.writeDraft(false) : text.writeDraft(false, false))
    if (!saved) {
      setSwitchSaveFailed(true)
      return
    }
    toast.success('配置已保存。')
    switchTo(id, true)
    setConfirmation(null)
  }

  async function confirmMutation() {
    if (!confirmation || confirmation.kind === 'switch') return
    if (confirmation.kind === 'delete') {
      if (withoutReplacement && !confirmation.final) {
        setConfirmation({ ...confirmation, final: true })
        return
      }
      const deleted = await text.remove({
        replacementDefaultId: confirmation.replacementId || undefined,
        confirmWithoutReplacement: withoutReplacement && confirmation.final ? true : undefined,
        explicitAgentIds: explicitAgents.map((agent) => agent.id),
        followingAgentIds: followingAgents.map((agent) => agent.id),
      })
      if (!deleted) return
      switchTo(null, true)
      setConfirmation(null)
      toast.success('模型已删除。')
      await refreshAgents()
      return
    } else {
      const changed = await (confirmation.kind === 'clear-text'
        ? text.clearCredential()
        : image.changeSavedConfig(confirmation.kind === 'reset-image'))
      if (!changed) return
      focusDetailAfterDialog.current = true
    }
    setConfirmation(null)
  }

  const name = imagesSelected ? '生图模型' : (model?.name ?? '新建文本模型')
  const switchCanSave = !current.conflicted && (!imagesSelected || masterKeyAvailable)
  const mutationName =
    confirmation?.kind === 'delete'
      ? withoutReplacement
        ? confirmation.final
          ? '仍要删除'
          : '继续'
        : replacements.length
          ? '替换默认并删除'
          : keepsDefault
            ? '重绑并删除'
            : '删除模型'
      : confirmation?.kind === 'reset-image'
        ? '重置配置'
        : '清除密钥'

  return (
    <div className="w-full min-w-0 space-y-4">
      {!masterKeyAvailable ? (
        <AdminCallout tone="error" title="加密主密钥未配置">
          在服务端设置 <code className="font-mono wrap-anywhere">AI_CREDENTIAL_ENCRYPTION_KEY</code>{' '}
          后可保存凭据并验证连通。
        </AdminCallout>
      ) : null}
      <div className="grid min-w-0 items-start gap-4 md:grid-cols-[13.75rem_minmax(0,1fr)] xl:grid-cols-[16.25rem_minmax(0,1fr)]">
        <div className="flex min-w-0 items-center gap-2 md:hidden">
          <Select
            value={selection}
            disabled={busy}
            onValueChange={(id) => requestSelection(id, mobileSelector.current)}
          >
            <SelectTrigger ref={mobileSelector} className="w-full min-w-0" aria-label="选择模型">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>文本模型</SelectLabel>
                {models.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id} className="wrap-anywhere">
                    {entry.name}
                    {entry.isDefault ? ' · 默认' : ''}
                    {selection === entry.id && text.dirty ? ' · 未保存' : ''}
                  </SelectItem>
                ))}
                {selection === NEW_TEXT ? <SelectItem value={NEW_TEXT}>新建文本模型</SelectItem> : null}
              </SelectGroup>
              <SelectItem value={IMAGE_SLOT}>生图模型{image.dirty ? ' · 未保存' : ''}</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon"
            disabled={busy || selection === NEW_TEXT}
            aria-label="新建文本模型"
            onClick={(event) => requestSelection(NEW_TEXT, event.currentTarget)}
          >
            <Plus aria-hidden="true" />
          </Button>
        </div>

        <nav aria-label="模型配置清单" className="hidden min-w-0 rounded-xl border border-hair bg-card/88 md:block">
          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-hair px-3 py-2">
            <h2 className="text-sm font-semibold">模型</h2>
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11 px-2"
              disabled={busy || selection === NEW_TEXT}
              onClick={(event) => requestSelection(NEW_TEXT, event.currentTarget)}
            >
              <Plus aria-hidden="true" />
              新建文本模型
            </Button>
          </div>
          <div className="space-y-1 px-2 py-3">
            <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">文本模型</h3>
            {models.map((entry) => (
              <ModelListItem
                key={entry.id}
                name={entry.name}
                modelId={entry.modelId}
                status={modelStatus(entry, masterKeyAvailable)}
                isDefault={entry.isDefault}
                referenceCount={
                  agents.filter(
                    (agent) => agent.modelConfigId === entry.id || (entry.isDefault && agent.modelConfigId === null),
                  ).length
                }
                selected={selection === entry.id}
                dirty={selection === entry.id && text.dirty}
                disabled={busy}
                onClick={(trigger) => requestSelection(entry.id, trigger)}
              />
            ))}
            {selection === NEW_TEXT ? (
              <ModelListItem
                name="新建文本模型"
                selected
                dirty={text.dirty}
                disabled={busy}
                onClick={() => onSelect(NEW_TEXT)}
              />
            ) : !models.length ? (
              <p className="px-2 py-2 text-xs text-muted-foreground">暂无文本模型</p>
            ) : null}
          </div>
          <div className="border-t border-hair px-2 py-2">
            <ModelListItem
              name="生图模型"
              modelId={imageConfig?.modelId}
              status={modelStatus(imageConfig, masterKeyAvailable)}
              selected={imagesSelected}
              dirty={image.dirty}
              disabled={busy}
              onClick={(trigger) => requestSelection(IMAGE_SLOT, trigger)}
            />
          </div>
        </nav>

        <div ref={detail} className="min-w-0">
          {!imagesSelected ? (
            <div data-selected-model>
              <AiTextModelForm
                key={selection}
                active={active}
                model={model}
                state={text}
                masterKeyAvailable={masterKeyAvailable}
                references={modelAgents}
                onOpenAgent={onOpenAgent}
                onConfirm={confirm}
                onReload={() => void reloadTextModels()}
              />
            </div>
          ) : null}
          <div hidden={!imagesSelected} data-selected-model={imagesSelected ? '' : undefined}>
            <AiImageWorkspace
              config={imageConfig}
              masterKeyAvailable={masterKeyAvailable}
              state={image}
              onConfirm={confirm}
            />
          </div>
        </div>
      </div>

      <AlertDialog
        open={dialogCanFocus}
        triggerRef={dialogOrigin}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirmation(null)
        }}
      >
        {confirmation ? (
          <AlertDialogContent
            className="max-h-[85dvh] overflow-y-auto"
            onEscapeKeyDown={(event) => {
              if (busy) event.preventDefault()
            }}
            onCloseAutoFocus={(event) => {
              if (!active || !focusDetailAfterDialog.current) return
              focusDetailAfterDialog.current = false
              event.preventDefault()
              focusDetail()
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle className="wrap-anywhere">
                {confirmation.kind === 'switch'
                  ? '保存后再切换模型？'
                  : confirmation.kind === 'delete'
                    ? `删除「${name}」？`
                    : confirmation.kind === 'reset-image'
                      ? '重置生图模型配置？'
                      : `清除「${name}」的密钥？`}
              </AlertDialogTitle>
              <AlertDialogDescription className="wrap-anywhere">
                {confirmation.kind === 'switch'
                  ? `「${name}」有未保存的修改。`
                  : confirmation.kind === 'delete'
                    ? '模型配置和已保存的 API Key 将被删除。'
                    : confirmation.kind === 'reset-image'
                      ? '服务地址、模型 ID、密钥与验证记录将被清除。'
                      : '已保存的 API Key 将被清除，补充密钥后可恢复使用。'}
              </AlertDialogDescription>
            </AlertDialogHeader>

            {confirmation.kind === 'delete' ? (
              <div className="space-y-3 text-sm">
                {changesDefault ? (
                  <div className="space-y-1">
                    <p className="font-medium">全局默认</p>
                    <p className="wrap-anywhere text-muted-foreground">
                      影响编辑器 AI 写作、公开摘要同步
                      {followingAgents.length
                        ? `及跟随默认的 Agent（${followingAgents.map((agent) => agent.name).join('、')}）`
                        : ''}
                      。
                    </p>
                  </div>
                ) : null}
                {explicitAgents.length ? (
                  <div className="space-y-1">
                    <p className="font-medium">显式绑定的 Agent</p>
                    <p className="wrap-anywhere text-muted-foreground">
                      {explicitAgents.map((agent) => agent.name).join('、')}将改为跟随
                      {keepsDefault ? `现全局默认「${defaultModel?.name}」` : '全局默认'}。
                    </p>
                  </div>
                ) : null}
                {replacements.length ? (
                  <FormField label="新的全局默认模型" htmlFor="ai-model-replacement" required>
                    <Select
                      value={confirmation.replacementId}
                      disabled={busy}
                      onValueChange={(replacementId) => setConfirmation({ ...confirmation, replacementId })}
                    >
                      <SelectTrigger id="ai-model-replacement" className="w-full">
                        <SelectValue placeholder="选择已验证模型" />
                      </SelectTrigger>
                      <SelectContent>
                        {replacements.map((entry) => (
                          <SelectItem key={entry.id} value={entry.id} className="wrap-anywhere">
                            {entry.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                ) : null}
                {withoutReplacement ? (
                  <AdminCallout tone="warn">
                    {confirmation.final
                      ? '确认所有受影响功能已可以暂停，再执行删除。'
                      : '受影响的功能删除后将没有可用模型，需另设全局默认。'}
                  </AdminCallout>
                ) : null}
              </div>
            ) : null}

            {(confirmation.kind === 'clear-image' || confirmation.kind === 'reset-image') && imageAgents.length ? (
              <p className="text-sm wrap-anywhere text-muted-foreground">
                {imageAgents.map((agent) => agent.name).join('、')}将暂停使用生图工具。
              </p>
            ) : null}
            {confirmation.kind === 'clear-text' && (model?.isDefault || modelAgents.length) ? (
              <p className="text-sm wrap-anywhere text-muted-foreground">
                {model?.isDefault ? '编辑器 AI 写作、公开摘要同步' : ''}
                {model?.isDefault && modelAgents.length ? '及 ' : ''}
                {modelAgents.length ? `Agent（${modelAgents.map((agent) => agent.name).join('、')}）` : ''}
                将暂停使用此模型。
              </p>
            ) : null}

            {current.error || current.conflicted || switchSaveFailed ? (
              <AdminCallout tone={current.conflicted ? 'warn' : 'error'}>
                <p>
                  {current.error ||
                    (current.conflicted ? '已保存的配置有更新，请读取最新值。' : '草稿未保存，请返回表单检查字段。')}
                </p>
                {current.conflicted && confirmation.kind !== 'switch' ? (
                  <Button
                    variant="link"
                    size="sm"
                    className="min-h-11 px-0"
                    disabled={busy}
                    onClick={async () => {
                      if (imagesSelected) {
                        if (await image.refresh()) setConfirmation(null)
                      } else {
                        await reloadTextModels()
                      }
                    }}
                  >
                    读取最新配置
                  </Button>
                ) : null}
              </AdminCallout>
            ) : null}

            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>
                {confirmation.kind === 'switch' ? '留在此页' : '取消'}
              </AlertDialogCancel>
              {confirmation.kind === 'switch' ? (
                <>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      switchTo(confirmation.id, true)
                      setConfirmation(null)
                    }}
                  >
                    放弃修改
                  </Button>
                  <Button
                    disabled={!switchCanSave || busy}
                    pending={current.operation === 'save'}
                    onClick={() => void saveAndSwitch(confirmation.id)}
                  >
                    保存草稿并切换
                  </Button>
                </>
              ) : (
                <Button
                  variant={
                    confirmation.kind === 'delete' && withoutReplacement && !confirmation.final
                      ? 'outline'
                      : 'destructive'
                  }
                  pending={busy}
                  disabled={
                    current.conflicted ||
                    (confirmation.kind === 'delete' &&
                      replacements.length > 0 &&
                      !replacements.some((entry) => entry.id === confirmation.replacementId))
                  }
                  onClick={() => void confirmMutation()}
                >
                  {mutationName}
                </Button>
              )}
            </AlertDialogFooter>
          </AlertDialogContent>
        ) : null}
      </AlertDialog>
    </div>
  )
}

function ModelListItem({
  name,
  modelId,
  status,
  isDefault,
  referenceCount,
  selected,
  dirty,
  disabled,
  onClick,
}: {
  name: string
  modelId?: string
  status?: ReturnType<typeof modelStatus>
  isDefault?: boolean
  referenceCount?: number
  selected: boolean
  dirty: boolean
  disabled: boolean
  onClick: (trigger: HTMLElement) => void
}) {
  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      disabled={disabled}
      onClick={(event) => onClick(event.currentTarget)}
      className={cn(
        'grid min-h-11 w-full min-w-0 cursor-pointer gap-1 rounded-md border px-2.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-wait motion-reduce:transition-none',
        selected ? 'border-primary/25 bg-primary/8' : 'border-transparent hover:bg-muted/65',
      )}
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 text-sm font-medium wrap-anywhere">{name}</span>
        {isDefault ? <StatusPill tone="primary">默认</StatusPill> : null}
        {dirty ? (
          <span className="size-2 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400">
            <span className="sr-only">未保存</span>
          </span>
        ) : null}
      </span>
      {modelId ? <span className="font-mono text-xs wrap-anywhere text-muted-foreground">{modelId}</span> : null}
      {status || referenceCount ? (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {status ? <ModelStatusPill status={status} /> : null}
          {referenceCount ? (
            <span className="text-xs text-muted-foreground">{referenceCount} 个 Agent 引用</span>
          ) : null}
        </span>
      ) : null}
    </button>
  )
}
