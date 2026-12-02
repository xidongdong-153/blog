import type { AiAssetType } from '@/lib/assets'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const aiAssets = sqliteTable('site_ai_image_assets', {
  sequence: integer('sequence').primaryKey({ autoIncrement: true }),
  assetId: text('asset_id').notNull().unique(),
  mediaType: text('media_type').notNull(),
  alt: text('alt').notNull(),
  shared: integer('shared', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
  type: text('type').$type<AiAssetType>().notNull().default('image'),
  deletedAt: text('deleted_at'),
})
