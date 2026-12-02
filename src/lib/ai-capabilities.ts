export const MAX_AI_CAPABILITY_NAME_LENGTH = 80
export const MAX_AI_SKILL_DESCRIPTION_LENGTH = 240
export const MAX_AI_SKILL_INSTRUCTIONS_LENGTH = 12_000
export const MAX_AI_MCP_CONNECTIONS_PER_AGENT = 8
export const MAX_AI_SKILLS_PER_AGENT = 16
export const MAX_AI_MCP_ENDPOINT_LENGTH = 2_048
export const MAX_AI_MCP_TOKEN_LENGTH = 4_096
export const MAX_AI_MCP_TOOL_SUMMARIES = 128

export interface AiMcpToolSummary {
  name: string
  description: string
}

export interface AiMcpConnectionDto {
  id: string
  name: string
  endpoint: string
  enabled: boolean
  status: 'needs_check' | 'ready'
  checkedAt: string | null
  hasCredential: boolean
  credentialMask: string | null
  tools: AiMcpToolSummary[]
  revision: number
  updatedAt: string
}

export interface AiSkillDto {
  id: string
  name: string
  description: string
  instructions: string
  enabled: boolean
  revision: number
  updatedAt: string
}
