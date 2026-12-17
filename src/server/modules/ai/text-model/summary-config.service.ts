import type {
  AiTextModelDto,
  AiTextModelListDto,
  DeleteAiTextModelInput,
  GetAvailableTextModelsInput,
  SaveAiTextModelInput,
  SetAiTextModelDefaultInput,
  UpdateAiTextModelInput,
} from './summary-config.types'
import type { SummaryProtocol } from '@/server/infra/ai/types'
import type { AppDatabase, AppTransaction, DbExecutor } from '@/server/infra/db/client'
import type { AiSummaryConfigRecord } from '@/server/infra/db/schema/ai'
import { randomUUID } from 'node:crypto'
import { AI_AGENT_ID, AI_AGENT_NAME } from '@/lib/ai-article-agent'
import {
  CredentialCryptoError,
  decryptCredential,
  encryptCredential,
  getMasterKey,
  isMasterKeyConfigured,
} from '@/server/infra/ai/credential-crypto'
import {
  fetchUpstreamModels,
  SummaryModelError,
  testSummaryModelConnection,
  validateAiBaseUrlAsync,
} from '@/server/infra/ai/summary-model'
import { isSupportedProtocol } from '@/server/infra/ai/types'
import { db as defaultDb } from '@/server/infra/db/client'
import { isDatabaseBusyError } from '@/server/infra/db/errors'
import { clearAgentModelConfigReferences, listAgentModelBindings } from '../agents/agent-config.repository'
import {
  deleteTextModelRecordById,
  findTextModelRecordByIdOrDefault,
  hasAnyTextModelRecord,
  insertTextModelRecord,
  listTextModelRecords,
  updateTextModelRecordByRevision,
} from './summary-config.repository'

type AiConfigErrorCode =
  | 'CONFIG_NOT_FOUND'
  | 'INVALID_INPUT'
  | 'NO_CREDENTIAL'
  | 'REVISION_CONFLICT'
  | 'CRYPTO_ERROR'
  | 'CHECK_FAILED'
  | 'UPSTREAM_ERROR'
  | 'NOT_READY'
  | 'REPLACEMENT_REQUIRED'
  | 'CONFIRMATION_REQUIRED'

export class AiSummaryConfigError extends Error {
  constructor(
    readonly code: AiConfigErrorCode,
    message: string,
    readonly statusCode = 400,
  ) {
    super(message)
    this.name = 'AiSummaryConfigError'
  }
}

export interface ReadySummaryConfig {
  revision?: number
  protocol: SummaryProtocol
  baseUrl: string
  modelId: string
  apiKey: string
}

interface ConfigOptions {
  database?: AppDatabase
  masterKeyOverride?: string
  fetch?: typeof globalThis.fetch
  timeoutMs?: number
}

export function isAiMasterKeyAvailable(overrideKey?: string): boolean {
  if (overrideKey === undefined) return isMasterKeyConfigured()
  try {
    getMasterKey(overrideKey)
    return true
  } catch {
    return false
  }
}

function getEncryptedCredential(record?: AiSummaryConfigRecord) {
  if (!record?.credentialCiphertext || !record.credentialIv || !record.credentialAuthTag) return null
  return { ciphertext: record.credentialCiphertext, iv: record.credentialIv, authTag: record.credentialAuthTag }
}

function readApiKey(record: AiSummaryConfigRecord | undefined, message: string, overrideKey?: string): string {
  const stored = getEncryptedCredential(record)
  if (!stored) throw new AiSummaryConfigError('NO_CREDENTIAL', message)
  return decryptCredential(stored, overrideKey)
}

function hasSameOrigin(first: string, second: string) {
  try {
    return new URL(first).origin === new URL(second).origin
  } catch {
    return false
  }
}

