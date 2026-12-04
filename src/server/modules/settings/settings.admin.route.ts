import type { AuthSession } from '@/server/modules/auth/auth.service'
import { Hono } from 'hono'
import { revalidatePath } from 'next/cache'
import { profileSettingsInputSchema, siteSettingsInputSchema } from '@/lib/settings'
import { requireSiteAdmin } from '@/server/modules/auth/admin-middleware'
import { createRouteErrorHandler, jsonSuccess, readJsonBody } from '@/server/shared/http'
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

  route.onError(
    createRouteErrorHandler({
      logTag: 'AdminSettings',
      defaultMessage: '站点设置操作失败，请稍后重试',
    }),
  )

  route.get('/', async (c) => {
    return jsonSuccess(c, await getAdminSettingsBundle())
  })

  route.put('/site', async (c) => {
    const body = siteSettingsInputSchema.parse(await readJsonBody(c, MAX_SETTINGS_BODY_BYTES))
    const section = await saveSiteSettings(body)
    refreshSiteLayout()
    return jsonSuccess(c, section)
  })

  route.delete('/site', async (c) => {
    const section = await resetSiteSettings()
    refreshSiteLayout()
    return jsonSuccess(c, section)
  })

  route.put('/profile', async (c) => {
    const body = profileSettingsInputSchema.parse(await readJsonBody(c, MAX_SETTINGS_BODY_BYTES))
    const section = await saveProfileSettings(body)
    refreshSiteLayout()
    return jsonSuccess(c, section)
  })

  route.delete('/profile', async (c) => {
    const section = await resetProfileSettings()
    refreshSiteLayout()
    return jsonSuccess(c, section)
  })

  return route
}

export const adminSettingsRoute = createAdminSettingsRoute()
