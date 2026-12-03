import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { revalidatePath } from 'next/cache'
import { z } from 'zod/v3'
import { profileSettingsInputSchema, siteSettingsInputSchema } from '@/lib/settings'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { PayloadTooLargeError, readJsonBody } from '@/server/shared/http'
import { createFailureResponse, createSuccessResponse } from '@/server/shared/response'
import {
  getAdminSettingsBundle,
  resetProfileSettings,
  resetSiteSettings,
  saveProfileSettings,
  saveSiteSettings,
} from './settings.service'

const MAX_SETTINGS_BODY_BYTES = 128 * 1024

function refreshSiteLayout() {
  try {
    revalidatePath('/', 'layout')
  } catch {
    // 非 Next 请求上下文下静默忽略
  }
}

export function createAdminSettingsRoute(
  options: { session?: (headers: Headers) => Promise<AuthSession | null> } = {},
) {
  const route = new Hono()

  route.use('*', requireSiteAdmin({ resolveSession: options.session, forbiddenMessage: '仅站长可修改站点设置' }))

  route.onError((error, c) => {
    if (error instanceof PayloadTooLargeError) return c.json(createFailureResponse('请求内容过大'), 413)
    if (error instanceof z.ZodError) {
      return c.json(createFailureResponse(error.issues.map((issue) => issue.message).join('；')), 400)
    }
    if (error instanceof SyntaxError) return c.json(createFailureResponse('请求格式无效'), 400)
    console.error('[AdminSettings] 操作失败:', error)
    return c.json(createFailureResponse('站点设置操作失败，请稍后重试'), 500)
  })

  route.get('/', async (c) => {
    return c.json(createSuccessResponse(await getAdminSettingsBundle()))
  })

  route.put('/site', async (c) => {
    const body = siteSettingsInputSchema.parse(await readJsonBody(c, MAX_SETTINGS_BODY_BYTES))
    const section = await saveSiteSettings(body)
    refreshSiteLayout()
    return c.json(createSuccessResponse(section))
  })

  route.delete('/site', async (c) => {
    const section = await resetSiteSettings()
    refreshSiteLayout()
    return c.json(createSuccessResponse(section))
  })

  route.put('/profile', async (c) => {
    const body = profileSettingsInputSchema.parse(await readJsonBody(c, MAX_SETTINGS_BODY_BYTES))
    const section = await saveProfileSettings(body)
    refreshSiteLayout()
    return c.json(createSuccessResponse(section))
  })

  route.delete('/profile', async (c) => {
    const section = await resetProfileSettings()
    refreshSiteLayout()
    return c.json(createSuccessResponse(section))
  })

  return route
}

export const adminSettingsRoute = createAdminSettingsRoute()
