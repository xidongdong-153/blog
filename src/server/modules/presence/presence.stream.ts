import type { Context } from 'hono'
import { streamSSE } from 'hono/streaming'
import { onPresenceChange } from './presence.live'
import { getPresenceReadMode, getPublicPresenceData, usesPresenceReports } from './presence.service'

export function streamPresenceEvents(c: Context) {
  const mode = getPresenceReadMode()
  if (mode !== 'pull' && !usesPresenceReports(mode)) return c.body(null, 204)

  const response = streamSSE(c, async (stream) => {
    if (mode === 'pull') {
      await stream.writeSSE({ event: 'pull', data: '{}' })
      return
    }

    const signal = c.req.raw.signal
    let changed = true
    let lastPayload: string | undefined
    let wake: (() => void) | undefined
    const unsubscribe = onPresenceChange(() => {
      changed = true
      wake?.()
    })
    const abort = () => stream.abort()
    stream.onAbort(() => wake?.())
    signal.addEventListener('abort', abort, { once: true })

    try {
      while (!signal.aborted && !stream.aborted) {
        if (!changed) {
          await new Promise<void>((resolve) => {
            wake = resolve
          })
          continue
        }
        changed = false
        const presence = await getPublicPresenceData()
        if (changed || signal.aborted || stream.aborted) continue
        const payload = JSON.stringify(presence)
        // 隐藏心跳和管理端关闭公开期间都保持静默。
        if (payload !== lastPayload) {
          await stream.writeSSE({ event: 'presence', data: payload })
          lastPayload = payload
        }
      }
    } finally {
      unsubscribe()
      signal.removeEventListener('abort', abort)
    }
  })
  response.headers.set('Cache-Control', 'no-store, no-transform')
  response.headers.set('X-Accel-Buffering', 'no')
  return response
}
