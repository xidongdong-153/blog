import type { z } from 'zod/v3'
import type { BeforeToolCall } from './tools.registry'
import type { AppDatabase } from '@/server/infra/db/client'
import type { ReadySummaryConfig } from '@/server/modules/ai/text-model/summary-config.service'
import { tool, zodSchema } from 'ai'
import { articleSummaryToolInputSchema } from '@/lib/ai-article'
import { safeAgentError } from '@/server/modules/ai/shared/agents.errors'
import { generateSummaryForPost, generateSummaryText } from '@/server/modules/ai/summary/summary.service'
import { getManagedPostByKey, PostServiceError } from '@/server/modules/posts/posts.service'
import { articleKey } from './post-tools.service'

async function summarizeArticle(
  input: z.output<typeof articleSummaryToolInputSchema>,
  config: ReadySummaryConfig,
  database: AppDatabase,
  signal: AbortSignal,
) {
  if (input.content) return { summary: await generateSummaryText(input.content, config, { signal }) }
  const post = await getManagedPostByKey(articleKey(input), database)
  const document = input.save ? post.published : post.document
  if (!document) throw new PostServiceError(400, '请先发布文章，再保存公开摘要')
  if (!document.content.trim()) throw new PostServiceError(400, '请先填写文章正文')
  if (!input.save) return { summary: await generateSummaryText(document.content, config, { signal }) }
  if (document.disableAiSummary) throw new PostServiceError(400, '这篇文章已关闭 AI 摘要')
  const record = await generateSummaryForPost({ slug: post.slug, content: document.content }, config, {
    database,
    publishedPostId: post.id,
    signal,
  })
  return { summary: record.summary, saved: true }
}

export function createArticleSummaryTool(
  config: ReadySummaryConfig,
  database: AppDatabase,
  beforeTool: BeforeToolCall,
) {
  return tool({
    description: '为指定文章或粘贴的正文生成中文纯文本摘要。站长明确要求保存时才使用已发布正文写入公开摘要。',
    inputSchema: zodSchema(articleSummaryToolInputSchema),
    execute: async (input, { abortSignal }) => {
      const signal = beforeTool('article-summary', abortSignal)
      try {
        return await summarizeArticle(input, config, database, signal)
      } catch (error) {
        throw safeAgentError(error)
      }
    },
  })
}
