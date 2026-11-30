import type { AiAgentDto, AiRunMetadata } from '@/lib/ai-agent'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { createAgentUIStreamResponse, stepCountIs, ToolLoopAgent } from 'ai'
import { and, eq } from 'drizzle-orm'
import {
  AI_AGENT_ID,
  AI_IMAGE_RUN_TIMEOUT_MS,
  AI_MAX_IMAGE_TOOL_CALLS,
  AI_MAX_TOOL_CALLS,
  AI_RUN_TIMEOUT_MS,
  aiAgentConfigInputSchema,
} from '@/lib/ai-agent'
import { createRestrictedFetch, createSummaryModel } from '@/server/infra/ai/summary-model'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiAgentConfigs } from '@/server/infra/db/schema/ai'
import { agentErrorText, AiAgentServiceError, safeAgentError } from './agents.errors'
import { parseAgentMessages } from './agents.messages'
import { ARTICLE_AGENT, ARTICLE_AGENT_RULES } from './agents.registry'
import { getReadySummaryConfig } from './summary-config.service'
import { createArticleTools } from './tools.registry'

function toAgent(row?: typeof aiAgentConfigs.$inferSelect): AiAgentDto {
  if (!row) return { ...ARTICLE_AGENT, toolIds: [...ARTICLE_AGENT.toolIds] }
  const config = aiAgentConfigInputSchema.parse({
    revision: row.revision,
    modelConfigId: row.modelConfigId,
    systemPrompt: row.systemPrompt,
    toolIds: row.toolIds,
  })
  return { ...ARTICLE_AGENT, ...config, updatedAt: row.updatedAt }
}

export async function getAiAgents(database: AppDatabase = defaultDb): Promise<AiAgentDto[]> {
  const [row] = await database.select().from(aiAgentConfigs).where(eq(aiAgentConfigs.id, AI_AGENT_ID)).limit(1)
  return [toAgent(row)]
}

export async function saveArticleAgent(input: unknown, database: AppDatabase = defaultDb): Promise<AiAgentDto> {
  const parsed = aiAgentConfigInputSchema.safeParse(input)
  if (!parsed.success)
    throw new AiAgentServiceError('AI_INVALID_CONFIG', 'Agent 配置无效，请检查提示词、模型和 Tool 选项')
  const { revision, ...config } = parsed.data
  const now = new Date().toISOString()
  let row: typeof aiAgentConfigs.$inferSelect | undefined
  try {
    if (revision === 0) {
      ;[row] = await database
        .insert(aiAgentConfigs)
        .values({
          id: AI_AGENT_ID,
          ...config,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning()
    } else {
      ;[row] = await database
        .update(aiAgentConfigs)
        .set({
          ...config,
          revision: revision + 1,
          updatedAt: now,
        })
        .where(and(eq(aiAgentConfigs.id, AI_AGENT_ID), eq(aiAgentConfigs.revision, revision)))
        .returning()
    }
  } catch (error) {
    if (
      error instanceof Error &&
      /SQLITE_BUSY|SQLITE_LOCKED|TRANSACTION_ACTIVE/.test(`${error.message} ${String(error.cause)}`)
    ) {
      throw new AiAgentServiceError('AI_REVISION_CONFLICT', 'Agent 正在被修改，请稍后重试', 409)
    }
    throw error
  }
  if (!row) throw new AiAgentServiceError('AI_REVISION_CONFLICT', 'Agent 已在其他页面修改，请重新载入后保存', 409)
  return toAgent(row)
}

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
