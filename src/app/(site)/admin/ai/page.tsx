import type { Metadata } from 'next'
import { AiWorkspace } from '@/app/(site)/_components/admin/ai/ai-workspace'
import { AiThemeProvider } from '@/app/(site)/_components/admin/ui/ai-theme-provider'
import { getAiAgents } from '@/server/modules/ai/agents/article/article-config.service'
import { ARTICLE_AGENT } from '@/server/modules/ai/agents/article/article.agent'
import { getAiImageConfig } from '@/server/modules/ai/images/images.service'
import { getAiSummaryConfig, isAiMasterKeyAvailable } from '@/server/modules/ai/text-model/summary-config.service'
import { getAiTools } from '@/server/modules/ai/tools/tools.registry'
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
