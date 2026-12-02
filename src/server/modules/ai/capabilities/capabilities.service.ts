import type { AiMcpConnectionDto, AiSkillDto } from '@/lib/ai-capabilities'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { decryptCredential, encryptCredential } from '@/server/infra/ai/credential-crypto'
import { inspectMcpConnection } from '@/server/infra/ai/mcp-client'
import { validateAiBaseUrl } from '@/server/infra/ai/summary-model'
import { db as defaultDb } from '@/server/infra/db/client'
import { aiAgentConfigs, aiMcpConnections, aiSkills } from '@/server/infra/db/schema/ai'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'

type McpRow = typeof aiMcpConnections.$inferSelect
type SkillRow = typeof aiSkills.$inferSelect
type CapabilityReader = Pick<AppDatabase, 'select'>
type CapabilityTransaction = Parameters<Parameters<AppDatabase['transaction']>[0]>[0]
type Capability = 'MCP' | 'SKILL'

export interface AiMcpConnectionTarget {
  id: string
  name: string
  endpoint: string
  getBearerToken: () => string | null
}

type McpInput = Pick<AiMcpConnectionDto, 'name' | 'endpoint' | 'enabled'> & { bearerToken?: string | null }
type SkillInput = Pick<AiSkillDto, 'name' | 'description' | 'instructions' | 'enabled'>

function notFound(capability: Capability) {
  return new AiAgentServiceError(
    `AI_${capability}_NOT_FOUND`,
    capability === 'MCP' ? 'MCP 连接不存在' : 'Skill 不存在',
    404,
  )
}

function revisionConflict(capability: Capability) {
  return new AiAgentServiceError(`AI_${capability}_REVISION_CONFLICT`, '配置已发生变化，请重新载入后操作', 409)
}

function credentialUnavailable() {
  return new AiAgentServiceError('AI_MCP_CREDENTIAL_UNAVAILABLE', 'MCP 令牌不可用，请检查加密主密钥或重新填写令牌', 503)
}

async function writeCapability<T>(capability: Capability, write: () => Promise<T>) {
  try {
    return await write()
  } catch (error) {
    if (
      error instanceof Error &&
      /SQLITE_BUSY|SQLITE_LOCKED|TRANSACTION_ACTIVE/.test(`${error.message} ${error.cause}`)
    ) {
      throw revisionConflict(capability)
    }
    throw error
  }
}

function normalizeEndpoint(input: string): string {
  try {
    const url = new URL(validateAiBaseUrl(input))
    if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
      throw new Error('MCP 连接需要 HTTPS')
    }
    return url.href
  } catch {
    throw new AiAgentServiceError(
      'AI_MCP_INVALID_ENDPOINT',
      '请输入有效的 MCP 地址。生产环境使用 HTTPS，地址不包含账号、密码、查询参数或片段',
    )
  }
}

function getEncryptedToken(row: McpRow) {
  const { credentialCiphertext: ciphertext, credentialIv: iv, credentialAuthTag: authTag } = row
  return ciphertext && iv && authTag ? { ciphertext, iv, authTag } : null
}

function encryptedTokenFields(token?: string | null) {
  try {
    const encrypted = token ? encryptCredential(token) : null
    return {
      credentialCiphertext: encrypted?.ciphertext ?? null,
      credentialIv: encrypted?.iv ?? null,
      credentialAuthTag: encrypted?.authTag ?? null,
      credentialMask: encrypted?.mask ?? null,
    }
  } catch {
    throw credentialUnavailable()
  }
}

function toMcpTarget(row: McpRow): AiMcpConnectionTarget {
  return {
    id: row.id,
    name: row.name,
    endpoint: row.endpoint,
    getBearerToken: () => {
      const encrypted = getEncryptedToken(row)
      if (!encrypted) return null
      try {
        return decryptCredential(encrypted)
      } catch {
        throw credentialUnavailable()
      }
    },
  }
}

function toMcpDto(row: McpRow): AiMcpConnectionDto {
  const { id, name, endpoint, enabled, status, checkedAt, tools, revision, updatedAt } = row
  const hasCredential = getEncryptedToken(row) !== null
  return {
    id,
    name,
    endpoint,
    enabled,
    status,
    checkedAt,
    hasCredential,
    credentialMask: hasCredential ? row.credentialMask : null,
    tools,
    revision,
    updatedAt,
  }
}

