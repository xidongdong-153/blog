import type { AgentCapabilities, AgentDefinition, AgentRegistry } from './agent-definition'
import type { AiAgentDto, AiAgentFields } from '@/lib/ai-agent'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod/v3'
import { aiAgentRevisionSchema, createAiAgentFieldsSchema, MAX_AI_AGENT_NAME_LENGTH } from '@/lib/ai-agent'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiAgentConfigs, aiMcpConnections, aiSkills, aiSummaryConfig } from '@/server/infra/db/schema/ai'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { findBuiltInAgent } from './agent-definition'

type AgentRow = typeof aiAgentConfigs.$inferSelect
type AgentTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0]
type AgentReader = Pick<AppDatabase, 'select'>

function agentNotFound() {
  return new AiAgentServiceError('AI_AGENT_NOT_FOUND', 'Agent 不存在', 404)
}

function revisionConflict() {
  return new AiAgentServiceError('AI_REVISION_CONFLICT', 'Agent 已在其他页面修改，请重新载入后操作', 409)
}

function invalidConfig() {
  return new AiAgentServiceError('AI_INVALID_CONFIG', 'Agent 配置无效，请检查名称、提示词、模型和工具选项')
}

function compatibleAgentFieldsSchema<ToolId extends string>(toolIds: readonly ToolId[]) {
  return createAiAgentFieldsSchema(toolIds).partial({ webSearchEnabled: true, mcpConnectionIds: true, skillIds: true })
}

function restrictTools<ToolId extends string>(toolIds: string[], capabilities: AgentCapabilities<ToolId>): ToolId[] {
  const knownTools = new Set<string>(capabilities.tools.map(({ id }) => id))
  return [...new Set(toolIds)].filter((id): id is ToolId => knownTools.has(id))
}

function toStoredAgent<ToolId extends string>(
  row: AgentRow,
  capabilities: AgentCapabilities<ToolId>,
  definition?: AgentDefinition<ToolId>,
): AiAgentDto<ToolId> {
  return {
    id: row.id,
    name: definition?.defaults.name ?? row.name,
    description: row.description,
    isBuiltIn: definition !== undefined,
    avatar: definition?.defaults.avatar ?? '',
    modelConfigId: row.modelConfigId,
    temperature: row.temperature,
    systemPrompt: row.systemPrompt,
    toolIds: restrictTools(row.toolIds, capabilities),
    webSearchEnabled: row.webSearchEnabled,
    mcpConnectionIds: row.mcpConnectionIds,
    skillIds: row.skillIds,
    revision: row.revision,
    updatedAt: row.updatedAt,
  }
}

function builtInAgent<ToolId extends string>(definition: AgentDefinition<ToolId>, row?: AgentRow): AiAgentDto<ToolId> {
  if (row) return toStoredAgent(row, definition, definition)
  const { defaults } = definition
  return {
    ...defaults,
    toolIds: [...defaults.toolIds],
    mcpConnectionIds: [...defaults.mcpConnectionIds],
    skillIds: [...defaults.skillIds],
  }
}

function fieldsOf<ToolId extends string>(agent: AiAgentDto<ToolId>): AiAgentFields<ToolId> {
  const {
    name,
    description,
    modelConfigId,
    temperature,
    systemPrompt,
    toolIds,
    webSearchEnabled,
    mcpConnectionIds,
    skillIds,
  } = agent
  return {
    name,
    description,
    modelConfigId,
    temperature,
    systemPrompt,
    toolIds,
    webSearchEnabled,
    mcpConnectionIds,
    skillIds,
  }
}

export async function listAiAgents<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  database: AgentReader = defaultDb,
): Promise<AiAgentDto<ToolId>[]> {
  const rows = await database
    .select()
    .from(aiAgentConfigs)
    .orderBy(asc(aiAgentConfigs.createdAt), asc(aiAgentConfigs.id))
  const stored = new Map(rows.map((row) => [row.id, row]))
  const builtIns = registry.builtIns.map((definition) => builtInAgent(definition, stored.get(definition.defaults.id)))
  const builtInIds = new Set(builtIns.map(({ id }) => id))
  const custom = rows
    .filter((row) => !row.isBuiltIn && !builtInIds.has(row.id))
    .map((row) => toStoredAgent(row, registry.custom))
  return [...builtIns, ...custom]
}

