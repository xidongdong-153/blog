import type { AiAgentDto } from '@/lib/ai-agent'
import type { AppDatabase } from '@/server/infra/db/client'
import { and, eq } from 'drizzle-orm'
import { AI_AGENT_ID, aiAgentConfigInputSchema } from '@/lib/ai-agent'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiAgentConfigs } from '@/server/infra/db/schema/ai'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { ARTICLE_AGENT } from './article.agent'

function toAgent(row?: typeof aiAgentConfigs.$inferSelect): AiAgentDto {
  if (!row) return { ...ARTICLE_AGENT, toolIds: [...ARTICLE_AGENT.toolIds] }
  const config = aiAgentConfigInputSchema.parse({
    revision: row.revision,
    modelConfigId: row.modelConfigId,
    systemPrompt: row.systemPrompt,
    toolIds: row.toolIds,
  })
  return { ...ARTICLE_AGENT, ...config, updatedAt: row.updatedAt }
}

export async function getAiAgents(database: AppDatabase = defaultDb): Promise<AiAgentDto[]> {
  const [row] = await database.select().from(aiAgentConfigs).where(eq(aiAgentConfigs.id, AI_AGENT_ID)).limit(1)
  return [toAgent(row)]
}

export async function saveArticleAgent(input: unknown, database: AppDatabase = defaultDb): Promise<AiAgentDto> {
  const parsed = aiAgentConfigInputSchema.safeParse(input)
  if (!parsed.success)
    throw new AiAgentServiceError('AI_INVALID_CONFIG', 'Agent 配置无效，请检查提示词、模型和 Tool 选项')
  const { revision, ...config } = parsed.data
  const now = new Date().toISOString()
  let row: typeof aiAgentConfigs.$inferSelect | undefined
  try {
    if (revision === 0) {
      ;[row] = await database
        .insert(aiAgentConfigs)
        .values({
          id: AI_AGENT_ID,
          ...config,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning()
    } else {
      ;[row] = await database
        .update(aiAgentConfigs)
        .set({
          ...config,
          revision: revision + 1,
          updatedAt: now,
        })
        .where(and(eq(aiAgentConfigs.id, AI_AGENT_ID), eq(aiAgentConfigs.revision, revision)))
        .returning()
    }
  } catch (error) {
    if (
      error instanceof Error &&
      /SQLITE_BUSY|SQLITE_LOCKED|TRANSACTION_ACTIVE/.test(`${error.message} ${String(error.cause)}`)
    ) {
      throw new AiAgentServiceError('AI_REVISION_CONFLICT', 'Agent 正在被修改，请稍后重试', 409)
    }
    throw error
  }
  if (!row) throw new AiAgentServiceError('AI_REVISION_CONFLICT', 'Agent 已在其他页面修改，请重新载入后保存', 409)
  return toAgent(row)
}