function toSkillDto(row: SkillRow): AiSkillDto {
  const { id, name, description, instructions, enabled, revision, updatedAt } = row
  return { id, name, description, instructions, enabled, revision, updatedAt }
}

async function requireMcpRow(database: CapabilityReader, id: string) {
  const row = await database.select().from(aiMcpConnections).where(eq(aiMcpConnections.id, id)).get()
  if (!row) throw notFound('MCP')
  return row
}

async function requireSkillRevision(database: CapabilityReader, id: string, revision: number) {
  const row = await database.select({ revision: aiSkills.revision }).from(aiSkills).where(eq(aiSkills.id, id)).get()
  if (!row) throw notFound('SKILL')
  if (row.revision !== revision) throw revisionConflict('SKILL')
}

async function removeAgentBinding(
  transaction: CapabilityTransaction,
  field: 'mcpConnectionIds' | 'skillIds',
  id: string,
) {
  const column = aiAgentConfigs[field]
  await transaction
    .update(aiAgentConfigs)
    .set({
      [field]: sql`(SELECT json_group_array(binding.value) FROM json_each(${column}) AS binding WHERE binding.value != ${id})`,
      revision: sql`${aiAgentConfigs.revision} + 1`,
      updatedAt: new Date().toISOString(),
    })
    .where(sql`EXISTS (SELECT 1 FROM json_each(${column}) AS binding WHERE binding.value = ${id})`)
}

export async function listAiMcpConnections(database: CapabilityReader = defaultDb): Promise<AiMcpConnectionDto[]> {
  const rows = await database
    .select()
    .from(aiMcpConnections)
    .orderBy(asc(aiMcpConnections.createdAt), asc(aiMcpConnections.id))
  return rows.map(toMcpDto)
}

export async function listAiSkills(database: CapabilityReader = defaultDb): Promise<AiSkillDto[]> {
  const rows = await database.select().from(aiSkills).orderBy(asc(aiSkills.createdAt), asc(aiSkills.id))
  return rows.map(toSkillDto)
}

export async function listAgentMcpConnections(
  ids: readonly string[],
  database: CapabilityReader = defaultDb,
): Promise<AiMcpConnectionTarget[]> {
  if (ids.length === 0) return []
  const rows = await database
    .select()
    .from(aiMcpConnections)
    .where(
      and(inArray(aiMcpConnections.id, ids), eq(aiMcpConnections.enabled, true), eq(aiMcpConnections.status, 'ready')),
    )
  const byId = new Map(rows.map((row) => [row.id, toMcpTarget(row)]))
  return ids.flatMap((id) => byId.get(id) ?? [])
}

export async function listAgentSkills(
  ids: readonly string[],
  database: CapabilityReader = defaultDb,
): Promise<AiSkillDto[]> {
  if (ids.length === 0) return []
  const rows = await database
    .select()
    .from(aiSkills)
    .where(and(inArray(aiSkills.id, ids), eq(aiSkills.enabled, true)))
  const byId = new Map(rows.map((row) => [row.id, toSkillDto(row)]))
  return ids.flatMap((id) => byId.get(id) ?? [])
}

