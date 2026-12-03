import type { BlogCategory, BlogSortOrder, BlogSourceFilter } from './blog-meta'
import type { NoteStatus } from './notes'
import GithubSlugger from 'github-slugger'
import { cache } from 'react'
import { findPublicNote, listPublicNotes } from '@/server/modules/notes/notes.service'
import { findPublishedPost, listPublishedPostMetadata, listPublishedPosts } from '@/server/modules/posts/posts.service'
import { BLOG_CATEGORIES, BLOG_CATEGORY_LABELS, filterBlogPostsBySource } from './blog-meta'
import { NOTE_STATUS_LABELS } from './notes'

export const BLOG_SORT_LABELS: Record<BlogSortOrder, string> = {
  newest: '最新',
  oldest: '最早',
  updated: '最近更新',
}

/**
 * 已发布博客文章，正文与元数据来自数据库公开快照。
 * date 存 ISO 字符串而不是 Date，避免跨 server/client 边界序列化问题。
 */
export interface BlogPost {
  slug: string
  /** 评论关联键，未配置时默认使用 slug；文章改名时保留旧 commentKey 可承接历史评论 */
  commentKey?: string
  title: string
  description: string
  category: BlogCategory
  /** ISO 日期字符串，如 2026-06-15 */
  date: string
  /** 更新日期，ISO 字符串。有值时详情页会显示"更新于 ..." */
  updatedDate: string
  /** Hero 图路径，相对于 public/。如 /images/blog/hero.jpg */
  heroImage: string
  /** 文章专属氛围高光色，如 "#659EB9" 或 "hsl(195 85% 65%)" */
  heroColor?: string
  tags: string[]
  /** 严格为 true 时标记为 AI 生成，与主题标签和 AI 摘要设置独立。 */
  aiGenerated: boolean
  /** 公开查询恒为 false，草稿由管理模块读取。 */
  draft: boolean
  /** 严格为 true 时不生成也不展示 AI 摘要 */
  disableAiSummary: boolean
  /** MDX 原文，不含 frontmatter */
  content: string
}

export type { NoteStatus }
export { NOTE_STATUS_LABELS }

/** 短笔记。正文与元数据来自数据库，slug 作为公开访问路径。 */
export interface Note {
  slug: string
  title: string
  description: string
  date: string
  status: NoteStatus
  tags: string[]
  draft: boolean
  content: string
}

const readPublishedPosts = cache(() => listPublishedPosts())
const readPublishedPostMetadata = cache(() => listPublishedPostMetadata())
const readPublishedPost = cache((slug: string) => findPublishedPost(slug))
const readPublicNotes = cache(() => listPublicNotes())
const readPublicNote = cache((slug: string) => findPublicNote(slug))

/** 从数据库读取已发布快照及正文，按文章日期倒序。 */
export async function getAllBlogPosts(): Promise<BlogPost[]> {
  return readPublishedPosts()
}

/** 读取不含正文的已发布快照，按文章日期倒序。 */
export async function getAllBlogPostMetadata(): Promise<Omit<BlogPost, 'content'>[]> {
  return readPublishedPostMetadata()
}

/** 获取文章实际的评论关联标识（有 commentKey 则取 commentKey，否则取 slug）。 */
export function resolvePostCommentKey(post: Pick<BlogPost, 'commentKey' | 'slug'>): string {
  return post.commentKey || post.slug
}

/** 从数据库读取全部公开笔记，按日期倒序。 */
export async function getAllNotes(): Promise<Note[]> {
  return readPublicNotes()
}

export async function getBlogPost(slug: string): Promise<BlogPost | undefined> {
  return readPublishedPost(slug)
}

export async function getNote(slug: string): Promise<Note | undefined> {
  return readPublicNote(slug)
}

/** 全部标签和出现次数，按数量倒序。 */
export async function getAllBlogTags(): Promise<Array<{ tag: string; count: number }>> {
  return getBlogTags(await getAllBlogPostMetadata())
}

