import type {
  AdminSettingsBundle,
  AdminSettingsSection,
  EffectiveSiteConfig,
  ProfileSettingsInput,
  ProfileSettingsOverride,
  SiteSettingsInput,
  SiteSettingsOverride,
  SiteSocialItem,
} from '@/lib/settings'
import type { Profile, SkillGroup, SkillItem } from '@/profile.config'
import type { AppDatabase } from '@/server/infra/db/client'
import type { SiteSettingRecord } from '@/server/infra/db/schema/settings'
import { cache } from 'react'
import { AI_IMAGE_PUBLIC_PATH, aiImageAssetIdSchema } from '@/lib/assets'
import { isSafeSocialHref, isValidAvatarSource, isValidSiteBaseUrl, normalizeSiteBaseUrl } from '@/lib/settings'
import { profileConfig } from '@/profile.config'
import { db as defaultDb } from '@/server/infra/db/client'
import { SITE_SETTING_KEYS } from '@/server/infra/db/schema/settings'
import { shareAsset } from '@/server/modules/assets/assets.service'
import { siteConfig } from '@/site.config'
import {
  deleteSiteSettingByKey,
  findSiteSettingByKey,
  listSiteSettingsByKeys,
  upsertSiteSetting,
} from './settings.repository'

function getDefaultSiteConfig(): EffectiveSiteConfig {
  return {
    title: siteConfig.title,
    description: siteConfig.description,
    author: siteConfig.author,
    url: siteConfig.url,
    nav: siteConfig.nav,
    social: siteConfig.social.map((item) => ({ name: item.name, href: item.href })),
  }
}

function cloneSkillItem(item: SkillItem): SkillItem {
  return typeof item === 'string' ? item : { name: item.name, ...(item.href ? { href: item.href } : {}) }
}

function cloneSkillGroups(groups: SkillGroup[]): SkillGroup[] {
  return groups.map((group) => ({
    title: group.title,
    items: group.items.map(cloneSkillItem),
  }))
}

