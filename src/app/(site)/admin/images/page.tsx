import type { Metadata } from 'next'
import type { AiImageLibraryPage } from '@/lib/ai-images'
import { ImageLibrary } from '@/app/(site)/_components/admin/images/image-library'
import { aiImageVisibilitySchema, MAX_AI_IMAGE_SEARCH_LENGTH } from '@/lib/ai-images'
import { listImageLibrary } from '@/server/modules/ai/image-assets.service'
import { requirePostAdmin } from '@/server/modules/posts/posts-admin'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: '图片' }

/** 站长图片库：首屏按描述与公开状态读取一页素材，后续页由客户端按游标续读。 */
export default async function AdminImagesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; visibility?: string }>
}) {
  await requirePostAdmin()
  const params = await searchParams
  const query = (params.q ?? '').trim().slice(0, MAX_AI_IMAGE_SEARCH_LENGTH)
  const parsedVisibility = aiImageVisibilitySchema.safeParse(params.visibility ?? 'all')
  const visibility = parsedVisibility.success ? parsedVisibility.data : 'all'

  let initialPage: AiImageLibraryPage | null = null
  let initialError = false
  try {
    initialPage = await listImageLibrary({ query, visibility })
  } catch (error) {
    console.error('图片库读取失败', error)
    initialError = true
  }

  return (
    <ImageLibrary
      key={`${visibility}:${query}:${initialError ? 'error' : 'ready'}`}
      initialPage={initialPage}
      initialError={initialError}
      query={query}
      visibility={visibility}
    />
  )
}
