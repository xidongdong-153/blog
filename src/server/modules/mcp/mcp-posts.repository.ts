import type { McpPostWriteReceipt } from './mcp-posts-types'
import type { DbExecutor } from '@/server/infra/db/client'
import { and, eq } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { mcpPostRequests } from '@/server/infra/db/schema/mcp-posts'

export type McpPostRequestRecord = typeof mcpPostRequests.$inferSelect
export type NewMcpPostRequestRecord = typeof mcpPostRequests.$inferInsert

export interface McpPostRequestKey {
  ownerId: string
  clientId: string
  requestId: string
}

export interface UpdateMcpPostRequestReceiptsInput extends McpPostRequestKey {
  receipts: McpPostWriteReceipt[]
}

function byRequestKey(key: McpPostRequestKey) {
  return and(
    eq(mcpPostRequests.ownerId, key.ownerId),
    eq(mcpPostRequests.clientId, key.clientId),
    eq(mcpPostRequests.requestId, key.requestId),
  )
}

export async function findMcpPostRequest(
  key: McpPostRequestKey,
  db: DbExecutor = defaultDb,
): Promise<McpPostRequestRecord | undefined> {
  const [row] = await db.select().from(mcpPostRequests).where(byRequestKey(key)).limit(1)
  return row
}

export async function insertMcpPostRequestIfAbsent(
  record: NewMcpPostRequestRecord,
  db: DbExecutor = defaultDb,
): Promise<McpPostRequestRecord | undefined> {
  const [inserted] = await db.insert(mcpPostRequests).values(record).onConflictDoNothing().returning()
  return inserted
}

export async function updateMcpPostRequestReceipts(
  input: UpdateMcpPostRequestReceiptsInput,
  db: DbExecutor = defaultDb,
): Promise<void> {
  await db.update(mcpPostRequests).set({ receipts: input.receipts }).where(byRequestKey(input))
}
