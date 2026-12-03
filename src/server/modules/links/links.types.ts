export interface FriendLinkItem {
  id?: number
  name: string
  ownerName?: string
  description: string
  url: string
  avatarUrl?: string
  createdAt?: string
}

export interface ApplyFriendLinkInput {
  nickname: string
  siteName: string
  siteUrl: string
  email: string
  avatarUrl?: string
  description: string
  hasAddedUs?: boolean
}

export interface ApplyFriendLinkResult {
  success: boolean
  message: string
  reviewToken?: string
}

export interface FriendReviewRecordDto {
  id: number
  siteName: string
  siteUrl: string
  description: string
  avatarUrl: string | null
  nickname: string
  email: string
  hasAddedUs: boolean
  status: string
  createdAt: Date
}

export interface ReviewFriendLinkInput {
  token: string
  action: 'approve' | 'reject'
}

export interface ReviewFriendLinkResult {
  success: boolean
  message: string
  action: 'approve' | 'reject'
}

export type AdminFriendLinkStatus = 'pending' | 'approved' | 'rejected'
export type AdminFriendLinkFilter = 'all' | AdminFriendLinkStatus | 'broken'
export type FriendReviewEmailStatus = 'sent' | 'mocked' | 'skipped' | 'failed'

/** 后台友链条目，日期均为 ISO 字符串。 */
export interface AdminFriendLinkDto {
  id: number
  name: string
  url: string
  description: string
  avatarUrl: string | null
  ownerName: string
  email: string
  hasAddedUs: boolean
  status: AdminFriendLinkStatus
  sortOrder: number
  isBroken: boolean
  createdAt: string
  updatedAt: string
}

export interface AdminFriendLinkCounts {
  all: number
  pending: number
  approved: number
  rejected: number
  broken: number
}

export interface AdminFriendLinkListResult {
  items: AdminFriendLinkDto[]
  counts: AdminFriendLinkCounts
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface AdminFriendLinkFields {
  name: string
  url: string
  description: string
  avatarUrl?: string | null
  ownerName?: string
  email?: string
  hasAddedUs?: boolean
  status?: AdminFriendLinkStatus
  sortOrder?: number
  isBroken?: boolean
}

export type AdminFriendLinkPatch = Partial<AdminFriendLinkFields>

export interface AdminReviewFriendLinkInput {
  action: 'approve' | 'reject'
  notifyEmail?: boolean
  reason?: string
}

export interface AdminReviewFriendLinkResult {
  id: number
  status: AdminFriendLinkStatus
  message: string
  emailStatus: FriendReviewEmailStatus
}

export interface FriendLinkCheckResult {
  id: number
  url: string
  ok: boolean
  statusCode: number | null
  latencyMs: number
  finalUrl: string | null
  error: string | null
  isBroken: boolean
}

export interface FriendLinkBatchCheckInput {
  ids?: number[]
  scope?: 'approved' | 'all'
  autoUpdateBroken?: boolean
}

export interface FriendLinkBatchCheckResult {
  total: number
  okCount: number
  failedCount: number
  /** 范围内链接超过单次上限时为 true，仅检测了前 50 条 */
  truncated: boolean
  results: FriendLinkCheckResult[]
}
