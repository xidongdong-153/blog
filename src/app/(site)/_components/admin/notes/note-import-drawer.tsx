'use client'

import type { NoteImportCandidate } from '@/lib/notes'
import { FileCheck2, FileText, FileUp, RotateCcw, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { MAX_IMPORT_NOTE_BYTES, NOTE_STATUS_LABELS } from '@/lib/notes'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { SideDrawer } from '../ui/side-drawer'
import { StatusPill } from '../ui/status-pill'
import { noteRequest } from './note-api'

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** 笔记导入工作抽屉：支持单篇 .md / .mdx 与批量 .zip 校验及导入。 */
export function NoteImportDrawer({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [candidates, setCandidates] = useState<NoteImportCandidate[]>([])
  const [operation, setOperation] = useState<'preflight' | 'import' | null>(null)
  const [error, setError] = useState('')
  const [importedCount, setImportedCount] = useState<number | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const busyRef = useRef(false)
  const busy = operation !== null

  function pickFile(next: File | null) {
    setFile(next)
    setCandidates([])
    setError('')
    setImportedCount(null)
    if (!next && fileInput.current) {
      fileInput.current.value = ''
    }
  }

  async function preflight() {
    if (!file || busyRef.current) return
    busyRef.current = true
    setError('')
    setOperation('preflight')
    setCandidates([])
    setImportedCount(null)
    try {
      if (file.size > MAX_IMPORT_NOTE_BYTES) throw new Error('文件不能超过 20 MiB')
      const form = new FormData()
      form.set('file', file)
      const response = await fetch('/api/admin/notes/import/preview', {
        method: 'POST',
        body: form,
        cache: 'no-store',
      })
      const result = (await response.json()) as {
        success: boolean
        data?: NoteImportCandidate[]
        error?: string
      }
      if (!response.ok || !result.success || !result.data) throw new Error(result.error || '校验失败')
      setCandidates(result.data)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '文件校验失败')
    } finally {
      busyRef.current = false
      setOperation(null)
    }
  }

  async function confirmImport() {
    if (busyRef.current) return
    busyRef.current = true
    setError('')
    setOperation('import')
    try {
      const result = await noteRequest<{ imported: number }>('/import', 'POST', {
        notes: candidates.map((candidate) => candidate.input),
      })
      setImportedCount(result.imported)
      setCandidates([])
      setFile(null)
      toast.success(`已成功导入 ${result.imported} 篇笔记`)
      onImported()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导入失败')
    } finally {
      busyRef.current = false
      setOperation(null)
    }
  }

  const slugs = candidates.flatMap((candidate) => (candidate.input ? [candidate.input.slug.trim()] : []))
  const duplicates = new Set(slugs.filter((slug, index) => slug && slugs.indexOf(slug) !== index))
  const candidateStates = candidates.map((candidate) => {
    const slug = candidate.input?.slug.trim() ?? ''
    const hasDup = Boolean(candidate.input && slug && duplicates.has(slug))
    const missingSlug = Boolean(candidate.input && !slug)
    const itemErrors = [
      ...candidate.errors,
      ...(missingSlug ? ['请填写笔记地址'] : []),
      ...(hasDup ? ['导入包中有重复笔记地址'] : []),
    ]
    const ready = Boolean(candidate.input) && itemErrors.length === 0
    return { candidate, itemErrors, ready }
  })
  const readyCount = candidateStates.filter((item) => item.ready).length
  const blocked = candidateStates.some((item) => !item.ready)

  return (
    <SideDrawer
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
      width="lg"
      title="导入笔记"
      description="支持 .md / .mdx 单文件或 .zip 压缩包（含 YAML frontmatter），导入时保留公开/草稿标记。"
    >
      <div className="flex flex-col gap-4 font-sans">
        <div
          onDragEnter={(event) => {
            event.preventDefault()
            if (!busy) setDragging(true)
          }}
          onDragOver={(event) => {
            event.preventDefault()
            if (!busy && !dragging) setDragging(true)
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setDragging(false)
            }
          }}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            if (busy) return
            const dropped = event.dataTransfer.files?.[0]
            if (dropped) pickFile(dropped)
          }}
          className={`flex flex-col gap-3 rounded-xl border p-4 transition-colors ${
            dragging ? 'border-primary bg-primary/[0.04]' : 'border-hair bg-muted/20'
          }`}
        >
          <input
            ref={fileInput}
            id="note-import-file"
            type="file"
            accept=".md,.mdx,.zip"
            disabled={busy}
            className="hidden"
            onChange={(event) => {
              pickFile(event.target.files?.[0] ?? null)
              event.target.value = ''
            }}
          />

          <button
            type="button"
            disabled={busy}
            aria-controls="note-import-file"
            onClick={() => fileInput.current?.click()}
            className={`group flex w-full cursor-pointer flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed px-4 py-6 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 ${
              dragging
                ? 'border-primary bg-primary/[0.06]'
                : file
                  ? 'border-primary/35 bg-primary/[0.03] hover:border-primary/50'
                  : 'border-hair bg-card hover:border-primary/40 hover:bg-muted/35'
            }`}
          >
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-hair bg-muted/40 text-muted-foreground group-hover:text-primary">
              {file ? <FileText className="size-4" /> : <FileUp className="size-4" />}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium break-all text-foreground">
                {file ? file.name : '点击或拖拽文件到此处'}
              </p>
              <p className="text-xs text-muted-foreground">
                {file ? (
                  <span className="font-mono tabular-nums">{formatFileSize(file.size)} · 点击可更换文件</span>
                ) : (
                  '支持 .md / .mdx / .zip · 上限 20 MiB · 最多 100 篇'
                )}
              </p>
            </div>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={busy} onClick={() => fileInput.current?.click()}>
                <Upload />
                {file ? '更换文件' : '选择文件'}
              </Button>
              {file && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => pickFile(null)}>
                  <X />
                  移除
                </Button>
              )}
            </div>

            <Button
              size="sm"
              disabled={!file || busy}
              pending={operation === 'preflight'}
              onClick={() => void preflight()}
            >
              {candidates.length > 0 ? <RotateCcw /> : <FileCheck2 />}
              {candidates.length > 0 ? '重新校验' : '校验文件'}
            </Button>
          </div>
        </div>

        {error && <AdminCallout tone="error">{error}</AdminCallout>}

        {importedCount !== null && (
          <AdminCallout tone="ok">已成功导入 {importedCount} 篇笔记，列表已更新。</AdminCallout>
        )}

        {candidateStates.length > 0 && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">校验结果</h3>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {readyCount} / {candidateStates.length} 篇可导入
                </span>
                {blocked ? (
                  <StatusPill tone="error">待修正</StatusPill>
                ) : (
                  <StatusPill tone="ok" dot>
                    全部就绪
                  </StatusPill>
                )}
              </div>

              <Button
                size="sm"
                disabled={busy || blocked}
                pending={operation === 'import'}
                onClick={() => void confirmImport()}
              >
                确认导入 ({readyCount})
              </Button>
            </div>

            <div className="overflow-hidden rounded-xl border border-hair bg-card">
              <ul className="divide-y divide-hair">
                {candidateStates.map(({ candidate, itemErrors, ready }, index) => (
                  <li key={candidate.filename} className="flex flex-col gap-2.5 px-4 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <StatusPill tone={ready ? 'ok' : 'error'} dot>
                          {ready ? '可导入' : '待修正'}
                        </StatusPill>
                        <span className="text-sm font-medium break-words text-foreground">
                          {candidate.input?.title || candidate.filename}
                        </span>
                        {candidate.input && (
                          <>
                            <StatusPill tone="muted">{NOTE_STATUS_LABELS[candidate.input.status]}</StatusPill>
                            <StatusPill tone={candidate.input.draft ? 'muted' : 'ok'}>
                              {candidate.input.draft ? '草稿' : '公开'}
                            </StatusPill>
                          </>
                        )}
                      </div>
                      <span className="font-mono text-xs break-all text-muted-foreground">{candidate.filename}</span>
                    </div>

                    {candidate.input && (
                      <FormField
                        label="笔记地址"
                        htmlFor={`note-import-slug-${index}`}
                        error={itemErrors.length > 0 ? itemErrors.join('；') : undefined}
                      >
                        <Input
                          id={`note-import-slug-${index}`}
                          value={candidate.input.slug}
                          maxLength={128}
                          disabled={busy}
                          aria-invalid={itemErrors.length > 0 || undefined}
                          className="h-9 font-mono text-xs"
                          onChange={(event) =>
                            setCandidates((current) =>
                              current.map((item, at) =>
                                at === index && item.input
                                  ? {
                                      ...item,
                                      input: { ...item.input, slug: event.target.value },
                                      errors: item.errors.filter((message) => !message.startsWith('笔记地址重复')),
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                      </FormField>
                    )}

                    {!candidate.input &&
                      itemErrors.map((message) => (
                        <p key={message} className="text-xs text-rose-700 dark:text-rose-400">
                          {message}
                        </p>
                      ))}

                    {candidate.warnings.map((message) => (
                      <p key={message} className="text-xs text-amber-700 dark:text-amber-400">
                        {message}
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </div>
    </SideDrawer>
  )
}
