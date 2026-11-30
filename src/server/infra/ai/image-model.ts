import type { AiImageMediaType, AiImageToolInput } from '@/lib/ai-images'
import { Buffer } from 'node:buffer'
import { createOpenAI } from '@ai-sdk/openai'
import { APICallError, generateImage, NoImageGeneratedError } from 'ai'
import { classifyAiError, createRestrictedFetch, SummaryModelError } from './summary-model'

const imageFetch = createRestrictedFetch({ timeoutMs: 120_000, maxResponseBytes: 16 * 1024 * 1024 })
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const jpegSignature = Buffer.from([0xff, 0xd8, 0xff])

export function detectImageMediaType(bytes: Uint8Array): AiImageMediaType | null {
  const header = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 12))
  if (header.subarray(0, pngSignature.length).equals(pngSignature)) return 'image/png'
  if (header.subarray(0, jpegSignature.length).equals(jpegSignature)) return 'image/jpeg'
  if (header.toString('latin1', 0, 4) === 'RIFF' && header.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

function invalidImageResponse() {
  return new SummaryModelError(
    'UPSTREAM_INVALID_RESPONSE',
    '上游未返回可预览的图片，请确认服务支持 OpenAI Images 的 Base64 输出（PNG、JPEG 或 WebP）',
    502,
  )
}

/** 调用自定义 OpenAI Images 服务，每次只生成一张图，避免重试造成重复计费。 */
export async function generateAiImage(
  config: { baseUrl: string; modelId: string; apiKey: string },
  prompt: string,
  signal?: AbortSignal,
  options: Pick<AiImageToolInput, 'size' | 'quality' | 'background'> = {},
) {
  const provider = createOpenAI({ baseURL: config.baseUrl, apiKey: config.apiKey, fetch: imageFetch })
  try {
    const { image } = await generateImage({
      model: provider.image(config.modelId),
      prompt,
      size: options.size ?? undefined,
      providerOptions: {
        openai: {
          ...(options.quality && { quality: options.quality }),
          ...(options.background && { background: options.background }),
        },
      },
      maxRetries: 0,
      abortSignal: signal,
    })
    const bytes = image.uint8Array
    const mediaType = detectImageMediaType(bytes)
    if (!mediaType) throw invalidImageResponse()
    return { bytes, mediaType }
  } catch (error) {
    const safeError = classifyAiError(error)
    if (safeError.code === 'AUTH_FAILED') {
      throw new SummaryModelError(safeError.code, safeError.message, 502)
    }
    if (
      safeError.code === 'UPSTREAM_ERROR' &&
      (NoImageGeneratedError.isInstance(error) ||
        (APICallError.isInstance(error) &&
          error.statusCode !== undefined &&
          error.statusCode >= 200 &&
          error.statusCode < 300) ||
        (error instanceof Error && error.name === 'InvalidCharacterError'))
    ) {
      throw invalidImageResponse()
    }
    throw safeError
  }
}