function toTextModelDto(
  record: AiSummaryConfigRecord,
  bindings: AgentBindings,
  masterKeyAvailable: boolean,
): AiTextModelDto {
  return {
    id: record.id,
    name: record.name,
    protocol: record.protocol as SummaryProtocol,
    baseUrl: record.baseUrl,
    modelId: record.modelId,
    hasCredential: Boolean(getEncryptedCredential(record)),
    credentialMask: record.credentialMask,
    status: record.status === 'ready' ? 'ready' : 'needs_check',
    isDefault: record.isDefault,
    revision: record.revision,
    checkedAt: record.checkedAt?.getTime() ?? null,
    updatedAt: record.updatedAt.getTime(),
    masterKeyAvailable,
    references: {
      explicitAgents: getAgentReferences(bindings, record.id),
      followingAgents: record.isDefault ? getAgentReferences(bindings, null) : [],
    },
  }
}

type AgentBindings = Awaited<ReturnType<typeof listAgentModelBindings>>

function withBuiltInAgent(bindings: AgentBindings): AgentBindings {
  if (bindings.some(({ id }) => id === AI_AGENT_ID)) return bindings
  return [{ id: AI_AGENT_ID, name: AI_AGENT_NAME, modelConfigId: null }, ...bindings]
}

function getAgentReferences(bindings: AgentBindings, modelConfigId: string | null) {
  return bindings.filter((binding) => binding.modelConfigId === modelConfigId).map(({ id, name }) => ({ id, name }))
}

async function describeModel(record: AiSummaryConfigRecord, options?: ConfigOptions) {
  const bindings = withBuiltInAgent(await listAgentModelBindings(options?.database ?? defaultDb))
  return toTextModelDto(record, bindings, isAiMasterKeyAvailable(options?.masterKeyOverride))
}

function toModelList(records: AiSummaryConfigRecord[], persistedBindings: AgentBindings): AiTextModelListDto {
  const bindings = withBuiltInAgent(persistedBindings)
  const masterKeyAvailable = isAiMasterKeyAvailable()
  return {
    models: records.map((record) => toTextModelDto(record, bindings, masterKeyAvailable)),
    defaultModelId: records.find((record) => record.isDefault)?.id ?? null,
    masterKeyAvailable,
  }
}

export async function listAiTextModels(database: AppDatabase = defaultDb): Promise<AiTextModelListDto> {
  const [records, bindings] = await database.batch([listTextModelRecords(database), listAgentModelBindings(database)])
  return toModelList(records, bindings)
}

function configConflict(message = '模型配置已在其他页面更新，请重新载入后继续') {
  return new AiSummaryConfigError('REVISION_CONFLICT', message, 409)
}

function requireModel(record: AiSummaryConfigRecord | undefined, revision?: number): AiSummaryConfigRecord {
  if (!record) throw new AiSummaryConfigError('CONFIG_NOT_FOUND', '找不到此文本模型配置', 404)
  if (revision !== undefined && record.revision !== revision) throw configConflict()
  return record
}

function isReady(record?: AiSummaryConfigRecord) {
  return Boolean(record?.status === 'ready' && getEncryptedCredential(record) && isSupportedProtocol(record.protocol))
}

async function runWriteTransaction<T>(database: AppDatabase, operation: (tx: AppTransaction) => Promise<T>) {
  try {
    return await database.transaction(operation)
  } catch (error) {
    if (isDatabaseBusyError(error)) {
      throw configConflict()
    }
    throw error
  }
}

async function normalizeModelFields(input: SaveAiTextModelInput) {
  if (!isSupportedProtocol(input.protocol)) throw new AiSummaryConfigError('INVALID_INPUT', '文本模型协议无效')
  const modelId = input.modelId.trim()
  if (!modelId) throw new AiSummaryConfigError('INVALID_INPUT', '模型 ID 不能为空')

  try {
    return { protocol: input.protocol, baseUrl: await validateAiBaseUrlAsync(input.baseUrl), modelId }
  } catch (error) {
    if (error instanceof SummaryModelError) {
      throw new AiSummaryConfigError('INVALID_INPUT', error.message, error.statusCode)
    }
    throw error
  }
}

