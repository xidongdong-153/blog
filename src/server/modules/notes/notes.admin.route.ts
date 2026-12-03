import type { AppDatabase } from '@/server/infra/db/client'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { revalidatePath } from 'next/cache'
import { z } from 'zod/v3'
import { MAX_IMPORT_NOTE_BYTES, MAX_IMPORT_NOTES, MAX_NOTE_BYTES, noteVisibilitySchema } from '@/lib/notes'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { PayloadTooLargeError, readJsonBody } from '@/server/shared/http'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import { exportNotes, importNoteArchive, importNotes, preflightNoteImport } from './notes-transfer'
import {
  createNote,
  deleteNote,
  getManagedNote,
  getManagedNoteList,
  NoteServiceError,
  setNoteVisibility,
  updateNote,
} from './notes.service'

function refreshNotePaths(slugs: string[]) {
  try {
    revalidatePath('/notes')
    revalidatePath('/')
    revalidatePath('/blog/archives')
    revalidatePath('/sitemap.xml')
    for (const slug of slugs) {
      if (slug) revalidatePath(`/notes/${slug}`)
    }
  } catch {
    // 非请求上下文执行时忽略缓存失效异常
  }
}

export function createAdminNotesRoute(
  options: { database?: AppDatabase; session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const database = options.database
  const route = new Hono()

  route.use('*', requireSiteAdmin({ resolveSession: options.session, forbiddenMessage: '仅站长可管理笔记' }))

  route.onError((error, c) => {
    if (error instanceof PayloadTooLargeError) return c.json(createFailureResponse('请求内容过大'), 413)
    if (error instanceof NoteServiceError) {
      return c.json(createFailureResponse(error.message, undefined, error.code), error.statusCode)
    }
    if (error instanceof z.ZodError) {
      return c.json(createFailureResponse(error.issues.map((issue) => issue.message).join('；')), 400)
    }
    if (error instanceof SyntaxError) return c.json(createFailureResponse('请求格式无效'), 400)
    console.error('[AdminNotes] 操作失败:', error)
    return c.json(createFailureResponse('笔记操作失败，请稍后重试'), 500)
  })

  route.get('/', async (c) => {
    const query = z
      .object({
        q: z.string().max(240).optional(),
        status: z.enum(['all', 'in-progress', 'incomplete', 'ready', 'archived']).default('all'),
        visibility: z.enum(['all', 'public', 'draft']).default('all'),
        tag: z.string().max(60).optional(),
        page: z.coerce.number().int().min(1).default(1),
      })
      .parse(c.req.query())

    return c.json(
      createSuccessResponse(
        await getManagedNoteList(
          {
            query: query.q,
            status: query.status,
            visibility: query.visibility,
            tag: query.tag,
            page: query.page,
          },
          database,
        ),
      ),
    )
  })

  route.post('/', async (c) => {
    const body = await readJsonBody(c, MAX_NOTE_BYTES + 64 * 1024)
    const created = await createNote(body, database)
    refreshNotePaths([created.slug])
    return c.json(createSuccessResponse(created), 201)
  })

  // 固定路径声明在 /:id 之前
  route.post('/import/preview', async (c) => {
    const form = await c.req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) throw new NoteServiceError(400, '请选择导入文件')
    if (file.size > MAX_IMPORT_NOTE_BYTES) throw new NoteServiceError(413, '导入文件不能超过 20 MiB')
    const candidates = await preflightNoteImport(file.name, new Uint8Array(await file.arrayBuffer()), database)
    return c.json(createSuccessResponse(candidates))
  })

  route.post('/import', async (c) => {
    const contentType = c.req.header('content-type') ?? ''
    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.formData()
      const file = form.get('file')
      if (!(file instanceof File)) throw new NoteServiceError(400, '请选择导入文件')
      if (file.size > MAX_IMPORT_NOTE_BYTES) throw new NoteServiceError(413, '导入文件不能超过 20 MiB')
      const result = await importNoteArchive(file.name, new Uint8Array(await file.arrayBuffer()), database)
      refreshNotePaths(result.slugs)
      return c.json(createSuccessResponse({ imported: result.imported }), 201)
    }

    const body = z
      .object({ notes: z.array(z.unknown()).min(1).max(MAX_IMPORT_NOTES) })
      .strict()
      .parse(await readJsonBody(c, MAX_IMPORT_NOTE_BYTES))
    const result = await importNotes(body.notes, database)
    refreshNotePaths(result.slugs)
    return c.json(createSuccessResponse({ imported: result.imported }), 201)
  })

  route.get('/export', async (c) => {
    const query = z
      .object({
        id: z.string().min(1).max(128).optional(),
        visibility: z.enum(['all', 'public', 'draft']).default('all'),
      })
      .parse(c.req.query())
    const result = await exportNotes(query, database)
    return new Response(Buffer.from(result.data), {
      headers: {
        'Content-Type': result.contentType,
        'Content-Disposition': `attachment; filename="${result.filename}"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })

  route.get('/:id', async (c) => {
    return c.json(createSuccessResponse(await getManagedNote(c.req.param('id'), database)))
  })

  route.put('/:id', async (c) => {
    const body = await readJsonBody(c, MAX_NOTE_BYTES + 64 * 1024)
    const { note, previousSlug } = await updateNote(c.req.param('id'), body, database)
    refreshNotePaths([previousSlug, note.slug])
    return c.json(createSuccessResponse(note))
  })

  route.patch('/:id/visibility', async (c) => {
    const body = noteVisibilitySchema.parse(await readJsonBody(c))
    const updated = await setNoteVisibility(c.req.param('id'), body.draft, database)
    refreshNotePaths([updated.slug])
    return c.json(createSuccessResponse(updated))
  })

  route.delete('/:id', async (c) => {
    const deleted = await deleteNote(c.req.param('id'), database)
    refreshNotePaths([deleted.slug])
    return c.json(createSuccessResponse({ deleted: true, id: deleted.id }))
  })

  return route
}

export const adminNotesRoute = createAdminNotesRoute()
