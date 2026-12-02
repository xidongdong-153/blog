'use client'

import type { AiImageConfigDto } from '@/lib/ai-images'
import { useState } from 'react'
import { ApiRequestError } from '@/lib/api-error'
import { modelApiKeyError, modelOrigin, modelServiceUrlError, useModelAction } from './ai-model-form-shared'
import { aiRequest } from './ai-request'

type Operation = 'save' | 'save-and-check' | 'check-after-save' | 'check' | 'clear' | 'reset' | 'reload'

interface ImageFields {
  baseUrl: string
  modelId: string
  apiKey: string
}

type FieldErrors = Partial<Record<keyof ImageFields, string>>

function imageFields(config: AiImageConfigDto | null): ImageFields {
  return { baseUrl: config?.baseUrl ?? '', modelId: config?.modelId ?? '', apiKey: '' }
}

function hasChanges(fields: ImageFields, base: ImageFields) {
  return (
    fields.baseUrl.trim() !== base.baseUrl || fields.modelId.trim() !== base.modelId || Boolean(fields.apiKey.trim())
  )
}

export function useImageModelSettings({
  config,
  masterKeyAvailable,
  onConfigChange,
}: {
  config: AiImageConfigDto | null
  masterKeyAvailable: boolean
  onConfigChange: (config: AiImageConfigDto | null) => void
}) {
  const action = useModelAction<Operation>()
  const [draft, setDraft] = useState<{ base: AiImageConfigDto | null; fields: ImageFields } | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [generating, setGenerating] = useState(false)
  const dirty = Boolean(draft && hasChanges(draft.fields, imageFields(draft.base)))
  const base = draft && dirty ? draft.base : config
  const fields = draft?.fields ?? imageFields(config)
  const origin = modelOrigin(fields.baseUrl)
  const originChanged = Boolean(base?.hasCredential && origin && origin !== modelOrigin(base.baseUrl))
  const needsKey = !base?.hasCredential || originChanged
  const conflicted = action.conflict || Boolean(dirty && base?.revision !== config?.revision)

  function setField(key: keyof ImageFields, value: string) {
    if (action.pending.current || generating) return
    const next = { ...fields, [key]: value }
    if (key === 'baseUrl' && origin && modelOrigin(value) !== origin) next.apiKey = ''
    setDraft({ base, fields: next })
    setFieldErrors((previous) => {
      const remaining = { ...previous }
      delete remaining[key]
      if (key === 'baseUrl') delete remaining.apiKey
      return remaining
    })
    if (!conflicted) action.clearFeedback()
  }

  function discard() {
    setDraft(null)
    setFieldErrors({})
    action.clearFeedback()
  }

  async function writeDraft(test: boolean) {
    if (!dirty || conflicted || !masterKeyAvailable || generating) return false
    const apiKey = fields.apiKey.trim()
    const errors: FieldErrors = {
      baseUrl: modelServiceUrlError(fields.baseUrl),
      modelId: fields.modelId.trim() ? undefined : '请填写模型 ID。',
      apiKey:
        needsKey && !apiKey
          ? originChanged
            ? '服务来源已更换，请填写新服务的 API Key。'
            : '请填写 API Key。'
          : modelApiKeyError(apiKey),
    }
    setFieldErrors(errors)
    if (Object.values(errors).some(Boolean)) return false

    return action.run(test ? 'save-and-check' : 'save', async () => {
      const saved = await aiRequest<AiImageConfigDto>('/images/config', 'PUT', {
        baseUrl: fields.baseUrl.trim(),
        modelId: fields.modelId.trim(),
        apiKey: apiKey || undefined,
        revision: base?.revision ?? 0,
      })
      onConfigChange(saved)
      setDraft(null)
      if (!test) {
        action.setMessage('生图配置已保存。')
        return
      }
      action.setOperation('check-after-save')
      try {
        const checked = await aiRequest<AiImageConfigDto>('/images/check', 'POST', { revision: saved.revision })
        onConfigChange(checked)
        action.setMessage('连通验证通过，生图模型已就绪。')
      } catch (cause) {
        if (cause instanceof ApiRequestError) {
          throw new ApiRequestError(`配置已保存，连通验证失败。${cause.message}`, cause.status, cause.code)
        }
        action.setError('配置已保存，连通验证失败。请稍后重试。')
      }
    })
  }

  function check() {
    if (!config?.hasCredential || !masterKeyAvailable || dirty || conflicted || generating)
      return Promise.resolve(false)
    return action.run('check', async () => {
      const checked = await aiRequest<AiImageConfigDto>('/images/check', 'POST', { revision: config.revision })
      onConfigChange(checked)
      action.setMessage('连通验证通过，生图模型已就绪。')
    })
  }

  function changeSavedConfig(reset: boolean) {
    if (!config || dirty || conflicted || generating) return Promise.resolve(false)
    return action.run(reset ? 'reset' : 'clear', async () => {
      const next = await aiRequest<AiImageConfigDto>(reset ? '/images/config' : '/images/config/credential', 'DELETE', {
        revision: config.revision,
      })
      onConfigChange(next)
      setDraft(null)
      action.setMessage(reset ? '生图配置已重置。' : '已清除密钥。')
    })
  }

  function refresh() {
    return action.run('reload', async () => {
      const next = await aiRequest<AiImageConfigDto | null>('/images/config')
      onConfigChange(next)
      if (dirty && draft) {
        const previous = imageFields(draft.base)
        const rebased = {
          baseUrl: fields.baseUrl.trim() !== previous.baseUrl ? fields.baseUrl : (next?.baseUrl ?? ''),
          modelId: fields.modelId.trim() !== previous.modelId ? fields.modelId : (next?.modelId ?? ''),
          apiKey: fields.apiKey,
        }
        if (modelOrigin(rebased.baseUrl) !== origin) rebased.apiKey = ''
        setDraft({ base: next, fields: rebased })
      } else {
        setDraft(null)
      }
      setFieldErrors({})
      action.setMessage(dirty ? '已读取最新配置并保留本次修改。请核对后再保存。' : '已读取最新配置。')
    })
  }

  return {
    fields,
    fieldErrors,
    dirty,
    originChanged,
    needsKey,
    conflicted,
    generating,
    setGenerating,
    operation: action.operation,
    error: action.error,
    message: action.message,
    clearFeedback: action.clearFeedback,
    setField,
    discard,
    writeDraft,
    check,
    changeSavedConfig,
    refresh,
  }
}

export type ImageModelSettingsState = ReturnType<typeof useImageModelSettings>
