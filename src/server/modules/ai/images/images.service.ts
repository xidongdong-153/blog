import type { AiImageConfigDto } from '@/lib/ai-images'
import type { AppDatabase } from '@/server/infra/db/client'
import { and, eq } from 'drizzle-orm'
import { aiImageConfigInputSchema, aiImageGenerationInputSchema, aiImageRevisionInputSchema } from '@/lib/ai-images'
import { decryptCredential, encryptCredential } from '@/server/infra/ai/credential-crypto'
import { generateAiImage } from '@/server/infra/ai/image-model'
import { validateAiBaseUrlAsync } from '@/server/infra/ai/summary-model'
import { db } from '@/server/infra/db/client'
import { aiImageConfig } from '@/server/infra/db/schema/ai'

export { CredentialCryptoError } from '@/server/infra/ai/credential-crypto'
export { generateAiImage } from '@/server/infra/ai/image-model'

const IMAGE_CONFIG_ID = 'default'
const CONNECTION_CHECK_PROMPT = '纯白背景上的一个蓝色圆形'
type ImageConfigRecord = typeof aiImageConfig.$inferSelect

export class AiImageError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode: 400 | 409 = 400,
  ) {
    super(message)
    this.name = 'AiImageError'
  }
}

function configConflict() {
  return new AiImageError('AI_IMAGE_REVISION_CONFLICT', '生图配置已更新，请重新载入后继续', 409)
}

async function readConfig(database: AppDatabase) {
  const [record] = await database.select().from(aiImageConfig).where(eq(aiImageConfig.id, IMAGE_CONFIG_ID)).limit(1)
  return record
}

function readCredential(record: ImageConfigRecord) {
  if (!record.credentialCiphertext || !record.credentialIv || !record.credentialAuthTag) return null
  return {
    ciphertext: record.credentialCiphertext,
    iv: record.credentialIv,
    authTag: record.credentialAuthTag,
    mask: record.credentialMask,
  }
}

function toDto(record: ImageConfigRecord): AiImageConfigDto {
  return {
    baseUrl: record.baseUrl,
    modelId: record.modelId,
    hasCredential: Boolean(readCredential(record)),
    credentialMask: record.credentialMask,
    revision: record.revision,
    status: record.status,
    checkedAt: record.checkedAt,
  }
}

/** 读取后台所需的生图配置和密钥掩码。 */
export async function getAiImageConfig(database: AppDatabase = db): Promise<AiImageConfigDto | null> {
  const record = await readConfig(database)
  return record ? toDto(record) : null
}

async function updateConfig(database: AppDatabase, revision: number, values: Partial<ImageConfigRecord>) {
  const [saved] = await database
    .update(aiImageConfig)
    .set({ ...values, revision: revision + 1, updatedAt: new Date().toISOString() })
    .where(and(eq(aiImageConfig.id, IMAGE_CONFIG_ID), eq(aiImageConfig.revision, revision)))
    .returning()
  if (!saved) throw configConflict()
  return toDto(saved)
}

