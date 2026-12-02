import type { AiImageConfigDto } from '@/lib/ai-images'
import type { AppDatabase } from '@/server/infra/db/client'
import { and, eq } from 'drizzle-orm'
import { aiImageConfigInputSchema, aiImageGenerationInputSchema } from '@/lib/ai-images'
import { decryptCredential, encryptCredential } from '@/server/infra/ai/credential-crypto'
import { generateAiImage } from '@/server/infra/ai/image-model'
import { validateAiBaseUrlAsync } from '@/server/infra/ai/summary-model'
import { db } from '@/server/infra/db/client'
import { aiImageConfig } from '@/server/infra/db/schema/ai'

export { CredentialCryptoError } from '@/server/infra/ai/credential-crypto'
export { generateAiImage } from '@/server/infra/ai/image-model'

const IMAGE_CONFIG_ID = 'default'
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
  return new AiImageError('AI_IMAGE_REVISION_CONFLICT', '生图配置已更新，请刷新页面后继续', 409)
}

async function readConfig(database: AppDatabase = db) {
  const [record] = await database.select().from(aiImageConfig).where(eq(aiImageConfig.id, IMAGE_CONFIG_ID)).limit(1)
  return record
}

function toDto({ baseUrl, modelId, credentialMask, revision }: ImageConfigRecord): AiImageConfigDto {
  return { baseUrl, modelId, credentialMask, revision }
}

function readCredential(record: ImageConfigRecord) {
  return {
    ciphertext: record.credentialCiphertext,
    iv: record.credentialIv,
    authTag: record.credentialAuthTag,
    mask: record.credentialMask,
  }
}

/** 读取后台所需的生图配置和密钥掩码。 */
export async function getAiImageConfig(database: AppDatabase = db): Promise<AiImageConfigDto | null> {
  const record = await readConfig(database)
  return record ? toDto(record) : null
}

/** 保存独立的生图模型配置，旧密钥只用于相同来源。 */
export async function saveAiImageConfig(input: unknown): Promise<AiImageConfigDto> {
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

  const existing = await readConfig()
  if ((existing?.revision ?? 0) !== revision) throw configConflict()
  const storedCredential = existing && new URL(existing.baseUrl).origin === url.origin ? readCredential(existing) : null
  const credential = apiKey ? encryptCredential(apiKey) : storedCredential
  if (!credential) throw new AiImageError('AI_IMAGE_KEY_REQUIRED', '请填写此服务的 API Key')
  if (!apiKey) decryptCredential(credential)

  const updatedAt = new Date().toISOString()
  const values = {
    baseUrl,
    modelId,
    credentialCiphertext: credential.ciphertext,
    credentialIv: credential.iv,
    credentialAuthTag: credential.authTag,
    credentialMask: credential.mask,
    revision: revision + 1,
    updatedAt,
  }
  const [saved] = existing
    ? await db
        .update(aiImageConfig)
        .set(values)
        .where(and(eq(aiImageConfig.id, IMAGE_CONFIG_ID), eq(aiImageConfig.revision, revision)))
        .returning()
    : await db
        .insert(aiImageConfig)
        .values({ ...values, id: IMAGE_CONFIG_ID, createdAt: updatedAt })
        .onConflictDoNothing()
        .returning()
  if (!saved) throw configConflict()
  return toDto(saved)
}

export async function getConfiguredImageModel(database: AppDatabase = db, revision?: number) {
  const config = await readConfig(database)
  if (!config) throw new AiImageError('AI_IMAGE_CONFIG_REQUIRED', '请先在「图片生成」中保存图片模型')
  if (revision !== undefined && config.revision !== revision) throw configConflict()
  return { baseUrl: config.baseUrl, modelId: config.modelId, apiKey: decryptCredential(readCredential(config)) }
}

/** 使用已保存的模型配置生成图片，在本次请求内返回图片字节。 */
export async function generateImageWithSavedConfig(input: unknown, signal?: AbortSignal) {
  const parsed = aiImageGenerationInputSchema.safeParse(input)
  if (!parsed.success)
    throw new AiImageError('AI_IMAGE_INVALID_REQUEST', parsed.error.issues[0]?.message ?? '生图请求无效')

  const config = await getConfiguredImageModel(db, parsed.data.revision)
  return generateAiImage(config, parsed.data.prompt, signal)
}
