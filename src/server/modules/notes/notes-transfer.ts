import type { NoteExportResult, NoteVisibilityFilter } from './notes.types'
import type { NoteImportCandidate, NoteInput } from '@/lib/notes'
import type { AppDatabase } from '@/server/infra/db/client'
import { randomUUID } from 'node:crypto'
import { strFromU8, strToU8, Unzip, UnzipInflate, zipSync } from 'fflate'
import matter from 'gray-matter'
import { JSON_SCHEMA, load } from 'js-yaml'
import { MAX_IMPORT_NOTE_BYTES, MAX_IMPORT_NOTES, NOTE_STATUSES, noteInputSchema, suggestNoteSlug } from '@/lib/notes'
import { db as defaultDb } from '@/server/infra/db/client'
import { isUniqueConstraintError } from '@/server/infra/db/errors'
import { insertNoteRecord } from './notes.repository'
import { getManagedNote, listManagedNotes, NoteServiceError, validateNoteContent } from './notes.service'

const VALID_STATUS_SET = new Set<string>(NOTE_STATUSES)

function readNoteArchive(data: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let end = -1
  for (let offset = data.length - 22; offset >= Math.max(0, data.length - 65557); offset--) {
    if (
      view.getUint32(offset, true) === 0x06054b50 &&
      offset + 22 + view.getUint16(offset + 20, true) === data.length
    ) {
      end = offset
      break
    }
  }
  if (end < 0 || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) {
    throw new NoteServiceError(400, '不支持此 ZIP 格式')
  }

  const count = view.getUint16(end + 10, true)
  let offset = view.getUint32(end + 16, true)
  if (count > MAX_IMPORT_NOTES * 3 + 1) {
    throw new NoteServiceError(413, '一次最多导入 100 篇笔记')
  }

  const names = new Set<string>()
  let declaredSize = 0
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) {
      throw new NoteServiceError(400, 'ZIP 目录无效')
    }
    const length = view.getUint16(offset + 28, true)
    const extra = view.getUint16(offset + 30, true)
    const comment = view.getUint16(offset + 32, true)
    if (offset + 46 + length + extra + comment > end) {
      throw new NoteServiceError(400, 'ZIP 目录不完整')
    }
    const name = strFromU8(data.subarray(offset + 46, offset + 46 + length))
    const mode = (view.getUint32(offset + 38, true) >>> 16) & 0xf000
    if (
      name.startsWith('/') ||
      /^[a-z]:/i.test(name) ||
      [...name].some((char) => char.charCodeAt(0) < 32 || char === '\\') ||
      name.split('/').some((part) => part === '..' || part === '.') ||
      names.has(name) ||
      ![0, 0x8000, 0x4000].includes(mode)
    ) {
      throw new NoteServiceError(400, 'ZIP 包含无效路径、重复文件或链接')
    }
    if (!name.endsWith('/') && name !== 'manifest.json' && !/\.mdx?$/i.test(name)) {
      throw new NoteServiceError(400, 'ZIP 只支持 Markdown、MDX 和 manifest.json')
    }
    declaredSize += view.getUint32(offset + 24, true)
    if (declaredSize > MAX_IMPORT_NOTE_BYTES) {
      throw new NoteServiceError(413, 'ZIP 解压后不能超过 20 MiB')
    }
    names.add(name)
    offset += 46 + length + extra + comment
  }

  const files: Record<string, Uint8Array> = Object.create(null)
  let total = 0
  const startedNames = new Set<string>()
  const archive = new Unzip((file) => {
    if (!names.has(file.name) || startedNames.has(file.name)) {
      throw new NoteServiceError(400, 'ZIP 文件与目录不一致或包含重复文件')
    }
    startedNames.add(file.name)
    if (file.name.endsWith('/')) return
    const chunks: Uint8Array[] = []
    let length = 0
    file.ondata = (error, chunk, final) => {
      if (error) throw new NoteServiceError(400, 'ZIP 解压失败')
      total += chunk.length
      length += chunk.length
      if (total > MAX_IMPORT_NOTE_BYTES) {
        file.terminate()
        throw new NoteServiceError(413, 'ZIP 解压后不能超过 20 MiB')
      }
      chunks.push(chunk)
      if (final) {
        const result = new Uint8Array(length)
        let at = 0
        for (const item of chunks) {
          result.set(item, at)
          at += item.length
        }
        files[file.name] = result
      }
    }
    file.start()
  })
  archive.register(UnzipInflate)
  for (let start = 0; start < data.length; start += 4096) {
    archive.push(data.subarray(start, start + 4096), start + 4096 >= data.length)
  }
  if (Object.keys(files).length !== [...names].filter((name) => !name.endsWith('/')).length) {
    throw new NoteServiceError(400, 'ZIP 文件不完整')
  }
  return files
}

