import { redirect } from 'next/navigation'

export default async function AdminImagesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const query = new URLSearchParams({ type: 'image' })
  if (typeof params.q === 'string') query.set('q', params.q)
  if (typeof params.visibility === 'string') query.set('visibility', params.visibility)
  redirect(`/admin/assets?${query}`)
}
