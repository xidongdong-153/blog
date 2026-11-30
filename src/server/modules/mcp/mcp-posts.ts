import type { PreparePostWrite } from './mcp-posts-receipts'
import type { McpPostSummary, McpPostToolContext } from './mcp-posts-types'
import type { ManagedPost, PostExportVersion } from '@/lib/posts'
import type { AppDatabase } from '@/server/infra/db/client'
import type { ManagedPostMetadata } from '@/server/modules/posts/posts.service'
import { z } from 'zod/v3'
import { postDocumentPatchSchema, postDocumentSchema, postInputSchema, postSlugSchema } from '@/lib/posts'
import {
  commitPostPublication,
  createPost,
  deletePostInTransaction,
  getManagedPostByKey,
  getManagedPostMetadataPage,
  patchPost,
  PostServiceError,
  preparePostPublication,
  withdrawPost,
} from '@/server/modules/posts/posts.service'
import { executeIdempotentPostWrites } from './mcp-posts-receipts'
import { McpPostToolError } from './mcp-posts-types'

const id = z.string().min(1).max(128).describe('文章 ID，来自 posts_list 或 posts_get。')
const revision = z.number().int().positive().safe().describe('当前工作版本号，使用响应中的 revision。')
const requestId = z
  .string()
  .regex(/^[\w.:-]{1,128}$/, '请使用 1 至 128 个字母、数字、下划线、点、冒号或连字符')
  .describe('为新操作生成唯一请求号。断线后原样重试。')
const listSchema = z
  .object({
    query: z.string().max(240).optional().describe('按工作稿标题或 slug 搜索。'),
    status: z
      .enum(['all', 'draft', 'published', 'unpublished_changes'])
      .optional()
      .describe('published 包含仍有待发布修改的文章。unpublished_changes 仅查看这部分文章。'),
    page: z.number().int().positive().safe().optional(),
  })
  .strict()

type ReadSelection = { version: PostExportVersion } & (
  { id: string; slug?: undefined } | { slug: string; id?: undefined }
)

const getSchema = z
  .object({ id: id.optional(), slug: postSlugSchema.optional(), version: z.enum(['draft', 'published']) })
  .strict()
  .refine(
    (input): input is ReadSelection => (input.id !== undefined) !== (input.slug !== undefined),
    '请指定文章 ID 或完整 slug，两者选一',
  )

const createSchema = postInputSchema.extend({
  requestId,
  document: postDocumentSchema.extend({
    date: postDocumentSchema.shape.date.optional().describe('YYYY-MM-DD。省略时使用请求首次登记的 UTC 日期。'),
  }),
})
const updateSchema = z
  .object({ id, revision, requestId, slug: postSlugSchema.optional(), document: postDocumentPatchSchema.optional() })
  .strict()
  .refine(
    (input) => input.slug !== undefined || Object.values(input.document ?? {}).some((value) => value !== undefined),
    '请至少提供 slug 或一个要更新的文章字段',
  )

const targetSchema = z.object({ id, revision }).strict()
const batchSchema = z
  .object({
    requestId,
    items: z
      .array(targetSchema)
      .min(1)
      .max(20)
      .refine((items) => new Set(items.map((item) => item.id)).size === items.length, '同一批次的文章 ID 不能重复'),
  })
  .strict()

type PostScope = 'posts:read' | 'posts:write' | 'posts:publish' | 'posts:delete'

type PostBatchToolName = 'posts_publish' | 'posts_withdraw' | 'posts_delete'

function withPostUrls(post: ManagedPostMetadata, origin?: string): McpPostSummary {
  const previewPath = `/admin/posts/${encodeURIComponent(post.id)}/preview?revision=${post.revision}`
  const publicPath = post.status === 'published' ? `/blog/${encodeURIComponent(post.slug)}` : null
  return {
    ...post,
    previewUrl: origin ? new URL(previewPath, origin).href : previewPath,
    publicUrl: origin && publicPath ? new URL(publicPath, origin).href : publicPath,
  }
}

function summarizePost(post: ManagedPost, origin?: string, title = post.document.title): McpPostSummary {
  const { document: _document, published, ...metadata } = post
  return withPostUrls({ ...metadata, title, status: published ? 'published' : 'draft' }, origin)
}

function postTool<Schema extends z.ZodTypeAny>(
  description: string,
  scope: PostScope,
  inputSchema: Schema,
  run: (input: z.output<Schema>, context: McpPostToolContext, rawInput: unknown) => Promise<Record<string, unknown>>,
) {
  return {
    description,
    scope,
    inputSchema,
    async execute(input: unknown, context: McpPostToolContext) {
      context.signal?.throwIfAborted()
      const parsed = inputSchema.safeParse(input)
      if (!parsed.success) {
        const message = parsed.error.issues
          .slice(0, 6)
          .map((issue) => {
            const path = issue.path.join('.')
            const reason = issue.code === 'unrecognized_keys' ? '包含未支持的字段' : issue.message
            return path ? `${path} ${reason}` : reason
          })
          .join('。')
        throw new McpPostToolError('POST_INVALID_INPUT', message)
      }
      try {
        return await run(parsed.data, context, input)
      } catch (error) {
        if (error instanceof PostServiceError) {
          throw new McpPostToolError(error.code, error.message, error.currentRevision)
        }
        throw error
      }
    },
  }
}

