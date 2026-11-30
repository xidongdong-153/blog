import type { McpScope } from '@/lib/mcp-auth'

export const MCP_SCOPE_DETAILS: Record<McpScope, { label: string; description: string }> = {
  'posts:read': { label: '读取文章', description: '查看全站文章的草稿和公开版本。' },
  'posts:write': { label: '编辑草稿', description: '创建文章和修改草稿。' },
  'posts:publish': { label: '发布和撤回', description: '将草稿发布到博客，或撤回已发布的文章。' },
  'posts:delete': { label: '永久删除文章', description: '删除文章及关联的评论和摘要。' },
  offline_access: { label: '刷新令牌', description: '访问令牌过期后，可从客户端申请新的访问令牌。' },
}