function getDefaultProfileConfig(): Profile {
  return {
    avatar: profileConfig.avatar,
    location: profileConfig.location,
    tagline: profileConfig.tagline,
    about: [...profileConfig.about],
    skills: cloneSkillGroups(profileConfig.skills),
    experience: [...profileConfig.experience],
    education: [...profileConfig.education],
    openSource: [...profileConfig.openSource],
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseSiteSocial(raw: unknown): SiteSocialItem[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const items: SiteSocialItem[] = []
  for (const entry of raw) {
    if (!isPlainRecord(entry)) continue
    const name = typeof entry.name === 'string' ? entry.name.trim() : ''
    const href = typeof entry.href === 'string' ? entry.href.trim() : ''
    if (!name || !href || !isSafeSocialHref(href)) continue
    items.push({ name: name.slice(0, 40), href: href.slice(0, 500) })
  }
  return items
}

function parseSiteOverride(raw: unknown): SiteSettingsOverride | null {
  if (!isPlainRecord(raw)) return null
  const override: SiteSettingsOverride = {}

  if (typeof raw.title === 'string' && raw.title.trim()) {
    override.title = raw.title.trim().slice(0, 80)
  }
  if (typeof raw.description === 'string' && raw.description.trim()) {
    override.description = raw.description.trim().slice(0, 300)
  }
  if (typeof raw.author === 'string' && raw.author.trim()) {
    override.author = raw.author.trim().slice(0, 50)
  }
  if (typeof raw.url === 'string' && isValidSiteBaseUrl(raw.url.trim())) {
    override.url = normalizeSiteBaseUrl(raw.url).slice(0, 200)
  }
  const social = parseSiteSocial(raw.social)
  if (social !== undefined) {
    override.social = social
  }

  return Object.keys(override).length > 0 ? override : null
}

function mergeSiteConfig(override: SiteSettingsOverride | null): EffectiveSiteConfig {
  const defaults = getDefaultSiteConfig()
  if (!override) return defaults

  return {
    title: override.title ?? defaults.title,
    description: override.description ?? defaults.description,
    author: override.author ?? defaults.author,
    url: override.url ?? defaults.url,
    nav: defaults.nav,
    social: override.social ?? defaults.social,
  }
}

function parseProfileSkills(raw: unknown): SkillGroup[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const groups: SkillGroup[] = []

  for (const group of raw) {
    if (!isPlainRecord(group)) continue
    const title = typeof group.title === 'string' ? group.title.trim() : ''
    if (!title || !Array.isArray(group.items)) continue

    const items: SkillItem[] = []
    for (const entry of group.items) {
      if (typeof entry === 'string') {
        const name = entry.trim()
        if (name) items.push(name.slice(0, 60))
        continue
      }
      if (!isPlainRecord(entry)) continue
      const name = typeof entry.name === 'string' ? entry.name.trim() : ''
      if (!name) continue
      const rawHref = typeof entry.href === 'string' ? entry.href.trim() : ''
      if (rawHref && isSafeSocialHref(rawHref)) {
        items.push({ name: name.slice(0, 60), href: rawHref.slice(0, 500) })
      } else {
        items.push(name.slice(0, 60))
      }
    }

    groups.push({ title: title.slice(0, 60), items })
  }

  return groups
}

function parseProfileOverride(raw: unknown): ProfileSettingsOverride | null {
  if (!isPlainRecord(raw)) return null
  const override: ProfileSettingsOverride = {}

  if ('avatar' in raw) {
    if (raw.avatar === null) {
      override.avatar = null
    } else if (typeof raw.avatar === 'string') {
      const trimmed = raw.avatar.trim()
      if (!trimmed) {
        override.avatar = null
      } else if (isValidAvatarSource(trimmed)) {
        override.avatar = trimmed.slice(0, 500)
      }
    }
  }

  if (typeof raw.location === 'string') {
    override.location = raw.location.trim().slice(0, 60)
  }

  if (typeof raw.tagline === 'string') {
    override.tagline = raw.tagline.trim().slice(0, 200)
  }

  if (Array.isArray(raw.about)) {
    override.about = raw.about
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim().slice(0, 1000))
      .filter(Boolean)
  }

  const skills = parseProfileSkills(raw.skills)
  if (skills !== undefined) {
    override.skills = skills
  }

  return Object.keys(override).length > 0 ? override : null
}

function mergeProfileConfig(override: ProfileSettingsOverride | null): Profile {
  const defaults = getDefaultProfileConfig()
  if (!override) return defaults

  return {
    avatar: override.avatar !== undefined ? override.avatar : defaults.avatar,
    location: override.location !== undefined ? override.location : defaults.location,
    tagline: override.tagline !== undefined ? override.tagline : defaults.tagline,
    about: override.about !== undefined ? override.about : defaults.about,
    skills: override.skills !== undefined ? cloneSkillGroups(override.skills) : defaults.skills,
    experience: defaults.experience,
    education: defaults.education,
    openSource: defaults.openSource,
  }
}

async function readSettingRow(
  key: typeof SITE_SETTING_KEYS.SITE | typeof SITE_SETTING_KEYS.PROFILE,
  database: AppDatabase = defaultDb,
): Promise<SiteSettingRecord | null> {
  return (await findSiteSettingByKey(key, database)) ?? null
}

/**
 * 读取站点运行时生效配置，按字段逐项回退到 `src/site.config.ts`。
 * 使用 React cache() 去重单次请求内的多次读取，异常时安全兜底静态默认值。
 */
export const getEffectiveSiteConfig = cache(async (database: AppDatabase = defaultDb): Promise<EffectiveSiteConfig> => {
  try {
    const row = await readSettingRow(SITE_SETTING_KEYS.SITE, database)
    const override = parseSiteOverride(row?.value)
    return mergeSiteConfig(override)
  } catch (error) {
    console.error('[Settings] 读取站点配置失败，回退默认值:', error)
    return getDefaultSiteConfig()
  }
})

/**
 * 读取个人资料与关于页运行时生效配置，按字段逐项回退到 `src/profile.config.ts`。
 * 使用 React cache() 去重单次请求内的多次读取，异常时安全兜底静态默认值。
 */
export const getEffectiveProfileConfig = cache(async (database: AppDatabase = defaultDb): Promise<Profile> => {
  try {
    const row = await readSettingRow(SITE_SETTING_KEYS.PROFILE, database)
    const override = parseProfileOverride(row?.value)
    return mergeProfileConfig(override)
  } catch (error) {
    console.error('[Settings] 读取个人资料配置失败，回退默认值:', error)
    return getDefaultProfileConfig()
  }
})

function buildSiteSection(
  row: Awaited<ReturnType<typeof readSettingRow>>,
): AdminSettingsSection<EffectiveSiteConfig, SiteSettingsOverride> {
  const defaults = getDefaultSiteConfig()
  const override = parseSiteOverride(row?.value)
  return {
    effective: mergeSiteConfig(override),
    defaults,
    override,
    hasOverride: Boolean(row && override),
    updatedAt: row?.updatedAt ?? null,
  }
}

function buildProfileSection(
  row: Awaited<ReturnType<typeof readSettingRow>>,
): AdminSettingsSection<Profile, ProfileSettingsOverride> {
  const defaults = getDefaultProfileConfig()
  const override = parseProfileOverride(row?.value)
  return {
    effective: mergeProfileConfig(override),
    defaults,
    override,
    hasOverride: Boolean(row && override),
    updatedAt: row?.updatedAt ?? null,
  }
}

export async function getAdminSettingsBundle(database: AppDatabase = defaultDb): Promise<AdminSettingsBundle> {
  const rows = await listSiteSettingsByKeys([SITE_SETTING_KEYS.SITE, SITE_SETTING_KEYS.PROFILE], database)
  const rowMap = new Map(rows.map((row) => [row.key, row]))

  return {
    site: buildSiteSection(rowMap.get(SITE_SETTING_KEYS.SITE) ?? null),
    profile: buildProfileSection(rowMap.get(SITE_SETTING_KEYS.PROFILE) ?? null),
  }
}

export async function saveSiteSettings(
  input: SiteSettingsInput,
  database: AppDatabase = defaultDb,
): Promise<AdminSettingsSection<EffectiveSiteConfig, SiteSettingsOverride>> {
  const now = new Date().toISOString()
  const value: Record<string, unknown> = {
    title: input.title,
    description: input.description,
    author: input.author,
    url: input.url,
    social: input.social,
  }

  const saved = await upsertSiteSetting(
    {
      key: SITE_SETTING_KEYS.SITE,
      value,
      updatedAt: now,
    },
    database,
  )

  return buildSiteSection(saved)
}

export async function resetSiteSettings(
  database: AppDatabase = defaultDb,
): Promise<AdminSettingsSection<EffectiveSiteConfig, SiteSettingsOverride>> {
  await deleteSiteSettingByKey(SITE_SETTING_KEYS.SITE, database)
  return buildSiteSection(null)
}

async function ensureAvatarAssetShared(avatar: string | null) {
  if (!avatar || !avatar.startsWith(AI_IMAGE_PUBLIC_PATH)) return
  const candidateId = avatar.slice(AI_IMAGE_PUBLIC_PATH.length)
  const parsed = aiImageAssetIdSchema.safeParse(candidateId)
  if (!parsed.success) return
  try {
    await shareAsset(parsed.data)
  } catch (error) {
    console.warn('[Settings] 公开头像素材失败:', error)
  }
}

export async function saveProfileSettings(
  input: ProfileSettingsInput,
  database: AppDatabase = defaultDb,
): Promise<AdminSettingsSection<Profile, ProfileSettingsOverride>> {
  await ensureAvatarAssetShared(input.avatar)

  const now = new Date().toISOString()
  const value: Record<string, unknown> = {
    avatar: input.avatar,
    location: input.location,
    tagline: input.tagline,
    about: input.about,
    skills: input.skills,
  }

  const saved = await upsertSiteSetting(
    {
      key: SITE_SETTING_KEYS.PROFILE,
      value,
      updatedAt: now,
    },
    database,
  )

  return buildProfileSection(saved)
}

export async function resetProfileSettings(
  database: AppDatabase = defaultDb,
): Promise<AdminSettingsSection<Profile, ProfileSettingsOverride>> {
  await deleteSiteSettingByKey(SITE_SETTING_KEYS.PROFILE, database)
  return buildProfileSection(null)
}
