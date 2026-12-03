import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { NoteEditor } from '@/app/(site)/_components/admin/notes/note-editor'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { getManagedNote, listAllNoteTags, NoteServiceError } from '@/server/modules/notes/notes.service'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '编辑笔记' }

export default async function EditNotePage({ params }: { params: Promise<{ id: string }> }) {
  await requireSiteAdmin()
  const { id } = await params
  try {
    const [note, availableTags] = await Promise.all([getManagedNote(id), listAllNoteTags()])
    return <NoteEditor key={note.id} initial={note} availableTags={availableTags} />
  } catch (error) {
    if (error instanceof NoteServiceError && error.statusCode === 404) notFound()
    throw error
  }
}
