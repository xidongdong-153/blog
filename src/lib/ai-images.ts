import { z } from 'zod'

export const MAX_AI_IMAGE_BASE_URL_LENGTH = 2048
export const MAX_AI_IMAGE_MODEL_ID_LENGTH = 256
export const MAX_AI_IMAGE_API_KEY_LENGTH = 4096
export const MAX_AI_IMAGE_PROMPT_LENGTH = 4000

export const aiImageConfigInputSchema = z
  .object({
    revision: z.int().nonnegative(),
    baseUrl: z.string().trim().min(1, '请填写服务地址').max(MAX_AI_IMAGE_BASE_URL_LENGTH, '服务地址过长'),
    modelId: z.string().trim().min(1, '请填写模型 ID').max(MAX_AI_IMAGE_MODEL_ID_LENGTH, '模型 ID 过长'),
    apiKey: z
      .string()
      .trim()
      .max(MAX_AI_IMAGE_API_KEY_LENGTH, 'API Key 过长')
      .regex(/^[\x21-\x7E]*$/, 'API Key 含有无效字符')
      .optional(),
  })
  .strict()

export const aiImageGenerationInputSchema = z
  .object({
    revision: z.int().positive(),
    prompt: z.string().trim().min(1, '请输入生图提示词').max(MAX_AI_IMAGE_PROMPT_LENGTH, '提示词最多 4000 字符'),
  })
  .strict()

export interface AiImageConfigDto {
  baseUrl: string
  modelId: string
  credentialMask: string
  revision: number
}

export const AI_IMAGE_FILE_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
])
