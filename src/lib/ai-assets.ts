import type { AiImageAsset } from './ai-images'
import { z } from 'zod'
import { aiImageMediaTypeSchema } from './ai-images'

export const AI_ASSET_TYPES = {
  image: { label: '图片', mediaTypes: aiImageMediaTypeSchema.options },
} as const

export type AiAssetType = keyof typeof AI_ASSET_TYPES
export const aiAssetTypeSchema = z.enum(Object.keys(AI_ASSET_TYPES) as AiAssetType[])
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
