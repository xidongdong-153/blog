import type { ToolSet } from 'ai'
import type { AiAgentDto, AiToolDto } from '@/lib/ai-agent'
import type { AppDatabase } from '@/server/infra/db/client'
import type { ReadySummaryConfig } from '@/server/modules/ai/text-model/text-model.service'

interface HistorySchema {
  parse: (value: unknown) => unknown
}

export interface AgentToolDefinition<ToolId extends string = string> extends AiToolDto<ToolId> {
  inputSchema: HistorySchema
  outputSchema: HistorySchema
  maxCalls?: number
  runTimeoutMs?: number
}

export interface AgentDefinition<ToolId extends string = string, AgentId extends string = string> {
  defaults: AiAgentDto<ToolId, AgentId>
  aliases?: readonly string[]
  rules?: string
  tools: readonly AgentToolDefinition<ToolId>[]
  createTools: (context: {
    config: ReadySummaryConfig
    database: AppDatabase
    signal: AbortSignal
  }) => ToolSet & Record<ToolId, ToolSet[string]>
}

export function getAgentTools<ToolId extends string>(definition: AgentDefinition<ToolId>): AiToolDto<ToolId>[] {
  return definition.tools.map(({ id, name, description, inputDescription, outputDescription }) => ({
    id,
    name,
    description,
    inputDescription,
    outputDescription,
  }))
}
