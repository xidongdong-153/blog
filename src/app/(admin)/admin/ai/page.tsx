import type { Metadata } from 'next'
import { AiWorkspace } from '@/app/(site)/_components/admin/ai/ai-workspace'
import { siteAiAgentRegistry, siteAiAgents } from '@/server/ai-agents'
import { listAiAgents } from '@/server/modules/ai/agents/agent-config.service'
import { getAgentTools } from '@/server/modules/ai/agents/agent-definition'
import { listAiMcpConnections, listAiSkills } from '@/server/modules/ai/capabilities/capabilities.service'
import { isWebSearchAvailable } from '@/server/modules/ai/capabilities/web-search.tool'
import { getAiImageConfig } from '@/server/modules/ai/images/images.service'
import { listAiTextModels } from '@/server/modules/ai/text-model/summary-config.service'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'

export const metadata: Metadata = { title: 'AI 工作台' }

export default async function AiPage() {
  await requireSiteAdmin()
  const [agents, textModels, imageConfig, mcpConnections, skills] = await Promise.all([
    listAiAgents(siteAiAgentRegistry),
    listAiTextModels(),
    getAiImageConfig(),
    listAiMcpConnections(),
    listAiSkills(),
  ])
  return (
    <AiWorkspace
      initialAgents={agents}
      initialModels={textModels.models}
      initialImageConfig={imageConfig}
      initialMcpConnections={mcpConnections}
      initialSkills={skills}
      webSearchAvailable={isWebSearchAvailable()}
      tools={getAgentTools(siteAiAgentRegistry.custom)}
      defaultSystemPrompt={siteAiAgents.article.defaults.systemPrompt}
      masterKeyAvailable={textModels.masterKeyAvailable}
    />
  )
}
