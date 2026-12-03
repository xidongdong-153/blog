import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export type ProjectStatusValue = 'active' | 'maintained' | 'experimental' | 'archived'

export const projects = sqliteTable(
  'site_projects',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    href: text('href'),
    github: text('github'),
    period: text('period').notNull().default(''),
    status: text('status').$type<ProjectStatusValue>().notNull().default('active'),
    sortOrder: integer('sort_order').notNull().default(0),
    visible: integer('visible', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('projects_visible_sort_idx').on(table.visible, table.sortOrder),
    index('projects_updated_at_idx').on(table.updatedAt),
  ],
)

export type ProjectRecord = typeof projects.$inferSelect
export type NewProjectRecord = typeof projects.$inferInsert
