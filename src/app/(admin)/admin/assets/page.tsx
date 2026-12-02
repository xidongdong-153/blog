import type { Metadata } from 'next'
import type { AiAssetLibraryPage } from '@/lib/assets'
import { AssetLibrary } from '@/app/(site)/_components/admin/assets/asset-library'
import { aiAssetTypeSchema, aiAssetVisibilitySchema, MAX_AI_ASSET_SEARCH_LENGTH } from '@/lib/assets'
import { listAssetLibrary } from '@/server/modules/assets/assets.service'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '素材库' }

export default async function AdminAssetsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireSiteAdmin()
  const params = await searchParams
  const query = typeof params.q === 'string' ? params.q.trim().slice(0, MAX_AI_ASSET_SEARCH_LENGTH) : ''
  const type = aiAssetTypeSchema.safeParse(params.type).data
  const visibility = aiAssetVisibilitySchema.safeParse(params.visibility).data ?? 'all'

  let initialPage: AiAssetLibraryPage | null = null
  try {
    initialPage = await listAssetLibrary({ query, type, visibility })
  } catch (error) {
    console.error('素材库读取失败', error instanceof Error ? error.name : '未知错误')
  }

  return <AssetLibrary initialPage={initialPage} query={query} type={type} visibility={visibility} />
}
