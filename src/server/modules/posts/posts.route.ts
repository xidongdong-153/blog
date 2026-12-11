import type { Context } from 'hono'
import type { LinkPreviewData } from '@/lib/link-cards'
import type { AppDatabase } from '@/server/infra/db/client'
import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { z } from 'zod/v3'
import { canonicalizeLinkUrl } from '@/lib/link-cards'
import { MAX_IMPORT_BYTES, MAX_POST_BYTES } from '@/lib/posts'
import { getReadyTextModelConfig } from '@/server/modules/ai/text-model/text-model.service'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import {
  createRouteErrorHandler,
  jsonFailure,
  jsonSuccess,
  PayloadTooLargeError,
  readJsonBody,
  readLimitedFormData,
} from '@/server/shared/http'
import { resolveLinkPreview } from './link-preview.service'
import { generatePostDraft, PostDraftServiceError } from './posts-draft.service'
import { generateSummaryForPost } from './posts-summary.service'
import { exportPosts, importPosts, preflightImport } from './posts-transfer'
import { generatePostWritingAssistance, PostWritingServiceError } from './posts-writing.service'
import {
  createPost,
  deletePost,
  getManagedPost,
  getManagedPostList,
  PostServiceError,
  publishPost,
  savePost,
  withdrawPost,
} from './posts.service'

const revisionSchema = z.number().int().positive()
const MAX_POST_BODY_BYTES = MAX_POST_BYTES * 2 + 128 * 1024
const MAX_DRAFT_BODY_BYTES = 32 * 1024
// JSON 可以用六字节的 Unicode 转义表示单个 ASCII 字符。
const MAX_WRITING_BODY_BYTES = MAX_POST_BYTES * 6 + 1024
const MAX_ACTION_BODY_BYTES = 64 * 1024
const MAX_IMPORT_BODY_BYTES = MAX_IMPORT_BYTES + 128 * 1024
const MAX_UNFURL_BATCH = 10
const UNFURL_ROUTE_CONCURRENCY = 3

const unfurlLinkPreviewsSchema = z.union([
  z.object({ url: z.string().trim().min(1).max(2048), forceRefresh: z.boolean().optional() }).strict(),
  z
    .object({
      urls: z.array(z.string().trim().min(1).max(2048)).max(MAX_UNFURL_BATCH),
      forceRefresh: z.boolean().optional(),
    })
    .strict(),
])

async function readJsonWithLimit(c: Context, maxBytes: number, tooLargeMessage?: string): Promise<unknown> {
  try {
    return await readJsonBody(c, maxBytes)
  } catch (error) {
    if (tooLargeMessage && error instanceof PayloadTooLargeError) {
      throw new PostServiceError(413, tooLargeMessage)
    }
    throw error
  }
}

