import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PostEditor } from '@/app/(site)/_components/admin/posts/post-editor'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { getManagedPost, listAllPostTags, PostServiceError } from '@/server/modules/posts/posts.service'

export const metadata: Metadata = { title: '编辑文章' }

export default async function EditPostPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSiteAdmin()
  const { id } = await params
  try {
    const [post, availableTags] = await Promise.all([getManagedPost(id), listAllPostTags()])
    return <PostEditor key={post.id} initial={post} availableTags={availableTags} />
  } catch (error) {
    if (error instanceof PostServiceError && error.statusCode === 404) notFound()
    throw error
  }
}
