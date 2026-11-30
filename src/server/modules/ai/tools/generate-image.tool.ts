import type { BeforeToolCall } from './tools.registry'
import type { AppDatabase } from '@/server/infra/db/client'
import { tool, zodSchema } from 'ai'
import { aiImageToolInputSchema } from '@/lib/ai-images'
import { CredentialCryptoError } from '@/server/infra/ai/credential-crypto'
import { generateAiImage } from '@/server/infra/ai/image-model'
import { SummaryModelError } from '@/server/infra/ai/summary-model'
import { saveImageAsset } from '@/server/modules/ai/assets/assets.service'
import { AiImageError, getConfiguredImageModel } from '@/server/modules/ai/images/images.service'
import { AiAgentServiceError, safeAgentError } from '@/server/modules/ai/shared/agents.errors'

function imageToolError(error: unknown): AiAgentServiceError {
  if (error instanceof AiImageError) return new AiAgentServiceError(error.code, error.message, error.statusCode)
  if (error instanceof CredentialCryptoError)
    return new AiAgentServiceError('AI_IMAGE_CONFIG_INVALID', '请检查图片模型密钥与服务端加密配置')
  if (error instanceof SummaryModelError) {
    if (['AUTH_FAILED', 'CONFIG_INVALID', 'INVALID_BASE_URL'].includes(error.code)) {
      return new AiAgentServiceError('AI_IMAGE_CONFIG_INVALID', error.message)
    }
    if (error.code === 'UPSTREAM_TIMEOUT')
      return new AiAgentServiceError('AI_RUN_TIMEOUT', '图片模型响应超时，本轮已停止生图', 504)
    if (error.code === 'UPSTREAM_UNAVAILABLE')
      return new AiAgentServiceError('AI_IMAGE_GENERATION_FAILED', error.message, 503)
    if (error.code !== 'REQUEST_ABORTED')
      return new AiAgentServiceError('AI_IMAGE_GENERATION_FAILED', error.message, 502)
  }
  return safeAgentError(error)
}

export function createGenerateImageTool(database: AppDatabase, beforeTool: BeforeToolCall) {
  let imageConfig: ReturnType<typeof getConfiguredImageModel> | undefined
  let imageFailure: AiAgentServiceError | undefined

  return tool({
    description:
      '按用户需要生成一张图片并保存到素材库。可独立作图、用作封面，或配合 post-update 插入正文。返回素材 ID 和私有预览。',
    inputSchema: zodSchema(aiImageToolInputSchema),
    execute: async (input, { abortSignal }) => {
      const signal = beforeTool('generate-image', abortSignal)
      if (imageFailure) throw imageFailure
      try {
        imageConfig ??= getConfiguredImageModel(database)
        const config = await imageConfig
        signal.throwIfAborted()
        const prompt = input.purpose ? `${input.prompt}\n\n图片用途：${input.purpose}` : input.prompt
        const image = await generateAiImage(config, prompt, signal, input)
        try {
          const { assetId, previewUrl, mediaType, alt } = await saveImageAsset(
            image,
            input.alt || 'AI 生成图片',
            database,
            signal,
          )
          return { assetId, previewUrl, mediaType, alt }
        } catch {
          signal.throwIfAborted()
          throw new AiAgentServiceError(
            'AI_IMAGE_STORAGE_FAILED',
            '图片保存失败，请检查图片目录的写入权限、剩余空间和数据库连接',
            500,
          )
        }
      } catch (error) {
        imageFailure = imageToolError(signal.aborted ? signal.reason : error)
        throw imageFailure
      }
    },
  })
}
