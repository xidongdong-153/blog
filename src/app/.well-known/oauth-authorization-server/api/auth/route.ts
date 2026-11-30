import { auth } from '@/server/modules/auth/auth.config'

export const runtime = 'nodejs'

export function GET(request: Request) {
  return auth.handler(request)
}

export const HEAD = GET
