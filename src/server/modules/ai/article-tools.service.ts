import type { z } from 'zod/v3'
import type { ReadySummaryConfig } from './summary-config.service'
import type {
  articleSummaryToolInputSchema,
  postCreateToolInputSchema,
  postListToolInputSchema,
  postReadToolInputSchema,
  postUpdateToolInputSchema,
} from '@/lib/ai-article'
import type { ManagedPost } from '@/lib/posts'
import type { AppDatabase } from '@/server/infra/db/client'
import { ARTICLE_READ_LENGTH } from '@/lib/ai-article'
import { imageMarkdown } from '@/lib/ai-images'
import { postDocumentPatchSchema } from '@/lib/posts'
import {
  createPost,
  getManagedPostByKey,
  getManagedPostMetadataPage,
  patchPost,
  PostServiceError,
} from '@/server/modules/posts/posts.service'
import { readAsset } from './assets.service'
import { generateSummaryForPost, generateSummaryText } from './summary.service'

function articleReference(post: ManagedPost, title = post.document.title) {
  const { id, slug, revision, published } = post
  return { id, slug, title, revision, published: Boolean(published) }
}

function articleKey({ id, slug }: { id?: string; slug?: string }) {
  if (id) return { id }
  if (slug) return { slug }
  throw new PostServiceError(400, '请提供文章 ID 或 slug')
}

export async function listArticles(input: z.output<typeof postListToolInputSchema>, database: AppDatabase) {
  const { posts, ...page } = await getManagedPostMetadataPage(input, database)
  return {
    ...page,
    posts: posts.map(({ id, slug, title, revision, status }) => ({
      id,
      slug,
      title,
      revision,
      published: status === 'published',
    })),
  }
}

export async function readArticle(input: z.output<typeof postReadToolInputSchema>, database: AppDatabase) {
  const post = await getManagedPostByKey(articleKey(input), database)
  const document = input.version === 'published' ? post.published : post.document
  if (!document) throw new PostServiceError(404, '这篇文章尚未发布，可读取工作稿')
  const { content } = document
  const offset = input.offset ?? 0
  if (offset > content.length) throw new PostServiceError(400, '正文读取位置超出范围')
  let end = Math.min(content.length, offset + ARTICLE_READ_LENGTH)
  const last = content.charCodeAt(end - 1)
  if (end < content.length && last >= 0xd800 && last <= 0xdbff) end--
  return {
    post: articleReference(post, document.title),
    document: { ...document, content: content.slice(offset, end) },
    version: input.version,
    nextOffset: end < content.length ? end : null,
  }
}

export async function createArticle(
  { slug, document }: z.output<typeof postCreateToolInputSchema>,
  database: AppDatabase,
) {
  const post = await createPost(
    { slug, document: { ...document, date: document.date ?? new Date().toISOString().slice(0, 10) } },
    database,
  )
  return { post: articleReference(post) }
}

function findUniqueText(content: string, text: string) {
  const index = content.indexOf(text)
  if (index === -1 || content.includes(text, index + 1)) {
    throw new PostServiceError(400, '定位原文必须恰好匹配一次，请重新读取并指定完整片段')
  }
  return index
}

export async function updateArticle(
  { id, revision, slug, document, replaceText, insertImage }: z.output<typeof postUpdateToolInputSchema>,
  database: AppDatabase,
  signal: AbortSignal,
) {
  const post = await database.transaction(async (tx) => {
    const patch = { ...document }
    if (replaceText || insertImage) {
      const current = await getManagedPostByKey({ id }, tx)
      if (current.revision !== revision) {
        throw new PostServiceError(409, '文章版本已变化，请重新读取后合并修改')
      }
      const { content } = current.document
      if (replaceText) {
        const index = findUniqueText(content, replaceText.find)
        patch.content =
          content.slice(0, index) + replaceText.replacement + content.slice(index + replaceText.find.length)
      } else if (insertImage) {
        const asset = await readAsset(insertImage.assetId, () => true, tx)
        if (!asset || asset.item.type !== 'image') {
          throw new PostServiceError(400, '图片素材不存在，请重新选择图片', 'POST_IMAGE_NOT_FOUND')
        }
        const { after } = insertImage
        const end = after ? findUniqueText(content, after) + after.length : content.length
        const prefix = content.slice(0, end)
        const suffix = content.slice(end)
        if (suffix && !suffix.startsWith('\n') && !suffix.startsWith('\r\n')) {
          throw new PostServiceError(400, '请使用完整原文段落定位插图')
        }
        patch.content = `${prefix}${prefix ? '\n\n' : ''}${imageMarkdown(asset.item)}${suffix ? '\n' : ''}${suffix}`
      }
      if (!postDocumentPatchSchema.shape.content.safeParse(patch.content).success) {
        throw new PostServiceError(400, '正文不能超过 1 MiB')
      }
    }
    signal.throwIfAborted()
    return patchPost(id, revision, { slug, document: patch }, tx)
  })
  return { post: articleReference(post) }
}

export async function summarizeArticle(
  input: z.output<typeof articleSummaryToolInputSchema>,
  config: ReadySummaryConfig,
  database: AppDatabase,
  signal: AbortSignal,
) {
  if (input.content) return { summary: await generateSummaryText(input.content, config, { signal }) }
  const post = await getManagedPostByKey(articleKey(input), database)
  const document = input.save ? post.published : post.document
  if (!document) throw new PostServiceError(400, '请先发布文章，再保存公开摘要')
  if (!document.content.trim()) throw new PostServiceError(400, '请先填写文章正文')
  if (!input.save) return { summary: await generateSummaryText(document.content, config, { signal }) }
  if (document.disableAiSummary) throw new PostServiceError(400, '这篇文章已关闭 AI 摘要')
  const record = await generateSummaryForPost({ slug: post.slug, content: document.content }, config, {
    database,
    publishedPostId: post.id,
    signal,
  })
  return { summary: record.summary, saved: true }
}
