import { sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const SITE_SETTING_KEYS = {
  SITE: 'site',
  PROFILE: 'profile',
  PRESENCE: 'presence',
} as const

export type SiteSettingKey = (typeof SITE_SETTING_KEYS)[keyof typeof SITE_SETTING_KEYS]

/**
 * 站点运行时键值配置覆盖表。
 * 键名固定由 SITE_SETTING_KEYS 约束：
 * - 'site': 站点基础信息覆盖（标题、简介、作者、域名、社交链接）
 * - 'profile': 个人资料与关于页覆盖（头像、城市、标语、自我介绍、常用技术分组）
 * - 'presence': Mac 实时活动公开展示开关
 */
export const siteSettings = sqliteTable('site_settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  updatedAt: text('updated_at').notNull(),
})

export type SiteSettingRecord = typeof siteSettings.$inferSelect
export type NewSiteSettingRecord = typeof siteSettings.$inferInsert
