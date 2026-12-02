import type { AgentDefinition } from './agent-definition'
import type { AiAgentDto } from '@/lib/ai-agent'
import type { AppDatabase } from '@/server/infra/db/client'
import { and, eq } from 'drizzle-orm'
import { createAiAgentConfigInputSchema } from '@/lib/ai-agent'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiAgentConfigs } from '@/server/infra/db/schema/ai'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'

function configSchema<ToolId extends string>(definition: AgentDefinition<ToolId>) {
  return createAiAgentConfigInputSchema(definition.tools.map(({ id }) => id))
}

function toAgent<ToolId extends string, AgentId extends string>(
  definition: AgentDefinition<ToolId, AgentId>,
  row?: typeof aiAgentConfigs.$inferSelect,
): AiAgentDto<ToolId, AgentId> {
  if (!row) return { ...definition.defaults, toolIds: [...definition.defaults.toolIds] }
  const config = configSchema(definition).parse({
    revision: row.revision,
    modelConfigId: row.modelConfigId,
    systemPrompt: row.systemPrompt,
    toolIds: row.toolIds,
  })
  return { ...definition.defaults, ...config, updatedAt: row.updatedAt }
}

export async function getAiAgent<ToolId extends string, AgentId extends string>(
  definition: AgentDefinition<ToolId, AgentId>,
  database: AppDatabase = defaultDb,
): Promise<AiAgentDto<ToolId, AgentId>> {
  const [row] = await database
    .select()
    .from(aiAgentConfigs)
    .where(eq(aiAgentConfigs.id, definition.defaults.id))
    .limit(1)
  return toAgent(definition, row)
}

export async function saveAiAgent<ToolId extends string, AgentId extends string>(
  definition: AgentDefinition<ToolId, AgentId>,
  input: unknown,
  database: AppDatabase = defaultDb,
): Promise<AiAgentDto<ToolId, AgentId>> {
  const parsed = configSchema(definition).safeParse(input)
  if (!parsed.success)
    throw new AiAgentServiceError('AI_INVALID_CONFIG', 'Agent 配置无效，请检查提示词、模型和 Tool 选项')
  const { revision, ...config } = parsed.data
  const id = definition.defaults.id
  const now = new Date().toISOString()
  const values = { ...config, revision: revision + 1, updatedAt: now }
  let row: typeof aiAgentConfigs.$inferSelect | undefined
  try {
    if (revision === 0) {
      ;[row] = await database
        .insert(aiAgentConfigs)
        .values({ ...values, id, createdAt: now })
        .onConflictDoNothing()
        .returning()
    } else {
      ;[row] = await database
        .update(aiAgentConfigs)
        .set(values)
        .where(and(eq(aiAgentConfigs.id, id), eq(aiAgentConfigs.revision, revision)))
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
  return toAgent(definition, row)
}