export function getBlogTags(
  posts: ReadonlyArray<Pick<BlogPost, 'draft' | 'tags'>>,
): Array<{ tag: string; count: number }> {
  const counter = new Map<string, number>()
  for (const post of posts) {
    if (post.draft) continue
    for (const tag of post.tags) {
      counter.set(tag, (counter.get(tag) ?? 0) + 1)
    }
  }
  return [...counter.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/** 各分类已发布文章数量统计，按固定预设顺序返回。 */
export function getBlogCategoriesWithCount(
  posts: ReadonlyArray<Pick<BlogPost, 'draft' | 'category'>>,
): Array<{ category: BlogCategory; label: string; count: number }> {
  const counter = new Map<BlogCategory, number>()
  for (const post of posts) {
    if (post.draft) continue
    counter.set(post.category, (counter.get(post.category) ?? 0) + 1)
  }
  return BLOG_CATEGORIES.map((category) => ({
    category,
    label: BLOG_CATEGORY_LABELS[category],
    count: counter.get(category) ?? 0,
  }))
}

/** 按指定模式对文章排序。支持最新（发布倒序）、最早（发布正序）、最近更新（更新时间倒序）。 */
export function sortBlogPosts(posts: BlogPost[], sort: BlogSortOrder = 'newest'): BlogPost[] {
  const cloned = [...posts]
  if (sort === 'oldest') {
    return cloned.sort((a, b) => a.date.localeCompare(b.date))
  }
  if (sort === 'updated') {
    return cloned.sort((a, b) => {
      const dateA = a.updatedDate || a.date
      const dateB = b.updatedDate || b.date
      return dateB.localeCompare(dateA) || b.date.localeCompare(a.date)
    })
  }
  return cloned.sort((a, b) => b.date.localeCompare(a.date))
}

/** 生成主列表数据：排除草稿、筛选来源，再统计分类、排序并按八篇分页。 */
export function getBlogListData(
  allPosts: BlogPost[],
  {
    source = 'all',
    category,
    sort = 'newest',
    page = 1,
  }: {
    source?: BlogSourceFilter
    category?: BlogCategory
    sort?: BlogSortOrder
    page?: number
  } = {},
) {
  const pageSize = 8
  const sourcePosts = filterBlogPostsBySource(
    allPosts.filter((post) => !post.draft),
    source,
  )
  const categoryCounts: Record<BlogCategory, number> = {
    tech: 0,
    tinkering: 0,
    thoughts: 0,
  }
  for (const post of sourcePosts) {
    categoryCounts[post.category] = (categoryCounts[post.category] ?? 0) + 1
  }

  const filteredPosts = category ? sourcePosts.filter((post) => post.category === category) : sourcePosts
  const sortedPosts = sortBlogPosts(filteredPosts, sort)
  const startIndex = (page - 1) * pageSize

  return {
    sourcePosts,
    categoryCounts,
    posts: sortedPosts.slice(startIndex, startIndex + pageSize),
    totalPages: Math.ceil(sortedPosts.length / pageSize) || 1,
  }
}

export interface Heading {
  depth: 2 | 3
  text: string
  /** 锚点 id，使用 github-slugger 生成，与 rehype-slug 保持严格一致 */
  id: string
}

/**
 * 从 MDX 原文提取 h2/h3 生成目录数据。
 * 只认行首的 ## 和 ###，代码块里的井号不会误判（代码块里的标题本来也不该进目录）。
 */
export function extractHeadings(content: string): Heading[] {
  const headings: Heading[] = []
  const slugger = new GithubSlugger()
  let inCodeBlock = false

  for (const line of content.split('\n')) {
    if (line.trimStart().startsWith('```')) {
      inCodeBlock = !inCodeBlock
      continue
    }
    if (inCodeBlock) continue

    const match = /^(##|###)\s+(\S.*)$/.exec(line)
    if (!match) continue

    const text = match[2].trim()
    headings.push({
      depth: match[1].length as 2 | 3,
      text,
      id: slugger.slug(text),
    })
  }

  return headings
}

export { BLOG_CATEGORIES, BLOG_CATEGORY_LABELS, calculateReadingTime } from './blog-meta'
export type { BlogCategory, BlogSortOrder } from './blog-meta'
export { formatDate, formatRelativeTime } from './date'

/** 首页最近写作时间线日期格式，输出 MM / DD（如 07 / 25）。 */
export function formatTimelineDate(iso: string): string {
  const date = new Date(iso)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${month} / ${day}`
}
