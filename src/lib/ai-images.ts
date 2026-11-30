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

export const aiImageToolInputSchema = z
  .object({
    prompt: aiImageGenerationInputSchema.shape.prompt.describe('自由描述画面、风格、构图、文字与其他要求'),
    purpose: z.string().trim().max(160).nullish().describe('可选的用途，例如文章封面、某一节的插图或独立作品'),
    alt: z.string().trim().max(240).nullish().describe('图片的简短文字描述，用于插图替代文本和图片选择器'),
    size: z
      .templateLiteral([z.int(), 'x', z.int()])
      .refine((size) => /^[1-9]\d{0,4}x[1-9]\d{0,4}$/.test(size))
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
export const aiImageAssetIdSchema = z.uuidv4()
export const aiImageMediaTypeSchema = z.enum(['image/png', 'image/jpeg', 'image/webp'])
export type AiImageMediaType = z.infer<typeof aiImageMediaTypeSchema>

export function imagePreviewUrl(assetId: string) {
  return `/api/ai/images/assets/${assetId}/preview`
}

export const AI_IMAGE_PUBLIC_PATH = '/api/media/ai/'

export function publicImageUrl(assetId: string) {
  return `${AI_IMAGE_PUBLIC_PATH}${assetId}`
}

export function referencedImageAssetId(url: string, origin: string): string | undefined {
  if (!url.includes(AI_IMAGE_PUBLIC_PATH)) return
  const parsed = URL.parse(url, origin)
  if (!parsed || parsed.origin !== origin || !parsed.pathname.startsWith(AI_IMAGE_PUBLIC_PATH)) return
  const id = aiImageAssetIdSchema.safeParse(parsed.pathname.slice(AI_IMAGE_PUBLIC_PATH.length))
  return id.success ? id.data.toLowerCase() : undefined
}

export const aiImageAssetSchema = z
  .object({
    assetId: aiImageAssetIdSchema,
    previewUrl: z.string(),
    mediaType: aiImageMediaTypeSchema,
    alt: z.string().min(1).max(240),
  })
  .strict()
  .refine((asset) => asset.previewUrl === imagePreviewUrl(asset.assetId))

export type AiImageAsset = z.infer<typeof aiImageAssetSchema>

export interface AiImageAssetPage {
  items: AiImageAsset[]
  nextCursor: number | null
}

/** 图片库每页数量，与选图弹层共用。 */
export const AI_IMAGE_LIBRARY_PAGE_SIZE = 18

/** 图片库搜索词上限，防止把超长输入带进 LIKE 查询。 */
export const MAX_AI_IMAGE_SEARCH_LENGTH = 120

export const aiImageVisibilitySchema = z.enum(['all', 'public', 'private'])
export type AiImageVisibility = z.infer<typeof aiImageVisibilitySchema>

/** 图片库条目比 Tool 输出多出生成时间与公开状态，不扩展 Tool 契约以免旧结果校验失败。 */
export interface AiImageLibraryItem extends AiImageAsset {
  createdAt: string
  shared: boolean
}

export interface AiImageLibraryCounts {
  total: number
  shared: number
}

export interface AiImageLibraryPage {
  items: AiImageLibraryItem[]
  nextCursor: number | null
  counts: AiImageLibraryCounts
}

/** 对替代文本里的 Markdown 和 MDX 标点逐字转义，避免图注变成正文语法。 */
export function imageMarkdown(image: AiImageAsset, url = publicImageUrl(image.assetId)): string {
  const alt = image.alt
    .replace(/\s+/g, ' ')
    .replace(/[\p{P}\p{S}]/gu, (char) => (char.charCodeAt(0) < 128 ? `\\${char}` : char))
  return `![${alt}](${url})`
}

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
