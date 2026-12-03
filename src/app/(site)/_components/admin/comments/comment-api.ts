import type { ApiResponse } from '@/server/shared/response'
import { ApiRequestError } from '@/lib/api-error'

/** 后台评论管理接口请求封装，统一解析响应体与业务错误。 */
export async function commentAdminRequest<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/admin/comments${path}`, {
    method,
    signal,
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const result = (await response.json().catch(() => null)) as ApiResponse<T> | null
  if (!response.ok || !result?.success || result.data === undefined) {
    throw new ApiRequestError(result?.error || '请求失败，请稍后重试', response.status, result?.code)
  }
  return result.data
}
