import { z } from 'zod/v3'
import { aiImageMediaTypeSchema, MAX_AI_IMAGE_ALT_LENGTH } from './image-media'

export { MAX_AI_IMAGE_ALT_LENGTH } from './image-media'

export const aiImageAltSchema = z.string().trim().min(1, '请填写图片描述').max(MAX_AI_IMAGE_ALT_LENGTH)
export const aiImageAssetIdSchema = z.string().uuid()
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
    alt: z.string().min(1).max(MAX_AI_IMAGE_ALT_LENGTH),
  })
  .strict()
  .refine((asset) => asset.previewUrl === imagePreviewUrl(asset.assetId))

export type AiImageAsset = z.infer<typeof aiImageAssetSchema>

export interface AiImageAssetPage {
  items: AiImageAsset[]
  nextCursor: number | null
}

/** 对替代文本里的 Markdown 和 MDX 标点逐字转义，避免图注变成正文语法。 */
export function imageMarkdown(image: AiImageAsset, url = publicImageUrl(image.assetId)): string {
  const alt = image.alt
    .replace(/\s+/g, ' ')
    .replace(/[\p{P}\p{S}]/gu, (char) => (char.charCodeAt(0) < 128 ? `\\${char}` : char))
  return `![${alt}](${url})`
}

export const AI_ASSET_TYPES = {
  image: { label: '图片', mediaTypes: aiImageMediaTypeSchema.options },
} as const

export type AiAssetType = keyof typeof AI_ASSET_TYPES
export const aiAssetTypeSchema = z.enum(Object.keys(AI_ASSET_TYPES) as [AiAssetType, ...AiAssetType[]])
export const aiAssetVisibilitySchema = z.enum(['all', 'public', 'private'])
export type AiAssetVisibility = z.infer<typeof aiAssetVisibilitySchema>

export const AI_ASSET_PAGE_SIZE = 18
export const MAX_AI_ASSET_SEARCH_LENGTH = 120
export const MAX_AI_IMAGE_UPLOAD_BYTES = 12 * 1024 * 1024

export interface AiAssetLibraryItem extends AiImageAsset {
  type: AiAssetType
  createdAt: string
  shared: boolean
}

export interface AiAssetLibraryPage {
  items: AiAssetLibraryItem[]
  nextCursor: number | null
  counts: { total: number; shared: number }
}
