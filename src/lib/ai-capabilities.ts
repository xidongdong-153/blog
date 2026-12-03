export const MAX_AI_CAPABILITY_NAME_LENGTH = 80
export const MAX_AI_SKILL_DESCRIPTION_LENGTH = 240
export const MAX_AI_SKILL_INSTRUCTIONS_LENGTH = 12_000
export const MAX_AI_SKILLS_PER_AGENT = 16

export interface AiMcpToolSummary {
  name: string
  description: string
}

export interface AiMcpConnectionDto {
  id: string
  name: string
  /** Service URL with all query parameters omitted. */
  endpoint: string
  hasEndpointQuery: boolean
  enabled: boolean
  status: 'needs_check' | 'ready'
  checkedAt: string | null
  hasCredential: boolean
  credentialMask: string | null
  tools: AiMcpToolSummary[]
  revision: number
  updatedAt: string
}

export const AI_MCP_CHECK_STREAM_TYPE = 'text/event-stream'

export type AiMcpCheckStage = 'connecting' | 'listing' | 'saving'

export type AiMcpCheckEvent =
  | { type: 'progress'; stage: AiMcpCheckStage }
  | { type: 'success'; data: AiMcpConnectionDto }
  | { type: 'error'; error: string; code: string; status: number }

export interface AiSkillDto {
  id: string
  name: string
  description: string
  instructions: string
  enabled: boolean
  revision: number
  updatedAt: string
}
