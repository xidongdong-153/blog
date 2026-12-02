import { z } from 'zod/v3'
import { MAX_AI_CAPABILITY_NAME_LENGTH, MAX_AI_SKILL_INSTRUCTIONS_LENGTH } from './ai-capabilities'

export const WEB_SEARCH_TOOL_NAME = 'web-search'
export const LOAD_SKILL_TOOL_NAME = 'load-skill'
export const MAX_WEB_SEARCH_RESULTS = 5
export const MAX_MCP_RESULT_LENGTH = 4_000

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
  serverName: z.string().min(1).max(MAX_AI_CAPABILITY_NAME_LENGTH),
  toolName: z.string().min(1).max(128),
  text: z.string().max(MAX_MCP_RESULT_LENGTH),
  truncated: z.boolean(),
})

export function isMcpToolName(name: string): boolean {
  return /^mcp-[a-f0-9]{24}$/.test(name)
}
