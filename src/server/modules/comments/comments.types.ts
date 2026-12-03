export type CommentSortOrder = 'default' | 'newest' | 'oldest'

export interface CommentAuthor {
  id: string
  name: string
  image: string | null
  providers: string[]
  isOwner: boolean
}

export interface CommentReplyView {
  id: number
  parentId: number
  replyToId: number | null
  replyToUser: {
    id: string
    name: string
  } | null
  author: CommentAuthor
  content: string
  isPinned: boolean
  deleted: boolean
  createdAt: string
  updatedAt: string
}

export interface CommentItemView {
  id: number
  parentId: null
  replyToId: null
  author: CommentAuthor
  content: string
  isPinned: boolean
  deleted: boolean
  createdAt: string
  updatedAt: string
  replies: CommentReplyView[]
}

export interface CommentsResult {
  targetKey: string
  totalCount: number
  comments: CommentItemView[]
  isOwner: boolean
}

export interface CommentDeletePreview {
  id: number
  articleTitle: string
  articleSlug: string
  authorName: string
  contentSnippet: string
  createdAt: string
}

export interface CreateCommentInput {
  slug: string
  userId: string
  userEmail: string
  userName: string
  content: string
  replyToId?: number | null
}

export interface CreateCommentResult {
  id: number
  parentId: number | null
}

export interface TogglePinResult {
  id: number
  isPinned: boolean
}

export interface DeleteCommentResult {
  success: boolean
}

export type AdminCommentStatus = 'active' | 'pinned' | 'deleted' | 'all'
export type AdminCommentType = 'all' | 'top' | 'reply'
export type AdminCommentDeleteMode = 'soft' | 'hard'

export const ADMIN_COMMENT_PAGE_SIZE = 20
export const ADMIN_COMMENT_BATCH_LIMIT = 100

export interface AdminCommentAuthor {
  id: string
  name: string
  email: string
  image: string | null
  isOwner: boolean
}

/** 后台评论视图：软删除记录保留原正文，供站长核对与恢复。 */
export interface AdminCommentItem {
  id: number
  targetKey: string
  postTitle: string
  postSlug: string
  parentId: number | null
  replyToId: number | null
  /** 被回复对象：replyToId 指向的回复作者，未指定时为楼主。顶级评论为 null。 */
  replyToUser: { id: string; name: string } | null
  author: AdminCommentAuthor
  content: string
  isPinned: boolean
  deleted: boolean
  deletedAt: string | null
  canRestore: boolean
  /** 顶级评论下的全部回复数（含已软删除），即彻底删除时将级联删除的数量；回复恒为 0。 */
  replyCount: number
  createdAt: string
  updatedAt: string
}

export interface AdminCommentListQuery {
  status: AdminCommentStatus
  targetKey?: string
  type: AdminCommentType
  q?: string
  page: number
}

export interface AdminCommentStatusCounts {
  active: number
  pinned: number
  deleted: number
  all: number
}

export interface AdminCommentPostOption {
  targetKey: string
  title: string
  slug: string
  count: number
}

export interface AdminCommentList {
  items: AdminCommentItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  counts: AdminCommentStatusCounts
  posts: AdminCommentPostOption[]
}

export interface AdminCommentThread {
  targetKey: string
  postTitle: string
  postSlug: string
  focusId: number
  root: AdminCommentItem
  replies: AdminCommentItem[]
}

export interface RestoreCommentResult {
  id: number
  restored: boolean
}

export interface HardDeleteCommentResult {
  deletedCount: number
  cascadedReplyCount: number
}

export type AdminDeleteCommentResult =
  ({ mode: 'soft' } & DeleteCommentResult) | ({ mode: 'hard' } & HardDeleteCommentResult)

export type BatchDeleteCommentsResult =
  { mode: 'soft'; affectedCount: number } | ({ mode: 'hard' } & HardDeleteCommentResult)

export interface AdminReplyInput {
  targetId: number
  content: string
  userId: string
}

export interface AdminReplyResult {
  id: number
  parentId: number
  replyToId: number | null
}
