'use client'

import type {
  AiSummaryConfigDto,
  SummaryProtocol,
  UpstreamModelItem,
} from '@/server/modules/ai/text-model/summary-config.types'
import { useRef, useState } from 'react'
import { aiRequest } from './ai-request'

export interface ModelProtocolOption {
  value: SummaryProtocol
  label: string
  defaultBaseUrl: string
  placeholder: string
}

export const MODEL_PROTOCOL_OPTIONS: ModelProtocolOption[] = [
  {
    value: 'openai-completions',
    label: 'OpenAI Chat Completions（兼容 DeepSeek / OpenRouter 等）',
    defaultBaseUrl: 'https://api.openai.com/v1',
    placeholder: 'https://api.openai.com/v1',
  },
  {
    value: 'openai-responses',
    label: 'OpenAI Responses',
    defaultBaseUrl: 'https://api.openai.com/v1',
    placeholder: 'https://api.openai.com/v1',
  },
  {
    value: 'anthropic-messages',
    label: 'Anthropic Messages（Claude）',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    placeholder: 'https://api.anthropic.com/v1',
  },
]

export interface ModelProviderPreset {
  id: string
  label: string
  protocol: SummaryProtocol
  baseUrl: string
}

export const MODEL_PROVIDER_PRESETS: ModelProviderPreset[] = [
  { id: 'openai', label: 'OpenAI', protocol: 'openai-completions', baseUrl: 'https://api.openai.com/v1' },
  { id: 'anthropic', label: 'Anthropic', protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com/v1' },
  { id: 'deepseek', label: 'DeepSeek', protocol: 'openai-completions', baseUrl: 'https://api.deepseek.com/v1' },
  { id: 'openrouter', label: 'OpenRouter', protocol: 'openai-completions', baseUrl: 'https://openrouter.ai/api/v1' },
]

function tryParseOrigin(url: string): string | null {
  try {
    return new URL(url.trim()).origin.toLowerCase()
  } catch {
    return null
  }
}

export type ModelOperation =
  'save_and_check_saving' | 'save_and_check_checking' | 'save_only' | 'models' | 'clear' | 'refresh' | null

/** 模型表单状态由工作区持有，切换页签时保留未保存的输入。 */
export function useModelSettings({
  initialConfig,
  masterKeyAvailable,
  onConfigChange,
}: {
  initialConfig: AiSummaryConfigDto | null
  masterKeyAvailable: boolean
  onConfigChange: (config: AiSummaryConfigDto | null) => void
}) {
  const [config, setConfig] = useState(initialConfig)
  const [protocol, setProtocol] = useState<SummaryProtocol>(initialConfig?.protocol ?? 'openai-completions')
  const [baseUrl, setBaseUrl] = useState(initialConfig?.baseUrl ?? 'https://api.openai.com/v1')
  const [modelId, setModelId] = useState(initialConfig?.modelId ?? '')
  const [apiKey, setApiKey] = useState('')
  const [models, setModels] = useState<UpstreamModelItem[]>([])
  const [operation, setOperation] = useState<ModelOperation>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [clearOpen, setClearOpen] = useState(false)
  const pending = useRef(false)

  const dirty =
    protocol !== (config?.protocol ?? 'openai-completions') ||
    baseUrl.trim() !== (config?.baseUrl ?? 'https://api.openai.com/v1') ||
    modelId.trim() !== (config?.modelId ?? '') ||
    Boolean(apiKey.trim())

  const savedOrigin = config?.baseUrl ? tryParseOrigin(config.baseUrl) : null
  const currentOrigin = tryParseOrigin(baseUrl)
  const originChanged = Boolean(savedOrigin && currentOrigin && savedOrigin !== currentOrigin)
  const originChangedNeedsKey = Boolean(config?.hasCredential && originChanged && !apiKey.trim())
  const hasUsableKey = Boolean(apiKey.trim() || (config?.hasCredential && !originChanged))

  function updateConfig(next: AiSummaryConfigDto | null) {
    setConfig(next)
    onConfigChange(next)
  }

  function handleSetBaseUrl(nextUrl: string) {
    const prevOrigin = tryParseOrigin(baseUrl)
    const nextOrigin = tryParseOrigin(nextUrl)
    if (prevOrigin && nextOrigin && prevOrigin !== nextOrigin) {
      setModels([])
    }
    setBaseUrl(nextUrl)
  }

  function applyPreset(preset: ModelProviderPreset) {
    setProtocol(preset.protocol)
    handleSetBaseUrl(preset.baseUrl)
    setError('')
    setMessage('')
  }

  function discard() {
    setProtocol(config?.protocol ?? 'openai-completions')
    setBaseUrl(config?.baseUrl ?? 'https://api.openai.com/v1')
    setModelId(config?.modelId ?? '')
    setApiKey('')
    setError('')
    setMessage('')
  }

  async function perform(kind: NonNullable<ModelOperation>, action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setOperation(kind)
    setMessage('')
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败，请稍后重试')
    } finally {
      pending.current = false
      setOperation(null)
    }
  }

  async function saveDraftRequest(): Promise<AiSummaryConfigDto> {
    if (!baseUrl.trim() || !modelId.trim()) {
      throw new Error('请填写服务地址和模型 ID')
    }
    const next = await aiRequest<AiSummaryConfigDto>('/summary-config', 'PUT', {
      protocol,
      baseUrl: baseUrl.trim(),
      modelId: modelId.trim(),
      apiKey: apiKey.trim() || undefined,
    })
    updateConfig(next)
    setProtocol(next.protocol)
    setBaseUrl(next.baseUrl)
    setModelId(next.modelId)
    setApiKey('')
    return next
  }

  /** 主路径：如有修改则先保存，紧接着测试连通性并启用。 */
  function saveAndCheck() {
    return perform(dirty || !config ? 'save_and_check_saving' : 'save_and_check_checking', async () => {
      if (originChangedNeedsKey) {
        throw new Error('已更换服务域名，请输入新服务商的 API Key 后再测试启用')
      }
      if (!hasUsableKey) {
        throw new Error('请先输入 API Key')
      }

      if (dirty || !config) {
        await saveDraftRequest()
        setOperation('save_and_check_checking')
      }

      try {
        const ready = await aiRequest<AiSummaryConfigDto>('/summary-config/check', 'POST')
        updateConfig(ready)
        setMessage('连通性测试通过，模型已启用。')
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : '连通性测试失败'
        throw new Error(`配置已保存，但连通性测试未通过：${detail}`)
      }
    })
  }

  /** 次路径：仅保存配置草稿，暂不发起测试。 */
  function saveOnly() {
    return perform('save_only', async () => {
      await saveDraftRequest()
      setMessage('配置已保存，点击「测试连通性并启用」验证通过后即可使用。')
    })
  }

  function fetchModels() {
    return perform('models', async () => {
      if (!baseUrl.trim()) throw new Error('请先填写服务地址')
      if (originChangedNeedsKey) throw new Error('已更换服务域名，请输入新服务商的 API Key 后再获取模型列表')
      if (!hasUsableKey) throw new Error('请先输入 API Key')

      const next = await aiRequest<UpstreamModelItem[]>('/summary-config/models', 'POST', {
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
      })
      setModels(next)
      if (!modelId.trim() && next.length > 0) {
        setModelId(next[0].id)
      }
      setMessage(
        next.length > 0 ? `已获取 ${next.length} 个可用模型。` : '服务商未返回模型列表，可直接手动输入模型 ID。',
      )
    })
  }

  function refresh() {
    return perform('refresh', async () => {
      const next = await aiRequest<AiSummaryConfigDto | null>('/summary-config')
      updateConfig(next)
      setProtocol(next?.protocol ?? 'openai-completions')
      setBaseUrl(next?.baseUrl ?? 'https://api.openai.com/v1')
      setModelId(next?.modelId ?? '')
      setApiKey('')
      setModels([])
      setMessage('已重新读取最新配置。')
    })
  }

  function clearCredential() {
    return perform('clear', async () => {
      updateConfig(await aiRequest<AiSummaryConfigDto>('/summary-config/credential', 'DELETE'))
      setApiKey('')
      setClearOpen(false)
      setMessage('已清除凭据，默认模型已停用。')
    })
  }

  return {
    config,
    protocol,
    baseUrl,
    modelId,
    apiKey,
    models,
    operation,
    message,
    error,
    clearOpen,
    dirty,
    originChangedNeedsKey,
    hasUsableKey,
    masterKeyAvailable: config?.masterKeyAvailable ?? masterKeyAvailable,
    setProtocol,
    setBaseUrl: handleSetBaseUrl,
    setModelId,
    setApiKey,
    setClearOpen,
    applyPreset,
    discard,
    saveAndCheck,
    saveOnly,
    fetchModels,
    refresh,
    clearCredential,
  }
}

export type ModelSettingsState = ReturnType<typeof useModelSettings>
