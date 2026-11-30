import type { BeforeToolCall } from './tools.registry'
import type { AppDatabase } from '@/server/infra/db/client'
import { tool, zodSchema } from 'ai'
import {
  postCreateToolInputSchema,
  postListToolInputSchema,
  postReadToolInputSchema,
  postUpdateToolInputSchema,
} from '@/lib/ai-article'
import { createArticle, listArticles, readArticle, updateArticle } from './post-tools.service'

export function createPostTools(database: AppDatabase, beforeTool: BeforeToolCall) {
  return {
    'post-list': tool({
      description: '按标题或 slug 查找文章，每页 20 篇，返回文章 ID 和工作稿版本。',
      inputSchema: zodSchema(postListToolInputSchema),
      execute: (input, { abortSignal }) => {
        beforeTool('post-list', abortSignal)
        return listArticles(input, database)
      },
    }),
    'post-read': tool({
      description: '按文章 ID 或完整 slug 读取属性与 MDX 正文。默认读取工作稿，长文章用 nextOffset 继续读取。',
      inputSchema: zodSchema(postReadToolInputSchema),
      execute: (input, { abortSignal }) => {
        beforeTool('post-read', abortSignal)
        return readArticle(input, database)
      },
    }),
    'post-create': tool({
      description: '站长明确要求创建时，把给定的属性和 MDX 正文直接保存为新工作稿。',
      inputSchema: zodSchema(postCreateToolInputSchema),
      execute: (input, { abortSignal }) => {
        beforeTool('post-create', abortSignal)
        return createArticle(input, database)
      },
    }),
    'post-update': tool({
      description:
        '站长明确要求修改时，使用最新工作稿版本按字段更新。精确修改片段用 replaceText；在正文插入已生成图片用 insertImage。',
      inputSchema: zodSchema(postUpdateToolInputSchema),
      execute: (input, { abortSignal }) => {
        const signal = beforeTool('post-update', abortSignal)
        return updateArticle(input, database, signal)
      },
    }),
  }
}
