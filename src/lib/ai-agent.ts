import type { UIDataTypes, UIMessage, UITools } from 'ai'
import { z } from 'zod/v3'

export const MAX_AI_REQUEST_BYTES = 512 * 1024
export const MAX_AI_MESSAGES = 40
export const MAX_AI_MESSAGE_LENGTH = 32_000
export const MAX_AI_SYSTEM_PROMPT_LENGTH = 12_000
export const AI_RUN_TIMEOUT_MS = 180_000
export const AI_MAX_TOOL_CALLS = 8

export function createAiAgentConfigInputSchema<ToolId extends string>(toolIds: readonly ToolId[]) {
  const knownToolIds = new Set<string>(toolIds)
  const toolId = z.custom<ToolId>((id) => typeof id === 'string' && knownToolIds.has(id), '未知 Tool')
  return z
    .object({
      revision: z.number().int().nonnegative(),
      modelConfigId: z.literal('default'),
      systemPrompt: z
        .string()
        .trim()
        .min(1, '请输入 Agent 提示词')
        .max(MAX_AI_SYSTEM_PROMPT_LENGTH, '提示词不能超过 12000 字符'),
      toolIds: z
        .array(toolId)
        .max(toolIds.length)
        .refine((ids) => new Set(ids).size === ids.length, 'Tool 不能重复'),
    })
    .strict()
}

export interface AiAgentConfigInput<ToolId extends string = string> {
  revision: number
  modelConfigId: 'default'
  systemPrompt: string
  toolIds: ToolId[]
}

export interface AiAgentDto<
  ToolId extends string = string,
  AgentId extends string = string,
> extends AiAgentConfigInput<ToolId> {
  id: AgentId
  name: string
  description: string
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
  modelId: string
  modelRevision: number
  agentRevision: number
}

export type AiAgentMessage<Tools extends UITools = UITools> = UIMessage<AiRunMetadata, UIDataTypes, Tools>

/** 只允许已知 AI 错误码触发模型配置入口，不依赖提示文案。 */
export function isAiModelError(code: string | undefined): boolean {
  return code === 'AI_MODEL_NOT_READY' || code === 'AI_MODEL_CONFIG_INVALID' || code === 'AI_TOOL_UNSUPPORTED'
}
