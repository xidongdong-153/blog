import type { BeforeToolCall } from './tools.registry'
import type { AppDatabase } from '@/server/infra/db/client'
import type { ReadySummaryConfig } from '@/server/modules/ai/text-model/summary-config.service'
import { tool, zodSchema } from 'ai'
import { postDraftRequestSchema } from '@/lib/post-draft'
import { safeAgentError } from '@/server/modules/ai/shared/agents.errors'
import { generatePostDraft } from '@/server/modules/posts/posts-draft.service'

export function createPostDraftTool(config: ReadySummaryConfig, database: AppDatabase, beforeTool: BeforeToolCall) {
  return tool({
    description: '根据内容概述及写作要求生成完整文章初稿。返回结构化成稿供用户检查，不保存或发布。',
    inputSchema: zodSchema(postDraftRequestSchema),
    execute: async ({ overview }, { abortSignal }) => {
      const signal = beforeTool('post-draft', abortSignal)
      try {
        const draft = await generatePostDraft({ overview }, { database, signal, config })
        signal.throwIfAborted()
        return { draft }
      } catch (error) {
        throw safeAgentError(error)
      }
    },
  })
}
