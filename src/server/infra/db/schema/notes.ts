import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export type NoteStatusValue = 'in-progress' | 'incomplete' | 'ready' | 'archived'

export const notes = sqliteTable(
  'site_notes',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    date: text('date').notNull(),
    status: text('status').$type<NoteStatusValue>().notNull().default('in-progress'),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    draft: integer('draft', { mode: 'boolean' }).notNull().default(true),
    content: text('content').notNull().default(''),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('notes_date_idx').on(table.date),
    index('notes_draft_date_idx').on(table.draft, table.date),
    index('notes_updated_at_idx').on(table.updatedAt),
  ],
)

export type NoteRecord = typeof notes.$inferSelect
export type NewNoteRecord = typeof notes.$inferInsert
