import type { Metadata } from 'next'
import { NoteEditor } from '@/app/(site)/_components/admin/notes/note-editor'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { listAllNoteTags } from '@/server/modules/notes/notes.service'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '新建笔记' }

export default async function NewNotePage() {
  await requireSiteAdmin()
  const availableTags = await listAllNoteTags()
  return <NoteEditor availableTags={availableTags} />
}