export async function resolveAiAgent<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  id: string,
  database: AgentReader = defaultDb,
): Promise<{ agent: AiAgentDto<ToolId>; capabilities: AgentCapabilities<ToolId> }> {
  const definition = findBuiltInAgent(registry, id)
  const row = await database
    .select()
    .from(aiAgentConfigs)
    .where(eq(aiAgentConfigs.id, definition?.defaults.id ?? id))
    .get()
  if (definition) return { agent: builtInAgent(definition, row), capabilities: definition }
  if (!row || row.isBuiltIn) throw agentNotFound()
  return { agent: toStoredAgent(row, registry.custom), capabilities: registry.custom }
}

async function mutateAgent<T>(database: AppDatabase, mutation: (tx: AgentTransaction) => Promise<T>): Promise<T> {
  try {
    return await database.transaction(mutation)
  } catch (error) {
    if (
      error instanceof Error &&
      /SQLITE_BUSY|SQLITE_LOCKED|TRANSACTION_ACTIVE/.test(`${error.message} ${String(error.cause)}`)
    ) {
      throw revisionConflict()
    }
    throw error
  }
}

async function writeAgent<ToolId extends string>(database: AgentTransaction, agent: AiAgentDto<ToolId>) {
  const { id, modelConfigId, isBuiltIn, revision } = agent
  if (modelConfigId !== null) {
    const model = await database
      .select({ id: aiSummaryConfig.id })
      .from(aiSummaryConfig)
      .where(eq(aiSummaryConfig.id, modelConfigId))
      .get()
    if (!model) throw new AiAgentServiceError('AI_AGENT_MODEL_NOT_FOUND', '绑定的模型已不存在，请重新选择', 409)
  }
  if (agent.mcpConnectionIds.length > 0) {
    const connections = await database
      .select({ id: aiMcpConnections.id })
      .from(aiMcpConnections)
      .where(sql`${aiMcpConnections.id} IN (SELECT value FROM json_each(${JSON.stringify(agent.mcpConnectionIds)}))`)
    if (connections.length !== agent.mcpConnectionIds.length) {
      throw new AiAgentServiceError('AI_AGENT_MCP_NOT_FOUND', 'Agent 绑定的 MCP 连接已不存在，请重新选择', 409)
    }
  }
  if (agent.skillIds.length > 0) {
    const skills = await database.select({ id: aiSkills.id }).from(aiSkills).where(inArray(aiSkills.id, agent.skillIds))
    if (skills.length !== agent.skillIds.length) {
      throw new AiAgentServiceError('AI_AGENT_SKILL_NOT_FOUND', 'Agent 绑定的 Skill 已不存在，请重新选择', 409)
    }
  }
  const now = new Date().toISOString()
  const values = { ...fieldsOf(agent), revision: revision + 1, updatedAt: now }
  const row =
    revision === 0
      ? await database
          .insert(aiAgentConfigs)
          .values({ ...values, id, isBuiltIn, createdAt: now })
          .onConflictDoNothing()
          .returning({ id: aiAgentConfigs.id })
          .get()
      : await database
          .update(aiAgentConfigs)
          .set(values)
          .where(and(eq(aiAgentConfigs.id, id), eq(aiAgentConfigs.revision, revision)))
          .returning({ id: aiAgentConfigs.id })
          .get()
  if (!row) throw revisionConflict()
  return { ...agent, ...values }
}

function newCustomAgent<ToolId extends string>(fields: AiAgentFields<ToolId>): AiAgentDto<ToolId> {
  return { ...fields, id: randomUUID(), isBuiltIn: false, avatar: '', revision: 0, updatedAt: null }
}

export async function createAiAgent<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  input: unknown,
  database: AppDatabase = defaultDb,
) {
  const parsed = compatibleAgentFieldsSchema(registry.custom.tools.map(({ id }) => id)).safeParse(input)
  if (!parsed.success) throw invalidConfig()
  const agent = newCustomAgent({
    ...parsed.data,
    webSearchEnabled: parsed.data.webSearchEnabled ?? false,
    mcpConnectionIds: parsed.data.mcpConnectionIds ?? [],
    skillIds: parsed.data.skillIds ?? [],
  })
  return mutateAgent(database, (tx) => writeAgent(tx, agent))
}

