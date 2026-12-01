import type { Metadata } from 'next'
import { PostList } from '@/app/(site)/_components/admin/posts/post-list'
import { BLOG_CATEGORIES } from '@/lib/blog-meta'
import { requirePostAdmin } from '@/server/modules/posts/posts-admin'
import { getManagedPostList } from '@/server/modules/posts/posts.service'

export const metadata: Metadata = { title: '文章管理' }

const VALID_STATUSES = new Set(['all', 'published', 'draft', 'unpublished_changes'])
const VALID_CATEGORIES = new Set<string>(BLOG_CATEGORIES)

export default async function PostsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; category?: string; page?: string }>
}) {
  await requirePostAdmin()
  const params = await searchParams
  const query = (params.q ?? '').slice(0, 240)
  const status = params.status && VALID_STATUSES.has(params.status) ? params.status : 'all'
  const category = params.category && VALID_CATEGORIES.has(params.category) ? params.category : ''
  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1)
  const data = await getManagedPostList({ query, status, category: category || undefined, page })
  return <PostList data={data} query={query} status={status} category={category} />
}
