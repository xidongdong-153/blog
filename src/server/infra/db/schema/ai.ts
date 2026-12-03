import type { AiMcpToolSummary } from '@/lib/ai-capabilities'
import type { EncryptedCredential } from '@/server/infra/ai/credential-crypto'
import { sql } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

export const aiSummaryConfig = sqliteTable(
  'site_ai_summary_config',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull().default('默认模型'),
    protocol: text('protocol').notNull(),
    baseUrl: text('base_url').notNull(),
    modelId: text('model_id').notNull(),
    credentialCiphertext: text('credential_ciphertext'),
    credentialIv: text('credential_iv'),
    credentialAuthTag: text('credential_auth_tag'),
    credentialMask: text('credential_mask'),
    status: text('status').notNull().default('needs_check'),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    revision: integer('revision').notNull().default(1),
    checkedAt: integer('checked_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    uniqueIndex('site_ai_summary_config_default_idx')
      .on(table.isDefault)
      .where(sql`${table.isDefault} = 1`),
  ],
)

export type AiSummaryConfigRecord = typeof aiSummaryConfig.$inferSelect
export type NewAiSummaryConfigRecord = typeof aiSummaryConfig.$inferInsert

export const aiImageConfig = sqliteTable('site_ai_image_config', {
  id: text('id').primaryKey(),
  baseUrl: text('base_url').notNull(),
  modelId: text('model_id').notNull(),
  credentialCiphertext: text('credential_ciphertext'),
  credentialIv: text('credential_iv'),
  credentialAuthTag: text('credential_auth_tag'),
  credentialMask: text('credential_mask'),
  status: text('status').$type<'needs_check' | 'ready'>().notNull().default('needs_check'),
  checkedAt: text('checked_at'),
  revision: integer('revision').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const aiAgentConfigs = sqliteTable(
  'site_ai_agent_configs',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    isBuiltIn: integer('is_built_in', { mode: 'boolean' }).notNull().default(false),
    modelConfigId: text('model_config_id').references(() => aiSummaryConfig.id, { onDelete: 'restrict' }),
    temperature: real('temperature'),
    systemPrompt: text('system_prompt').notNull(),
    toolIds: text('tool_ids', { mode: 'json' }).$type<string[]>().notNull(),
    webSearchEnabled: integer('web_search_enabled', { mode: 'boolean' }).notNull().default(false),
    mcpConnectionIds: text('mcp_connection_ids', { mode: 'json' }).$type<string[]>().notNull().default([]),
    skillIds: text('skill_ids', { mode: 'json' }).$type<string[]>().notNull().default([]),
    revision: integer('revision').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('site_ai_agent_configs_model_config_id_idx').on(table.modelConfigId)],
)

export const aiMcpConnections = sqliteTable('site_ai_mcp_connections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  endpoint: text('endpoint').notNull(),
  endpointQueryCredential: text('endpoint_query_credential', { mode: 'json' }).$type<
    Omit<EncryptedCredential, 'mask'>
  >(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull(),
  status: text('status').$type<'needs_check' | 'ready'>().notNull().default('needs_check'),
  checkedAt: text('checked_at'),
  tools: text('tools', { mode: 'json' }).$type<AiMcpToolSummary[]>().notNull().default([]),
  credentialCiphertext: text('credential_ciphertext'),
  credentialIv: text('credential_iv'),
  credentialAuthTag: text('credential_auth_tag'),
  credentialMask: text('credential_mask'),
  revision: integer('revision').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const aiSkills = sqliteTable('site_ai_skills', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  instructions: text('instructions').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull(),
  revision: integer('revision').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})
