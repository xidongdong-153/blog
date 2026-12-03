import { z } from 'zod/v3'

export const NOTE_STATUSES = ['in-progress', 'incomplete', 'ready', 'archived'] as const
export type NoteStatus = (typeof NOTE_STATUSES)[number]

export const NOTE_STATUS_LABELS: Record<NoteStatus, string> = {
  'in-progress': '进行中',
  incomplete: '待补充',
  ready: '已整理',
  archived: '已归档',
}

export const MAX_NOTE_BYTES = 1024 * 1024
export const MAX_IMPORT_NOTES = 100
export const MAX_IMPORT_NOTE_BYTES = 20 * 1024 * 1024

export const noteDateSchema = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}, '请输入有效日期')

export const noteSlugSchema = z
  .string()
  .trim()
  .min(1, '请输入笔记地址')
  .max(128, '笔记地址不能超过 128 个字符')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '笔记地址仅支持小写字母、数字和连字符')

export const noteStatusSchema = z.enum(NOTE_STATUSES, {
  errorMap: () => ({ message: '笔记状态无效' }),
})

export const noteInputSchema = z
  .object({
    slug: noteSlugSchema,
    title: z.string().trim().min(1, '请输入笔记标题').max(240, '笔记标题不能超过 240 个字符'),
    description: z.string().max(1000, '简介不能超过 1000 个字符').default(''),
    date: noteDateSchema,
    status: noteStatusSchema.default('in-progress'),
    tags: z
      .array(z.string().trim().min(1).max(60))
      .max(30, '最多支持 30 个标签')
      .default([])
      .transform((tags) => [...new Set(tags)]),
    draft: z.boolean().default(true),
    content: z
      .string()
      .default('')
      .refine((value) => new TextEncoder().encode(value).length <= MAX_NOTE_BYTES, '正文不能超过 1 MiB'),
  })
  .strict()

export const noteVisibilitySchema = z
  .object({
    draft: z.boolean(),
  })
  .strict()

export type NoteInput = z.infer<typeof noteInputSchema>

export interface ManagedNote extends NoteInput {
  id: string
  createdAt: string
  updatedAt: string
}

export interface ManagedNoteListCounts {
  all: number
  public: number
  draft: number
}

export interface ManagedNoteList {
  notes: ManagedNote[]
  total: number
  page: number
  totalPages: number
  counts: ManagedNoteListCounts
  availableTags: string[]
}

export interface NoteImportCandidate {
  filename: string
  input?: NoteInput
  errors: string[]
  warnings: string[]
}

/** 生成新建笔记的默认表单值。 */
export function createEmptyNote(): NoteInput {
  return {
    slug: '',
    title: '',
    description: '',
    date: new Date().toISOString().slice(0, 10),
    status: 'in-progress',
    tags: [],
    draft: true,
    content: '',
  }
}

/** 根据标题与日期推算合法的笔记 Slug。 */
export function suggestNoteSlug(title: string, date?: string): string {
  const ascii = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036F]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 128)
    .replace(/-+$/g, '')

  if (ascii && noteSlugSchema.safeParse(ascii).success) return ascii

  const trimmed = title.trim()
  if (!trimmed) return ''

  let hash = 0x811c9dc5
  for (let i = 0; i < trimmed.length; i += 1) {
    hash ^= trimmed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  const suffix = (hash >>> 0).toString(36)
  const datePrefix = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date.replace(/-/g, '')}-` : ''
  return `note-${datePrefix}${suffix}`
}
