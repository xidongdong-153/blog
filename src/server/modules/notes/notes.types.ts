import type {
  ManagedNote,
  ManagedNoteList,
  ManagedNoteListCounts,
  NoteImportCandidate,
  NoteInput,
  NoteStatus,
} from '@/lib/notes'

export type { ManagedNote, ManagedNoteList, ManagedNoteListCounts, NoteImportCandidate, NoteInput, NoteStatus }

export type NoteVisibilityFilter = 'all' | 'public' | 'draft'

export interface ManagedNoteListQuery {
  query?: string
  status?: string
  visibility?: string
  tag?: string
  page?: number
}

export interface NoteExportResult {
  filename: string
  data: Uint8Array
  contentType: string
}
