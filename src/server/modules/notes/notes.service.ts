import type { ManagedNoteListQuery } from './notes.types'
import type { ManagedNote, ManagedNoteList, NoteInput, NoteStatus } from '@/lib/notes'
import type { AppDatabase } from '@/server/infra/db/client'
import type { NoteRecord } from '@/server/infra/db/schema/notes'
import { randomUUID } from 'node:crypto'
import { NOTE_STATUSES, noteInputSchema } from '@/lib/notes'
import { db as defaultDb } from '@/server/infra/db/client'
import { isUniqueConstraintError } from '@/server/infra/db/errors'
import {
  countManagedNotes,
  deleteNoteRecordById,
  findNoteById,
  findPublicNoteBySlug,
  insertNoteRecord,
  listAllNoteRecords,
  listManagedNoteSummaries,
  listNoteRecordsByIds,
  listNoteTagRows,
  listPublicNoteRecords,
  updateNoteRecordById,
} from './notes.repository'

export interface PublicNote {
  slug: string
  title: string
  description: string
  date: string
  status: NoteStatus
  tags: string[]
  draft: boolean
  content: string
}

type NoteErrorStatus = 400 | 404 | 409 | 413

const defaultErrorCodes = {
  400: 'NOTE_INVALID_INPUT',
  404: 'NOTE_NOT_FOUND',
  409: 'NOTE_SLUG_TAKEN',
  413: 'NOTE_TOO_LARGE',
} as const

export type NoteServiceErrorCode = (typeof defaultErrorCodes)[NoteErrorStatus] | 'NOTE_INVALID_MDX'

export class NoteServiceError extends Error {
  readonly statusCode: NoteErrorStatus
  readonly code: NoteServiceErrorCode

  constructor(
    statusCode: NoteErrorStatus,
    message: string,
    code: NoteServiceErrorCode = defaultErrorCodes[statusCode],
  ) {
    super(message)
    this.statusCode = statusCode
    this.code = code
    this.name = 'NoteServiceError'
  }
}

function toPublicNote(row: NoteRecord): PublicNote {
  return {
    slug: row.slug,
    title: row.title,
    description: row.description,
    date: row.date,
    status: row.status,
    tags: Array.isArray(row.tags) ? row.tags : [],
    draft: row.draft,
    content: row.content,
  }
}

