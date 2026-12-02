'use client'

import type { FormEvent } from 'react'
import type { ImageModelSettingsState } from './use-image-model-settings'
import type { AiImageConfigDto } from '@/lib/ai-images'
import type { ApiResponse } from '@/server/shared/response'
import { Download } from 'lucide-react'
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
import { Textarea } from '../ui/textarea'
import { ModelCheckedAt, ModelFeedback, modelStatus, ModelStatusPill } from './ai-model-form-shared'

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
    throw new ApiRequestError(result?.error || '生成图片失败，请稍后重试。', response.status, result?.code)
  }
  return response.blob()
}

export function AiImageWorkspace({
  config,
  masterKeyAvailable,
  state,
  onConfirm,
}: {
  config: AiImageConfigDto | null
  masterKeyAvailable: boolean
  state: ImageModelSettingsState
  onConfirm: (kind: 'clear-image' | 'reset-image', trigger: HTMLElement) => void
}) {
  const form = useRef<HTMLFormElement>(null)
  const { fields, fieldErrors, dirty, operation, conflicted, generating } = state
  const status = modelStatus(config, masterKeyAvailable)
  const configured = Boolean(config?.modelId)
  const busy = Boolean(operation) || generating
  const canCheck = masterKeyAvailable && Boolean(fields.apiKey.trim() || !state.needsKey) && !conflicted
  const checkHint = '验证会请求服务生成一张测试图。'
  const savingAndChecking = operation === 'save-and-check' || operation === 'check-after-save'
  const saveMessage =
    operation === 'save-and-check' ? '正在保存配置…' : operation === 'check-after-save' ? '正在验证连通…' : undefined

  async function save(test: boolean) {
    if (await state.writeDraft(test)) return
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="min-w-0 divide-y divide-hair rounded-xl border border-hair bg-card/88">
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id="ai-image-model-heading" tabIndex={-1} className="text-base font-semibold">
              生图模型
            </h2>
            <ModelStatusPill status={status} />
          </div>
          {configured ? (
            <div className="flex flex-wrap items-center gap-2">
              {config?.hasCredential ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-11"
                  disabled={dirty || busy || conflicted}
                  onClick={(event) => onConfirm('clear-image', event.currentTarget)}
                >
                  清除密钥
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                className="min-h-11 text-destructive"
                disabled={dirty || busy || conflicted}
                onClick={(event) => onConfirm('reset-image', event.currentTarget)}
              >
                重置配置
              </Button>
            </div>
          ) : null}
        </div>

        <form
          ref={form}
          className="grid min-w-0 gap-4 px-4 py-5 sm:px-6"
          aria-labelledby="ai-image-model-connection"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (dirty && !busy && !conflicted) void save(false)
          }}
        >
          <h3 id="ai-image-model-connection" className="text-sm font-semibold">
            连接与凭据
          </h3>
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
              value={fields.baseUrl}
              aria-invalid={Boolean(fieldErrors.baseUrl) || undefined}
              disabled={busy}
              spellCheck={false}
              onChange={(event) => state.setField('baseUrl', event.target.value)}
              placeholder="https://api.openai.com/v1"
              className="font-mono"
            />
          </FormField>
          <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
            <FormField
              label="API Key"
              htmlFor="ai-image-api-key"
              required={state.needsKey}
              error={fieldErrors.apiKey}
              hint={
                state.originChanged
                  ? '服务来源已更换，请填写新服务的 API Key。'
                  : state.needsKey
                    ? undefined
                    : '留空可沿用已保存的密钥。'
              }
            >
              <Input
                id="ai-image-api-key"
                type="password"
                autoComplete="new-password"
                required={state.needsKey}
                maxLength={MAX_AI_IMAGE_API_KEY_LENGTH}
                value={fields.apiKey}
                aria-invalid={Boolean(fieldErrors.apiKey) || undefined}
                disabled={busy || !masterKeyAvailable}
                onChange={(event) => state.setField('apiKey', event.target.value)}
                placeholder={state.needsKey ? undefined : (config?.credentialMask ?? undefined)}
                className="font-mono"
              />
            </FormField>
            <FormField label="模型 ID" htmlFor="ai-image-model-id" required error={fieldErrors.modelId}>
              <Input
                id="ai-image-model-id"
                required
                maxLength={MAX_AI_IMAGE_MODEL_ID_LENGTH}
                value={fields.modelId}
                aria-invalid={Boolean(fieldErrors.modelId) || undefined}
                disabled={busy}
                spellCheck={false}
                onChange={(event) => state.setField('modelId', event.target.value)}
                placeholder="gpt-image-1"
                className="font-mono"
              />
            </FormField>
          </div>
          {configured && config ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <p className="text-sm text-muted-foreground">
                <ModelCheckedAt value={config.checkedAt} />
              </p>
              {!dirty && !savingAndChecking ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  pending={operation === 'check'}
                  disabled={!canCheck || busy}
                  aria-describedby="ai-image-check-hint"
                  onClick={() => void state.check()}
                >
                  {status === '已就绪' ? '重新测试连通' : '测试连通'}
                </Button>
              ) : null}
              {!dirty && !savingAndChecking ? (
                <span id="ai-image-check-hint" className="text-xs text-muted-foreground">
                  {config.hasCredential ? checkHint : '请填写并保存 API Key。'}
                </span>
              ) : null}
            </div>
          ) : null}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>

        <ImageTrial config={config} masterKeyAvailable={masterKeyAvailable} state={state} />
      </div>
      <ModelFeedback
        error={state.error}
        message={state.message}
        conflicted={conflicted}
        busy={busy}
        onReload={() => void state.refresh()}
      />
      {dirty && canCheck ? (
        <p id="ai-image-save-check-hint" className="text-xs text-muted-foreground">
          {checkHint}
        </p>
      ) : null}
      <DirtyBar
        visible={dirty || savingAndChecking}
        className="[&>*:last-child]:max-w-full sm:[&>*:last-child]:shrink"
        message={saveMessage}
        onSave={() => void save(false)}
        saveLabel="保存配置"
        pending={operation === 'save'}
        saveDisabled={!masterKeyAvailable || busy || conflicted}
        extraActions={
          <>
            <Button variant="ghost" size="sm" className="min-h-11" disabled={busy} onClick={state.discard}>
              放弃修改
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              disabled={!canCheck || busy}
              pending={savingAndChecking}
              aria-describedby={dirty && canCheck ? 'ai-image-save-check-hint' : undefined}
              onClick={() => void save(true)}
            >
              保存并验证
            </Button>
          </>
        }
      />
    </div>
  )
}

