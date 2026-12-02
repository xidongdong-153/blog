import type { UIDataTypes, UIMessage, UITools } from 'ai'
import { z } from 'zod/v3'
import { MAX_AI_MCP_CONNECTIONS_PER_AGENT, MAX_AI_SKILLS_PER_AGENT } from './ai-capabilities'

export const MAX_AI_REQUEST_BYTES = 512 * 1024
export const MAX_AI_MESSAGES = 40
export const MAX_AI_MESSAGE_LENGTH = 32_000
export const MAX_AI_SYSTEM_PROMPT_LENGTH = 12_000
export const MAX_AI_AGENT_NAME_LENGTH = 80
export const MAX_AI_AGENT_DESCRIPTION_LENGTH = 240
export const AI_RUN_TIMEOUT_MS = 180_000
export const AI_MAX_TOOL_CALLS = 8
export const AI_MAX_OUTPUT_TOKENS = 4_000
export const MIN_AI_AGENT_TEMPERATURE = 0
export const MAX_AI_AGENT_TEMPERATURE = 1

export const aiAgentConfigIdSchema = z.string().trim().min(1).max(128)
export const aiAgentRevisionSchema = z.object({ revision: z.number().int().nonnegative() }).strict()

function capabilityIds(limit: number) {
  return z
    .array(aiAgentConfigIdSchema)
    .max(limit)
    .refine((ids) => new Set(ids).size === ids.length, '配置不能重复')
}

export function createAiAgentFieldsSchema<ToolId extends string>(toolIds: readonly ToolId[]) {
  const knownToolIds = new Set<string>(toolIds)
  const toolId = z.custom<ToolId>((id) => typeof id === 'string' && knownToolIds.has(id), '未知工具')
  return z
    .object({
      name: z.string().trim().min(1, '请输入 Agent 名称').max(MAX_AI_AGENT_NAME_LENGTH, '名称不能超过 80 字符'),
      description: z.string().trim().max(MAX_AI_AGENT_DESCRIPTION_LENGTH, '说明不能超过 240 字符'),
      modelConfigId: aiAgentConfigIdSchema.nullable(),
      temperature: z
        .number({ invalid_type_error: '请输入有效温度' })
        .finite()
        .min(MIN_AI_AGENT_TEMPERATURE, `温度不能低于 ${MIN_AI_AGENT_TEMPERATURE}`)
        .max(MAX_AI_AGENT_TEMPERATURE, `温度不能高于 ${MAX_AI_AGENT_TEMPERATURE}`)
        .nullable(),
      systemPrompt: z
        .string()
        .trim()
        .min(1, '请输入 Agent 提示词')
        .max(MAX_AI_SYSTEM_PROMPT_LENGTH, '提示词不能超过 12000 字符'),
      toolIds: z
        .array(toolId)
        .max(toolIds.length)
        .refine((ids) => new Set(ids).size === ids.length, '工具不能重复'),
      webSearchEnabled: z.boolean(),
      mcpConnectionIds: capabilityIds(MAX_AI_MCP_CONNECTIONS_PER_AGENT),
      skillIds: capabilityIds(MAX_AI_SKILLS_PER_AGENT),
    })
    .strict()
}

export interface AiAgentFields<ToolId extends string = string> {
  name: string
  description: string
  modelConfigId: string | null
  temperature: number | null
  systemPrompt: string
  toolIds: ToolId[]
  webSearchEnabled: boolean
  mcpConnectionIds: string[]
  skillIds: string[]
}

export interface AiAgentConfigInput<ToolId extends string = string> extends AiAgentFields<ToolId> {
  revision: number
}

export interface AiAgentDto<
  ToolId extends string = string,
  AgentId extends string = string,
> extends AiAgentConfigInput<ToolId> {
  id: AgentId
  isBuiltIn: boolean
  avatar: string
  updatedAt: string | null
}

export interface AiToolDto<ToolId extends string = string> {
  id: ToolId
  name: string
  description: string
  inputDescription: string
  outputDescription: string
}

export interface AiRunMetadata {
  runId: string
  agentId: string
  modelConfigId: string
  modelId: string
  modelRevision: number
  agentRevision: number
  capabilityWarnings?: string[]
}

export type AiAgentMessage<Tools extends UITools = UITools> = UIMessage<AiRunMetadata, UIDataTypes, Tools>

/** 只允许已知 AI 错误码触发模型配置入口，不依赖提示文案。 */
export function isAiModelError(code: string | undefined): boolean {
  return code === 'AI_MODEL_NOT_READY' || code === 'AI_MODEL_CONFIG_INVALID' || code === 'AI_TOOL_UNSUPPORTED'
}
