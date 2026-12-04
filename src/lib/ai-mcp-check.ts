import type { AiMcpCheckEvent, AiMcpCheckStage, AiMcpConnectionDto } from '@/lib/ai-capabilities'
import type { ApiResponse } from '@/server/shared/response'
import { parseJsonEventStream } from 'ai'
import { z } from 'zod/v3'
import { AI_MCP_CHECK_STREAM_TYPE } from '@/lib/ai-capabilities'
import { ApiRequestError } from '@/lib/api-error'

const checkEventSchema: z.ZodType<AiMcpCheckEvent> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('progress'), stage: z.enum(['connecting', 'listing', 'saving']) }),
  z.object({
    type: z.literal('success'),
    data: z.object({
      id: z.string(),
      name: z.string(),
      endpoint: z.string(),
      hasEndpointQuery: z.boolean(),
      enabled: z.boolean(),
      status: z.enum(['needs_check', 'ready']),
      checkedAt: z.string().nullable(),
      hasCredential: z.boolean(),
      credentialMask: z.string().nullable(),
      tools: z.array(z.object({ name: z.string(), description: z.string() })),
      revision: z.number(),
      updatedAt: z.string(),
    }),
  }),
  z.object({ type: z.literal('error'), status: z.number(), error: z.string(), code: z.string() }),
])

function interruptedCheck(status = 502) {
  return new ApiRequestError('未收到完整的验证结果，请重新载入连接后重试', status, 'AI_MCP_CHECK_INTERRUPTED')
}

export async function checkAiMcpConnection(
  id: string,
  revision: number,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (stage: AiMcpCheckStage) => void } = {},
): Promise<AiMcpConnectionDto> {
  try {
    const response = await fetch(`/api/ai/mcp-connections/${encodeURIComponent(id)}/check`, {
      method: 'POST',
      signal,
      cache: 'no-store',
      headers: { Accept: AI_MCP_CHECK_STREAM_TYPE, 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision }),
    })
    const contentType = response.headers.get('Content-Type')?.split(';')[0]
    if (!response.ok || contentType !== AI_MCP_CHECK_STREAM_TYPE) {
      const result = (await response.json().catch(() => null)) as ApiResponse<AiMcpConnectionDto> | null
      if (response.ok && result?.success && result.data) return result.data
      if (result?.error) throw new ApiRequestError(result.error, response.status, result.code)
      throw interruptedCheck(response.ok ? 502 : response.status)
    }
    if (!response.body) throw interruptedCheck()

    const reader = parseJsonEventStream({ stream: response.body, schema: checkEventSchema }).getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done || !value.success) throw interruptedCheck()
        const event = value.value
        if (event.type === 'success') return event.data
        if (event.type === 'error') throw new ApiRequestError(event.error, event.status, event.code)
        onProgress?.(event.stage)
      }
    } finally {
      void reader.cancel().catch(() => {})
      reader.releaseLock()
    }
  } catch (error) {
    if (signal?.aborted || error instanceof ApiRequestError) throw error
    throw interruptedCheck()
  }
}