/** 保存独立的生图模型配置，旧密钥只用于相同来源。 */
export async function saveAiImageConfig(input: unknown, database: AppDatabase = db): Promise<AiImageConfigDto> {
  const parsed = aiImageConfigInputSchema.safeParse(input)
  if (!parsed.success)
    throw new AiImageError('AI_IMAGE_INVALID_CONFIG', parsed.error.issues[0]?.message ?? '生图配置无效')

  const { baseUrl: rawUrl, modelId, apiKey, revision } = parsed.data
  const url = new URL(await validateAiBaseUrlAsync(rawUrl))
  const basePath = url.pathname.replace(/\/+$/, '')
  if (basePath.endsWith('/images/generations')) {
    throw new AiImageError('AI_IMAGE_INVALID_CONFIG', '请填写 API 前缀（例如 https://api.openai.com/v1）')
  }
  const baseUrl = url.origin + basePath

  const existing = await readConfig(database)
  if ((existing?.revision ?? 0) !== revision) throw configConflict()
  const sameOrigin = existing && URL.canParse(existing.baseUrl) && new URL(existing.baseUrl).origin === url.origin
  const credential = apiKey ? encryptCredential(apiKey) : sameOrigin && readCredential(existing)
  if (!credential) throw new AiImageError('AI_IMAGE_KEY_REQUIRED', '请填写此服务的 API Key')
  if (!apiKey) decryptCredential(credential)

  const connectionChanged = baseUrl !== existing?.baseUrl || modelId !== existing?.modelId || Boolean(apiKey)
  const values = {
    baseUrl,
    modelId,
    credentialCiphertext: credential.ciphertext,
    credentialIv: credential.iv,
    credentialAuthTag: credential.authTag,
    credentialMask: credential.mask,
    ...(connectionChanged && { status: 'needs_check' as const, checkedAt: null }),
  }
  if (existing) return updateConfig(database, revision, values)

  const now = new Date().toISOString()
  const [saved] = await database
    .insert(aiImageConfig)
    .values({ ...values, id: IMAGE_CONFIG_ID, revision: 1, createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .returning()
  if (!saved) throw configConflict()
  return toDto(saved)
}

const emptyCredential = {
  credentialCiphertext: null,
  credentialIv: null,
  credentialAuthTag: null,
  credentialMask: null,
  status: 'needs_check' as const,
  checkedAt: null,
}

function readRevision(input: unknown): number {
  const parsed = aiImageRevisionInputSchema.safeParse(input)
  if (!parsed.success) throw new AiImageError('AI_IMAGE_INVALID_REQUEST', '生图配置版本无效')
  return parsed.data.revision
}

export function clearAiImageCredential(input: unknown, database: AppDatabase = db) {
  return updateConfig(database, readRevision(input), emptyCredential)
}

export function resetAiImageConfig(input: unknown, database: AppDatabase = db) {
  return updateConfig(database, readRevision(input), { ...emptyCredential, baseUrl: '', modelId: '' })
}

export async function getConfiguredImageModel(database: AppDatabase = db, revision?: number) {
  const config = await readConfig(database)
  if (!config) throw new AiImageError('AI_IMAGE_CONFIG_REQUIRED', '请先在模型配置中保存生图模型')
  if (revision !== undefined && config.revision !== revision) throw configConflict()
  if (!config.baseUrl || !config.modelId) {
    throw new AiImageError('AI_IMAGE_CONFIG_REQUIRED', '请先在模型配置中保存生图模型')
  }
  const credential = readCredential(config)
  if (!credential) throw new AiImageError('AI_IMAGE_KEY_REQUIRED', '请先在模型配置中保存生图模型的 API Key')
  return { baseUrl: config.baseUrl, modelId: config.modelId, apiKey: decryptCredential(credential) }
}

/** 验证已保存的服务能返回可识别的图片，成功结果仅用于更新验证状态。 */
export async function checkAiImageConfig(input: unknown, signal?: AbortSignal, database: AppDatabase = db) {
  const revision = readRevision(input)
  const config = await getConfiguredImageModel(database, revision)
  await generateAiImage(config, CONNECTION_CHECK_PROMPT, signal)
  return updateConfig(database, revision, { status: 'ready', checkedAt: new Date().toISOString() })
}

/** 使用已保存的模型配置生成图片，在本次请求内返回图片字节。 */
export async function generateImageWithSavedConfig(input: unknown, signal?: AbortSignal) {
  const parsed = aiImageGenerationInputSchema.safeParse(input)
  if (!parsed.success)
    throw new AiImageError('AI_IMAGE_INVALID_REQUEST', parsed.error.issues[0]?.message ?? '生图请求无效')

  const config = await getConfiguredImageModel(db, parsed.data.revision)
  return generateAiImage(config, parsed.data.prompt, signal)
}
