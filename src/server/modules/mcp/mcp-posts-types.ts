import type { AppDatabase } from '@/server/infra/db/client'
import type { ManagedPostMetadata, PostServiceErrorCode } from '@/server/modules/posts/posts.service'

export interface McpPostToolContext {
  ownerId: string
  clientId: string
  database?: AppDatabase
  signal?: AbortSignal
  origin?: string
}

type McpPostToolErrorCode = PostServiceErrorCode | 'POST_NOT_PUBLISHED' | 'MCP_REQUEST_ID_REUSED'

export interface McpPostErrorDetail {
  code: McpPostToolErrorCode
  message: string
  currentRevision?: number
}

export class McpPostToolError extends Error implements McpPostErrorDetail {
  readonly code: McpPostToolErrorCode
  readonly currentRevision?: number

  constructor(code: McpPostToolErrorCode, message: string, currentRevision?: number) {
    super(message)
    this.code = code
    this.currentRevision = currentRevision
    this.name = 'McpPostToolError'
  }
}

export interface McpPostSummary extends ManagedPostMetadata {
  previewUrl: string
  publicUrl: string | null
}

export interface McpPostFailedReceipt {
  success: false
  error: McpPostErrorDetail
}

export type McpPostWriteReceipt =
  | { success: true; post: McpPostSummary }
  | { success: true; deleted: true; id: string; slug: string; revision: number }
  | McpPostFailedReceipt
