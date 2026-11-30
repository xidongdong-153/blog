import type { Metadata } from 'next'
import type { AiAssetLibraryPage } from '@/lib/ai-assets'
import { AssetLibrary } from '@/app/(site)/_components/admin/assets/asset-library'
import { aiAssetTypeSchema, aiAssetVisibilitySchema, MAX_AI_ASSET_SEARCH_LENGTH } from '@/lib/ai-assets'
import { listAssetLibrary } from '@/server/modules/ai/assets/assets.service'
import { requirePostAdmin } from '@/server/modules/posts/posts-admin'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '素材' }

export default async function AdminAssetsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requirePostAdmin()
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

  return (
    <AssetLibrary
      key={JSON.stringify([type, visibility, query])}
      initialPage={initialPage}
      query={query}
      type={type}
      visibility={visibility}
    />
  )
}
