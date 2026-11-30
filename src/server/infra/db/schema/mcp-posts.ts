import type { McpPostWriteReceipt } from '@/server/modules/mcp/mcp-posts-types'
import { primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const mcpPostRequests = sqliteTable(
  'site_mcp_post_requests',
  {
    ownerId: text('owner_id').notNull(),
    clientId: text('client_id').notNull(),
    requestId: text('request_id').notNull(),
    requestHash: text('request_hash').notNull(),
    receipts: text('receipts', { mode: 'json' }).$type<McpPostWriteReceipt[]>().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.clientId, table.requestId] })],
)
