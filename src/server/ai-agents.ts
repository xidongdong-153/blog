import { articleAgentDefinition } from './modules/posts/agent/article.agent'

export const siteAiAgents = { article: articleAgentDefinition }

export const siteAiAgentRegistry = {
  builtIns: Object.values(siteAiAgents),
  custom: articleAgentDefinition,
}
