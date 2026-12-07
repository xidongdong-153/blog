import type { Metadata } from 'next'
import { PostImport } from '@/app/(site)/_components/admin/posts/post-import'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'

export const metadata: Metadata = { title: '导入文章' }

export default async function ImportPostsPage() {
  await requireSiteAdmin()
  return <PostImport />
}
