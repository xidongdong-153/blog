import type { AppDatabase } from '@/server/infra/db/client'
import { desc, eq } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { articleSummaries } from '@/server/infra/db/schema/posts'
import { classifyAiError, getReadyTextModelConfig } from '@/server/modules/ai/text-model/text-model.service'
import { recordSystemLog } from '@/server/modules/system/system-log.service'
import { computeArticleContentHash, getArticleSummaryBySlug } from './posts-summary-cache'
import { generateSummaryForPost } from './posts-summary.service'
import { getManagedPost, listPublishedPosts, PostServiceError } from './posts.service'

export type AdminSummaryStatus = 'fresh' | 'stale' | 'missing' | 'disabled'
export type AdminSummaryFilter = 'all' | AdminSummaryStatus | 'orphaned'

export interface AdminSummaryCounts {
  published: number
  fresh: number
  stale: number
  missing: number
  disabled: number
  orphaned: number
}

export interface AdminSummaryModelStatus {
  ready: boolean
  protocol: string | null
  modelId: string | null
}

export interface AdminSummaryPostItem {
  postId: string
  slug: string
  title: string
  date: string
  status: AdminSummaryStatus
  disableAiSummary: boolean
  contentHash: string
  cachedSummary: string | null
  cachedHash: string | null
  cachedModel: string | null
  cachedProtocol: string | null
  cachedUpdatedAt: string | null
}

export interface AdminOrphanedSummaryItem {
  slug: string
  summary: string
  contentHash: string
  model: string
  protocol: string
  createdAt: string
  updatedAt: string
}

export interface AdminSummaryOverview {
  counts: AdminSummaryCounts
  model: AdminSummaryModelStatus
  items: AdminSummaryPostItem[]
  orphaned: AdminOrphanedSummaryItem[]
}

export interface AdminSummarySyncItemResult {
  postId: string
  slug: string
  title: string
  outcome: 'generated' | 'skipped' | 'disabled' | 'failed'
  reason?: string
}

export interface AdminSummarySyncResult {
  total: number
  generated: number
  skipped: number
  disabled: number
  failed: number
  modelReady: boolean
  items: AdminSummarySyncItemResult[]
}

export interface GenerateSingleSummaryResult {
  postId: string
  slug: string
  summary: string
  contentHash: string
  model: string
  protocol: string
  updatedAt: string
}

export interface DeleteSummaryCacheResult {
  deleted: true
  slug: string
}

export type SummaryAdminErrorStatus = 400 | 404

export class SummaryAdminServiceError extends Error {
  readonly statusCode: SummaryAdminErrorStatus
  readonly code: string

  constructor(statusCode: SummaryAdminErrorStatus, message: string, code = 'SUMMARY_OPERATION_FAILED') {
    super(message)
    this.statusCode = statusCode
    this.code = code
    this.name = 'SummaryAdminServiceError'
  }
}

export async function getAdminSummaryOverview(
  options: { status?: AdminSummaryFilter; q?: string } = {},
  database: AppDatabase = defaultDb,
): Promise<AdminSummaryOverview> {
  const [publishedPosts, summaryRows, readyConfig] = await Promise.all([
    listPublishedPosts(database),
    database.select().from(articleSummaries).orderBy(desc(articleSummaries.updatedAt)),
    getReadyTextModelConfig(null, database),
  ])

  const summaryBySlug = new Map(summaryRows.map((row) => [row.slug, row]))
  const publishedSlugSet = new Set(publishedPosts.map((post) => post.slug))

  const allItems: AdminSummaryPostItem[] = publishedPosts.map((post) => {
    const contentHash = computeArticleContentHash(post.content)
    const cached = summaryBySlug.get(post.slug) ?? null
    const cachedSummary = cached?.summary.trim() ? cached.summary.trim() : null

    let status: AdminSummaryStatus
    if (post.disableAiSummary) {
      status = 'disabled'
    } else if (!cached || !cachedSummary) {
      status = 'missing'
    } else if (cached.contentHash !== contentHash) {
      status = 'stale'
    } else {
      status = 'fresh'
    }

    return {
      postId: post.commentKey,
      slug: post.slug,
      title: post.title,
      date: post.date,
      status,
      disableAiSummary: Boolean(post.disableAiSummary),
      contentHash,
      cachedSummary,
      cachedHash: cached?.contentHash ?? null,
      cachedModel: cached?.model ?? null,
      cachedProtocol: cached?.protocol ?? null,
      cachedUpdatedAt: cached ? cached.updatedAt.toISOString() : null,
    }
  })

  const allOrphaned: AdminOrphanedSummaryItem[] = summaryRows
    .filter((row) => !publishedSlugSet.has(row.slug))
    .map((row) => ({
      slug: row.slug,
      summary: row.summary,
      contentHash: row.contentHash,
      model: row.model,
      protocol: row.protocol,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }))

  const counts: AdminSummaryCounts = {
    published: allItems.length,
    fresh: allItems.filter((item) => item.status === 'fresh').length,
    stale: allItems.filter((item) => item.status === 'stale').length,
    missing: allItems.filter((item) => item.status === 'missing').length,
    disabled: allItems.filter((item) => item.status === 'disabled').length,
    orphaned: allOrphaned.length,
  }

  const filter = options.status ?? 'all'
  const query = options.q?.trim().toLowerCase()

  const items =
    filter === 'orphaned'
      ? []
      : allItems.filter((item) => {
          if (filter !== 'all' && item.status !== filter) return false
          if (query) {
            const haystack = `${item.title} ${item.slug} ${item.cachedSummary ?? ''}`.toLowerCase()
            if (!haystack.includes(query)) return false
          }
          return true
        })

  const orphaned =
    filter === 'all' || filter === 'orphaned'
      ? allOrphaned.filter((item) => {
          if (!query) return true
          const haystack = `${item.slug} ${item.summary}`.toLowerCase()
          return haystack.includes(query)
        })
      : []

  return {
    counts,
    model: {
      ready: Boolean(readyConfig),
      protocol: readyConfig?.protocol ?? null,
      modelId: readyConfig?.modelId ?? null,
    },
    items,
    orphaned,
  }
}

