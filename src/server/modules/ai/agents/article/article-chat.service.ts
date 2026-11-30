import type { AiRunMetadata } from '@/lib/ai-agent'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { createAgentUIStreamResponse, stepCountIs, ToolLoopAgent } from 'ai'
import {
  AI_AGENT_ID,
  AI_IMAGE_RUN_TIMEOUT_MS,
  AI_MAX_IMAGE_TOOL_CALLS,
  AI_MAX_TOOL_CALLS,
  AI_RUN_TIMEOUT_MS,
} from '@/lib/ai-agent'
import { createRestrictedFetch, createSummaryModel } from '@/server/infra/ai/summary-model'
import { db as defaultDb } from '@/server/infra/db/client'
import { agentErrorText, AiAgentServiceError, safeAgentError } from '@/server/modules/ai/shared/agents.errors'
import { getReadySummaryConfig } from '@/server/modules/ai/text-model/summary-config.service'
import { createArticleTools } from '@/server/modules/ai/tools/tools.registry'
import { getAiAgents } from './article-config.service'
import { ARTICLE_AGENT_RULES } from './article.agent'
import { parseAgentMessages } from './article.messages'

export async function chatWithArticleAgent(
  input: unknown,
  options: { database?: AppDatabase; signal?: AbortSignal } = {},
): Promise<Response> {
  const messages = parseAgentMessages(input)
  const database = options.database ?? defaultDb
  options.signal?.throwIfAborted()
  const [[articleAgent], config] = await Promise.all([getAiAgents(database), getReadySummaryConfig(database)])
  const timeoutMs = articleAgent.toolIds.includes('generate-image') ? AI_IMAGE_RUN_TIMEOUT_MS : AI_RUN_TIMEOUT_MS
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal
  signal.throwIfAborted()
  if (!config) throw new AiAgentServiceError('AI_MODEL_NOT_READY', '请先在模型配置中保存并启用模型')
  const metadata: AiRunMetadata = {
    runId: randomUUID(),
    modelId: config.modelId,
    modelRevision: config.revision ?? 0,
    agentRevision: articleAgent.revision,
  }
  try {
    const tools = createArticleTools({ config, database, enabledToolIds: articleAgent.toolIds, signal })
    const agent = new ToolLoopAgent({
      id: AI_AGENT_ID,
      model: createSummaryModel({
        protocol: config.protocol,
        baseURL: config.baseUrl,
        modelId: config.modelId,
        apiKey: config.apiKey,
        fetch: createRestrictedFetch({ timeoutMs: AI_RUN_TIMEOUT_MS }),
      }),
      instructions: `${articleAgent.systemPrompt}\n${ARTICLE_AGENT_RULES}`,
      tools,
      activeTools: articleAgent.toolIds,
      toolCallConcurrency: 1,
      stopWhen: stepCountIs(AI_MAX_TOOL_CALLS + 1),
      prepareStep: ({ steps }) => {
        const calls = steps.flatMap((step) => step.toolCalls)
        if (calls.length >= AI_MAX_TOOL_CALLS) return { activeTools: [] }
        const imageCalls = calls.filter((call) => call.toolName === 'generate-image')
        return {
          activeTools:
            imageCalls.length >= AI_MAX_IMAGE_TOOL_CALLS
              ? articleAgent.toolIds.filter((id) => id !== 'generate-image')
              : articleAgent.toolIds,
        }
      },
      maxOutputTokens: 4000,
      maxRetries: 0,
      providerOptions: { openai: { parallelToolCalls: false }, anthropic: { disableParallelToolUse: true } },
      telemetry: { isEnabled: false },
    })
    return await createAgentUIStreamResponse({
      agent,
      uiMessages: messages,
      abortSignal: signal,
      timeout: { totalMs: timeoutMs },
      sendReasoning: false,
      sendSources: false,
      messageMetadata: () => metadata,
      onError: (error) => agentErrorText(signal.aborted ? signal.reason : error),
      headers: { 'Cache-Control': 'private, no-store, max-age=0', 'X-Robots-Tag': 'noindex, nofollow' },
    })
  } catch (error) {
    throw safeAgentError(signal.aborted ? signal.reason : error)
  }
}
