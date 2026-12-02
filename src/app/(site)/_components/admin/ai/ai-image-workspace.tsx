'use client'

import type { FormEvent } from 'react'
import type { AiImageConfigDto } from '@/lib/ai-images'
import type { ApiResponse } from '@/server/shared/response'
import { Download, ImageIcon } from 'lucide-react'
import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import {
  MAX_AI_IMAGE_API_KEY_LENGTH,
  MAX_AI_IMAGE_BASE_URL_LENGTH,
  MAX_AI_IMAGE_MODEL_ID_LENGTH,
  MAX_AI_IMAGE_PROMPT_LENGTH,
} from '@/lib/ai-images'
import { ApiRequestError } from '@/lib/api-error'
import { AI_IMAGE_FILE_EXTENSIONS } from '@/lib/image-media'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { DirtyBar, FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { StatusPill } from '../ui/status-pill'
import { Textarea } from '../ui/textarea'
import { aiRequest } from './ai-request'

interface Preview {
  url: string
  extension: string
}

interface ImageConfigFieldErrors {
  baseUrl?: string
  apiKey?: string
  modelId?: string
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

async function requestImage(prompt: string, revision: number, signal: AbortSignal): Promise<Blob> {
  const response = await fetch('/api/ai/images/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, revision }),
    cache: 'no-store',
    signal,
  })
  if (!response.ok) {
    const result: ApiResponse<never> | null = await response.json().catch(() => null)
    throw new ApiRequestError(result?.error || '生成图片失败，请稍后重试', response.status, result?.code)
  }
  return response.blob()
}

/** 维护生图配置，并用已保存的模型生成可预览、下载的图片。 */
export function AiImageWorkspace({
  initialConfig,
  masterKeyAvailable,
}: {
  initialConfig: AiImageConfigDto | null
  masterKeyAvailable: boolean
}) {
  const [config, setConfig] = useState(initialConfig)
  const [baseUrl, setBaseUrl] = useState(initialConfig?.baseUrl ?? '')
  const [modelId, setModelId] = useState(initialConfig?.modelId ?? '')
  const [apiKey, setApiKey] = useState('')
  const [fieldErrors, setFieldErrors] = useState<ImageConfigFieldErrors>({})
  const [saving, setSaving] = useState(false)
  const [configError, setConfigError] = useState('')
  const [configMessage, setConfigMessage] = useState('')
  const [prompt, setPrompt] = useState('')
  const [generating, setGenerating] = useState(false)
  const [generationError, setGenerationError] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const imageRequest = useRef<AbortController | null>(null)
  const previewUrl = preview?.url

  useEffect(() => () => imageRequest.current?.abort(), [])
  useEffect(() => {
    if (previewUrl) return () => URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const origin = originOf(baseUrl)
  const originChanged = Boolean(config && origin && origin !== originOf(config.baseUrl))
  const needsKey = !config || originChanged
  const dirty =
    baseUrl.trim() !== (config?.baseUrl ?? '') || modelId.trim() !== (config?.modelId ?? '') || Boolean(apiKey.trim())
  const busy = saving || generating
  const canGenerate = masterKeyAvailable && config && !dirty && !busy && prompt.trim()
  const generationHint = !masterKeyAvailable
    ? '设置服务端加密主密钥后即可生成。'
    : !config
      ? '保存生图模型配置后即可生成。'
      : dirty
        ? '保存修改后即可使用新的配置。'
        : ''

  function discardConfig() {
    setBaseUrl(config?.baseUrl ?? '')
    setModelId(config?.modelId ?? '')
    setApiKey('')
    setFieldErrors({})
    setConfigError('')
    setConfigMessage('')
  }

  function validateConfigFields(): boolean {
    const nextErrors: ImageConfigFieldErrors = {}
    const trimmedBaseUrl = baseUrl.trim()
    if (!trimmedBaseUrl) {
      nextErrors.baseUrl = '请填写服务地址。'
    } else if (!originOf(trimmedBaseUrl)) {
      nextErrors.baseUrl = '请填写完整的服务地址。'
    }
    if (needsKey && !apiKey.trim()) {
      nextErrors.apiKey = originChanged ? '服务来源已更改，请填写新服务的 API Key。' : '请填写 API Key。'
    }
    if (!modelId.trim()) {
      nextErrors.modelId = '请填写模型 ID。'
    }
    setFieldErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  async function saveConfig() {
    if (busy || imageRequest.current || !dirty || !masterKeyAvailable) return
    if (!validateConfigFields()) return
    setSaving(true)
    setConfigMessage('')
    setConfigError('')
    try {
      const saved = await aiRequest<AiImageConfigDto>('/images/config', 'PUT', {
        baseUrl: baseUrl.trim(),
        modelId: modelId.trim(),
        apiKey: apiKey.trim() || undefined,
        revision: config?.revision ?? 0,
      })
      setConfig(saved)
      setBaseUrl(saved.baseUrl)
      setModelId(saved.modelId)
      setApiKey('')
      setFieldErrors({})
      setConfigMessage('生图配置已保存。')
      setGenerationError('')
    } catch (error) {
      setConfigError(error instanceof ApiRequestError ? error.message : '保存配置失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  function handleSaveSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void saveConfig()
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!config || !canGenerate || imageRequest.current) return
    const controller = new AbortController()
    imageRequest.current = controller
    setGenerating(true)
    setGenerationError('')
    try {
      const image = await requestImage(prompt.trim(), config.revision, controller.signal)
      if (controller.signal.aborted) return
      const extension = AI_IMAGE_FILE_EXTENSIONS.get(image.type)
      if (!image.size || !extension) throw new ApiRequestError('服务器未返回可预览的图片', 502)
      setPreview({ url: URL.createObjectURL(image), extension })
    } catch (error) {
      if (!controller.signal.aborted) {
        setGenerationError(error instanceof ApiRequestError ? error.message : '生成图片失败，请稍后重试')
      }
    } finally {
      imageRequest.current = null
      setGenerating(false)
    }
  }

  return (
    <div className="w-full min-w-0 space-y-5 py-1">
      <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 rounded-xl border border-hair bg-card">
          <form
            aria-labelledby="image-model-title"
            noValidate
            onSubmit={handleSaveSubmit}
            className="grid min-w-0 gap-4 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hair pb-3.5">
              <h2 id="image-model-title" className="text-base font-semibold tracking-tight text-foreground">
                生图模型
              </h2>
              <StatusPill tone={dirty ? 'warn' : config ? 'ok' : 'muted'} dot>
                {dirty ? '未保存修改' : config ? '已配置' : '未配置'}
              </StatusPill>
            </div>

            {!masterKeyAvailable && (
              <AdminCallout tone="error" title="主密钥未配置">
                请先在服务端配置 AI_CREDENTIAL_ENCRYPTION_KEY。
              </AdminCallout>
            )}

            <FormField
              label="服务地址（Base URL）"
              htmlFor="ai-image-base-url"
              required
              hint="填写 OpenAI Images 兼容服务的 API 前缀。"
              error={fieldErrors.baseUrl}
            >
              <Input
                id="ai-image-base-url"
                type="url"
                required
                maxLength={MAX_AI_IMAGE_BASE_URL_LENGTH}
                value={baseUrl}
                aria-invalid={Boolean(fieldErrors.baseUrl) || undefined}
                onChange={(event) => {
                  const nextUrl = event.target.value
                  if (origin && originOf(nextUrl) !== origin) setApiKey('')
                  setBaseUrl(nextUrl)
                  setFieldErrors((current) => ({ ...current, baseUrl: undefined }))
                }}
                disabled={busy}
                spellCheck={false}
                placeholder="https://api.openai.com/v1"
                className="font-mono text-xs"
              />
            </FormField>

            <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
              <FormField
                label="API Key"
                htmlFor="ai-image-api-key"
                required={needsKey}
                hint={
                  config
                    ? originChanged
                      ? '服务来源已更改，请填写新服务的密钥。'
                      : '留空可沿用已保存的密钥。'
                    : undefined
                }
                error={fieldErrors.apiKey}
              >
                <Input
                  id="ai-image-api-key"
                  type="password"
                  autoComplete="new-password"
                  required={needsKey}
                  maxLength={MAX_AI_IMAGE_API_KEY_LENGTH}
                  value={apiKey}
                  aria-invalid={Boolean(fieldErrors.apiKey) || undefined}
                  onChange={(event) => {
                    setApiKey(event.target.value)
                    setFieldErrors((current) => ({ ...current, apiKey: undefined }))
                  }}
                  disabled={busy}
                  placeholder={needsKey ? '输入 API Key' : (config?.credentialMask ?? undefined)}
                  className="font-mono text-xs"
                />
              </FormField>

              <FormField label="模型 ID" htmlFor="ai-image-model-id" required error={fieldErrors.modelId}>
                <Input
                  id="ai-image-model-id"
                  required
                  maxLength={MAX_AI_IMAGE_MODEL_ID_LENGTH}
                  value={modelId}
                  aria-invalid={Boolean(fieldErrors.modelId) || undefined}
                  onChange={(event) => {
                    setModelId(event.target.value)
                    setFieldErrors((current) => ({ ...current, modelId: undefined }))
                  }}
                  disabled={busy}
                  spellCheck={false}
                  placeholder="gpt-image-1"
                  className="font-mono text-xs"
                />
              </FormField>
            </div>

            {originChanged && (
              <AdminCallout tone="warn" title="服务来源已变更">
                检测到 Base URL 来源已更换，请重新填写新服务对应的 API Key 后再保存。
              </AdminCallout>
            )}

            {configError && <AdminCallout tone="error">{configError}</AdminCallout>}
            {!dirty && configMessage && <AdminCallout tone="ok">{configMessage}</AdminCallout>}

            {/* 按 Enter 时允许通过表单原生提交保存 */}
            <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
          </form>

          <form
            aria-labelledby="image-generation-title"
            onSubmit={(event) => void generate(event)}
            className="grid min-w-0 gap-4 border-t border-hair p-5 sm:p-6"
          >
            <h2 id="image-generation-title" className="text-base font-semibold tracking-tight text-foreground">
              试生成
            </h2>

            <FormField label="提示词" htmlFor="ai-image-prompt" required hint={generationHint || undefined}>
              <Textarea
                id="ai-image-prompt"
                required
                rows={4}
                maxLength={MAX_AI_IMAGE_PROMPT_LENGTH}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="描述你想生成的画面"
                className="max-h-72 min-h-28 resize-y leading-6 [field-sizing:fixed]"
              />
            </FormField>

            {generationError && <AdminCallout tone="error">{generationError}</AdminCallout>}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" pending={generating} disabled={!canGenerate}>
                生成图片
              </Button>
              {generating && (
                <Button variant="ghost" onClick={() => imageRequest.current?.abort()}>
                  停止等待
                </Button>
              )}
              {generating && (
                <span role="status" className="text-xs text-muted-foreground">
                  正在生成图片…
                </span>
              )}
            </div>
          </form>
        </div>

        <section
          aria-labelledby="image-preview-title"
          className="min-w-0 rounded-xl border border-hair bg-card lg:sticky lg:top-16"
        >
          <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-b border-hair px-5">
            <h2 id="image-preview-title" className="py-3 text-sm font-semibold text-foreground">
              图片预览
            </h2>
            {preview && (
              <Button asChild variant="ghost" size="sm" className="px-2.5 text-muted-foreground">
                <a href={preview.url} download={`ai-image.${preview.extension}`}>
                  <Download aria-hidden="true" />
                  下载图片
                </a>
              </Button>
            )}
          </div>
          <div className="p-5">
            <div className="relative grid aspect-4/3 max-h-[min(55svh,28rem)] min-h-44 place-items-center overflow-hidden rounded-lg border border-hair bg-muted/45 lg:aspect-4/5">
              {preview ? (
                <Image
                  key={preview.url}
                  src={preview.url}
                  alt="生成的图片"
                  fill
                  unoptimized
                  className="object-contain"
                  onError={() => {
                    setPreview(null)
                    setGenerationError('上游返回的图片无法预览，请重新生成。')
                  }}
                />
              ) : (
                <div className="grid justify-items-center gap-2 p-4 text-center text-sm text-muted-foreground">
                  <ImageIcon aria-hidden="true" className="size-6" strokeWidth={1.5} />
                  <p>{generating ? '等待图片返回' : '等待生成'}</p>
                </div>
              )}
            </div>
            <p role="status" className="sr-only">
              {preview && !generating ? '图片已生成，可以下载。' : ''}
            </p>
          </div>
        </section>
      </div>

      <DirtyBar
        visible={dirty}
        message="生图模型配置有未保存修改"
        onDiscard={() => {
          if (!busy) discardConfig()
        }}
        discardLabel="放弃修改"
        onSave={() => void saveConfig()}
        saveLabel="保存配置"
        pending={saving}
        saveDisabled={busy || !dirty || !masterKeyAvailable}
      />
    </div>
  )
}