const emptyCredential = {
  credentialCiphertext: null,
  credentialIv: null,
  credentialAuthTag: null,
  credentialMask: null,
}

function modelCredentialFields(
  baseUrl: string,
  apiKey?: string,
  record?: AiSummaryConfigRecord,
  options?: { masterKeyOverride?: string },
) {
  const newKey = apiKey?.trim()
  if (newKey) {
    const encrypted = encryptCredential(newKey, options?.masterKeyOverride)
    return {
      credentialCiphertext: encrypted.ciphertext,
      credentialIv: encrypted.iv,
      credentialAuthTag: encrypted.authTag,
      credentialMask: encrypted.mask,
    }
  }

  const saved = getEncryptedCredential(record)
  if (!record || !saved) return emptyCredential
  if (!hasSameOrigin(record.baseUrl, baseUrl)) {
    throw new AiSummaryConfigError('NO_CREDENTIAL', '更换服务来源时，请填写新服务的 API Key')
  }
  return {
    credentialCiphertext: saved.ciphertext,
    credentialIv: saved.iv,
    credentialAuthTag: saved.authTag,
    credentialMask: record.credentialMask,
  }
}

async function updateModelRecord(
  database: DbExecutor,
  record: AiSummaryConfigRecord,
  values: Partial<Omit<AiSummaryConfigRecord, 'id' | 'createdAt'>>,
) {
  const saved = await updateTextModelRecordByRevision(
    {
      id: record.id,
      revision: record.revision,
      patch: { ...values, revision: record.revision + 1, updatedAt: new Date() },
    },
    database,
  )
  if (!saved) throw configConflict()
  return saved
}

export async function createAiTextModel(input: SaveAiTextModelInput, options?: ConfigOptions) {
  const database = options?.database ?? defaultDb
  const fields = await normalizeModelFields(input)
  const credential = modelCredentialFields(fields.baseUrl, input.apiKey, undefined, options)
  const record = await runWriteTransaction(database, async (tx) => {
    const hasExisting = await hasAnyTextModelRecord(tx)
    const now = new Date()
    return insertTextModelRecord(
      {
        ...fields,
        ...credential,
        id: randomUUID(),
        name: input.name.trim(),
        isDefault: !hasExisting,
        createdAt: now,
        updatedAt: now,
      },
      tx,
    )
  })
  return describeModel(record, options)
}

export async function updateAiTextModel(id: string, input: UpdateAiTextModelInput, options?: ConfigOptions) {
  const database = options?.database ?? defaultDb
  const fields = await normalizeModelFields(input)
  const current = requireModel(await findTextModelRecordByIdOrDefault(id, database), input.revision)
  const credential = modelCredentialFields(fields.baseUrl, input.apiKey, current, options)
  const connectionChanged =
    fields.baseUrl !== current.baseUrl ||
    fields.protocol !== current.protocol ||
    fields.modelId !== current.modelId ||
    credential.credentialCiphertext !== current.credentialCiphertext
  const record = await updateModelRecord(database, current, {
    ...fields,
    ...credential,
    name: input.name.trim(),
    ...(connectionChanged && { status: 'needs_check', checkedAt: null }),
  })
  return describeModel(record, options)
}

async function checkModel(id: string | null, revision: number | undefined, options?: ConfigOptions) {
  const database = options?.database ?? defaultDb
  const current = requireModel(await findTextModelRecordByIdOrDefault(id, database), revision)
  const apiKey = readApiKey(current, '请先保存 API Key，再测试文本模型', options?.masterKeyOverride)
  try {
    await testSummaryModelConnection(
      {
        protocol: current.protocol as SummaryProtocol,
        baseURL: current.baseUrl,
        modelId: current.modelId,
        apiKey,
        fetch: options?.fetch,
      },
      { timeoutMs: options?.timeoutMs ?? 20_000 },
    )
  } catch (error) {
    if (error instanceof SummaryModelError) {
      throw new AiSummaryConfigError('CHECK_FAILED', error.message, error.statusCode)
    }
    throw error
  }
  return updateModelRecord(database, current, { status: 'ready', checkedAt: new Date() })
}

