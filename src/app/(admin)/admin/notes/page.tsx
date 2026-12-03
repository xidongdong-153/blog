import type { Metadata } from 'next'
import { NoteList } from '@/app/(site)/_components/admin/notes/note-list'
import { NOTE_STATUSES } from '@/lib/notes'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { getManagedNoteList } from '@/server/modules/notes/notes.service'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '笔记管理' }

const VALID_STATUSES = new Set<string>(['all', ...NOTE_STATUSES])
const VALID_VISIBILITIES = new Set(['all', 'public', 'draft'])

export default async function AdminNotesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; visibility?: string; tag?: string; page?: string }>
}) {
  await requireSiteAdmin()
  const params = await searchParams
  const query = (params.q ?? '').slice(0, 240)
  const status = params.status && VALID_STATUSES.has(params.status) ? params.status : 'all'
  const visibility = params.visibility && VALID_VISIBILITIES.has(params.visibility) ? params.visibility : 'all'
  const tag = (params.tag ?? '').trim().slice(0, 60)
  const page = Math.max(1, Number.parseInt(params.page ?? '1', 10) || 1)
  const data = await getManagedNoteList({ query, status, visibility, tag, page })

  return <NoteList data={data} query={query} status={status} visibility={visibility} tag={tag} />
}
