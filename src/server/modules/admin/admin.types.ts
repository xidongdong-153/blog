import type { DatabaseProvider } from '@/server/infra/db/config'

export interface AdminUserSummary {
  name: string
  email: string
  image?: string | null
}

export interface AdminSystemStatus {
  nodeVersion: string
  platform: string
  arch: string
  uptimeSeconds: number
  memory: {
    heapUsedMb: number
    rssMb: number
  }
  dbLatencyMs: number
  dbStatus: 'connected' | 'error'
  dbProvider: DatabaseProvider
  dbMessage: string
}

export interface AdminActiveArticleViewer {
  slug: string
  title: string
  postId: string
  viewers: number
}

export interface AdminTelemetrySnapshot {
  process: {
    nodeVersion: string
    platform: string
    arch: string
    uptimeSeconds: number
    memory: {
      heapUsedMb: number
      rssMb: number
    }
  }
  db: {
    status: 'connected' | 'error'
    latencyMs: number
    provider: DatabaseProvider
    message: string
  }
  pipelines: {
    aiText: {
      masterKeyConfigured: boolean
      status: 'ready' | 'needs_check' | 'no_credential'
      modelId: string
      protocol: string
      baseUrl: string
      checkedAt: string | null
    }
    aiImage: {
      configured: boolean
      modelId: string
      baseUrl: string
    }
    email: {
      status: 'ready' | 'mock'
      label: string
    }
    presence: {
      status: 'online' | 'standby'
      label: string
    }
    mcp: {
      authorizedClientsCount: number
    }
  }
  visitors: {
    onlineVisitorsCount: number
    uniqueVisitorsCount: number | null
    activeArticles: AdminActiveArticleViewer[]
  }
  checkedAt: string
}

export interface AdminRecentPostItem {
  id: string
  slug: string
  title: string
  category: string
  published: boolean
  hasUnpublishedChanges: boolean
  revision: number
  updatedAt: string
}

export interface AdminContentStats {
  totalPosts: number
  publishedPosts: number
  draftPosts: number
  totalNotes: number
  categoryDistribution: Record<string, number>
}

export interface AdminEngagementStats {
  totalComments: number
  activeComments: number
  deletedComments: number
  totalFriends: number
  pendingFriendsCount: number
  onlineVisitorsCount: number
  uniqueVisitorsCount: number | null
}

export interface AdminAiServiceStatus {
  masterKeyConfigured: boolean
  status: 'ready' | 'needs_check' | 'no_credential'
  modelId: string
  protocol: string
}

export interface AdminPendingFriendLink {
  id: number
  name: string
  url: string
  ownerName: string
  email: string
  description: string
  hasAddedUs: boolean
  createdAt: string
}

export interface AdminRecentComment {
  id: number
  targetKey: string
  postTitle: string
  postSlug: string
  authorName: string
  authorImage: string | null
  contentSnippet: string
  createdAt: string
  isPinned: boolean
  isTopLevel: boolean
}

export interface AdminDashboardData {
  /** 站长个人信息摘要 */
  adminUser: AdminUserSummary
  /** 系统运行环境指标 */
  system: AdminSystemStatus
  /** 全站内容与资产统计 */
  content: AdminContentStats
  /** 社交与互动数据 */
  engagement: AdminEngagementStats
  /** AI 服务就绪状态 */
  aiService: AdminAiServiceStatus
  /** 待办队列：待审核友链 (至多 10 条) */
  pendingFriendLinks: AdminPendingFriendLink[]
  /** 动态流：全站最新评论 (至多 10 条) */
  recentComments: AdminRecentComment[]
  /** 实时系统遥测快照 */
  telemetry: AdminTelemetrySnapshot
  /** 最近更新文章列表 (至多 6 篇) */
  recentPosts: AdminRecentPostItem[]
}

export interface AdminShellData {
  adminUser: AdminUserSummary
  badges: {
    pendingFriendsCount: number
    draftPostsCount: number
    unpublishedChangesCount: number
    totalPostsCount: number
    totalNotesCount: number
    draftNotesCount: number
    totalProjectsCount: number
    totalUsersCount: number
    pendingSummariesCount: number
    mcpClientsCount: number
  }
  initialHealth: {
    overall: 'ok' | 'warn' | 'error'
    dbLatencyMs: number
    onlineVisitorsCount: number
  }
  commandPosts: {
    id: string
    slug: string
    title: string
    published: boolean
  }[]
}
