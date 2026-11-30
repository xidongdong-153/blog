import { z } from 'zod/v3'
import { MAX_AI_MESSAGE_LENGTH } from './ai-agent'
import { postDocumentPatchSchema, postDocumentSchema, postInputSchema, postSlugSchema } from './posts'

export const ARTICLE_READ_LENGTH = 12_000
const postId = z.string().min(1).max(128).describe('文章 ID，从文章列表或读取工具取得')
const revision = z.number().int().positive().safe()
const offset = z.number().int().nonnegative().safe()
const version = z.enum(['draft', 'published'])

export const postListToolInputSchema = z
  .object({
    query: z.string().trim().max(240).optional().describe('标题或文章地址的搜索词'),
    status: z.enum(['all', 'draft', 'published', 'unpublished_changes']).optional(),
    page: z.number().int().positive().safe().optional(),
  })
  .strict()

export const postReadToolInputSchema = z
  .object({
    id: postId.optional(),
    slug: postSlugSchema.optional(),
    version: version.default('draft'),
    offset: offset.optional().describe('长正文续读时使用上次结果的 nextOffset，首次省略'),
  })
  .strict()
  .refine(({ id, slug }) => Boolean(id) !== Boolean(slug), '请提供文章 ID 或完整 slug，两者选一')

export const postCreateToolInputSchema = postInputSchema.extend({
  document: postDocumentPatchSchema.describe('文章属性与 MDX 正文，省略日期时使用当天 UTC 日期'),
})

export const postUpdateToolInputSchema = z
  .object({
    id: postId,
    revision: revision.describe('本轮读取到的最新工作稿版本号'),
    slug: postSlugSchema.optional(),
    document: postDocumentPatchSchema.optional().describe('只传入需要修改的文章字段，content 用于替换整篇正文'),
    replaceText: z
      .object({
        find: z.string().min(1).max(ARTICLE_READ_LENGTH).describe('正文中唯一匹配的原文，保留换行和空格'),
        replacement: z.string().max(ARTICLE_READ_LENGTH).describe('替换文本，传空字符串删除这一段'),
      })
      .strict()
      .optional(),
    insertImage: z
      .object({
        assetId: z.string().uuid().describe('生成图片工具返回的素材 ID'),
        after: z
          .string()
          .min(1)
          .max(ARTICLE_READ_LENGTH)
          .optional()
          .describe('在唯一匹配的完整原文段落后插入，省略时追加到文末'),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    ({ slug, document, replaceText, insertImage }) =>
      Boolean(slug || Object.keys(document ?? {}).length || replaceText || insertImage),
    '请至少提供一项改动',
  )
  .refine(
    ({ document, replaceText, insertImage }) =>
      Number(document?.content !== undefined) + Number(Boolean(replaceText)) + Number(Boolean(insertImage)) <= 1,
    '整篇正文替换、片段替换与插图每次选一项',
  )

export const articleSummaryToolInputSchema = z
  .object({
    content: z.string().trim().min(1).max(MAX_AI_MESSAGE_LENGTH).optional().describe('粘贴的完整原文'),
    id: postId.optional(),
    slug: postSlugSchema.optional(),
    save: z.boolean().optional().describe('仅在用户明确要求写入公开摘要时设为 true，使用已发布正文'),
  })
  .strict()
  .refine(
    ({ content, id, slug, save }) => [content, id, slug].filter(Boolean).length === 1 && !(content && save),
    '请提供正文、文章 ID 或完整 slug，保存摘要时需指定文章',
  )

const toolPostSchema = z
  .object({
    id: postId,
    slug: postSlugSchema,
    title: z.string().max(240),
    revision,
    published: z.boolean(),
  })
  .strict()

export const postListToolOutputSchema = z
  .object({
    posts: z.array(toolPostSchema).max(20),
    total: offset,
    page: revision,
    totalPages: revision,
  })
  .strict()

export const postReadToolOutputSchema = z
  .object({
    post: toolPostSchema,
    document: postDocumentSchema.extend({ content: z.string().max(ARTICLE_READ_LENGTH) }),
    version,
    nextOffset: offset.nullable(),
  })
  .strict()

export const postWriteToolOutputSchema = z.object({ post: toolPostSchema }).strict()
export const articleSummaryToolOutputSchema = z
  .object({
    summary: z.string().min(1).max(260),
    saved: z.boolean().optional(),
  })
  .strict()
