import type { LinkPlatform, LinkPreviewData } from '@/lib/link-cards'
import { sqliteTable, text } from 'drizzle-orm/sqlite-core'

export type LinkPreviewStatus = LinkPreviewData['status']

export const linkPreviews = sqliteTable('site_link_previews', {
  url: text('url').primaryKey(),
  platform: text('platform').$type<LinkPlatform>().notNull(),
  status: text('status').$type<LinkPreviewStatus>().notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  fetchedAt: text('fetched_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  errorCode: text('error_code'),
})

export type LinkPreviewRecord = typeof linkPreviews.$inferSelect
export type NewLinkPreviewRecord = typeof linkPreviews.$inferInsert
