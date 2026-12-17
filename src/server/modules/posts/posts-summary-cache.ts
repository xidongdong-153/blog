import type { BlogPost } from '@/lib/content'
import type { DbExecutor } from '@/server/infra/db/client'
import type { ArticleSummaryRecord } from '@/server/infra/db/schema/posts'
import { createHash } from 'node:crypto'
import { db as defaultDb } from '@/server/infra/db/client'
import { findArticleSummaryBySlug } from './posts-summary.repository'

/**
 * 对文章正文（MDX 原文，不含 frontmatter）计算稳定 SHA-256 十六进制哈希。
 * 任何正文字符变更均产生不同哈希；frontmatter 字段不参与计算。
 */
export function computeArticleContentHash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

export async function getArticleSummaryBySlug(
  slug: string,
  database: DbExecutor = defaultDb,
): Promise<ArticleSummaryRecord | null> {
  const record = await findArticleSummaryBySlug(slug, database)
  return record ?? null
}

export async function getPublicPostSummary(
  post: Pick<BlogPost, 'slug' | 'content' | 'disableAiSummary'>,
): Promise<string | null> {
  if (post.disableAiSummary) return null
  try {
    const record = await getArticleSummaryBySlug(post.slug)
    if (!record || record.contentHash !== computeArticleContentHash(post.content)) return null
    return record.summary.trim() || null
  } catch {
    return null
  }
}
