'use client'

import type { FormEvent } from 'react'
import type { AiImageConfigDto } from '@/lib/ai-images'
import type { ApiResponse } from '@/server/shared/response'
import * as Form from '@radix-ui/react-form'
import { Download, ImageIcon } from 'lucide-react'
import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import {
  AI_IMAGE_FILE_EXTENSIONS,
  MAX_AI_IMAGE_API_KEY_LENGTH,
  MAX_AI_IMAGE_BASE_URL_LENGTH,
  MAX_AI_IMAGE_MODEL_ID_LENGTH,
  MAX_AI_IMAGE_PROMPT_LENGTH,
} from '@/lib/ai-images'
import { ApiRequestError } from '@/lib/api-error'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Textarea } from '../ui/textarea'
import { aiRequest } from './ai-request'

interface Preview {
  url: string
  extension: string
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

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || imageRequest.current || !dirty || !masterKeyAvailable) return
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
      setConfigMessage('生图配置已保存。')
      setGenerationError('')
    } catch (error) {
      setConfigError(error instanceof ApiRequestError ? error.message : '保存配置失败，请稍后重试')
    } finally {
      setSaving(false)
    }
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
    <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 rounded-xl border border-hair bg-card/88">
        <Form.Root
          aria-labelledby="image-model-title"
          onSubmit={(event) => void save(event)}
          className="grid min-w-0 gap-4 p-4 sm:p-6"
        >
          <h2 id="image-model-title" className="font-serif text-xl leading-tight font-medium">
            生图模型
          </h2>
          {!masterKeyAvailable && (
            <p role="alert" className="text-sm leading-6 wrap-anywhere text-destructive">
              请先在服务端配置 AI_CREDENTIAL_ENCRYPTION_KEY。
            </p>
          )}
          <Form.Field name="baseUrl" className="grid min-w-0 gap-2">
            <Form.Label className="text-sm font-medium">服务地址（Base URL）</Form.Label>
            <Form.Control asChild>
              <Input
                type="url"
                required
                maxLength={MAX_AI_IMAGE_BASE_URL_LENGTH}
                value={baseUrl}
                onChange={(event) => {
                  const nextUrl = event.target.value
                  if (origin && originOf(nextUrl) !== origin) setApiKey('')
                  setBaseUrl(nextUrl)
                }}
                disabled={busy}
                spellCheck={false}
                placeholder="https://api.openai.com/v1"
                aria-describedby="image-base-url-hint"
                className="font-mono"
              />
            </Form.Control>
            <p id="image-base-url-hint" className="text-xs leading-5 text-muted-foreground">
              填写 OpenAI Images 兼容服务的 API 前缀。
            </p>
            <Form.Message match="valueMissing" className="text-xs text-destructive">
              请填写服务地址。
            </Form.Message>
            <Form.Message match="typeMismatch" className="text-xs text-destructive">
              请填写完整的服务地址。
            </Form.Message>
          </Form.Field>
          <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
            <Form.Field name="apiKey" className="grid min-w-0 gap-2">
              <Form.Label className="text-sm font-medium">API Key</Form.Label>
              <Form.Control asChild>
                <Input
                  type="password"
                  autoComplete="new-password"
                  required={needsKey}
                  maxLength={MAX_AI_IMAGE_API_KEY_LENGTH}
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  disabled={busy}
                  placeholder={needsKey ? undefined : config?.credentialMask}
                  aria-describedby={config ? 'image-api-key-hint' : undefined}
                  className="font-mono"
                />
              </Form.Control>
              {config && (
                <p id="image-api-key-hint" className="text-xs leading-5 text-muted-foreground">
                  {originChanged ? '服务来源已更改，请填写新服务的密钥。' : '留空可沿用已保存的密钥。'}
                </p>
              )}
              {!originChanged && (
                <Form.Message match="valueMissing" className="text-xs text-destructive">
                  请填写 API Key。
                </Form.Message>
              )}
            </Form.Field>
            <Form.Field name="modelId" className="grid min-w-0 gap-2">
              <Form.Label className="text-sm font-medium">模型 ID</Form.Label>
              <Form.Control asChild>
                <Input
                  required
                  maxLength={MAX_AI_IMAGE_MODEL_ID_LENGTH}
                  value={modelId}
                  onChange={(event) => setModelId(event.target.value)}
                  disabled={busy}
                  spellCheck={false}
                  placeholder="gpt-image-1"
                  className="font-mono"
                />
              </Form.Control>
              <Form.Message match="valueMissing" className="text-xs text-destructive">
                请填写模型 ID。
              </Form.Message>
            </Form.Field>
          </div>
          <div className="grid justify-items-start gap-2">
            {configError && (
              <p role="alert" className="text-sm leading-6 wrap-anywhere text-destructive">
                {configError}
              </p>
            )}
            {!dirty && configMessage && (
              <p role="status" className="text-sm text-muted-foreground">
                {configMessage}
              </p>
            )}
            <Button type="submit" variant="outline" pending={saving} disabled={busy || !dirty || !masterKeyAvailable}>
              保存配置
            </Button>
          </div>
        </Form.Root>

        <Form.Root
          aria-labelledby="image-generation-title"
          onSubmit={(event) => void generate(event)}
          className="grid min-w-0 gap-4 border-t border-hair p-4 sm:p-6"
        >
          <h2 id="image-generation-title" className="font-serif text-xl leading-tight font-medium">
            试生成
          </h2>
          <Form.Field name="prompt" className="grid min-w-0 gap-2">
            <Form.Label className="text-sm font-medium">提示词</Form.Label>
            <Form.Control asChild>
              <Textarea
                required
                rows={4}
                maxLength={MAX_AI_IMAGE_PROMPT_LENGTH}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="描述你想生成的画面"
                className="min-h-28 max-h-72 resize-y leading-6"
              />
            </Form.Control>
          </Form.Field>
          <div className="grid gap-2">
            {generationHint && <p className="text-sm leading-6 text-muted-foreground">{generationHint}</p>}
            {generationError && (
              <p role="alert" className="text-sm leading-6 wrap-anywhere text-destructive">
                {generationError}
              </p>
            )}
            {generating && (
              <p role="status" className="text-sm text-muted-foreground">
                正在生成图片…
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" pending={generating} disabled={!canGenerate}>
                生成图片
              </Button>
              {generating && (
                <Button variant="ghost" onClick={() => imageRequest.current?.abort()}>
                  停止等待
                </Button>
              )}
            </div>
          </div>
        </Form.Root>
      </div>

      <section
        aria-labelledby="image-preview-title"
        className="min-w-0 rounded-xl border border-hair bg-card/88 lg:sticky lg:top-24"
      >
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-3 border-b border-hair px-4 sm:px-5">
          <h2 id="image-preview-title" className="py-3 font-serif text-xl leading-tight font-medium">
            图片预览
          </h2>
          {preview && (
            <Button asChild variant="ghost" className="px-2.5 text-muted-foreground">
              <a href={preview.url} download={`ai-image.${preview.extension}`}>
                <Download aria-hidden="true" />
                下载图片
              </a>
            </Button>
          )}
        </div>
        <div className="p-4 sm:p-5">
          <div className="relative grid aspect-4/3 min-h-44 max-h-[min(55svh,28rem)] place-items-center overflow-hidden rounded-md bg-muted/45 lg:aspect-4/5">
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
  )
}
