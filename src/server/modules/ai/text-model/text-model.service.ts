import type { ReadySummaryConfig } from './summary-config.service'
import { createRestrictedFetch, createSummaryModel } from '@/server/infra/ai/summary-model'

export { getReadySummaryConfig, getReadyTextModelConfig, type ReadySummaryConfig } from './summary-config.service'
export { classifyAiError, SummaryModelError } from '@/server/infra/ai/summary-model'

export function createDefaultTextModel(
  config: ReadySummaryConfig,
  options: { fetch?: typeof globalThis.fetch; timeoutMs?: number } = {},
) {
  return createSummaryModel({
    protocol: config.protocol,
    baseURL: config.baseUrl,
    modelId: config.modelId,
    apiKey: config.apiKey,
    fetch: options.fetch ?? createRestrictedFetch({ timeoutMs: options.timeoutMs }),
  })
}