export async function checkAiTextModel(id: string, revision: number, options?: ConfigOptions) {
  return describeModel(await checkModel(id, revision, options), options)
}

async function clearCredential(id: string | null, revision: number | undefined, database: DbExecutor) {
  const current = requireModel(await findTextModelRecordByIdOrDefault(id, database), revision)
  return updateModelRecord(database, current, { ...emptyCredential, status: 'needs_check', checkedAt: null })
}

export async function clearAiTextModelCredential(id: string, revision: number, options?: ConfigOptions) {
  return describeModel(await clearCredential(id, revision, options?.database ?? defaultDb), options)
}

async function fetchModelList(
  input: GetAvailableTextModelsInput,
  saved?: AiSummaryConfigRecord,
  options?: ConfigOptions,
) {
  const baseUrl = input.baseUrl?.trim() || saved?.baseUrl
  if (!baseUrl) throw new AiSummaryConfigError('INVALID_INPUT', 'Base URL 不能为空')

  const key = input.apiKey?.trim()
  if (!key && saved && !hasSameOrigin(saved.baseUrl, baseUrl)) {
    throw new AiSummaryConfigError('NO_CREDENTIAL', '更换服务来源时，请填写新服务的 API Key')
  }
  const apiKey = key || readApiKey(saved, '请填写 API Key 后拉取模型列表', options?.masterKeyOverride)
  try {
    return await fetchUpstreamModels({ baseUrl, apiKey, fetch: options?.fetch, timeoutMs: options?.timeoutMs })
  } catch (error) {
    if (error instanceof SummaryModelError) {
      throw new AiSummaryConfigError('UPSTREAM_ERROR', error.message, error.statusCode)
    }
    throw error
  }
}

export async function getAvailableTextModels(input: GetAvailableTextModelsInput, options?: ConfigOptions) {
  const database = options?.database ?? defaultDb
  const saved =
    input.id === undefined
      ? undefined
      : requireModel(await findTextModelRecordByIdOrDefault(input.id, database), input.revision)
  return fetchModelList(input, saved, options)
}

async function changeDefault(
  tx: AppTransaction,
  current: AiSummaryConfigRecord | undefined,
  next: AiSummaryConfigRecord,
) {
  if (current?.id === next.id) return
  if (current) await updateModelRecord(tx, current, { isDefault: false })
  await updateModelRecord(tx, next, { isDefault: true })
}

function requireExpectedDefault(defaultModel: AiSummaryConfigRecord | undefined, expectedId: string | null) {
  if ((defaultModel?.id ?? null) !== expectedId) throw configConflict('全局默认模型已更改，请重新载入后继续')
}

export async function setAiTextModelDefault(
  id: string,
  input: SetAiTextModelDefaultInput,
  database: AppDatabase = defaultDb,
) {
  return runWriteTransaction(database, async (tx) => {
    const current = await findTextModelRecordByIdOrDefault(null, tx)
    requireExpectedDefault(current, input.expectedDefaultModelId)
    const next = requireModel(await findTextModelRecordByIdOrDefault(id, tx), input.revision)
    if (!isReady(next)) throw new AiSummaryConfigError('NOT_READY', '请先验证此模型，再设为全局默认')
    await changeDefault(tx, current, next)
    return toModelList(await listTextModelRecords(tx), await listAgentModelBindings(tx))
  })
}

function requireExpectedAgents(actual: { id: string }[], expected: string[]) {
  const ids = new Set(expected)
  if (ids.size !== actual.length || actual.some(({ id }) => !ids.has(id))) {
    throw configConflict('受影响的 Agent 已更改，请重新载入后确认删除')
  }
}

