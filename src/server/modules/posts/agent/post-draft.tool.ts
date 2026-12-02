import type { AppDatabase } from '@/server/infra/db/client'
import type { ReadySummaryConfig } from '@/server/modules/ai/text-model/text-model.service'
import { tool, zodSchema } from 'ai'
import { postDraftRequestSchema } from '@/lib/post-draft'
import { generatePostDraft } from '../posts-draft.service'
import { safeArticleToolError } from './article-tool.errors'

export function createPostDraftTool(config: ReadySummaryConfig, database: AppDatabase) {
  return tool({
    description: '根据内容概述及写作要求生成完整文章初稿。返回结构化成稿供用户检查，不保存或发布。',
    inputSchema: zodSchema(postDraftRequestSchema),
    execute: async ({ overview }, { abortSignal }) => {
      try {
        const draft = await generatePostDraft({ overview }, { database, signal: abortSignal, config })
        abortSignal?.throwIfAborted()
        return { draft }
      } catch (error) {
        throw safeArticleToolError(error)
      }
    },
  })
}