export async function saveAiAgent<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  id: string,
  input: unknown,
  database: AppDatabase = defaultDb,
) {
  return mutateAgent(database, async (tx) => {
    const { agent, capabilities } = await resolveAiAgent(registry, id, tx)
    const fieldsSchema = compatibleAgentFieldsSchema(capabilities.tools.map(({ id }) => id))
    const parsed = fieldsSchema.extend(aiAgentRevisionSchema.shape).safeParse(input)
    if (parsed.success) {
      if (parsed.data.revision !== agent.revision) throw revisionConflict()
      if (agent.isBuiltIn && parsed.data.name !== agent.name) {
        throw new AiAgentServiceError('AI_AGENT_NAME_LOCKED', '内置 Agent 名称不可修改')
      }
      const { webSearchEnabled, mcpConnectionIds, skillIds, ...fields } = parsed.data
      return writeAgent(tx, {
        ...agent,
        ...fields,
        webSearchEnabled: webSearchEnabled ?? agent.webSearchEnabled,
        mcpConnectionIds: mcpConnectionIds ?? agent.mcpConnectionIds,
        skillIds: skillIds ?? agent.skillIds,
      })
    }

    if (!agent.isBuiltIn) throw invalidConfig()
    // 旧文章 Agent 请求中的 default 表示跟随全局默认。
    const legacy = fieldsSchema
      .pick({ systemPrompt: true, toolIds: true })
      .extend({ ...aiAgentRevisionSchema.shape, modelConfigId: z.literal('default') })
      .safeParse(input)
    if (!legacy.success) throw invalidConfig()
    if (legacy.data.revision !== agent.revision) throw revisionConflict()
    const { systemPrompt, toolIds } = legacy.data
    const saved = await writeAgent(tx, { ...agent, modelConfigId: null, systemPrompt, toolIds })
    return { ...saved, modelConfigId: legacy.data.modelConfigId }
  })
}

function expectedRevision(input: unknown): number {
  const parsed = aiAgentRevisionSchema.safeParse(input)
  if (!parsed.success) throw invalidConfig()
  return parsed.data.revision
}

export async function copyAiAgent<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  id: string,
  input: unknown,
  database: AppDatabase = defaultDb,
) {
  const revision = expectedRevision(input)
  return mutateAgent(database, async (tx) => {
    const { agent } = await resolveAiAgent(registry, id, tx)
    if (agent.revision !== revision) throw revisionConflict()
    const suffix = '（副本）'
    const baseName = agent.name
      .slice(0, MAX_AI_AGENT_NAME_LENGTH - suffix.length)
      .replace(/\p{Surrogate}$/u, '')
      .trimEnd()
    const fields = fieldsOf(agent)
    return writeAgent(
      tx,
      newCustomAgent({
        ...fields,
        name: `${baseName}${suffix}`,
        toolIds: restrictTools(fields.toolIds, registry.custom),
      }),
    )
  })
}

export async function resetAiAgent<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  id: string,
  input: unknown,
  database: AppDatabase = defaultDb,
) {
  const revision = expectedRevision(input)
  const definition = findBuiltInAgent(registry, id)
  return mutateAgent(database, async (tx) => {
    const { agent } = await resolveAiAgent(registry, id, tx)
    if (!definition) throw new AiAgentServiceError('AI_AGENT_RESET_FORBIDDEN', '只有内置 Agent 可以恢复默认配置', 403)
    if (agent.revision !== revision) throw revisionConflict()
    return writeAgent(tx, { ...builtInAgent(definition), revision })
  })
}

export async function deleteAiAgent<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  id: string,
  input: unknown,
  database: AppDatabase = defaultDb,
) {
  const revision = expectedRevision(input)
  return mutateAgent(database, async (tx) => {
    const { agent } = await resolveAiAgent(registry, id, tx)
    if (agent.isBuiltIn) throw new AiAgentServiceError('AI_AGENT_DELETE_FORBIDDEN', '内置 Agent 不可删除', 403)
    if (agent.revision !== revision) throw revisionConflict()
    const deleted = await tx
      .delete(aiAgentConfigs)
      .where(and(eq(aiAgentConfigs.id, agent.id), eq(aiAgentConfigs.revision, revision)))
      .returning({ id: aiAgentConfigs.id })
      .get()
    if (!deleted) throw revisionConflict()
    return deleted
  })
}
