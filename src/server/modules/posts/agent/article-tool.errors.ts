import { AiAgentServiceError, safeAgentError } from '@/server/modules/ai/shared/agents.errors'
import { PostDraftServiceError } from '../posts-draft.service'
import { isPostWriteBusy, PostServiceError } from '../posts.service'

export function safeArticleToolError(error: unknown): AiAgentServiceError {
  if (error instanceof PostDraftServiceError || error instanceof PostServiceError)
    return new AiAgentServiceError(error.code, error.message, error.statusCode)
  if (isPostWriteBusy(error))
    return new AiAgentServiceError('POST_WRITE_BUSY', '文章正在被其他请求修改，请稍后重试', 409)
  return safeAgentError(error)
}
