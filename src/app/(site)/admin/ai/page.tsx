import type { Metadata } from 'next'
import { AiWorkspace } from '@/app/(site)/_components/admin/ai/ai-workspace'
import { AiThemeProvider } from '@/app/(site)/_components/admin/ui/ai-theme-provider'
import { ARTICLE_AGENT } from '@/server/modules/ai/agents.registry'
import { getAiAgents } from '@/server/modules/ai/agents.service'
import { getAiImageConfig } from '@/server/modules/ai/images.service'
import { getAiSummaryConfig, isAiMasterKeyAvailable } from '@/server/modules/ai/summary-config.service'
import { getAiTools } from '@/server/modules/ai/tools.registry'
import { requirePostAdmin } from '@/server/modules/posts/posts-admin'

export const metadata: Metadata = { title: 'AI' }

/** 站长 AI 工作区，首屏并行读取安全配置与内置角色。 */
export default async function AiPage() {
  await requirePostAdmin()
  const [agents, modelConfig, imageConfig] = await Promise.all([
    getAiAgents(),
    getAiSummaryConfig(),
    getAiImageConfig(),
  ])
  return (
    <AiThemeProvider>
      <AiWorkspace
        initialAgents={agents}
        initialModelConfig={modelConfig}
        initialImageConfig={imageConfig}
        tools={getAiTools()}
        defaultSystemPrompt={ARTICLE_AGENT.systemPrompt}
        masterKeyAvailable={isAiMasterKeyAvailable()}
      />
    </AiThemeProvider>
  )
}
