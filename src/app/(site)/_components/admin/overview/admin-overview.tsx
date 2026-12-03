'use client'

import type { AdminDashboardData, AdminPendingFriendLink, AdminRecentComment } from '@/server/modules/admin/admin.types'
import { Activity, PenLine } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Button } from '@/app/(site)/_components/admin/ui/button'
import { AdminPageHeader } from '@/app/(site)/_components/admin/ui/page-header'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/app/(site)/_components/admin/ui/tabs'
import { LivePulseRail } from './live-pulse-rail'
import { RecentPostsPanel } from './recent-posts-panel'
import { TriageCommentsPanel } from './triage-comments-panel'
import { TriageLinksPanel } from './triage-links-panel'

interface AdminOverviewProps {
  data: AdminDashboardData
}

/**
 * 管理后台总览分诊工作台：左侧分诊队列与近期文章，右侧站点脉搏。
 */
export function AdminOverview({ data }: AdminOverviewProps) {
  const [links, setLinks] = useState<AdminPendingFriendLink[]>(data.pendingFriendLinks)
  const [pendingTotalCount, setPendingTotalCount] = useState<number>(data.engagement.pendingFriendsCount)
  const [comments, setComments] = useState<AdminRecentComment[]>(data.recentComments)
  const [activeTab, setActiveTab] = useState<'links' | 'comments'>(() =>
    data.pendingFriendLinks.length > 0 ? 'links' : 'comments',
  )

  useEffect(() => {
    setLinks(data.pendingFriendLinks)
    setPendingTotalCount(data.engagement.pendingFriendsCount)
    setComments(data.recentComments)
  }, [data.pendingFriendLinks, data.engagement.pendingFriendsCount, data.recentComments])

  const handleLinkReviewed = (id: number) => {
    setLinks((prev) => prev.filter((item) => item.id !== id))
    setPendingTotalCount((prev) => Math.max(0, prev - 1))
  }

  const handleCommentPinned = (id: number, isPinned: boolean) => {
    setComments((prev) => prev.map((item) => (item.id === id ? { ...item, isPinned } : item)))
  }

  const handleCommentDeleted = (id: number) => {
    setComments((prev) => prev.filter((item) => item.id !== id))
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="总览"
        meta={
          <>
            <span>
              待审友链 <strong className="font-mono text-foreground tabular-nums">{pendingTotalCount}</strong>
            </span>
            <span aria-hidden="true" className="opacity-40">
              ·
            </span>
            <span>
              已发布文章{' '}
              <strong className="font-mono text-foreground tabular-nums">{data.content.publishedPosts}</strong>
            </span>
            <span aria-hidden="true" className="opacity-40">
              ·
            </span>
            <span>
              草稿 <strong className="font-mono text-foreground tabular-nums">{data.content.draftPosts}</strong>
            </span>
          </>
        }
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/monitor">
                <Activity className="size-3.5" aria-hidden="true" />
                查看实时监控
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/admin/posts/new">
                <PenLine className="size-3.5" aria-hidden="true" />
                新建文章
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
        <div className="min-w-0 space-y-6">
          <section className="rounded-xl border border-hair bg-card p-4 sm:p-5">
            <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'links' | 'comments')}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hair pb-3">
                <TabsList>
                  <TabsTrigger value="links" className="min-h-8 px-3 text-xs">
                    <span>待审友链</span>
                    <span className="font-mono text-[11px] tabular-nums">({pendingTotalCount})</span>
                  </TabsTrigger>
                  <TabsTrigger value="comments" className="min-h-8 px-3 text-xs">
                    <span>最新评论</span>
                    <span className="font-mono text-[11px] tabular-nums">({comments.length})</span>
                  </TabsTrigger>
                </TabsList>

                <Link
                  href={activeTab === 'links' ? '/admin/links' : '/admin/comments'}
                  className="text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
                >
                  {activeTab === 'links' ? '全部友链 ↗' : '全部评论 ↗'}
                </Link>
              </div>

              <TabsContent value="links" className="pt-3">
                <TriageLinksPanel links={links} totalPendingCount={pendingTotalCount} onReviewed={handleLinkReviewed} />
              </TabsContent>

              <TabsContent value="comments" className="pt-3">
                <TriageCommentsPanel
                  comments={comments}
                  onTogglePinned={handleCommentPinned}
                  onDeleted={handleCommentDeleted}
                />
              </TabsContent>
            </Tabs>
          </section>

          <RecentPostsPanel posts={data.recentPosts} />
        </div>

        <LivePulseRail initialTelemetry={data.telemetry} />
      </div>
    </div>
  )
}
