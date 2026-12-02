import type { AppDatabase } from '@/server/infra/db/client'
import { tool, zodSchema } from 'ai'
import {
  postCreateToolInputSchema,
  postListToolInputSchema,
  postReadToolInputSchema,
  postUpdateToolInputSchema,
} from '@/lib/ai-article'
import { safeArticleToolError } from './article-tool.errors'
import { createArticle, listArticles, readArticle, updateArticle } from './post-tools.service'

async function runPostTool<T>(execute: () => Promise<T>): Promise<T> {
  try {
    return await execute()
  } catch (error) {
    throw safeArticleToolError(error)
  }
}

export function createPostTools(database: AppDatabase) {
  return {
    'post-list': tool({
      description: '按标题或 slug 查找文章，每页 20 篇，返回文章 ID 和工作稿版本。',
      inputSchema: zodSchema(postListToolInputSchema),
      execute: (input) => runPostTool(() => listArticles(input, database)),
    }),
    'post-read': tool({
      description: '按文章 ID 或完整 slug 读取属性与 MDX 正文。默认读取工作稿，长文章用 nextOffset 继续读取。',
      inputSchema: zodSchema(postReadToolInputSchema),
      execute: (input) => runPostTool(() => readArticle(input, database)),
    }),
    'post-create': tool({
      description: '站长明确要求创建时，把给定的属性和 MDX 正文直接保存为新工作稿。',
      inputSchema: zodSchema(postCreateToolInputSchema),
      execute: (input) => runPostTool(() => createArticle(input, database)),
    }),
    'post-update': tool({
      description:
        '站长明确要求修改时，使用最新工作稿版本按字段更新。精确修改片段用 replaceText；在正文插入已生成图片用 insertImage。',
      inputSchema: zodSchema(postUpdateToolInputSchema),
      execute: (input, { abortSignal }) => runPostTool(() => updateArticle(input, database, abortSignal)),
    }),
  }
}
