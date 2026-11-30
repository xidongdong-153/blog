import { CredentialCryptoError } from '@/server/infra/ai/credential-crypto'
import { classifyAiError, SummaryModelError } from '@/server/infra/ai/summary-model'
import { PostDraftServiceError } from '@/server/modules/posts/posts-draft.service'
import { isPostWriteBusy, PostServiceError } from '@/server/modules/posts/posts.service'
import { AiImageError } from './images.service'

export class AiAgentServiceError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode: 400 | 401 | 403 | 404 | 408 | 409 | 413 | 500 | 502 | 503 | 504 = 400,
  ) {
    super(message)
    this.name = 'AiAgentServiceError'
  }
}

export function safeAgentError(error: unknown): AiAgentServiceError {
  if (error instanceof AiAgentServiceError) return error
  if (error instanceof PostDraftServiceError || error instanceof PostServiceError)
    return new AiAgentServiceError(error.code, error.message, error.statusCode)
  if (isPostWriteBusy(error))
    return new AiAgentServiceError('POST_WRITE_BUSY', '文章正在被其他请求修改，请稍后重试', 409)
  const classified = classifyAiError(error)
  if (classified.code === 'UPSTREAM_TIMEOUT')
    return new AiAgentServiceError('AI_RUN_TIMEOUT', 'AI 运行超时，请缩短内容后重试', 504)
  if (classified.code === 'REQUEST_ABORTED') return new AiAgentServiceError('AI_RUN_CANCELLED', 'AI 运行已停止', 408)
  if (classified.code === 'AUTH_FAILED' || classified.code === 'CONFIG_INVALID')
    return new AiAgentServiceError('AI_MODEL_CONFIG_INVALID', 'AI 模型配置不可用，请检查模型与 API Key', 400)
  if (
    classified.statusCode === 400 ||
    classified.statusCode === 422 ||
    (error instanceof Error && /UnsupportedFunctionality|ToolChoiceViolation|NoSuchTool/.test(error.name))
  ) {
    return new AiAgentServiceError('AI_TOOL_UNSUPPORTED', '当前模型无法完成 Tool 调用，请检查模型能力与协议', 400)
  }
  if (classified.code === 'UPSTREAM_UNAVAILABLE')
    return new AiAgentServiceError('AI_UPSTREAM_UNAVAILABLE', '无法连接 AI 模型，请稍后重试', 503)
  return new AiAgentServiceError('AI_GENERATION_FAILED', 'AI 生成失败，请稍后重试或检查模型配置', 502)
}

export function imageToolError(error: unknown): AiAgentServiceError {
  if (error instanceof AiImageError) return new AiAgentServiceError(error.code, error.message, error.statusCode)
  if (error instanceof CredentialCryptoError)
    return new AiAgentServiceError('AI_IMAGE_CONFIG_INVALID', '请检查图片模型密钥与服务端加密配置')
  if (error instanceof SummaryModelError) {
    if (['AUTH_FAILED', 'CONFIG_INVALID', 'INVALID_BASE_URL'].includes(error.code)) {
      return new AiAgentServiceError('AI_IMAGE_CONFIG_INVALID', error.message)
    }
    if (error.code === 'UPSTREAM_TIMEOUT')
      return new AiAgentServiceError('AI_RUN_TIMEOUT', '图片模型响应超时，本轮已停止生图', 504)
    if (error.code === 'UPSTREAM_UNAVAILABLE')
      return new AiAgentServiceError('AI_IMAGE_GENERATION_FAILED', error.message, 503)
    if (error.code !== 'REQUEST_ABORTED')
      return new AiAgentServiceError('AI_IMAGE_GENERATION_FAILED', error.message, 502)
  }
  return safeAgentError(error)
}

export function agentErrorText(error: unknown): string {
  const safe = safeAgentError(error)
  return JSON.stringify({ code: safe.code, message: safe.message })
}