export async function createAiMcpConnection(input: McpInput, database: AppDatabase = defaultDb) {
  const now = new Date().toISOString()
  const row = await database
    .insert(aiMcpConnections)
    .values({
      id: randomUUID(),
      name: input.name,
      enabled: input.enabled,
      endpoint: normalizeEndpoint(input.endpoint),
      ...encryptedTokenFields(input.bearerToken),
      revision: 1,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get()
  return toMcpDto(row)
}

export async function updateAiMcpConnection(
  id: string,
  input: McpInput & { revision: number },
  database: AppDatabase = defaultDb,
) {
  const { name, enabled, bearerToken, revision } = input
  const endpoint = normalizeEndpoint(input.endpoint)
  const existing = await requireMcpRow(database, id)
  if (existing.revision !== revision) throw revisionConflict('MCP')
  const moved = endpoint !== existing.endpoint
  if (moved && existing.credentialCiphertext && bearerToken === undefined) {
    throw new AiAgentServiceError('AI_MCP_CREDENTIAL_REQUIRED', '修改 MCP 地址时，请重新填写令牌或选择清除令牌')
  }
  const changedCredential =
    typeof bearerToken === 'string' || (bearerToken === null && existing.credentialCiphertext !== null)
  const row = await writeCapability('MCP', () => {
    return database
      .update(aiMcpConnections)
      .set({
        name,
        enabled,
        endpoint,
        ...(changedCredential ? encryptedTokenFields(bearerToken) : {}),
        ...(moved || changedCredential ? { status: 'needs_check', checkedAt: null, tools: [] } : {}),
        revision: revision + 1,
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(aiMcpConnections.id, id), eq(aiMcpConnections.revision, revision)))
      .returning()
      .get()
  })
  if (!row) throw revisionConflict('MCP')
  return toMcpDto(row)
}

export async function verifyAiMcpConnection(
  id: string,
  revision: number,
  signal: AbortSignal,
  database: AppDatabase = defaultDb,
) {
  const existing = await requireMcpRow(database, id)
  if (existing.revision !== revision) throw revisionConflict('MCP')
  const tools = await inspectMcpConnection(toMcpTarget(existing), signal)
  if (signal.aborted) throw new AiAgentServiceError('AI_MCP_CHECK_CANCELLED', 'MCP 验证已停止', 408)
  const now = new Date().toISOString()
  const row = await writeCapability('MCP', () => {
    return database
      .update(aiMcpConnections)
      .set({ status: 'ready', checkedAt: now, tools, revision: revision + 1, updatedAt: now })
      .where(and(eq(aiMcpConnections.id, id), eq(aiMcpConnections.revision, revision)))
      .returning()
      .get()
  })
  if (!row) throw revisionConflict('MCP')
  return toMcpDto(row)
}

export async function deleteAiMcpConnection(id: string, revision: number, database: AppDatabase = defaultDb) {
  return writeCapability('MCP', () => {
    return database.transaction(async (transaction) => {
      const existing = await requireMcpRow(transaction, id)
      if (existing.revision !== revision) throw revisionConflict('MCP')
      const deleted = await transaction
        .delete(aiMcpConnections)
        .where(and(eq(aiMcpConnections.id, id), eq(aiMcpConnections.revision, revision)))
        .returning({ id: aiMcpConnections.id })
        .get()
      if (!deleted) throw revisionConflict('MCP')
      await removeAgentBinding(transaction, 'mcpConnectionIds', id)
      return deleted
    })
  })
}

export async function createAiSkill(input: SkillInput, database: AppDatabase = defaultDb) {
  const now = new Date().toISOString()
  const row = await database
    .insert(aiSkills)
    .values({ ...input, id: randomUUID(), revision: 1, createdAt: now, updatedAt: now })
    .returning()
    .get()
  return toSkillDto(row)
}

export async function updateAiSkill(
  id: string,
  input: SkillInput & { revision: number },
  database: AppDatabase = defaultDb,
) {
  const { revision, ...fields } = input
  await requireSkillRevision(database, id, revision)
  const row = await writeCapability('SKILL', () => {
    return database
      .update(aiSkills)
      .set({ ...fields, revision: revision + 1, updatedAt: new Date().toISOString() })
      .where(and(eq(aiSkills.id, id), eq(aiSkills.revision, revision)))
      .returning()
      .get()
  })
  if (!row) throw revisionConflict('SKILL')
  return toSkillDto(row)
}

export async function deleteAiSkill(id: string, revision: number, database: AppDatabase = defaultDb) {
  return writeCapability('SKILL', () => {
    return database.transaction(async (transaction) => {
      await requireSkillRevision(transaction, id, revision)
      const deleted = await transaction
        .delete(aiSkills)
        .where(and(eq(aiSkills.id, id), eq(aiSkills.revision, revision)))
        .returning({ id: aiSkills.id })
        .get()
      if (!deleted) throw revisionConflict('SKILL')
      await removeAgentBinding(transaction, 'skillIds', id)
      return deleted
    })
  })
}
