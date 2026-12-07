import type { SummaryProtocol, UpstreamModelItem } from '@/server/infra/ai/types'

export type { SummaryProtocol, UpstreamModelItem }

export type AiTextModelStatus = 'needs_check' | 'ready'

export interface AiTextModelAgentReference {
  id: string
  name: string
}

export interface AiTextModelDto {
  id: string
  name: string
  protocol: SummaryProtocol
  baseUrl: string
  modelId: string
  hasCredential: boolean
  credentialMask: string | null
  status: AiTextModelStatus
  isDefault: boolean
  revision: number
  checkedAt: number | null
  updatedAt: number
  masterKeyAvailable: boolean
  references: {
    explicitAgents: AiTextModelAgentReference[]
    followingAgents: AiTextModelAgentReference[]
  }
}

export interface AiTextModelListDto {
  models: AiTextModelDto[]
  defaultModelId: string | null
  masterKeyAvailable: boolean
}

export interface SaveAiTextModelInput {
  name: string
  protocol: SummaryProtocol
  baseUrl: string
  modelId: string
  apiKey?: string
}

export interface UpdateAiTextModelInput extends SaveAiTextModelInput {
  revision: number
}

export interface SetAiTextModelDefaultInput {
  revision: number
  expectedDefaultModelId: string | null
}

export interface DeleteAiTextModelInput extends SetAiTextModelDefaultInput {
  explicitAgentIds: string[]
  followingAgentIds?: string[]
  replacementDefaultId?: string
  confirmWithoutReplacement?: boolean
}

export interface GetAvailableTextModelsInput {
  id?: string
  revision?: number
  baseUrl?: string
  apiKey?: string
}
