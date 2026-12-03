import type { AppDatabase } from '@/server/infra/db/client'
import { eq } from 'drizzle-orm'
import { db } from '@/server/infra/db/client'
import { SITE_SETTING_KEYS, siteSettings } from '@/server/infra/db/schema/settings'

export interface PresenceSettings {
  publicEnabled: boolean
}

export const DEFAULT_PRESENCE_SETTINGS: PresenceSettings = {
  publicEnabled: true,
}

/**
 * 读取 Mac 实时活动公开展示配置。
 * 仅读取 site_settings 的 'presence' 键；缺失或异常时安全回退为开启。
 */
export async function getPresenceSettings(customDb: AppDatabase = db): Promise<PresenceSettings> {
  try {
    const [row] = await customDb.select().from(siteSettings).where(eq(siteSettings.key, SITE_SETTING_KEYS.PRESENCE))
    if (!row || typeof row.value !== 'object' || row.value === null) {
      return { ...DEFAULT_PRESENCE_SETTINGS }
    }
    const publicEnabled = (row.value as Record<string, unknown>).publicEnabled
    if (typeof publicEnabled === 'boolean') {
      return { publicEnabled }
    }
    return { ...DEFAULT_PRESENCE_SETTINGS }
  } catch {
    return { ...DEFAULT_PRESENCE_SETTINGS }
  }
}

export async function isPresencePublicEnabled(customDb: AppDatabase = db): Promise<boolean> {
  const settings = await getPresenceSettings(customDb)
  return settings.publicEnabled
}

/**
 * 更新 Mac 实时活动公开展示开关，仅写入 site_settings 的 'presence' 键。
 */
export async function updatePresenceSettings(
  input: PresenceSettings,
  customDb: AppDatabase = db,
): Promise<PresenceSettings> {
  const next: PresenceSettings = { publicEnabled: Boolean(input.publicEnabled) }
  const updatedAt = new Date().toISOString()

  await customDb
    .insert(siteSettings)
    .values({
      key: SITE_SETTING_KEYS.PRESENCE,
      value: next as unknown as Record<string, unknown>,
      updatedAt,
    })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: {
        value: next as unknown as Record<string, unknown>,
        updatedAt,
      },
    })

  return next
}
