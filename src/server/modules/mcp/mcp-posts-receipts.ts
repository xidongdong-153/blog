import type { McpPostFailedReceipt, McpPostToolContext, McpPostWriteReceipt } from './mcp-posts-types'
import type { AppDatabase } from '@/server/infra/db/client'
import type { PostWriteTransaction } from '@/server/modules/posts/posts.service'
import { createHash } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'
import { and, eq } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { mcpPostRequests } from '@/server/infra/db/schema/mcp-posts'
import { isPostWriteBusy, PostServiceError } from '@/server/modules/posts/posts.service'
import { McpPostToolError } from './mcp-posts-types'

type ApplyPostWrite = (tx: PostWriteTransaction) => Promise<McpPostWriteReceipt>
export type PreparePostWrite = (database: AppDatabase, requestedAt: string) => ApplyPostWrite | Promise<ApplyPostWrite>

function hashRequest(tool: string, input: unknown): string {
  const payload = JSON.stringify(input, (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    const object = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(object)
        .sort()
        .map((key) => [key, object[key]]),
    )
  })
  return createHash('sha256').update(tool).update('\n').update(payload).digest('hex')
}

async function retryDatabaseWrite<T>(run: () => T | Promise<T>, signal?: AbortSignal): Promise<T> {
  for (const delay of [0, 30, 90, 200]) {
    if (delay) await setTimeout(delay, undefined, { signal })
    signal?.throwIfAborted()
    try {
      return await run()
    } catch (error) {
      if (!isPostWriteBusy(error)) throw error
    }
  }
  throw new McpPostToolError('POST_WRITE_BUSY', '数据库正在处理其他写入。请用同一请求号和参数重试。')
}

function writeFailure(error: unknown): McpPostFailedReceipt {
  if (!(error instanceof PostServiceError) || error.code === 'POST_WRITE_BUSY') throw error
  return {
    success: false,
    error: { code: error.code, message: error.message, currentRevision: error.currentRevision },
  }
}

export async function executeIdempotentPostWrites(
  context: McpPostToolContext,
  tool: string,
  requestId: string,
  input: unknown,
  steps: PreparePostWrite[],
): Promise<McpPostWriteReceipt[]> {
  const { ownerId, clientId, database = defaultDb, signal } = context
  const key = { ownerId, clientId, requestId }
  const match = and(
    eq(mcpPostRequests.ownerId, ownerId),
    eq(mcpPostRequests.clientId, clientId),
    eq(mcpPostRequests.requestId, requestId),
  )
  const requestHash = hashRequest(tool, input)

  async function readRequest(reader: Pick<AppDatabase, 'select'>) {
    const [row] = await reader.select().from(mcpPostRequests).where(match).limit(1)
    if (row && row.requestHash !== requestHash) {
      throw new McpPostToolError('MCP_REQUEST_ID_REUSED', '这个请求号已用于其他参数或工具。请为新操作使用新的请求号。')
    }
    return row
  }

  const initialRequest = await retryDatabaseWrite(async () => {
    const existing = await readRequest(database)
    if (existing) return existing
    const [inserted] = await database
      .insert(mcpPostRequests)
      .values({ ...key, requestHash, receipts: [], createdAt: new Date().toISOString() })
      .onConflictDoNothing()
      .returning()
    if (inserted) return inserted
    const concurrent = await readRequest(database)
    if (!concurrent) throw new Error('MCP 文章请求记录缺失')
    return concurrent
  }, signal)

  async function commitReceipt(index: number, write: ApplyPostWrite): Promise<McpPostWriteReceipt> {
    return retryDatabaseWrite(
      () =>
        database.transaction(async (tx) => {
          const request = await readRequest(tx)
          if (!request) throw new Error('MCP 文章请求记录缺失')
          if (request.receipts[index]) return request.receipts[index]
          if (request.receipts.length !== index) throw new Error('MCP 文章请求缺少前一项回执')
          signal?.throwIfAborted()
          const receipt = await write(tx)
          await tx
            .update(mcpPostRequests)
            .set({ receipts: [...request.receipts, receipt] })
            .where(match)
          return receipt
        }),
      signal,
    )
  }

  const results = []
  for (const [index, prepare] of steps.entries()) {
    signal?.throwIfAborted()
    const previous = initialRequest.receipts[index]
    if (previous) {
      results.push(previous)
      continue
    }
    try {
      const write = await retryDatabaseWrite(() => prepare(database, initialRequest.createdAt), signal)
      results.push(await commitReceipt(index, write))
    } catch (error) {
      const failure = writeFailure(error)
      // 业务出错时，先让写事务回滚，再记录失败回执。重入时仍以已保存的回执为准。
      results.push(await commitReceipt(index, async () => failure))
    }
  }
  return results
}
