import { createHash, timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { parsePresenceUpload } from '@/lib/presence'
import { jsonFailure, PayloadTooLargeError, readJsonBody } from '@/server/shared/http'
import { getPublicPresenceData } from './presence.service'
import { savePresenceSnapshot } from './presence.snapshot'
import { streamPresenceEvents } from './presence.stream'

const MAX_PRESENCE_REPORT_BYTES = 4096

export const presenceRoute = new Hono()
  .get('/events', streamPresenceEvents)
  .get('/', async (c) => {
    const presence = await getPublicPresenceData()
    c.header('Cache-Control', 'no-store, max-age=0')
    return c.json(presence)
  })
  .put(
    '/report',
    async (c, next) => {
      c.header('Cache-Control', 'no-store')
      const digest = process.env.PRESENCE_REPORT_TOKEN_SHA256?.trim()
      if (!digest || !/^[\da-f]{64}$/i.test(digest)) {
        return jsonFailure(c, '采集上报尚未配置', 503, 'REPORT_DISABLED')
      }
      const token = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
      if (!token || !timingSafeEqual(createHash('sha256').update(token).digest(), Buffer.from(digest, 'hex'))) {
        return jsonFailure(c, '检查采集器的上报凭据', 401, 'UNAUTHORIZED')
      }
      await next()
    },
    async (c) => {
      let rawUpload: unknown
      try {
        rawUpload = await readJsonBody(c, MAX_PRESENCE_REPORT_BYTES)
      } catch (error) {
        if (error instanceof PayloadTooLargeError) {
          return jsonFailure(c, '上报超过 4 KiB', 413, 'REPORT_TOO_LARGE')
        }
        if (error instanceof SyntaxError) {
          return jsonFailure(c, '检查上报字段、版本和白名单 ID', 400, 'INVALID_REPORT')
        }
        return jsonFailure(c, '检查上报字段、版本和白名单 ID', 400, 'INVALID_REPORT')
      }

      const upload = parsePresenceUpload(rawUpload)
      if (!upload) {
        return jsonFailure(c, '检查上报字段、版本和白名单 ID', 400, 'INVALID_REPORT')
      }
      try {
        if ((await savePresenceSnapshot(upload)) === 'stale') {
          return jsonFailure(c, '请重新采样并检查系统时间和启动代次', 409, 'STALE_REPORT')
        }
        return c.body(null, 204)
      } catch {
        return jsonFailure(c, '检查活动数据库连接和迁移状态', 503, 'STORE_UNAVAILABLE')
      }
    },
  )
