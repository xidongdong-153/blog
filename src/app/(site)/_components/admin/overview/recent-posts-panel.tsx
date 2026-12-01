import type { BlogCategory } from '@/lib/blog-meta'
import type { AdminRecentPostItem } from '@/server/modules/admin/admin.types'
import { ArrowRight, FileText } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/app/(site)/_components/admin/ui/button'
import { StatusPill } from '@/app/(site)/_components/admin/ui/status-pill'
import { BLOG_CATEGORY_LABELS } from '@/lib/blog-meta'
import { formatDate, formatRelativeTime } from '@/lib/date'

interface RecentPostsPanelProps {
  posts: AdminRecentPostItem[]
}

function getPostStatusMeta(post: AdminRecentPostItem): {
  tone: 'ok' | 'warn' | 'muted'
  label: string
  dot?: boolean
} {
  if (!post.published) {
    return { tone: 'muted', label: '草稿' }
  }
  if (post.hasUnpublishedChanges) {
    return { tone: 'warn', label: '待发布更新', dot: true }
  }
  return { tone: 'ok', label: '已发布' }
}

/**
 * 近期文章与未发布改动面板：紧凑列表直达编辑页。
 */
export function RecentPostsPanel({ posts }: RecentPostsPanelProps) {
  return (
    <section className="rounded-xl border border-hair bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-hair pb-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">近期文章与未发布改动</h2>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">({posts.length})</span>
        </div>
        <Link
          href="/admin/posts"
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
        >
          <span>全部文章</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      {posts.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2.5 py-8 text-center">
          <div className="flex size-9 items-center justify-center rounded-full border border-hair bg-muted/50 text-muted-foreground">
            <FileText className="size-4" aria-hidden="true" />
          </div>
          <p className="text-xs text-muted-foreground">还没有文章记录。</p>
          <Button asChild size="sm" variant="outline">
            <Link href="/admin/posts/new">新建第一篇文章</Link>
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-hair">
          {posts.map((post) => {
            const status = getPostStatusMeta(post)
            const categoryLabel = BLOG_CATEGORY_LABELS[post.category as BlogCategory] ?? post.category

            return (
              <Link
                key={post.id}
                href={`/admin/posts/${post.id}/edit`}
                className="group flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 transition-colors first:pt-1 last:pb-1"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary">
                      {post.title}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{categoryLabel}</span>
                    <span aria-hidden="true" className="opacity-40">
                      ·
                    </span>
                    <span className="truncate font-mono text-[11px]">{post.slug}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <StatusPill tone={status.tone} dot={status.dot}>
                    {status.label}
                  </StatusPill>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">r{post.revision}</span>
                  <time
                    dateTime={post.updatedAt}
                    title={formatDate(post.updatedAt)}
                    className="w-18 text-right font-mono text-xs text-muted-foreground tabular-nums"
                  >
                    {formatRelativeTime(post.updatedAt)}
                  </time>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}