function requireReplacement(
  target: AiSummaryConfigRecord,
  currentDefault: AiSummaryConfigRecord | undefined,
  records: AiSummaryConfigRecord[],
  explicitAgentCount: number,
  input: DeleteAiTextModelInput,
) {
  if (!target.isDefault) {
    if (explicitAgentCount === 0) return
    if (currentDefault && isReady(currentDefault)) {
      if (input.replacementDefaultId && input.replacementDefaultId !== currentDefault.id) {
        throw configConflict('已有可用的全局默认模型，请重新确认要转为跟随默认的 Agent')
      }
      return
    }
  }

  const candidates = records.filter((record) => record.id !== target.id && isReady(record))
  if (candidates.length > 0) {
    const replacement = candidates.find(({ id }) => id === input.replacementDefaultId)
    if (!replacement) {
      throw new AiSummaryConfigError('REPLACEMENT_REQUIRED', '请选择可用的默认模型后再删除', 409)
    }
    return replacement
  }
  if (input.replacementDefaultId || !input.confirmWithoutReplacement) {
    throw new AiSummaryConfigError('CONFIRMATION_REQUIRED', '请确认受影响的功能与 Agent 将没有可用的默认模型', 409)
  }
}

export async function deleteAiTextModel(id: string, input: DeleteAiTextModelInput, database: AppDatabase = defaultDb) {
  return runWriteTransaction(database, async (tx) => {
    const records = await listTextModelRecords(tx)
    const currentDefault = records.find((record) => record.isDefault)
    requireExpectedDefault(currentDefault, input.expectedDefaultModelId)
    const target = requireModel(
      records.find((record) => record.id === id),
      input.revision,
    )
    const bindings = withBuiltInAgent(await listAgentModelBindings(tx))
    const explicitAgents = getAgentReferences(bindings, id)
    requireExpectedAgents(explicitAgents, input.explicitAgentIds)
    const replacement = requireReplacement(target, currentDefault, records, explicitAgents.length, input)
    if (target.isDefault || (replacement && replacement.id !== currentDefault?.id)) {
      if (!input.followingAgentIds) throw configConflict('请重新载入受影响的 Agent 后确认删除')
      requireExpectedAgents(getAgentReferences(bindings, null), input.followingAgentIds)
    }

    if (explicitAgents.length > 0) {
      await clearAgentModelConfigReferences(target.id, new Date().toISOString(), tx)
    }
    await deleteTextModelRecordById(target.id, tx)
    if (replacement) await changeDefault(tx, target.isDefault ? undefined : currentDefault, replacement)
    return toModelList(await listTextModelRecords(tx), await listAgentModelBindings(tx))
  })
}

export async function getDefaultAiTextModel(options?: ConfigOptions): Promise<AiTextModelDto | null> {
  const record = await findTextModelRecordByIdOrDefault(null, options?.database ?? defaultDb)
  return record ? describeModel(record, options) : null
}

export async function getReadyTextModelConfig(
  modelConfigId: string | null,
  database: DbExecutor = defaultDb,
  options?: { masterKeyOverride?: string },
): Promise<(ReadySummaryConfig & { id: string; revision: number }) | null> {
  const record = await findTextModelRecordByIdOrDefault(modelConfigId, database)
  if (record?.status !== 'ready' || !isSupportedProtocol(record.protocol)) return null
  const credential = getEncryptedCredential(record)
  if (!credential) return null

  try {
    return {
      id: record.id,
      revision: record.revision,
      protocol: record.protocol,
      baseUrl: record.baseUrl,
      modelId: record.modelId,
      apiKey: decryptCredential(credential, options?.masterKeyOverride),
    }
  } catch (error) {
    if (error instanceof CredentialCryptoError) return null
    throw error
  }
}
