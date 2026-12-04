import { z } from 'zod/v3'
import { MAX_AI_IMAGE_ALT_LENGTH } from './image-media'

export const MAX_AI_IMAGE_BASE_URL_LENGTH = 2048
export const MAX_AI_IMAGE_MODEL_ID_LENGTH = 256
export const MAX_AI_IMAGE_API_KEY_LENGTH = 4096
export const MAX_AI_IMAGE_PROMPT_LENGTH = 4000

export const aiImageConfigInputSchema = z
  .object({
    revision: z.number().int().nonnegative(),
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

export const aiImageRevisionInputSchema = z.object({ revision: z.number().int().positive() }).strict()

export const aiImageGenerationInputSchema = aiImageRevisionInputSchema.extend({
  prompt: z.string().trim().min(1, '请输入生图提示词').max(MAX_AI_IMAGE_PROMPT_LENGTH, '提示词最多 4000 字符'),
})

export const aiImageToolInputSchema = z
  .object({
    prompt: aiImageGenerationInputSchema.shape.prompt.describe('自由描述画面、风格、构图、文字与其他要求'),
    purpose: z.string().trim().max(160).nullish().describe('可选的用途，例如文章封面、某一节的插图或独立作品'),
    alt: z
      .string()
      .trim()
      .max(MAX_AI_IMAGE_ALT_LENGTH)
      .nullish()
      .describe('图片的简短文字描述，用于插图替代文本和图片选择器'),
    size: z
      .string()
      .regex(/^[1-9]\d{0,4}x[1-9]\d{0,4}$/)
      .refine((size): size is `${number}x${number}` => /^[1-9]\d{0,4}x[1-9]\d{0,4}$/.test(size))
      .nullish()
      .describe('可选的宽x高像素，如 1536x1024。尺寸由图片模型支持，省略使用模型默认值'),
    background: z.enum(['auto', 'opaque', 'transparent']).nullish().describe('可选背景，按用户需要设置'),
    quality: z
      .enum(['auto', 'low', 'medium', 'high', 'standard', 'hd', 'xhigh', 'max'])
      .nullish()
      .describe('可选质量，须由所用图片模型支持'),
  })
  .strict()

export type AiImageToolInput = z.infer<typeof aiImageToolInputSchema>

export interface AiImageConfigDto {
  baseUrl: string
  modelId: string
  hasCredential: boolean
  credentialMask: string | null
  revision: number
  status: 'needs_check' | 'ready'
  checkedAt: string | null
}
