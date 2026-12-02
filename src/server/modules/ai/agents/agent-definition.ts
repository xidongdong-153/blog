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

export interface AgentCapabilities<ToolId extends string = string> {
  rules?: string
  tools: readonly AgentToolDefinition<ToolId>[]
  createTools: (context: {
    config: ReadySummaryConfig
    database: AppDatabase
    signal: AbortSignal
  }) => ToolSet & Record<ToolId, ToolSet[string]>
}

export interface AgentDefinition<
  ToolId extends string = string,
  AgentId extends string = string,
> extends AgentCapabilities<ToolId> {
  defaults: AiAgentDto<ToolId, AgentId>
  aliases?: readonly string[]
}

export interface AgentRegistry<ToolId extends string = string> {
  builtIns: readonly AgentDefinition<ToolId>[]
  custom: AgentCapabilities<ToolId>
}

export function findBuiltInAgent<ToolId extends string>(registry: AgentRegistry<ToolId>, id: string) {
  return registry.builtIns.find((definition) => definition.defaults.id === id || definition.aliases?.includes(id))
}

export function getAgentTools<ToolId extends string>(capabilities: AgentCapabilities<ToolId>): AiToolDto<ToolId>[] {
  return capabilities.tools.map(({ id, name, description, inputDescription, outputDescription }) => ({
    id,
    name,
    description,
    inputDescription,
    outputDescription,
  }))
}
