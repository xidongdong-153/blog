import type { Profile, SkillGroup, SkillItem } from '@/profile.config'
import { z } from 'zod/v3'

export interface SiteSocialItem {
  name: string
  href: string
}

export interface SiteNavItem {
  readonly name: string
  readonly href: string
}

export interface EffectiveSiteConfig {
  title: string
  description: string
  author: string
  url: string
  nav: readonly SiteNavItem[]
  social: readonly SiteSocialItem[]
}

export interface SiteSettingsOverride {
  title?: string
  description?: string
  author?: string
  url?: string
  social?: SiteSocialItem[]
}

export interface ProfileSettingsOverride {
  avatar?: string | null
  location?: string
  tagline?: string
  about?: string[]
  skills?: SkillGroup[]
}

export interface AdminSettingsSection<TEffective, TOverride> {
  effective: TEffective
  defaults: TEffective
  override: TOverride | null
  hasOverride: boolean
  updatedAt: string | null
}

export interface AdminSettingsBundle {
  site: AdminSettingsSection<EffectiveSiteConfig, SiteSettingsOverride>
  profile: AdminSettingsSection<Profile, ProfileSettingsOverride>
}

function hasUnsafeUrlChars(value: string): boolean {
  return [...value].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127 || char === '\\')
}

export function isSafeSocialHref(value: string): boolean {
  if (!value || hasUnsafeUrlChars(value)) return false
  if (value.startsWith('/') && !value.startsWith('//')) return true
  try {
    const parsed = new URL(value)
    return ['https:', 'http:', 'mailto:'].includes(parsed.protocol) && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export function isValidSiteBaseUrl(value: string): boolean {
  if (!value || hasUnsafeUrlChars(value)) return false
  try {
    const parsed = new URL(value)
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export function normalizeSiteBaseUrl(value: string): string {
  const trimmed = value.trim()
  return trimmed.replace(/\/+$/, '')
}

export function isValidAvatarSource(value: string): boolean {
  if (!value) return true
  if (hasUnsafeUrlChars(value)) return false
  if (value.startsWith('/') && !value.startsWith('//')) return true
  try {
    const parsed = new URL(value)
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export const siteSocialItemSchema = z.object({
  name: z.string().trim().min(1, '请填写社交链接名称').max(40, '名称不能超过 40 字'),
  href: z
    .string()
    .trim()
    .min(1, '请填写社交链接地址')
    .max(500, '链接地址不能超过 500 字')
    .refine(isSafeSocialHref, '社交链接需为有效的 http(s)://、mailto: 或站内路径'),
})

export const siteSettingsInputSchema = z
  .object({
    title: z.string().trim().min(1, '请填写站点标题').max(80, '站点标题不能超过 80 字'),
    description: z.string().trim().min(1, '请填写站点简介').max(300, '站点简介不能超过 300 字'),
    author: z.string().trim().min(1, '请填写作者名称').max(50, '作者名称不能超过 50 字'),
    url: z
      .string()
      .trim()
      .min(1, '请填写站点域名')
      .max(200, '站点域名不能超过 200 字')
      .refine(isValidSiteBaseUrl, '站点域名需为有效的 http:// 或 https:// 地址')
      .transform(normalizeSiteBaseUrl),
    social: z.array(siteSocialItemSchema).max(20, '社交链接最多 20 条'),
  })
  .strict()

export type SiteSettingsInput = z.infer<typeof siteSettingsInputSchema>

const skillItemObjectSchema = z
  .object({
    name: z.string().trim().min(1, '请填写技能名称').max(60, '技能名称不能超过 60 字'),
    href: z
      .string()
      .trim()
      .max(500, '技能链接不能超过 500 字')
      .optional()
      .refine((value) => !value || isSafeSocialHref(value), '技能链接需为有效的 http(s):// 或站内路径'),
  })
  .transform<SkillItem>((item) => {
    const href = item.href?.trim()
    return href ? { name: item.name, href } : item.name
  })

const skillItemSchema = z.union([
  z.string().trim().min(1, '请填写技能名称').max(60, '技能名称不能超过 60 字'),
  skillItemObjectSchema,
])

export const profileSkillGroupSchema = z.object({
  title: z.string().trim().min(1, '请填写分组名称').max(60, '分组名称不能超过 60 字'),
  items: z.array(skillItemSchema).max(40, '每组技能最多 40 项'),
})

export const profileSettingsInputSchema = z
  .object({
    avatar: z
      .union([z.string(), z.null()])
      .transform((value) => {
        if (value === null) return null
        const trimmed = value.trim()
        return trimmed || null
      })
      .refine((value) => value === null || value.length <= 500, '头像路径不能超过 500 字')
      .refine((value) => value === null || isValidAvatarSource(value), '头像需为有效的 http(s):// 地址或站内相对路径'),
    location: z.string().trim().max(60, '所在城市不能超过 60 字'),
    tagline: z.string().trim().max(200, '英文标语不能超过 200 字'),
    about: z
      .array(z.string().trim().min(1, '自我介绍段落不能为空').max(1000, '单段自我介绍不能超过 1000 字'))
      .max(20, '自我介绍最多 20 段'),
    skills: z.array(profileSkillGroupSchema).max(12, '常用技术最多 12 个分组'),
  })
  .strict()

export type ProfileSettingsInput = z.infer<typeof profileSettingsInputSchema>
