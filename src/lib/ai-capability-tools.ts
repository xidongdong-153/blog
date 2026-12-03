import { z } from 'zod/v3'
import { MAX_AI_CAPABILITY_NAME_LENGTH, MAX_AI_SKILL_INSTRUCTIONS_LENGTH } from './ai-capabilities'

export const WEB_SEARCH_TOOL_NAME = 'web-search'
export const LOAD_SKILL_TOOL_NAME = 'load-skill'
export const MAX_WEB_SEARCH_RESULTS = 5

export const webSearchInputSchema = z.object({ query: z.string().trim().min(1).max(400) }).strict()
export const loadSkillInputSchema = z.object({ id: z.string().min(1).max(128) }).strict()

export const webSearchResultSchema = z.object({
  title: z.string().min(1).max(240),
  url: z
    .string()
    .url()
    .max(2_048)
    .refine((url) => {
      try {
        const parsed = new URL(url)
        return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password
      } catch {
        return false
      }
    }),
  excerpt: z.string().max(600),
})

export const webSearchOutputSchema = z.object({
  query: webSearchInputSchema.shape.query,
  results: z.array(webSearchResultSchema).max(MAX_WEB_SEARCH_RESULTS),
})

export const loadSkillOutputSchema = z.object({
  name: z.string().min(1).max(MAX_AI_CAPABILITY_NAME_LENGTH),
  instructions: z.string().min(1).max(MAX_AI_SKILL_INSTRUCTIONS_LENGTH),
})

export const mcpToolOutputSchema = z.object({
  serverName: z.string().min(1),
  toolName: z.string().min(1),
  text: z.string(),
  truncated: z.boolean(),
})

export function isMcpToolName(name: string): boolean {
  return /^mcp-[a-f0-9]{24}$/.test(name)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 只在计算请求大小时排除 MCP 工具的参数和结果正文。 */
export function aiChatRequestWithoutMcpPayload(input: unknown): unknown {
  if (!isRecord(input) || !Array.isArray(input.messages)) return input
  let hasMcpPayload = false
  const messages = input.messages.map((message: unknown) => {
    if (!isRecord(message) || message.role !== 'assistant' || !Array.isArray(message.parts)) return message
    const parts = message.parts.map((part: unknown) => {
      if (!isRecord(part) || part.type !== 'dynamic-tool' || typeof part.toolName !== 'string') return part
      if (!isMcpToolName(part.toolName)) return part
      hasMcpPayload = true
      const remaining = { ...part }
      delete remaining.input
      delete remaining.rawInput
      delete remaining.title
      if (part.state === 'output-available' && isRecord(part.output)) {
        const output = { ...part.output }
        delete output.serverName
        delete output.toolName
        delete output.text
        remaining.output = output
      }
      return remaining
    })
    const metadata = message.metadata
    if (isRecord(metadata) && Array.isArray(metadata.capabilityWarnings)) {
      const warnings = metadata.capabilityWarnings.filter(
        (warning: unknown) => typeof warning !== 'string' || !warning.startsWith('MCP「'),
      )
      if (warnings.length !== metadata.capabilityWarnings.length) {
        hasMcpPayload = true
        return { ...message, parts, metadata: { ...metadata, capabilityWarnings: warnings } }
      }
    }
    return { ...message, parts }
  })
  return hasMcpPayload ? { ...input, messages } : input
}
