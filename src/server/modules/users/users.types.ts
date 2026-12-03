export type AdminUserRoleFilter = 'all' | 'admin' | 'member'

export interface AdminUserListCounts {
  all: number
  admin: number
  member: number
}

export interface AdminUserListItem {
  id: string
  name: string
  email: string
  emailVerified: boolean
  image: string | null
  isAdmin: boolean
  isCurrentUser: boolean
  providers: string[]
  commentCount: number
  activeSessionCount: number
  totalSessionCount: number
  createdAt: string
  updatedAt: string
}

export interface AdminUserList {
  items: AdminUserListItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  counts: AdminUserListCounts
  availableProviders: string[]
}

/** 仅包含脱敏后的 OAuth 绑定元信息，严禁包含任何令牌或密码字段。 */
export interface AdminUserOAuthAccount {
  id: string
  providerId: string
  accountId: string
  scope: string | null
  createdAt: string
  updatedAt: string
}

/** 仅包含脱敏后的会话元信息，严禁包含会话 token。 */
export interface AdminUserSessionItem {
  id: string
  ipAddress: string | null
  userAgent: string | null
  agentSummary: string
  isActive: boolean
  isCurrent: boolean
  createdAt: string
  updatedAt: string
  expiresAt: string
}

export interface AdminUserDetail {
  user: AdminUserListItem
  accounts: AdminUserOAuthAccount[]
  sessions: AdminUserSessionItem[]
}

export interface RevokeSessionResult {
  revoked: true
  sessionId: string
  userId: string
}

export interface RevokeAllSessionsResult {
  userId: string
  revokedCount: number
  preservedCurrentSession: boolean
}

export interface DeleteUserResult {
  deleted: true
  userId: string
  deletedSessions: number
  deletedAccounts: number
  deletedComments: number
}