function normalizeDateField(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'string' && value.trim()) return value.trim()
  return new Date().toISOString().slice(0, 10)
}

function normalizeTagsField(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
  }
  if (typeof value === 'string') {
    return value
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return []
}

function extractFirstHeading(content: string): string {
  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.startsWith('# ')) {
      return trimmed.slice(2).trim()
    }
  }
  return ''
}

function resolveSlugCandidate(
  metaSlug: unknown,
  filename: string,
  title: string,
  date: string,
): { slug: string; generatedFromTitle: boolean } {
  if (typeof metaSlug === 'string' && metaSlug.trim()) {
    return { slug: metaSlug.trim(), generatedFromTitle: false }
  }
  const parts = filename.replace(/\\/g, '/').split('/')
  const rawBase = parts.at(-1)?.replace(/\.mdx?$/i, '') ?? ''
  const base = (rawBase === 'note' || rawBase === 'index') && parts.length > 1 ? (parts.at(-2) ?? rawBase) : rawBase
  const normalized = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) {
    return { slug: normalized, generatedFromTitle: normalized !== base }
  }
  return { slug: suggestNoteSlug(title || base, date), generatedFromTitle: true }
}

/** 校验导入文件（支持 .md / .mdx / .zip）并返回逐篇导入候选。 */
export async function preflightNoteImport(
  filename: string,
  data: Uint8Array,
  database: AppDatabase = defaultDb,
): Promise<NoteImportCandidate[]> {
  if (data.length > MAX_IMPORT_NOTE_BYTES) {
    throw new NoteServiceError(413, '导入文件不能超过 20 MiB')
  }

  let files: Record<string, Uint8Array>
  try {
    if (/\.zip$/i.test(filename)) {
      files = readNoteArchive(data)
    } else if (/\.mdx?$/i.test(filename)) {
      files = { [filename]: data }
    } else {
      throw new NoteServiceError(400, '请选择 .md、.mdx 或 .zip 文件')
    }
  } catch (error) {
    if (error instanceof NoteServiceError) throw error
    throw new NoteServiceError(400, '无法读取导入文件')
  }

  if (files['manifest.json']) {
    try {
      const manifest: unknown = JSON.parse(strFromU8(files['manifest.json']))
      if (!manifest || typeof manifest !== 'object' || !('version' in manifest) || manifest.version !== 1) {
        throw new Error('不支持此格式版本')
      }
    } catch {
      throw new NoteServiceError(400, '导出包版本不受支持')
    }
    delete files['manifest.json']
  }

  const entries = Object.entries(files)
  if (!entries.length || entries.length > MAX_IMPORT_NOTES) {
    throw new NoteServiceError(400, '请选择 1 至 100 篇笔记')
  }

  const existingSlugs = new Set((await listManagedNotes(database)).map((note) => note.slug))
  const seenSlugs = new Set<string>()
  const results: NoteImportCandidate[] = []

  for (const [name, bytes] of entries) {
    const candidate: NoteImportCandidate = { filename: name, errors: [], warnings: [] }
    results.push(candidate)
    try {
      if (bytes.length > 1024 * 1024 + 65536) throw new Error('单篇笔记文件过大')
      const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      const { data: meta, content } = matter(source, {
        engines: {
          yaml: (text: string) => load(text, { schema: JSON_SCHEMA }) as object,
          js: () => {
            throw new Error('仅支持 YAML frontmatter')
          },
          json: () => {
            throw new Error('仅支持 YAML frontmatter')
          },
        },
      })

      const fields = (meta ?? {}) as Record<string, unknown>
      const fileStem =
        name
          .replace(/\\/g, '/')
          .split('/')
          .at(-1)
          ?.replace(/\.mdx?$/i, '') ?? 'note'
      const rawTitle =
        typeof fields.title === 'string' && fields.title.trim()
          ? fields.title.trim()
          : extractFirstHeading(content) || fileStem
      const date = normalizeDateField(fields.date)
      if (fields.date === undefined) {
        candidate.warnings.push(`未设置日期，已默认填入 ${date}`)
      }
      const status = fields.status === undefined ? 'in-progress' : fields.status
      if (fields.status !== undefined && (typeof fields.status !== 'string' || !VALID_STATUS_SET.has(fields.status))) {
        throw new Error('status 必须是 in-progress、incomplete、ready 或 archived 之一')
      }
      const draft = fields.draft === undefined ? true : fields.draft === true
      const { slug, generatedFromTitle } = resolveSlugCandidate(fields.slug, name, rawTitle, date)
      if (generatedFromTitle) {
        candidate.warnings.push('文件名无法直接作为访问地址，已自动生成地址，可按需修改')
      }

      const parsed = noteInputSchema.safeParse({
        slug,
        title: rawTitle,
        description: typeof fields.description === 'string' ? fields.description : '',
        date,
        status,
        tags: normalizeTagsField(fields.tags),
        draft,
        content,
      })
      if (!parsed.success) {
        throw new Error(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'))
      }

      candidate.input = parsed.data
      if (existingSlugs.has(parsed.data.slug) || seenSlugs.has(parsed.data.slug)) {
        candidate.errors.push('笔记地址重复，请修改地址后重新导入')
      }
      seenSlugs.add(parsed.data.slug)

      await validateNoteContent(content, !parsed.data.draft)
      if (/!?\[[^\]]*\]\((?!https?:|mailto:|\/|#)[^)]+\)/.test(content)) {
        candidate.warnings.push('正文含相对资源路径，请改用公共资源路径或外部 URL')
      }
    } catch (error) {
      candidate.errors.push(error instanceof Error ? error.message : '文件校验失败')
    }
  }

  return results
}

/** 批量写入已校验的笔记记录，并返回导入数量与新笔记。 */
export async function importNotes(
  inputs: unknown[],
  database: AppDatabase = defaultDb,
): Promise<{ imported: number; slugs: string[] }> {
  if (!inputs.length || inputs.length > MAX_IMPORT_NOTES) {
    throw new NoteServiceError(400, '一次导入 1 至 100 篇笔记')
  }

  const validInputs: NoteInput[] = []
  let totalBytes = 0
  for (const raw of inputs) {
    const parsed = noteInputSchema.safeParse(raw)
    if (!parsed.success) {
      throw new NoteServiceError(
        400,
        parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('；'),
      )
    }
    totalBytes += strToU8(parsed.data.content).length
    if (totalBytes > MAX_IMPORT_NOTE_BYTES) {
      throw new NoteServiceError(413, '批量正文不能超过 20 MiB')
    }
    await validateNoteContent(parsed.data.content, !parsed.data.draft)
    validInputs.push(parsed.data)
  }

  const now = new Date().toISOString()
  try {
    await database.transaction(async (tx) => {
      for (const item of validInputs) {
        await insertNoteRecord(
          {
            id: randomUUID(),
            ...item,
            createdAt: now,
            updatedAt: now,
          },
          tx,
        )
      }
    })
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new NoteServiceError(409, '笔记地址重复，未导入任何笔记', 'NOTE_SLUG_TAKEN')
    }
    throw error
  }

  return { imported: validInputs.length, slugs: validInputs.map((item) => item.slug) }
}

/** 直接解析并导入上传的 .md / .mdx / .zip 文件。 */
export async function importNoteArchive(
  filename: string,
  data: Uint8Array,
  database: AppDatabase = defaultDb,
): Promise<{ imported: number; slugs: string[] }> {
  const candidates = await preflightNoteImport(filename, data, database)
  const failed = candidates.filter((item) => !item.input || item.errors.length > 0)
  if (failed.length > 0) {
    const summary = failed
      .slice(0, 3)
      .map((item) => `${item.filename}: ${item.errors.join('；') || '格式无效'}`)
      .join(' | ')
    throw new NoteServiceError(400, `部分文件未能通过校验（${summary}）`)
  }
  return importNotes(
    candidates.map((item) => item.input),
    database,
  )
}

function serializeNoteMarkdown(note: NoteInput): string {
  const header = matter
    .stringify('', {
      title: note.title,
      description: note.description,
      date: note.date,
      status: note.status,
      tags: note.tags,
      draft: note.draft,
      slug: note.slug,
    })
    .replace(/\n+$/, '\n')
  return header + note.content
}

/** 导出单篇 .md 或全部笔记为 .zip 压缩包。 */
export async function exportNotes(
  options: { id?: string; visibility?: NoteVisibilityFilter } = {},
  database: AppDatabase = defaultDb,
): Promise<NoteExportResult> {
  if (options.id) {
    const note = await getManagedNote(options.id, database)
    return {
      filename: `${note.slug}.md`,
      data: strToU8(serializeNoteMarkdown(note)),
      contentType: 'text/markdown; charset=utf-8',
    }
  }

  const allNotes = await listManagedNotes(database)
  const selected = allNotes.filter((note) => {
    if (options.visibility === 'public') return !note.draft
    if (options.visibility === 'draft') return note.draft
    return true
  })

  if (!selected.length) {
    throw new NoteServiceError(400, '没有可导出的笔记')
  }

  const files: Record<string, Uint8Array> = Object.create(null)
  for (const note of selected) {
    files[`${note.slug}.md`] = strToU8(serializeNoteMarkdown(note))
  }
  files['manifest.json'] = strToU8(
    JSON.stringify({
      version: 1,
      type: 'notes',
      count: selected.length,
      exportedAt: new Date().toISOString(),
    }),
  )

  return {
    filename: 'notes.zip',
    data: zipSync(files),
    contentType: 'application/zip',
  }
}