export function createPostsRoute(
  options: { database?: AppDatabase; session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const database = options.database
  const route = new Hono()
  route.use('*', requireSiteAdmin({ resolveSession: options.session, forbiddenMessage: '仅站长可管理文章' }))
  route.onError(
    createRouteErrorHandler({
      logTag: 'Posts',
      defaultMessage: '文章操作失败，请稍后重试',
      mapError: (error) => {
        if (error instanceof PostDraftServiceError || error instanceof PostWritingServiceError) {
          return { message: error.message, status: error.statusCode, code: error.code }
        }
        if (error instanceof PostServiceError) {
          return { message: error.message, status: error.statusCode, code: error.code }
        }
        return null
      },
    }),
  )

  route.get('/', async (c) => {
    const query = z
      .object({
        q: z.string().max(240).optional(),
        status: z.enum(['all', 'draft', 'published']).default('all'),
        page: z.coerce.number().int().min(1).default(1),
      })
      .parse(c.req.query())
    return jsonSuccess(
      c,
      await getManagedPostList({ query: query.q, status: query.status, page: query.page }, database),
    )
  })
  route.post('/', async (c) => {
    return jsonSuccess(c, await createPost(await readJsonWithLimit(c, MAX_POST_BODY_BYTES), database), 201)
  })

  route.post('/generate-draft', async (c) => {
    return jsonSuccess(
      c,
      await generatePostDraft(await readJsonWithLimit(c, MAX_DRAFT_BODY_BYTES, '内容概述请求过大'), {
        database,
        signal: c.req.raw.signal,
      }),
    )
  })

  route.post('/writing-assistance', async (c) => {
    return jsonSuccess(
      c,
      await generatePostWritingAssistance(await readJsonWithLimit(c, MAX_WRITING_BODY_BYTES, '写作请求过大'), {
        database,
        signal: c.req.raw.signal,
      }),
    )
  })

  route.post('/link-previews/unfurl', async (c) => {
    const body = unfurlLinkPreviewsSchema.parse(await readJsonWithLimit(c, MAX_ACTION_BODY_BYTES))
    const rawUrls = 'url' in body ? [body.url] : body.urls
    const canonicalUrls: string[] = []
    const seen = new Set<string>()

    for (const rawUrl of rawUrls) {
      const canonical = canonicalizeLinkUrl(rawUrl)
      if (!canonical) {
        return jsonFailure(c, '仅支持有效的 HTTP(S) 链接地址', 400, 'INVALID_LINK_URL')
      }
      if (!seen.has(canonical)) {
        seen.add(canonical)
        canonicalUrls.push(canonical)
      }
    }

    if (canonicalUrls.length === 0) {
      return jsonSuccess(c, { previews: [] })
    }

    const results = Array.from({ length: canonicalUrls.length }) as Array<LinkPreviewData | null>
    let cursor = 0
    async function worker() {
      for (;;) {
        const index = cursor++
        if (index >= canonicalUrls.length) return
        results[index] = await resolveLinkPreview(canonicalUrls[index], {
          forceRefresh: body.forceRefresh,
          database,
        })
      }
    }

    await Promise.all(Array.from({ length: Math.min(UNFURL_ROUTE_CONCURRENCY, canonicalUrls.length) }, worker))
    return jsonSuccess(c, {
      previews: results.filter((item): item is LinkPreviewData => item !== null),
    })
  })

  route.post('/import/preview', async (c) => {
    let form: FormData
    try {
      form = await readLimitedFormData(c, MAX_IMPORT_BODY_BYTES)
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        throw new PostServiceError(413, '导入文件不能超过 20 MiB')
      }
      throw error
    }
    const file = form.get('file')
    if (!(file instanceof File)) throw new PostServiceError(400, '请选择导入文件')
    if (file.size > MAX_IMPORT_BYTES) throw new PostServiceError(413, '导入文件不能超过 20 MiB')
    return jsonSuccess(c, await preflightImport(file.name, new Uint8Array(await file.arrayBuffer()), database))
  })
  route.post('/import', async (c) => {
    const body = z
      .object({ posts: z.array(z.unknown()).min(1).max(100) })
      .strict()
      .parse(await readJsonWithLimit(c, MAX_IMPORT_BODY_BYTES))
    return jsonSuccess(c, { imported: await importPosts(body.posts, database) }, 201)
  })
  route.get('/export', async (c) => {
    const version = z.enum(['draft', 'published']).parse(c.req.query('version'))
    const result = await exportPosts(version, undefined, database)
    return new Response(Buffer.from(result.data), {
      headers: {
        'Content-Type': result.contentType,
        'Content-Disposition': `attachment; filename="${result.filename}"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })
  route.get('/:id', async (c) => jsonSuccess(c, await getManagedPost(c.req.param('id'), database)))
  route.put('/:id', async (c) => {
    const body = z
      .object({ revision: revisionSchema, slug: z.unknown(), document: z.unknown() })
      .strict()
      .parse(await readJsonWithLimit(c, MAX_POST_BODY_BYTES))
    return jsonSuccess(
      c,
      await savePost(c.req.param('id'), body.revision, { slug: body.slug, document: body.document }, database),
    )
  })
  route.post('/:id/publish', async (c) => {
    const { revision } = z
      .object({ revision: revisionSchema })
      .strict()
      .parse(await readJsonWithLimit(c, MAX_ACTION_BODY_BYTES))
    return jsonSuccess(c, await publishPost(c.req.param('id'), revision, database))
  })
  route.post('/:id/withdraw', async (c) => {
    const { revision } = z
      .object({ revision: revisionSchema })
      .strict()
      .parse(await readJsonWithLimit(c, MAX_ACTION_BODY_BYTES))
    return jsonSuccess(c, await withdrawPost(c.req.param('id'), revision, database))
  })
  route.delete('/:id', async (c) => {
    const { revision } = z
      .object({ revision: revisionSchema })
      .strict()
      .parse(await readJsonWithLimit(c, MAX_ACTION_BODY_BYTES))
    await deletePost(c.req.param('id'), revision, database)
    return jsonSuccess(c, { deleted: true })
  })
  route.get('/:id/export', async (c) => {
    const version = z.enum(['draft', 'published']).parse(c.req.query('version'))
    const result = await exportPosts(version, c.req.param('id'), database)
    return new Response(Buffer.from(result.data), {
      headers: {
        'Content-Type': result.contentType,
        'Content-Disposition': `attachment; filename="${result.filename}"`,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })
  route.post('/:id/summary', async (c) => {
    const { id, slug, published } = await getManagedPost(c.req.param('id'), database)
    if (!published) throw new PostServiceError(400, '请先发布文章')
    if (published.disableAiSummary) throw new PostServiceError(400, '此文章已关闭 AI 摘要')
    const config = await getReadyTextModelConfig(null, database)
    if (!config) throw new PostDraftServiceError(400, '请先在 AI 中配置并启用模型', 'AI_MODEL_NOT_READY')
    await generateSummaryForPost({ id, slug, content: published.content }, config, {
      database,
      signal: c.req.raw.signal,
    })
    return jsonSuccess(c, { generated: true })
  })
  return route
}

export const postsRoute = createPostsRoute()