async function singlePostWrite(
  context: McpPostToolContext,
  tool: 'posts_create' | 'posts_update',
  requestId: string,
  input: unknown,
  prepare: PreparePostWrite,
) {
  const [receipt] = await executeIdempotentPostWrites(context, tool, requestId, input, [prepare])
  if (!receipt.success) {
    const { code, message, currentRevision } = receipt.error
    throw new McpPostToolError(code, message, currentRevision)
  }
  return { requestId, ...receipt }
}

function batchPostTool(
  tool: PostBatchToolName,
  description: string,
  scope: PostScope,
  prepare: (
    target: z.output<typeof targetSchema>,
    context: McpPostToolContext,
    database: AppDatabase,
  ) => ReturnType<PreparePostWrite>,
) {
  return postTool(description, scope, batchSchema, async (input, context, rawInput) => {
    const receipts = await executeIdempotentPostWrites(
      context,
      tool,
      input.requestId,
      rawInput,
      input.items.map((item) => (database) => prepare(item, context, database)),
    )
    const results = receipts.map((receipt, index) => ({ ...receipt, id: input.items[index].id }))
    const succeeded = results.filter((result) => result.success).length
    return { requestId: input.requestId, succeeded, failed: results.length - succeeded, results }
  })
}

export const mcpPostTools = {
  posts_list: postTool(
    '分页查看或搜索全站文章。每页 20 篇，返回文章状态和版本号。',
    'posts:read',
    listSchema,
    async (input, context) => {
      const page = await getManagedPostMetadataPage(input, context.database)
      return { ...page, posts: page.posts.map((post) => withPostUrls(post, context.origin)) }
    },
  ),
  posts_get: postTool(
    '按文章 ID 或完整 slug 读取工作稿或公开快照的 MDX 原文和属性。',
    'posts:read',
    getSchema,
    async (input, context) => {
      const key = input.id === undefined ? { slug: input.slug } : { id: input.id }
      const post = await getManagedPostByKey(key, context.database)
      const document = input.version === 'draft' ? post.document : post.published
      if (!document) throw new McpPostToolError('POST_NOT_PUBLISHED', '这篇文章没有公开版本。可读取 draft 工作稿。')
      return {
        post: {
          ...summarizePost(post, context.origin, document.title),
          document,
          version: input.version,
          versionRevision: input.version === 'draft' ? post.revision : post.publishedRevision,
        },
      }
    },
  ),
  posts_create: postTool(
    '创建文章草稿并返回预览地址。标题和正文可以稍后补写。',
    'posts:write',
    createSchema,
    (input, context, rawInput) =>
      singlePostWrite(context, 'posts_create', input.requestId, rawInput, (_database, requestedAt) => async (tx) => {
        const { slug, document } = input
        const post = await createPost(
          { slug, document: { ...document, date: document.date ?? requestedAt.slice(0, 10) } },
          tx,
        )
        return { success: true, post: summarizePost(post, context.origin) }
      }),
  ),
  posts_update: postTool(
    '更新指定版本的工作稿。只提供要修改的字段，保存后可单独发布。',
    'posts:write',
    updateSchema,
    (input, context, rawInput) =>
      singlePostWrite(context, 'posts_update', input.requestId, rawInput, () => async (tx) => {
        const post = await patchPost(input.id, input.revision, input, tx)
        return { success: true, post: summarizePost(post, context.origin) }
      }),
  ),
  posts_publish: batchPostTool(
    'posts_publish',
    '将 1 至 20 篇文章的指定工作稿版本发布为公开快照。每篇独立校验和提交。',
    'posts:publish',
    async ({ id, revision }, { origin }, database) => {
      const prepared = await preparePostPublication(id, revision, database)
      return async (tx) => {
        const post = await commitPostPublication(prepared, tx)
        return { success: true, post: summarizePost(post, origin) }
      }
    },
  ),
  posts_withdraw: batchPostTool(
    'posts_withdraw',
    '撤回 1 至 20 篇文章的公开快照。工作稿和评论保留，每篇独立提交。',
    'posts:publish',
    ({ id, revision }, { origin }) =>
      async (tx) => {
        const post = await withdrawPost(id, revision, tx)
        return { success: true, post: summarizePost(post, origin) }
      },
  ),
  posts_delete: batchPostTool(
    'posts_delete',
    '永久删除 1 至 20 篇指定版本的文章及其关联评论和摘要。每篇独立提交，删除后无法恢复。',
    'posts:delete',
    ({ id, revision }) =>
      async (tx) => ({
        success: true,
        deleted: true,
        ...(await deletePostInTransaction(id, revision, tx)),
      }),
  ),
}
