import type { AgentToolDefinition } from './agent-definition'
import type { AiAgentMessage } from '@/lib/ai-agent'
import { z } from 'zod/v3'
import { MAX_AI_MESSAGE_LENGTH, MAX_AI_MESSAGES } from '@/lib/ai-agent'
import {
  isMcpToolName,
  LOAD_SKILL_TOOL_NAME,
  loadSkillOutputSchema,
  mcpToolOutputSchema,
  WEB_SEARCH_TOOL_NAME,
  webSearchOutputSchema,
} from '@/lib/ai-capability-tools'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'

const partSchema = z.object({ type: z.string().max(100) }).passthrough()
const messageSchema = z.object({
  id: z.string().min(1).max(200),
  role: z.enum(['user', 'assistant']),
  parts: z.array(partSchema).max(100),
})
const messagesSchema = z.array(messageSchema).min(1).max(MAX_AI_MESSAGES)
const textSchema = z.string().max(MAX_AI_MESSAGE_LENGTH)
const toolPartSchema = z.object({
  toolCallId: z.string().min(1).max(200),
  state: z.enum(['input-streaming', 'input-available', 'output-available', 'output-error', 'output-denied']),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  errorText: z.string().max(2000).optional(),
})
const dynamicToolNameSchema = z
  .string()
  .max(64)
  .refine((name) => name === WEB_SEARCH_TOOL_NAME || name === LOAD_SKILL_TOOL_NAME || isMcpToolName(name))

function dynamicToolHistory(name: string, output: unknown): string {
  if (name === WEB_SEARCH_TOOL_NAME) {
    const result = webSearchOutputSchema.parse(output)
    return `上轮联网搜索资料：${JSON.stringify(result)}`.slice(0, MAX_AI_MESSAGE_LENGTH)
  }
  if (name === LOAD_SKILL_TOOL_NAME) {
    const { name } = loadSkillOutputSchema.parse(output)
    return `上轮读取了 Skill「${name}」。`
  }
  const result = mcpToolOutputSchema.parse(output)
  return `上轮 MCP 工具资料：${JSON.stringify(result)}`.slice(0, MAX_AI_MESSAGE_LENGTH)
}

export function parseAgentMessages(input: unknown, knownTools: readonly AgentToolDefinition[]): AiAgentMessage[] {
  const parsed = messagesSchema.safeParse(input)
  if (!parsed.success)
    throw new AiAgentServiceError('AI_INVALID_MESSAGES', '对话格式无效，或已超出 40 条消息，请新建对话')
  const tools = new Map<string, AgentToolDefinition>(knownTools.map((tool) => [`tool-${tool.id}`, tool]))
  const ids = new Set<string>()
  const calls = new Set<string>()
  try {
    if (parsed.data.at(-1)?.role !== 'user') throw new Error('missing user prompt')
    const history = parsed.data.filter((message) => message.role !== 'assistant' || message.parts.length > 0)
    const messages = history.map((message): AiAgentMessage => {
      if (ids.has(message.id)) throw new Error('duplicate message')
      ids.add(message.id)
      const parts: AiAgentMessage['parts'] = []
      for (const part of message.parts) {
        if (part.type === 'text') {
          parts.push({ type: 'text', text: textSchema.parse(part.text) })
          continue
        }
        if (message.role !== 'assistant') throw new Error('invalid user part')
        if (part.type === 'step-start') {
          parts.push({ type: 'step-start' })
          continue
        }
        const dynamicName = part.type === 'dynamic-tool' ? dynamicToolNameSchema.parse(part.toolName) : undefined
        const tool = tools.get(part.type)
        if (!tool && !dynamicName) throw new Error('unknown tool')
        const toolPart = toolPartSchema.parse(part)
        if (calls.has(toolPart.toolCallId)) throw new Error('duplicate tool call')
        calls.add(toolPart.toolCallId)
        if (toolPart.state === 'input-streaming' || toolPart.state === 'input-available') {
          parts.push({ type: 'text', text: '上轮 Tool 调用未完成。' })
          continue
        }
        if (toolPart.state === 'output-error' || toolPart.state === 'output-denied') {
          parts.push({ type: 'text', text: '上轮 Tool 调用失败，未产生可用结果。' })
          continue
        }
        if (!tool && dynamicName) {
          parts.push({ type: 'text', text: dynamicToolHistory(dynamicName, toolPart.output) })
          continue
        }
        if (!tool) throw new Error('unknown tool')
        parts.push({
          type: `tool-${tool.id}`,
          toolCallId: toolPart.toolCallId,
          state: 'output-available',
          input: tool.inputSchema.parse(toolPart.input),
          output: tool.outputSchema.parse(toolPart.output),
        })
      }
      if (!parts.length) throw new Error('empty message')
      return { id: message.id, role: message.role, parts }
    })
    const last = messages.at(-1)
    if (last?.role !== 'user' || !last.parts.some((part) => part.type === 'text' && part.text.trim()))
      throw new Error('missing user prompt')
    return messages
  } catch {
    throw new AiAgentServiceError('AI_INVALID_MESSAGES', '对话包含不支持的角色、内容或 Tool 结果，请新建对话')
  }
}