function toManagedNote(row: NoteRecord): ManagedNote {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    date: row.date,
    status: row.status,
    tags: Array.isArray(row.tags) ? row.tags : [],
    draft: row.draft,
    content: row.content,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function parseNoteInput(input: unknown): NoteInput {
  const parsed = noteInputSchema.safeParse(input)
  if (!parsed.success) {
    throw new NoteServiceError(
      400,
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
    )
  }
  return parsed.data
}

function mapWriteError(error: unknown): never {
  if (isUniqueConstraintError(error)) {
    throw new NoteServiceError(409, '笔记地址已被使用', 'NOTE_SLUG_TAKEN')
  }
  throw error
}

export async function validateNoteContent(content: string, compileCheck: boolean): Promise<void> {
  try {
    if (compileCheck) {
      const { validatePostCompilation } = await import('@/server/modules/posts/posts-compile')
      await validatePostCompilation(content)
    } else {
      const { validatePostMdx } = await import('@/server/modules/posts/posts-mdx')
      await validatePostMdx(content)
    }
  } catch (error) {
    const detail = error instanceof Error && error.message ? `：${error.message.slice(0, 180)}` : ''
    throw new NoteServiceError(400, `正文 MDX 校验失败${detail}`, 'NOTE_INVALID_MDX')
  }
}

/** 读取所有公开笔记（draft = false），按日期与更新时间倒序。 */
export async function listPublicNotes(database: AppDatabase = defaultDb): Promise<PublicNote[]> {
  const rows = await listPublicNoteRecords(database)
  return rows.map(toPublicNote)
}

/** 根据 slug 读取单篇公开笔记（draft = false）。 */
export async function findPublicNote(slug: string, database: AppDatabase = defaultDb): Promise<PublicNote | undefined> {
  const row = await findPublicNoteBySlug(slug, database)
  return row ? toPublicNote(row) : undefined
}

/** 读取后台全部笔记（用于导出或全局标签/重复检测）。 */
export async function listManagedNotes(database: AppDatabase = defaultDb): Promise<ManagedNote[]> {
  const rows = await listAllNoteRecords(database)
  return rows.map(toManagedNote)
}

/** 汇总所有笔记使用过的标签，按出现次数倒序。 */
export async function listAllNoteTags(database: AppDatabase = defaultDb): Promise<string[]> {
  const rows = await listNoteTagRows(database)
  const counts = new Map<string, number>()
  for (const row of rows) {
    for (const tag of Array.isArray(row.tags) ? row.tags : []) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag)
}

async function getNoteRecord(id: string, database: AppDatabase): Promise<NoteRecord> {
  const row = await findNoteById(id, database)
  if (!row) throw new NoteServiceError(404, '笔记不存在')
  return row
}

export async function getManagedNote(id: string, database: AppDatabase = defaultDb): Promise<ManagedNote> {
  return toManagedNote(await getNoteRecord(id, database))
}

const VALID_NOTE_STATUS_SET = new Set<string>(NOTE_STATUSES)
const MANAGED_NOTE_PAGE_SIZE = 20

/** 后台笔记列表查询，支持搜索词、进度状态、公开/草稿筛选、标签筛选与分页。 */
export async function getManagedNoteList(
  options: ManagedNoteListQuery = {},
  database: AppDatabase = defaultDb,
): Promise<ManagedNoteList> {
  const query = options.query?.trim().toLowerCase() ?? ''
  const status =
    options.status && VALID_NOTE_STATUS_SET.has(options.status) ? (options.status as NoteStatus) : undefined
  const visibility = options.visibility === 'public' || options.visibility === 'draft' ? options.visibility : 'all'
  const tag = options.tag?.trim() ?? ''

  const [rows, counts, availableTags] = await Promise.all([
    listManagedNoteSummaries({ status, visibility }, database),
    countManagedNotes(database),
    listAllNoteTags(database),
  ])

  let filtered = rows.map((row) => ({
    ...row,
    tags: Array.isArray(row.tags) ? row.tags : [],
  }))
  if (tag) {
    filtered = filtered.filter((note) => note.tags.includes(tag))
  }
  if (query) {
    filtered = filtered.filter((note) =>
      `${note.title} ${note.slug} ${note.description} ${note.tags.join(' ')}`.toLowerCase().includes(query),
    )
  }

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / MANAGED_NOTE_PAGE_SIZE))
  const page = Math.min(totalPages, Math.max(1, options.page ?? 1))
  const offset = (page - 1) * MANAGED_NOTE_PAGE_SIZE
  const pageIds = filtered.slice(offset, offset + MANAGED_NOTE_PAGE_SIZE).map((note) => note.id)

  const pageRows = await listNoteRecordsByIds(pageIds, database)

  return {
    notes: pageRows.map(toManagedNote),
    total,
    page,
    totalPages,
    counts,
    availableTags,
  }
}

export async function createNote(rawInput: unknown, database: AppDatabase = defaultDb): Promise<ManagedNote> {
  const input = parseNoteInput(rawInput)
  await validateNoteContent(input.content, !input.draft)
  const now = new Date().toISOString()
  const id = randomUUID()
  try {
    const created = await insertNoteRecord(
      {
        id,
        ...input,
        createdAt: now,
        updatedAt: now,
      },
      database,
    )
    return toManagedNote(created)
  } catch (error) {
    mapWriteError(error)
  }
}

export async function updateNote(
  id: string,
  rawInput: unknown,
  database: AppDatabase = defaultDb,
): Promise<{ note: ManagedNote; previousSlug: string }> {
  const existing = await getNoteRecord(id, database)
  const input = parseNoteInput(rawInput)
  await validateNoteContent(input.content, !input.draft)
  const now = new Date().toISOString()
  try {
    const updated = await updateNoteRecordById(
      id,
      {
        ...input,
        updatedAt: now,
      },
      database,
    )
    if (!updated) throw new NoteServiceError(404, '笔记不存在')
    return { note: toManagedNote(updated), previousSlug: existing.slug }
  } catch (error) {
    mapWriteError(error)
  }
}

export async function setNoteVisibility(
  id: string,
  draft: boolean,
  database: AppDatabase = defaultDb,
): Promise<ManagedNote> {
  const existing = await getNoteRecord(id, database)
  if (!draft && existing.draft) {
    await validateNoteContent(existing.content, true)
  }
  const now = new Date().toISOString()
  const updated = await updateNoteRecordById(id, { draft, updatedAt: now }, database)
  if (!updated) throw new NoteServiceError(404, '笔记不存在')
  return toManagedNote(updated)
}

export async function deleteNote(id: string, database: AppDatabase = defaultDb): Promise<{ id: string; slug: string }> {
  const deleted = await deleteNoteRecordById(id, database)
  if (!deleted) throw new NoteServiceError(404, '笔记不存在')
  return deleted
}
