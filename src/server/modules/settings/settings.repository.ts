import type { DbExecutor } from '@/server/infra/db/client'
import type { SiteSettingKey, SiteSettingRecord } from '@/server/infra/db/schema/settings'
import { eq, inArray } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { siteSettings } from '@/server/infra/db/schema/settings'

export interface UpsertSiteSettingInput {
  key: SiteSettingKey
  value: Record<string, unknown>
  updatedAt: string
}

export async function findSiteSettingByKey(
  key: SiteSettingKey,
  db: DbExecutor = defaultDb,
): Promise<SiteSettingRecord | undefined> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key)).limit(1)
  return row
}

export function listSiteSettingsByKeys(
  keys: readonly SiteSettingKey[],
  db: DbExecutor = defaultDb,
): Promise<SiteSettingRecord[]> {
  if (keys.length === 0) return Promise.resolve([])
  return db
    .select()
    .from(siteSettings)
    .where(inArray(siteSettings.key, [...keys]))
}

export async function upsertSiteSetting(
  input: UpsertSiteSettingInput,
  db: DbExecutor = defaultDb,
): Promise<SiteSettingRecord> {
  const [saved] = await db
    .insert(siteSettings)
    .values({
      key: input.key,
      value: input.value,
      updatedAt: input.updatedAt,
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: input.value,
        updatedAt: input.updatedAt,
      },
    })
    .returning()

  if (!saved) {
    throw new Error(`Failed to upsert site setting: ${input.key}`)
  }
  return saved
}

export async function deleteSiteSettingByKey(
  key: SiteSettingKey,
  db: DbExecutor = defaultDb,
): Promise<SiteSettingRecord | undefined> {
  const [deleted] = await db.delete(siteSettings).where(eq(siteSettings.key, key)).returning()
  return deleted
}
