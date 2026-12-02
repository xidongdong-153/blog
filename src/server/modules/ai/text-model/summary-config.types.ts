import type { SummaryProtocol, UpstreamModelItem } from '@/server/infra/ai/types'

export type { SummaryProtocol, UpstreamModelItem }

export type AiSummaryConfigStatus = 'needs_check' | 'ready'

export interface AiSummaryConfigDto {
  id: string
  protocol: SummaryProtocol
  baseUrl: string
  modelId: string
  hasCredential: boolean
  credentialMask: string | null
  status: AiSummaryConfigStatus
  revision: number
  checkedAt: number | null
  updatedAt: number
  masterKeyAvailable: boolean
}

export interface SaveAiSummaryConfigInput {
  protocol: SummaryProtocol
  baseUrl: string
  modelId: string
  apiKey?: string
}

export interface GetAvailableSummaryModelsInput {
  baseUrl?: string
  apiKey?: string
}

export interface AiTextModelAgentReference {
  id: string
  name: string
}

export interface AiTextModelDto extends AiSummaryConfigDto {
  name: string
  isDefault: boolean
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

export interface SaveAiTextModelInput extends SaveAiSummaryConfigInput {
  name: string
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

export interface GetAvailableTextModelsInput extends GetAvailableSummaryModelsInput {
  id?: string
  revision?: number
}