export async function syncAdminSummaries(
  options: { database?: AppDatabase; signal?: AbortSignal } = {},
): Promise<AdminSummarySyncResult> {
  const database = options.database ?? defaultDb
  const publishedPosts = await listPublishedPosts(database)
  const config = await getReadyTextModelConfig(null, database)

  const result: AdminSummarySyncResult = {
    total: publishedPosts.length,
    generated: 0,
    skipped: 0,
    disabled: 0,
    failed: 0,
    modelReady: Boolean(config),
    items: [],
  }

  if (!config) {
    for (const post of publishedPosts) {
      if (post.disableAiSummary) {
        result.disabled++
        result.items.push({
          postId: post.commentKey,
          slug: post.slug,
          title: post.title,
          outcome: 'disabled',
          reason: '文章已关闭 AI 摘要',
        })
      } else {
        result.skipped++
        result.items.push({
          postId: post.commentKey,
          slug: post.slug,
          title: post.title,
          outcome: 'skipped',
          reason: '文本模型未就绪',
        })
      }
    }
    recordSystemLog({ kind: 'summary-sync-result', result, cancelled: options.signal?.aborted ?? false }, database)
    return result
  }

  for (const post of publishedPosts) {
    if (options.signal?.aborted) {
      result.skipped++
      result.items.push({
        postId: post.commentKey,
        slug: post.slug,
        title: post.title,
        outcome: 'skipped',
        reason: '请求已取消',
      })
      continue
    }

    if (post.disableAiSummary) {
      result.disabled++
      result.items.push({
        postId: post.commentKey,
        slug: post.slug,
        title: post.title,
        outcome: 'disabled',
      })
      continue
    }

    try {
      const currentHash = computeArticleContentHash(post.content)
      const cached = await getArticleSummaryBySlug(post.slug, database)
      if (cached && cached.contentHash === currentHash && cached.summary.trim()) {
        result.skipped++
        result.items.push({
          postId: post.commentKey,
          slug: post.slug,
          title: post.title,
          outcome: 'skipped',
        })
        continue
      }

      await generateSummaryForPost({ id: post.commentKey, slug: post.slug, content: post.content }, config, {
        database,
        signal: options.signal,
      })
      result.generated++
      result.items.push({
        postId: post.commentKey,
        slug: post.slug,
        title: post.title,
        outcome: 'generated',
      })
    } catch (err) {
      result.failed++
      const safeError = err instanceof PostServiceError ? err : classifyAiError(err)
      result.items.push({
        postId: post.commentKey,
        slug: post.slug,
        title: post.title,
        outcome: 'failed',
        reason: safeError.message,
      })
    }
  }

  recordSystemLog({ kind: 'summary-sync-result', result, cancelled: options.signal?.aborted ?? false }, database)
  return result
}

export async function generateSinglePostSummary(
  postId: string,
  options: { database?: AppDatabase; signal?: AbortSignal } = {},
): Promise<GenerateSingleSummaryResult> {
  const database = options.database ?? defaultDb
  const { id, slug, published } = await getManagedPost(postId, database)

  if (!published) {
    throw new SummaryAdminServiceError(400, '文章尚未发布，请先发布后再生成公开摘要', 'POST_NOT_PUBLISHED')
  }
  if (published.disableAiSummary) {
    throw new SummaryAdminServiceError(400, '此文章已关闭 AI 摘要', 'SUMMARY_DISABLED')
  }

  const config = await getReadyTextModelConfig(null, database)
  if (!config) {
    throw new SummaryAdminServiceError(400, '文本模型未就绪，请先在 AI 配置中启用文本模型', 'AI_MODEL_NOT_READY')
  }

  const record = await generateSummaryForPost({ id, slug, content: published.content }, config, {
    database,
    signal: options.signal,
  })

  return {
    postId: id,
    slug: record.slug,
    summary: record.summary,
    contentHash: record.contentHash,
    model: record.model,
    protocol: record.protocol,
    updatedAt: record.updatedAt.toISOString(),
  }
}

export async function deleteSummaryCacheBySlug(
  slug: string,
  database: AppDatabase = defaultDb,
): Promise<DeleteSummaryCacheResult> {
  const normalizedSlug = slug.trim()
  if (!normalizedSlug) {
    throw new SummaryAdminServiceError(400, '无效的文章地址', 'INVALID_SLUG')
  }

  const deleted = await database
    .delete(articleSummaries)
    .where(eq(articleSummaries.slug, normalizedSlug))
    .returning({ slug: articleSummaries.slug })

  if (deleted.length === 0) {
    throw new SummaryAdminServiceError(404, '未找到对应的摘要缓存记录', 'SUMMARY_NOT_FOUND')
  }

  return { deleted: true, slug: normalizedSlug }
}
