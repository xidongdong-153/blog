import type { ToolSet, UIMessageChunk } from 'ai'
import type { AgentRegistry } from './agent-definition'
import type { AiRunMetadata } from '@/lib/ai-agent'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import {
  APICallError,
  createAgentUIStream,
  createUIMessageStream,
  createUIMessageStreamResponse,
  stepCountIs,
  ToolLoopAgent,
} from 'ai'
import { AI_MAX_OUTPUT_TOKENS, AI_MAX_TOOL_CALLS, AI_RUN_TIMEOUT_MS } from '@/lib/ai-agent'
import { WEB_SEARCH_TOOL_NAME } from '@/lib/ai-capability-tools'
import { db as defaultDb } from '@/server/infra/db/client'
import { listAgentMcpConnections, listAgentSkills } from '@/server/modules/ai/capabilities/capabilities.service'
import { agentErrorText, AiAgentServiceError, safeAgentError } from '@/server/modules/ai/shared/agents.errors'
import { createDefaultTextModel, getReadyTextModelConfig } from '@/server/modules/ai/text-model/text-model.service'
import { capabilityRules, prepareCapabilityTools } from './agent-capability-tools'
import { resolveAiAgent } from './agent-config.service'
import { parseAgentMessages } from './agent-messages'

function guardTools(
  tools: ToolSet,
  limits: ReadonlyMap<string, number | undefined>,
  enabledToolIds: readonly string[],
  runSignal: AbortSignal,
): ToolSet {
  let calls = 0
  const callsByTool = new Map<string, number>()
  const enabled = new Set(enabledToolIds)
  const guardedTools = Object.entries(tools).map(([id, tool]) => {
    const execute = tool.execute
    if (!execute) return [id, tool] as const
    const guardedTool: ToolSet[string] = {
      ...tool,
      execute(input, options) {
        const signal = options.abortSignal ? AbortSignal.any([runSignal, options.abortSignal]) : runSignal
        signal.throwIfAborted()
        if (!enabled.has(id)) throw new AiAgentServiceError('AI_TOOL_DISABLED', '此 Tool 已停用')
        const count = callsByTool.get(id) ?? 0
        const maxCalls = limits.get(id)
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

export async function chatWithAgent<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  agentId: string,
  input: unknown,
  options: { database?: AppDatabase; signal?: AbortSignal; modelConfigId?: string } = {},
): Promise<Response> {
  const database = options.database ?? defaultDb
  if (options.signal?.aborted) throw safeAgentError(options.signal.reason)
  const {
    agent: agentConfig,
    capabilities,
    config,
    mcpConnections,
    skills,
  } = await database.transaction(async (tx) => {
    const resolved = await resolveAiAgent(registry, agentId, tx)
    const model = await getReadyTextModelConfig(options.modelConfigId ?? resolved.agent.modelConfigId, tx)
    const mcpConnections = await listAgentMcpConnections(resolved.agent.mcpConnectionIds, tx)
    const skills = await listAgentSkills(resolved.agent.skillIds, tx)
    return { ...resolved, config: model, mcpConnections, skills }
  })
  const messages = parseAgentMessages(input, capabilities.tools)
  if (!config) throw new AiAgentServiceError('AI_MODEL_NOT_READY', '所选模型不可用，请检查模型配置与连通验证')
  let model: ReturnType<typeof createDefaultTextModel>
  try {
    model = createDefaultTextModel(config, { timeoutMs: AI_RUN_TIMEOUT_MS })
  } catch (error) {
    throw safeAgentError(error)
  }

  const enabled = capabilities.tools.filter(({ id }) => agentConfig.toolIds.includes(id))
  const timeoutMs = Math.max(AI_RUN_TIMEOUT_MS, ...enabled.map(({ runTimeoutMs }) => runTimeoutMs ?? 0))
  const disconnect = new AbortController()
  const signal = AbortSignal.any([
    disconnect.signal,
    AbortSignal.timeout(timeoutMs),
    ...(options.signal ? [options.signal] : []),
  ])
  const onError = (error: unknown) => {
    if (options.signal?.aborted || disconnect.signal.aborted) {
      return agentErrorText(new AiAgentServiceError('AI_RUN_CANCELLED', 'AI 运行已停止', 408))
    }
    const cause = signal.aborted ? signal.reason : error
    if (
      APICallError.isInstance(cause) &&
      (cause.statusCode === 400 || cause.statusCode === 413 || cause.statusCode === 422) &&
      /context_length_exceeded|maximum context length|context window|prompt is too long/i.test(cause.message)
    ) {
      return agentErrorText(new AiAgentServiceError('AI_MODEL_CONTEXT_TOO_LONG', '本轮资料超出所选模型的上下文容量'))
    }
    return agentErrorText(safeAgentError(cause))
  }

  let closeCapabilities: (() => Promise<void>) | undefined
  const chunks = createUIMessageStream({
    async execute({ writer }) {
      signal.throwIfAborted()
      const external = await prepareCapabilityTools(agentConfig, mcpConnections, skills, signal)
      closeCapabilities = external.close
      signal.throwIfAborted()
      const activeToolIds = [...agentConfig.toolIds, ...Object.keys(external.tools)]
      const toolLimits = new Map<string, number | undefined>(enabled.map(({ id, maxCalls }) => [id, maxCalls]))
      toolLimits.set(WEB_SEARCH_TOOL_NAME, 3)
      const metadata: AiRunMetadata = {
        runId: randomUUID(),
        agentId: agentConfig.id,
        modelConfigId: config.id,
        modelId: config.modelId,
        modelRevision: config.revision,
        agentRevision: agentConfig.revision,
        ...(external.warnings.length ? { capabilityWarnings: external.warnings } : {}),
      }
      const tools = guardTools(
        { ...capabilities.createTools({ config, database, signal }), ...external.tools },
        toolLimits,
        activeToolIds,
        signal,
      )
      const skillCatalog = skills.length
        ? `以下 Skill 可按当前任务需要调用 load-skill 读取正文。${JSON.stringify(
            skills.map(({ id, name, description }) => ({ id, name, description })),
          )}`
        : undefined
      const agent = new ToolLoopAgent({
        id: agentConfig.id,
        model,
        instructions: [agentConfig.systemPrompt, capabilities.rules, skillCatalog, capabilityRules]
          .filter(Boolean)
          .join('\n'),
        temperature: agentConfig.temperature ?? undefined,
        tools,
        activeTools: activeToolIds,
        toolCallConcurrency: 1,
        onStepError: external.close,
        onAbort: external.close,
        stopWhen: stepCountIs(AI_MAX_TOOL_CALLS + 1),
        prepareStep: ({ steps }) => {
          const calls = steps.flatMap((step) => step.toolCalls)
          if (calls.length >= AI_MAX_TOOL_CALLS) return { activeTools: [] }
          return {
            activeTools: activeToolIds.filter((id) => {
              const maxCalls = toolLimits.get(id)
              return maxCalls === undefined || calls.filter((call) => call.toolName === id).length < maxCalls
            }),
          }
        },
        maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
        maxRetries: 0,
        providerOptions: { openai: { parallelToolCalls: false }, anthropic: { disableParallelToolUse: true } },
        telemetry: { isEnabled: false },
      })
      const agentStream = await createAgentUIStream({
        agent,
        uiMessages: messages,
        abortSignal: signal,
        sendReasoning: false,
        sendSources: false,
        messageMetadata: ({ part }) => (part.type === 'start' || part.type === 'finish' ? metadata : undefined),
        onEnd: external.close,
        onError,
      })
      writer.merge(agentStream)
    },
    onError(error) {
      void closeCapabilities?.()
      return onError(error)
    },
  })
  const lifecycle = {
    transform(chunk: UIMessageChunk, controller: TransformStreamDefaultController<UIMessageChunk>) {
      controller.enqueue(
        chunk.type === 'abort' && signal.aborted ? { type: 'error', errorText: onError(signal.reason) } : chunk,
      )
    },
    cancel() {
      disconnect.abort()
    },
  }
  return createUIMessageStreamResponse({
    stream: chunks.pipeThrough(new TransformStream(lifecycle)),
    keepAliveMs: 10_000,
    headers: { 'Cache-Control': 'private, no-store, no-transform, max-age=0', 'X-Robots-Tag': 'noindex, nofollow' },
  })
}