interface Preview {
  url: string
  extension: string
}

function ImageTrial({
  config,
  masterKeyAvailable,
  state,
}: {
  config: AiImageConfigDto | null
  masterKeyAvailable: boolean
  state: ImageModelSettingsState
}) {
  const [prompt, setPrompt] = useState('')
  const [error, setError] = useState<{ message: string; conflict?: boolean } | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const request = useRef<AbortController | null>(null)
  const previewUrl = preview?.url
  const { dirty, generating, conflicted } = state
  const generationHint = dirty
    ? '请先保存配置。'
    : conflicted || error?.conflict
      ? '请先读取最新配置。'
      : !config?.hasCredential
        ? '请先保存含 API Key 的生图配置。'
        : undefined
  const canGenerate = Boolean(
    masterKeyAvailable && config?.modelId && !generationHint && !state.operation && prompt.trim(),
  )

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (previewUrl) return () => URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!config || !canGenerate || request.current) return
    const controller = new AbortController()
    request.current = controller
    state.setGenerating(true)
    setError(null)
    try {
      const image = await requestImage(prompt.trim(), config.revision, controller.signal)
      if (controller.signal.aborted) return
      const extension = AI_IMAGE_FILE_EXTENSIONS.get(image.type)
      if (!image.size || !extension) throw new ApiRequestError('服务器未返回可预览的图片。', 502)
      setPreview({ url: URL.createObjectURL(image), extension })
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(
          cause instanceof ApiRequestError
            ? { message: cause.message, conflict: cause.status === 409 }
            : { message: '生成图片失败，请稍后重试。' },
        )
      }
    } finally {
      request.current = null
      state.setGenerating(false)
    }
  }

  return (
    <form
      aria-labelledby="ai-image-trial-heading"
      onSubmit={(event) => void generate(event)}
      className="grid min-w-0 gap-4 px-4 py-5 sm:px-6"
    >
      <div className="space-y-1">
        <h3 id="ai-image-trial-heading" className="text-sm font-semibold">
          快速试生成
        </h3>
        <p className="text-xs text-muted-foreground">图片仅在当前页临时预览，可下载。</p>
      </div>
      <FormField
        label="提示词"
        htmlFor="ai-image-prompt"
        required
        hint={generationHint ? <span id="ai-image-trial-hint">{generationHint}</span> : undefined}
      >
        <Textarea
          id="ai-image-prompt"
          required
          rows={3}
          maxLength={MAX_AI_IMAGE_PROMPT_LENGTH}
          value={prompt}
          aria-describedby={generationHint ? 'ai-image-trial-hint' : undefined}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="描述想生成的画面"
          className="min-h-24 resize-y leading-6 [field-sizing:fixed]"
        />
      </FormField>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          pending={generating}
          disabled={!canGenerate}
          aria-describedby={generationHint ? 'ai-image-trial-hint' : undefined}
        >
          生成图片
        </Button>
        {generating ? (
          <>
            <Button variant="ghost" onClick={() => request.current?.abort()}>
              停止等待
            </Button>
            <p role="status" className="text-xs text-muted-foreground">
              正在生成图片…
            </p>
          </>
        ) : null}
      </div>
      {error ? (
        <AdminCallout tone={error.conflict ? 'warn' : 'error'}>
          <p>{error.message}</p>
          {error.conflict ? (
            <Button
              variant="link"
              size="sm"
              className="min-h-11 px-0"
              disabled={Boolean(state.operation)}
              onClick={async () => {
                if (await state.refresh()) setError(null)
              }}
            >
              读取最新配置
            </Button>
          ) : null}
        </AdminCallout>
      ) : null}
      {preview ? (
        <div className="grid min-w-0 justify-items-start gap-2">
          <div className="relative aspect-4/3 max-h-[min(55svh,28rem)] w-full max-w-2xl overflow-hidden rounded-lg border border-hair bg-muted/45">
            <Image
              key={preview.url}
              src={preview.url}
              alt="试生成的图片"
              fill
              unoptimized
              className="object-contain"
              onError={() => {
                setPreview(null)
                setError({ message: '服务返回的图片无法预览，请重新生成。' })
              }}
            />
          </div>
          <Button asChild variant="outline">
            <a href={preview.url} download={`ai-image.${preview.extension}`}>
              <Download aria-hidden="true" />
              下载图片
            </a>
          </Button>
        </div>
      ) : null}
      <p role="status" className="sr-only">
        {preview && !generating ? '图片已生成，可以下载。' : ''}
      </p>
    </form>
  )
}
