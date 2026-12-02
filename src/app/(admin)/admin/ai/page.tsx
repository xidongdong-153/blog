import type { Metadata } from 'next'
import { AiWorkspace } from '@/app/(site)/_components/admin/ai/ai-workspace'
import { siteAiAgents } from '@/server/ai-agents'
import { getAiAgent } from '@/server/modules/ai/agents/agent-config.service'
import { getAgentTools } from '@/server/modules/ai/agents/agent-definition'
import { getAiImageConfig } from '@/server/modules/ai/images/images.service'
import { getAiSummaryConfig, isAiMasterKeyAvailable } from '@/server/modules/ai/text-model/summary-config.service'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'

export const metadata: Metadata = { title: 'AI' }

export default async function AiPage() {
  await requireSiteAdmin()
  const definition = siteAiAgents.article
  const [agent, modelConfig, imageConfig] = await Promise.all([
    getAiAgent(definition),
    getAiSummaryConfig(),
    getAiImageConfig(),
  ])
  return (
    <AiWorkspace
      initialAgents={[agent]}
      initialModelConfig={modelConfig}
      initialImageConfig={imageConfig}
      tools={getAgentTools(definition)}
      defaultSystemPrompt={definition.defaults.systemPrompt}
      masterKeyAvailable={isAiMasterKeyAvailable()}
    />
  )
}
