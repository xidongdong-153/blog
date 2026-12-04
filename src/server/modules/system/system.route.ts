import { Hono } from 'hono'
import { jsonFailure, jsonSuccess } from '@/server/shared/http'
import { checkDatabase, getSystemProcessHealth } from './system.service'

export const systemRoute = new Hono()
  .get('/health', (c) => {
    const health = getSystemProcessHealth()
    return jsonSuccess(c, {
      status: health.status,
      uptime: health.uptime,
    })
  })
  .get('/db-check', async (c) => {
    const result = await checkDatabase()
    if (result.status === 'connected') {
      return jsonSuccess(c, {
        status: result.status,
        latencyMs: result.latencyMs,
      })
    }

    console.error(`[System/db-check] 数据库检查失败 (${result.latencyMs}ms):`, result.message)
    return jsonFailure(c, '数据库连通性异常', 503)
  })
