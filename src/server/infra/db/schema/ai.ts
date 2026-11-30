import type { AiImageMediaType } from '@/lib/ai-images'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const aiSummaryConfig = sqliteTable('site_ai_summary_config', {
  id: text('id').primaryKey(),
  protocol: text('protocol').notNull(),
  baseUrl: text('base_url').notNull(),
  modelId: text('model_id').notNull(),
  credentialCiphertext: text('credential_ciphertext'),
  credentialIv: text('credential_iv'),
  credentialAuthTag: text('credential_auth_tag'),
  credentialMask: text('credential_mask'),
  status: text('status').notNull().default('needs_check'),
  revision: integer('revision').notNull().default(1),
  checkedAt: integer('checked_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export type AiSummaryConfigRecord = typeof aiSummaryConfig.$inferSelect
export type NewAiSummaryConfigRecord = typeof aiSummaryConfig.$inferInsert

export const aiImageConfig = sqliteTable('site_ai_image_config', {
  id: text('id').primaryKey(),
  baseUrl: text('base_url').notNull(),
  modelId: text('model_id').notNull(),
  credentialCiphertext: text('credential_ciphertext').notNull(),
  credentialIv: text('credential_iv').notNull(),
  credentialAuthTag: text('credential_auth_tag').notNull(),
  credentialMask: text('credential_mask').notNull(),
  revision: integer('revision').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const aiImageAssets = sqliteTable('site_ai_image_assets', {
  sequence: integer('sequence').primaryKey({ autoIncrement: true }),
  assetId: text('asset_id').notNull().unique(),
  mediaType: text('media_type').$type<AiImageMediaType>().notNull(),
  alt: text('alt').notNull(),
  shared: integer('shared', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
})

export const articleSummaries = sqliteTable('site_article_summaries', {
  slug: text('slug').primaryKey(),
  contentHash: text('content_hash').notNull(),
  summary: text('summary').notNull(),
  protocol: text('protocol').notNull(),
  model: text('model_id').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const aiAgentConfigs = sqliteTable('site_ai_agent_configs', {
  id: text('id').primaryKey(),
  modelConfigId: text('model_config_id').notNull(),
  systemPrompt: text('system_prompt').notNull(),
  toolIds: text('tool_ids', { mode: 'json' }).$type<string[]>().notNull(),
  revision: integer('revision').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export type ArticleSummaryRecord = typeof articleSummaries.$inferSelect
export type NewArticleSummaryRecord = typeof articleSummaries.$inferInsert
