import type { AiAgentConfigRecord } from './agent-config.repository'
import type { AgentCapabilities, AgentDefinition, AgentRegistry } from './agent-definition'
import type { AiAgentDto, AiAgentFields } from '@/lib/ai-agent'
import type { AppDatabase, AppTransaction, DbExecutor } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { aiAgentRevisionSchema, createAiAgentFieldsSchema, MAX_AI_AGENT_NAME_LENGTH } from '@/lib/ai-agent'
import { db as defaultDb } from '@/server/infra/db/client'
import { isDatabaseBusyError } from '@/server/infra/db/errors'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'
import { listExistingMcpConnectionIds, listExistingSkillIds } from '../capabilities/capabilities.repository'
import { findTextModelIdById } from '../text-model/summary-config.repository'
import {
  deleteAgentConfigByRevision,
  findAgentConfigById,
  insertAgentConfigIfAvailable,
  listAgentConfigRecords,
  updateAgentConfigByRevision,
} from './agent-config.repository'
import { findBuiltInAgent } from './agent-definition'

function agentNotFound() {
  return new AiAgentServiceError('AI_AGENT_NOT_FOUND', 'Agent 不存在', 404)
}

function revisionConflict() {
  return new AiAgentServiceError('AI_REVISION_CONFLICT', 'Agent 已在其他页面修改，请重新载入后操作', 409)
}

function invalidConfig() {
  return new AiAgentServiceError('AI_INVALID_CONFIG', 'Agent 配置无效，请检查名称、提示词、模型和工具选项')
}

function restrictTools<ToolId extends string>(toolIds: string[], capabilities: AgentCapabilities<ToolId>): ToolId[] {
  const knownTools = new Set<string>(capabilities.tools.map(({ id }) => id))
  return [...new Set(toolIds)].filter((id): id is ToolId => knownTools.has(id))
}

function toStoredAgent<ToolId extends string>(
  row: AiAgentConfigRecord,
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

function builtInAgent<ToolId extends string>(
  definition: AgentDefinition<ToolId>,
  row?: AiAgentConfigRecord,
): AiAgentDto<ToolId> {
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
  database: DbExecutor = defaultDb,
): Promise<AiAgentDto<ToolId>[]> {
  const rows = await listAgentConfigRecords(database)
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
  database: DbExecutor = defaultDb,
): Promise<{ agent: AiAgentDto<ToolId>; capabilities: AgentCapabilities<ToolId> }> {
  const definition = findBuiltInAgent(registry, id)
  const row = await findAgentConfigById(definition?.defaults.id ?? id, database)
  if (definition) return { agent: builtInAgent(definition, row), capabilities: definition }
  if (!row || row.isBuiltIn) throw agentNotFound()
  return { agent: toStoredAgent(row, registry.custom), capabilities: registry.custom }
}

async function mutateAgent<T>(database: AppDatabase, mutation: (tx: AppTransaction) => Promise<T>): Promise<T> {
  try {
    return await database.transaction(mutation)
  } catch (error) {
    if (isDatabaseBusyError(error)) {
      throw revisionConflict()
    }
    throw error
  }
}

async function writeAgent<ToolId extends string>(database: AppTransaction, agent: AiAgentDto<ToolId>) {
  const { id, modelConfigId, isBuiltIn, revision } = agent
  if (modelConfigId !== null) {
    const existingModelId = await findTextModelIdById(modelConfigId, database)
    if (!existingModelId) {
      throw new AiAgentServiceError('AI_AGENT_MODEL_NOT_FOUND', '绑定的模型已不存在，请重新选择', 409)
    }
  }
  if (agent.mcpConnectionIds.length > 0) {
    const existingConnectionIds = await listExistingMcpConnectionIds(agent.mcpConnectionIds, database)
    if (existingConnectionIds.length !== agent.mcpConnectionIds.length) {
      throw new AiAgentServiceError('AI_AGENT_MCP_NOT_FOUND', 'Agent 绑定的 MCP 连接已不存在，请重新选择', 409)
    }
  }
  if (agent.skillIds.length > 0) {
    const existingSkillIds = await listExistingSkillIds(agent.skillIds, database)
    if (existingSkillIds.length !== agent.skillIds.length) {
      throw new AiAgentServiceError('AI_AGENT_SKILL_NOT_FOUND', 'Agent 绑定的 Skill 已不存在，请重新选择', 409)
    }
  }
  const now = new Date().toISOString()
  const values = { ...fieldsOf(agent), revision: revision + 1, updatedAt: now }
  const row =
    revision === 0
      ? await insertAgentConfigIfAvailable({ ...values, id, isBuiltIn, createdAt: now }, database)
      : await updateAgentConfigByRevision({ id, revision, patch: values }, database)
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
  const parsed = createAiAgentFieldsSchema(registry.custom.tools.map(({ id }) => id)).safeParse(input)
  if (!parsed.success) throw invalidConfig()
  return mutateAgent(database, (tx) => writeAgent(tx, newCustomAgent(parsed.data)))
}

export async function saveAiAgent<ToolId extends string>(
  registry: AgentRegistry<ToolId>,
  id: string,
  input: unknown,
  database: AppDatabase = defaultDb,
) {
  return mutateAgent(database, async (tx) => {
    const { agent, capabilities } = await resolveAiAgent(registry, id, tx)
    const fieldsSchema = createAiAgentFieldsSchema(capabilities.tools.map(({ id }) => id))
    const parsed = fieldsSchema.extend(aiAgentRevisionSchema.shape).safeParse(input)
    if (!parsed.success) throw invalidConfig()
    if (parsed.data.revision !== agent.revision) throw revisionConflict()
    if (agent.isBuiltIn && parsed.data.name !== agent.name) {
      throw new AiAgentServiceError('AI_AGENT_NAME_LOCKED', '内置 Agent 名称不可修改')
    }
    return writeAgent(tx, { ...agent, ...parsed.data })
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
    const deleted = await deleteAgentConfigByRevision(agent.id, revision, tx)
    if (!deleted) throw revisionConflict()
    return deleted
  })
}
