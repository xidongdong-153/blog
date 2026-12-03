import type { Metadata } from 'next'
import type { BlogSourceFilter } from '@/lib/blog-meta'
import type { BlogCategory, BlogSortOrder } from '@/lib/content'
import { buildBlogListUrl, toPostCardData } from '@/lib/blog-meta'
import { getAllBlogPosts, getBlogListData, getBlogTags } from '@/lib/content'
import { stripNonText } from '@/lib/search'
import { BlogSearch } from '../_components/blog/blog-search'
import { BlogSidebar } from '../_components/blog/blog-sidebar'
import { BlogSourceSwitch } from '../_components/blog/blog-source-switch'
import { BlogToolbar } from '../_components/blog/blog-toolbar'
import { Paginator } from '../_components/blog/paginator'
import { PostCard } from '../_components/blog/post-card'
import { PageHeader } from '../_components/site/page-header'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '文章',
}

interface BlogPageProps {
  searchParams?: Promise<{
    page?: string
    category?: string
    sort?: string
    source?: string
  }>
}

export default async function BlogPage({ searchParams }: BlogPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {}
  const rawPage = resolvedSearchParams.page
  const currentPage = Math.max(1, parseInt(rawPage ?? '1', 10) || 1)

  const rawCategory = resolvedSearchParams.category
  const activeCategory: BlogCategory | undefined =
    rawCategory === 'tech' || rawCategory === 'tinkering' || rawCategory === 'thoughts' ? rawCategory : undefined

  const rawSort = resolvedSearchParams.sort
  const activeSort: BlogSortOrder = rawSort === 'oldest' || rawSort === 'updated' ? rawSort : 'newest'
  const activeSource: BlogSourceFilter = resolvedSearchParams.source === 'human' ? 'human' : 'all'

  const allPosts = await getAllBlogPosts()
  const { sourcePosts, categoryCounts, posts, totalPages } = getBlogListData(allPosts, {
    source: activeSource,
    category: activeCategory,
    sort: activeSort,
    page: currentPage,
  })
  const searchPosts = sourcePosts.map((post) => ({ post: toPostCardData(post), text: stripNonText(post.content) }))
  // 分页文章都来自 sourcePosts，复用上面已经生成的卡片数据与阅读时长。
  const cardsBySlug = new Map(searchPosts.map(({ post }) => [post.slug, post]))
  const tags = getBlogTags(allPosts)

  function getPageUrl(pageNum: number): string {
    return buildBlogListUrl({ source: activeSource, category: activeCategory, sort: activeSort, page: pageNum })
  }

  const prevUrl =
    currentPage > 1
      ? {
          url: getPageUrl(currentPage - 1),
          text: '← 上一页',
        }
      : undefined

  const nextUrl =
    currentPage < totalPages
      ? {
          url: getPageUrl(currentPage + 1),
          text: '下一页 →',
        }
      : undefined

  return (
    <div data-page-entrance className="mx-auto flex w-full max-w-5xl flex-col gap-8 sm:gap-10">
      <div className="entrance">
        <PageHeader title="文章" />
      </div>

      <BlogSearch
        posts={searchPosts}
        currentSource={activeSource}
        sourceSwitch={
          <BlogSourceSwitch currentSource={activeSource} currentCategory={activeCategory} currentSort={activeSort} />
        }
        toolbar={
          <BlogToolbar
            currentCategory={activeCategory}
            currentSort={activeSort}
            currentSource={activeSource}
            categoryCounts={categoryCounts}
          />
        }
        sidebar={tags.length > 0 ? <BlogSidebar tags={tags} /> : null}
      >
        <section
          key={`${activeSource}-${activeCategory ?? 'all'}-${activeSort}-${currentPage}`}
          aria-label="文章列表"
          id="content"
          className="min-w-0"
        >
          {posts.length > 0 ? (
            <ul className="flex flex-col text-start">
              {posts.map((post, index) => (
                <PostCard
                  key={post.slug}
                  post={cardsBySlug.get(post.slug)!}
                  entranceIndex={index}
                  showUpdatedDate={activeSort === 'updated'}
                  currentSource={activeSource}
                />
              ))}
            </ul>
          ) : (
            <p className="entrance py-8 text-sm text-muted-foreground [--entrance-delay:180ms]">当前条件下暂无文章。</p>
          )}

          <div className="entrance [--entrance-delay:300ms]">
            <Paginator prevUrl={prevUrl} nextUrl={nextUrl} />
          </div>
        </section>
      </BlogSearch>
    </div>
  )
}
