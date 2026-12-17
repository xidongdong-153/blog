import type { AppDatabase } from '@/server/infra/db/client'
import { db as defaultDb } from '@/server/infra/db/client'
import { SITE_SETTING_KEYS } from '@/server/infra/db/schema/settings'
import { findSiteSettingByKey, upsertSiteSetting } from '@/server/modules/settings/settings.repository'
import { invalidateStoredPresence } from './presence.live'

export interface PresenceSettings {
  publicEnabled: boolean
}

export const DEFAULT_PRESENCE_SETTINGS: PresenceSettings = {
  publicEnabled: true,
}

/**
 * 读取 Mac 实时活动公开展示配置。
 * 仅读取 site_settings 的 'presence' 键，首次使用沿用默认值，读取失败时隐藏活动。
 */
export async function getPresenceSettings(customDb: AppDatabase = defaultDb): Promise<PresenceSettings> {
  try {
    const row = await findSiteSettingByKey(SITE_SETTING_KEYS.PRESENCE, customDb)
    if (!row) return { ...DEFAULT_PRESENCE_SETTINGS }
    return { publicEnabled: row.value?.publicEnabled === true }
  } catch {
    return { publicEnabled: false }
  }
}

export async function isPresencePublicEnabled(customDb: AppDatabase = defaultDb): Promise<boolean> {
  const settings = await getPresenceSettings(customDb)
  return settings.publicEnabled
}

/**
 * 更新 Mac 实时活动公开展示开关，仅写入 site_settings 的 'presence' 键。
 */
export async function updatePresenceSettings(
  input: PresenceSettings,
  customDb: AppDatabase = defaultDb,
): Promise<PresenceSettings> {
  const next: PresenceSettings = { publicEnabled: Boolean(input.publicEnabled) }
  const updatedAt = new Date().toISOString()

  await upsertSiteSetting(
    {
      key: SITE_SETTING_KEYS.PRESENCE,
      value: next as unknown as Record<string, unknown>,
      updatedAt,
    },
    customDb,
  )

  if (customDb === defaultDb) invalidateStoredPresence()
  return next
}
