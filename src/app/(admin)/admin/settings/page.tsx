import type { Metadata } from 'next'
import { SettingsManager } from '@/app/(site)/_components/admin/settings/settings-manager'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { getAdminSettingsBundle } from '@/server/modules/settings/settings.service'

export const metadata: Metadata = { title: '站点设置' }
export const dynamic = 'force-dynamic'

export default async function AdminSettingsPage() {
  await requireSiteAdmin()
  const initialData = await getAdminSettingsBundle()
  return <SettingsManager initialData={initialData} />
}
