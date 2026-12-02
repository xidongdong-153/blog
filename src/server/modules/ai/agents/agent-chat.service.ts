import type { ToolSet } from 'ai'
import type { AgentDefinition, AgentToolDefinition } from './agent-definition'
import type { AiRunMetadata } from '@/lib/ai-agent'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { createAgentUIStreamResponse, stepCountIs, ToolLoopAgent } from 'ai'
import { AI_MAX_TOOL_CALLS, AI_RUN_TIMEOUT_MS } from '@/lib/ai-agent'
import { db as defaultDb } from '@/server/infra/db/client'
import { agentErrorText, AiAgentServiceError, safeAgentError } from '@/server/modules/ai/shared/agents.errors'
import { createDefaultTextModel, getReadySummaryConfig } from '@/server/modules/ai/text-model/text-model.service'
import { getAiAgent } from './agent-config.service'
import { parseAgentMessages } from './agent-messages'

function guardTools(
  tools: ToolSet,
  definitions: readonly AgentToolDefinition[],
  enabledToolIds: readonly string[],
  runSignal: AbortSignal,
): ToolSet {
  let calls = 0
  const callsByTool = new Map<string, number>()
  const enabled = new Set(enabledToolIds)
  const guardedTools = definitions.map(({ id, maxCalls }) => {
    const tool = tools[id]
    const execute = tool.execute
    if (!execute) return [id, tool] as const
    const guardedTool: ToolSet[string] = {
      ...tool,
      execute(input, options) {
        const signal = options.abortSignal ? AbortSignal.any([runSignal, options.abortSignal]) : runSignal
        signal.throwIfAborted()
        if (!enabled.has(id)) throw new AiAgentServiceError('AI_TOOL_DISABLED', '此 Tool 已停用')
        const count = callsByTool.get(id) ?? 0
        if (calls >= AI_MAX_TOOL_CALLS || (maxCalls !== undefined && count >= maxCalls))
          throw new AiAgentServiceError('AI_TOOL_LIMIT', '本轮 Tool 调用已达上限，请开启下一轮对话')
        calls++
        callsByTool.set(id, count + 1)
        return execute(input, { ...options, abortSignal: signal })
      },
    }
    return [id, guardedTool] as const
  })
  return Object.fromEntries(guardedTools)
}

export async function chatWithAgent(
  definition: AgentDefinition,
  input: unknown,
  options: { database?: AppDatabase; signal?: AbortSignal } = {},
): Promise<Response> {
  const messages = parseAgentMessages(input, definition.tools)
  const database = options.database ?? defaultDb
  if (options.signal?.aborted) throw safeAgentError(options.signal.reason)
  const [agentConfig, config] = await Promise.all([getAiAgent(definition, database), getReadySummaryConfig(database)])
  const enabled = definition.tools.filter(({ id }) => agentConfig.toolIds.includes(id))
  const timeoutMs = Math.max(AI_RUN_TIMEOUT_MS, ...enabled.map(({ runTimeoutMs }) => runTimeoutMs ?? 0))
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal
  try {
    signal.throwIfAborted()
    if (!config) throw new AiAgentServiceError('AI_MODEL_NOT_READY', '请先在模型配置中保存并启用模型')
    const metadata: AiRunMetadata = {
      runId: randomUUID(),
      modelId: config.modelId,
      modelRevision: config.revision ?? 0,
      agentRevision: agentConfig.revision,
    }
    const tools = guardTools(
      definition.createTools({ config, database, signal }),
      definition.tools,
      agentConfig.toolIds,
      signal,
    )
    const agent = new ToolLoopAgent({
      id: agentConfig.id,
      model: createDefaultTextModel(config, { timeoutMs: AI_RUN_TIMEOUT_MS }),
      instructions: definition.rules ? `${agentConfig.systemPrompt}\n${definition.rules}` : agentConfig.systemPrompt,
      tools,
      activeTools: agentConfig.toolIds,
      toolCallConcurrency: 1,
      stopWhen: stepCountIs(AI_MAX_TOOL_CALLS + 1),
      prepareStep: ({ steps }) => {
        const calls = steps.flatMap((step) => step.toolCalls)
        if (calls.length >= AI_MAX_TOOL_CALLS) return { activeTools: [] }
        const exhausted = enabled
          .filter(
            ({ id, maxCalls }) =>
              maxCalls !== undefined && calls.filter((call) => call.toolName === id).length >= maxCalls,
          )
          .map(({ id }) => id)
        return { activeTools: agentConfig.toolIds.filter((id) => !exhausted.includes(id)) }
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
      onError: (error) => agentErrorText(safeAgentError(signal.aborted ? signal.reason : error)),
      headers: { 'Cache-Control': 'private, no-store, max-age=0', 'X-Robots-Tag': 'noindex, nofollow' },
    })
  } catch (error) {
    throw safeAgentError(signal.aborted ? signal.reason : error)
  }
}
