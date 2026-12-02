import type { z } from 'zod/v3'
import type { AppDatabase } from '@/server/infra/db/client'
import type { ReadySummaryConfig } from '@/server/modules/ai/text-model/text-model.service'
import { tool, zodSchema } from 'ai'
import { articleSummaryToolInputSchema } from '@/lib/ai-article'
import { generateSummaryForPost, generateSummaryText } from '../posts-summary.service'
import { getManagedPostByKey, PostServiceError } from '../posts.service'
import { safeArticleToolError } from './article-tool.errors'
import { articleKey } from './post-tools.service'

async function summarizeArticle(
  input: z.output<typeof articleSummaryToolInputSchema>,
  config: ReadySummaryConfig,
  database: AppDatabase,
  signal?: AbortSignal,
) {
  if (input.content) return { summary: await generateSummaryText(input.content, config, { signal }) }
  const post = await getManagedPostByKey(articleKey(input), database)
  const document = input.save ? post.published : post.document
  if (!document) throw new PostServiceError(400, '请先发布文章，再保存公开摘要')
  if (!document.content.trim()) throw new PostServiceError(400, '请先填写文章正文')
  if (!input.save) return { summary: await generateSummaryText(document.content, config, { signal }) }
  if (document.disableAiSummary) throw new PostServiceError(400, '这篇文章已关闭 AI 摘要')
  const record = await generateSummaryForPost({ id: post.id, slug: post.slug, content: document.content }, config, {
    database,
    signal,
  })
  return { summary: record.summary, saved: true }
}

export function createArticleSummaryTool(config: ReadySummaryConfig, database: AppDatabase) {
  return tool({
    description: '为指定文章或粘贴的正文生成中文纯文本摘要。站长明确要求保存时才使用已发布正文写入公开摘要。',
    inputSchema: zodSchema(articleSummaryToolInputSchema),
    execute: async (input, { abortSignal }) => {
      try {
        return await summarizeArticle(input, config, database, abortSignal)
      } catch (error) {
        throw safeArticleToolError(error)
      }
    },
  })
}
