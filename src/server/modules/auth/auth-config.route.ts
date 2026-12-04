import { Hono } from 'hono'
import { jsonSuccess } from '@/server/shared/http'
import { getPublicAuthConfig } from './auth.service'

export const authConfigRoute = new Hono().get('/auth', async (c) => {
  c.header('Cache-Control', 'private, no-store, max-age=0')
  const config = await getPublicAuthConfig(c.req.raw.headers)
  return jsonSuccess(c, config)
})
