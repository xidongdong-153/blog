'use client'

import type { ImportCandidate } from '@/server/modules/posts/posts-transfer'
import { ArrowLeft, FileCheck2, FileUp, Upload } from 'lucide-react'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { MAX_IMPORT_BYTES } from '@/lib/posts'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { AdminPageHeader } from '../ui/page-header'
import { StatusPill } from '../ui/status-pill'
import { postRequest } from './post-api'

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** 导入前显示逐篇校验结果，支持拖拽选文件，确认后仅创建草稿。 */
export function PostImport() {
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [candidates, setCandidates] = useState<ImportCandidate[]>([])
  const [operation, setOperation] = useState<'preflight' | 'import' | null>(null)
  const busy = operation !== null
  const fileInput = useRef<HTMLInputElement>(null)
  const busyRef = useRef(false)
  const [error, setError] = useState('')
  const [imported, setImported] = useState<number | null>(null)

  function pickFile(next: File | null) {
    setFile(next)
    setCandidates([])
    setError('')
    setImported(null)
  }

  async function preflight() {
    if (!file || busyRef.current) return
    busyRef.current = true
    setError('')
    setOperation('preflight')
    setCandidates([])
    setImported(null)
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('文件不能超过 20 MiB')
      const form = new FormData()
      form.set('file', file)
      const response = await fetch('/api/admin/posts/import/preview', { method: 'POST', body: form, cache: 'no-store' })
      const result = (await response.json()) as { success: boolean; data?: ImportCandidate[]; error?: string }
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
      const result = await postRequest<{ imported: number }>('/import', 'POST', {
        posts: candidates.map((candidate) => candidate.input),
      })
      setImported(result.imported)
      setCandidates([])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导入失败')
    } finally {
      busyRef.current = false
      setOperation(null)
    }
  }

  const slugs = candidates.flatMap((candidate) => (candidate.input ? [candidate.input.slug] : []))
  const duplicates = new Set(slugs.filter((slug, index) => slugs.indexOf(slug) !== index))
  const blocked = candidates.some(
    (candidate) =>
      candidate.errors.length || !candidate.input || !candidate.input.slug || duplicates.has(candidate.input.slug),
  )

  return (
    <div className="flex w-full max-w-4xl flex-col gap-5 pb-8 font-sans">
      <AdminPageHeader
        title="导入文章"
        meta={<span>导入后仅创建为草稿，支持 .md / .mdx / .zip</span>}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/posts">
              <ArrowLeft />
              返回文章列表
            </Link>
          </Button>
        }
      />

      <div
        onDragOver={(event) => {
          event.preventDefault()
          if (!busy) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          if (busy) return
          const dropped = event.dataTransfer.files?.[0]
          if (dropped) pickFile(dropped)
        }}
        className={`flex flex-col gap-4 rounded-xl border p-6 transition-colors ${
          dragging ? 'border-primary bg-primary/[0.04]' : 'border-hair bg-card'
        }`}
      >
        <Input
          ref={fileInput}
          id="post-import-file"
          type="file"
          accept=".md,.mdx,.zip"
          disabled={busy}
          className="hidden"
          aria-describedby="post-import-hint"
          onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
        />

        <div className="flex flex-col items-start gap-4 rounded-lg border border-dashed border-hair bg-muted/25 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3.5">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-hair bg-card text-primary">
              <FileUp className="size-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <label htmlFor="post-import-file" className="block text-sm font-medium text-foreground">
                {file ? file.name : '拖拽或选择 Markdown / MDX / ZIP 文件'}
              </label>
              <p id="post-import-hint" className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {file ? (
                  <span className="font-mono tabular-nums">
                    文件大小 {formatFileSize(file.size)} · 导入后仅生成草稿
                  </span>
                ) : (
                  '支持带 YAML frontmatter 的 .md / .mdx，或最多 100 篇的 .zip（不超过 20 MiB）。'
                )}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              aria-controls="post-import-file"
              onClick={() => fileInput.current?.click()}
            >
              <Upload />
              选择文件
            </Button>
            <Button
              size="sm"
              disabled={!file || busy}
              pending={operation === 'preflight'}
              onClick={() => {
                void preflight()
              }}
            >
              <FileCheck2 />
              校验文件
            </Button>
          </div>
        </div>
      </div>

      {error && <AdminCallout tone="error">{error}</AdminCallout>}

      {imported !== null && (
        <AdminCallout tone="ok">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-foreground">已成功导入 {imported} 篇草稿。</span>
            <Link
              href="/admin/posts?status=draft"
              className="font-mono text-xs text-primary underline underline-offset-4"
            >
              查看草稿 →
            </Link>
          </div>
        </AdminCallout>
      )}

      {candidates.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-semibold text-foreground">校验结果</h2>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">{candidates.length} 篇</span>
              {blocked && <StatusPill tone="error">需修正错误</StatusPill>}
            </div>
            <Button
              size="sm"
              disabled={busy || blocked}
              pending={operation === 'import'}
              onClick={() => {
                void confirmImport()
              }}
            >
              导入为草稿
            </Button>
          </div>

          <div className="overflow-hidden rounded-xl border border-hair bg-card px-5">
            <ul className="divide-y divide-hair">
              {candidates.map((candidate, index) => {
                const hasDup = Boolean(candidate.input && duplicates.has(candidate.input.slug))
                const itemErrors = [...candidate.errors, ...(hasDup ? ['导入包中有重复文章地址'] : [])]
                return (
                  <li key={candidate.filename} className="flex flex-col gap-3 py-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-medium break-words text-foreground">
                        {candidate.input?.document.title || candidate.filename}
                      </span>
                      <span className="font-mono text-xs break-all text-muted-foreground">{candidate.filename}</span>
                    </div>

                    {candidate.input && (
                      <div className="max-w-md">
                        <FormField
                          label="文章地址"
                          htmlFor={`import-slug-${index}`}
                          error={itemErrors.length > 0 ? itemErrors.join('；') : undefined}
                        >
                          <Input
                            id={`import-slug-${index}`}
                            value={candidate.input.slug}
                            maxLength={128}
                            disabled={busy}
                            aria-invalid={itemErrors.length > 0 || undefined}
                            className="font-mono text-xs"
                            onChange={(event) =>
                              setCandidates((current) =>
                                current.map((item, at) =>
                                  at === index && item.input
                                    ? {
                                        ...item,
                                        input: { ...item.input, slug: event.target.value },
                                        errors: item.errors.filter((message) => !message.startsWith('文章地址重复')),
                                      }
                                    : item,
                                ),
                              )
                            }
                          />
                        </FormField>
                      </div>
                    )}

                    {!candidate.input &&
                      itemErrors.map((message) => (
                        <p key={message} className="text-xs text-destructive">
                          {message}
                        </p>
                      ))}

                    {candidate.warnings.map((message) => (
                      <p key={message} className="text-xs text-amber-700 dark:text-amber-400">
                        {message}
                      </p>
                    ))}
                  </li>
                )
              })}
            </ul>
          </div>
        </section>
      )}
    </div>
  )
}
