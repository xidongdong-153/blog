'use client'

import type {
  AiTextModelDto,
  AiTextModelListDto,
  DeleteAiTextModelInput,
  SummaryProtocol,
  UpstreamModelItem,
} from '@/server/modules/ai/text-model/summary-config.types'
import { useState } from 'react'
import { ApiRequestError } from '@/lib/api-error'
import { modelApiKeyError, modelOrigin, modelServiceUrlError, useModelAction } from './ai-model-form-shared'
import { aiRequest } from './ai-request'

export const MODEL_PROTOCOL_OPTIONS: { value: SummaryProtocol; label: string }[] = [
  { value: 'openai-completions', label: 'OpenAI Chat Completions' },
  { value: 'openai-responses', label: 'OpenAI Responses' },
  { value: 'anthropic-messages', label: 'Anthropic Messages' },
]

export const MODEL_PROVIDER_PRESETS = [
  { id: 'openai', label: 'OpenAI', protocol: 'openai-completions', baseUrl: 'https://api.openai.com/v1' },
  { id: 'anthropic', label: 'Anthropic', protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1' },
  { id: 'deepseek', label: 'DeepSeek', protocol: 'openai-completions', baseUrl: 'https://api.deepseek.com/v1' },
  { id: 'openrouter', label: 'OpenRouter', protocol: 'openai-completions', baseUrl: 'https://openrouter.ai/api/v1' },
] as const

interface ModelFields {
  name: string
  protocol: SummaryProtocol
  baseUrl: string
  modelId: string
  apiKey: string
}

type FieldErrors = Partial<Record<keyof ModelFields, string>>
type Operation =
  'save' | 'save-and-check' | 'check-after-save' | 'check' | 'list' | 'clear' | 'remove' | 'default' | 'reload'

function modelFields(model: AiTextModelDto | null): ModelFields {
  return {
    name: model?.name ?? '',
    protocol: model?.protocol ?? 'openai-completions',
    baseUrl: model?.baseUrl ?? MODEL_PROVIDER_PRESETS[0].baseUrl,
    modelId: model?.modelId ?? '',
    apiKey: '',
  }
}

function hasChanges(fields: ModelFields, base: ModelFields) {
  return (
    fields.name.trim() !== base.name ||
    fields.protocol !== base.protocol ||
    fields.baseUrl.trim() !== base.baseUrl ||
    fields.modelId.trim() !== base.modelId ||
    Boolean(fields.apiKey.trim())
  )
}

function modelPath(id: string) {
  return `/text-models/${encodeURIComponent(id)}`
}

export function useModelSettings({
  model,
  defaultModelId,
  masterKeyAvailable,
  onModelSaved,
  onModelsLoaded,
  onModelMissing,
}: {
  model: AiTextModelDto | null
  defaultModelId: string | null
  masterKeyAvailable: boolean
  onModelSaved: (model: AiTextModelDto, select: boolean) => void
  onModelsLoaded: (models: AiTextModelDto[]) => void
  onModelMissing: (keepDraft: boolean) => void
}) {
  const action = useModelAction<Operation>()
  const [draft, setDraft] = useState<{ base: AiTextModelDto | null; fields: ModelFields } | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [upstreamModels, setUpstreamModels] = useState<UpstreamModelItem[] | null>(null)
  const dirty = Boolean(draft && hasChanges(draft.fields, modelFields(draft.base)))
  const base = draft && dirty ? draft.base : model
  const fields = draft?.fields ?? modelFields(model)
  const origin = modelOrigin(fields.baseUrl)
  const originChanged = Boolean(base?.hasCredential && origin && origin !== modelOrigin(base.baseUrl))
  const hasUsableKey = Boolean(fields.apiKey.trim() || (base?.hasCredential && !originChanged))
  const conflicted = action.conflict || Boolean(dirty && base?.revision !== model?.revision)

  function updateFields(next: ModelFields, changedFields: (keyof ModelFields)[]) {
    if (action.pending.current) return
    const connectionChanged = next.protocol !== fields.protocol || next.baseUrl.trim() !== fields.baseUrl.trim()
    if (origin && modelOrigin(next.baseUrl) !== origin) {
      next.apiKey = ''
    }
    if (connectionChanged || next.apiKey !== fields.apiKey) setUpstreamModels(null)
    setDraft({ base, fields: next })
    setFieldErrors((previous) => {
      const remaining = { ...previous }
      for (const field of changedFields) delete remaining[field]
      if (connectionChanged) delete remaining.apiKey
      return remaining
    })
    if (!conflicted) action.clearFeedback()
  }

  function setField<Key extends keyof ModelFields>(key: Key, value: ModelFields[Key]) {
    updateFields({ ...fields, [key]: value }, [key])
  }

  function applyPreset(preset: (typeof MODEL_PROVIDER_PRESETS)[number]) {
    updateFields({ ...fields, protocol: preset.protocol, baseUrl: preset.baseUrl }, ['protocol', 'baseUrl'])
  }

  function discard() {
    setDraft(null)
    setFieldErrors({})
    setUpstreamModels(null)
    action.clearFeedback()
  }

  async function writeDraft(test: boolean, select: boolean) {
    if (!dirty || conflicted || (test && !masterKeyAvailable)) return false
    const apiKey = fields.apiKey.trim()
    const errors: FieldErrors = {
      name: fields.name.trim() ? undefined : '请填写配置名称。',
      baseUrl: modelServiceUrlError(fields.baseUrl),
      modelId: fields.modelId.trim() ? undefined : '请填写模型 ID。',
      apiKey:
        originChanged && !apiKey
          ? '服务来源已更换，请填写新服务的 API Key。'
          : test && !hasUsableKey
            ? '请填写 API Key 后验证。'
            : apiKey && !masterKeyAvailable
              ? '请先配置服务端加密主密钥。'
              : modelApiKeyError(apiKey),
    }
    setFieldErrors(errors)
    if (Object.values(errors).some(Boolean)) return false

    return action.run(test ? 'save-and-check' : 'save', async () => {
      const body = {
        name: fields.name.trim(),
        protocol: fields.protocol,
        baseUrl: fields.baseUrl.trim(),
        modelId: fields.modelId.trim(),
        apiKey: apiKey || undefined,
      }
      const saved = base
        ? await aiRequest<AiTextModelDto>(modelPath(base.id), 'PUT', { ...body, revision: base.revision })
        : await aiRequest<AiTextModelDto>('/text-models', 'POST', body)
      onModelSaved(saved, select && !base)
      setDraft(null)
      if (!test) {
        action.setMessage('配置已保存。')
        return
      }
      action.setOperation('check-after-save')
      try {
        const checked = await aiRequest<AiTextModelDto>(`${modelPath(saved.id)}/check`, 'POST', {
          revision: saved.revision,
        })
        onModelSaved(checked, false)
        action.setMessage('连通验证通过，模型已就绪。')
      } catch (cause) {
        if (cause instanceof ApiRequestError) {
          throw new ApiRequestError(`配置已保存，连通验证失败。${cause.message}`, cause.status, cause.code)
        }
        action.setError('配置已保存，连通验证失败。请稍后重试。')
      }
    })
  }

  function check() {
    if (!model?.hasCredential || !masterKeyAvailable || dirty || conflicted) return Promise.resolve(false)
    return action.run('check', async () => {
      const next = await aiRequest<AiTextModelDto>(`${modelPath(model.id)}/check`, 'POST', { revision: model.revision })
      onModelSaved(next, false)
      action.setMessage('连通验证通过，模型已就绪。')
    })
  }

  function listModels() {
    if (!origin || !hasUsableKey || !masterKeyAvailable || conflicted) return Promise.resolve(false)
    return action.run('list', async () => {
      const models = await aiRequest<UpstreamModelItem[]>('/text-models/upstream-models', 'POST', {
        id: base?.id,
        revision: base?.revision,
        baseUrl: fields.baseUrl.trim(),
        apiKey: fields.apiKey.trim() || undefined,
      })
      setUpstreamModels(models)
    })
  }

  function clearCredential() {
    if (!model || dirty || conflicted) return Promise.resolve(false)
    return action.run('clear', async () => {
      const next = await aiRequest<AiTextModelDto>(`${modelPath(model.id)}/credential`, 'DELETE', {
        revision: model.revision,
      })
      onModelSaved(next, false)
      setDraft(null)
      setUpstreamModels(null)
      action.setMessage('已清除密钥。')
    })
  }

  function setDefault() {
    if (!model || dirty || conflicted) return Promise.resolve(false)
    return action.run('default', async () => {
      const next = await aiRequest<AiTextModelListDto>(`${modelPath(model.id)}/default`, 'PUT', {
        revision: model.revision,
        expectedDefaultModelId: defaultModelId,
      })
      onModelsLoaded(next.models)
      action.setMessage('已设为全局默认。')
    })
  }

  function remove(input: Omit<DeleteAiTextModelInput, 'revision' | 'expectedDefaultModelId'>) {
    if (!model || dirty || conflicted) return Promise.resolve(false)
    return action.run('remove', async () => {
      const next = await aiRequest<AiTextModelListDto>(modelPath(model.id), 'DELETE', {
        ...input,
        revision: model.revision,
        expectedDefaultModelId: defaultModelId,
      })
      onModelsLoaded(next.models)
    })
  }

  function refresh() {
    return action.run('reload', async () => {
      const { models } = await aiRequest<AiTextModelListDto>('/text-models')
      const latest = base ? (models.find((item) => item.id === base.id) ?? null) : null
      onModelsLoaded(models)
      if (dirty && draft) {
        const previous = modelFields(draft.base)
        const next = modelFields(latest)
        const rebased = latest
          ? {
              name: fields.name.trim() !== previous.name ? fields.name : next.name,
              protocol: fields.protocol !== previous.protocol ? fields.protocol : next.protocol,
              baseUrl: fields.baseUrl.trim() !== previous.baseUrl ? fields.baseUrl : next.baseUrl,
              modelId: fields.modelId.trim() !== previous.modelId ? fields.modelId : next.modelId,
              apiKey: fields.apiKey,
            }
          : { ...fields }
        if (modelOrigin(rebased.baseUrl) !== origin) rebased.apiKey = ''
        setDraft({ base: latest, fields: rebased })
      } else {
        setDraft(null)
      }
      if (base && !latest) onModelMissing(dirty)
      setFieldErrors({})
      setUpstreamModels(null)
      action.setMessage(
        base && !latest && dirty
          ? '此模型已删除，已保留输入，可另存为新模型。'
          : dirty
            ? '已读取最新配置并保留本次修改。请核对后再保存。'
            : '已读取最新配置。',
      )
    })
  }

  return {
    fields,
    fieldErrors,
    upstreamModels,
    dirty,
    originChanged,
    hasUsableKey,
    conflicted,
    operation: action.operation,
    error: action.error,
    message: action.message,
    clearFeedback: action.clearFeedback,
    setField,
    applyPreset,
    discard,
    writeDraft,
    check,
    listModels,
    clearCredential,
    setDefault,
    remove,
    refresh,
  }
}

export type ModelSettingsState = ReturnType<typeof useModelSettings>
