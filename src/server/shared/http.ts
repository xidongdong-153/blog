import type { Context } from 'hono'

export const DEFAULT_MAX_JSON_BYTES = 256 * 1024

export class PayloadTooLargeError extends Error {
  constructor(message = '请求内容过大') {
    super(message)
    this.name = 'PayloadTooLargeError'
  }
}

/**
 * 读取并限制 JSON 请求体大小。
 * 避免在 NextRequest 上使用 hono/body-limit 克隆请求触发 Node 24 #state 异常。
 */
export async function readJsonBody(c: Context, maxBytes: number = DEFAULT_MAX_JSON_BYTES): Promise<unknown> {
  const contentLength = c.req.header('content-length')
  if (contentLength && !c.req.header('transfer-encoding')) {
    const parsedLength = Number.parseInt(contentLength, 10)
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new PayloadTooLargeError()
    }
  }

  const body = c.req.raw.body
  if (!body) return {}

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new PayloadTooLargeError()
    }
    chunks.push(value)
  }

  if (total === 0) return {}
  const buffer = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    buffer.set(chunk, offset)
    offset += chunk.byteLength
  }
  const text = new TextDecoder().decode(buffer)
  return text.trim() ? JSON.parse(text) : {}
}
