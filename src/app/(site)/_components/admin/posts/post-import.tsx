'use client'

import type { ImportCandidate } from '@/server/modules/posts/posts-transfer'
import { ArrowLeft, FileCheck2, FileText, FileUp, RotateCcw, Upload, X } from 'lucide-react'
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

  const slugs = candidates.flatMap((candidate) => (candidate.input ? [candidate.input.slug.trim()] : []))
  const duplicates = new Set(slugs.filter((slug, index) => slug && slugs.indexOf(slug) !== index))
  const candidateStates = candidates.map((candidate) => {
    const slug = candidate.input?.slug.trim() ?? ''
    const hasDup = Boolean(candidate.input && slug && duplicates.has(slug))
    const missingSlug = Boolean(candidate.input && !slug)
    const itemErrors = [
      ...candidate.errors,
      ...(missingSlug ? ['请填写文章地址'] : []),
      ...(hasDup ? ['导入包中有重复文章地址'] : []),
    ]
    const ready = Boolean(candidate.input) && itemErrors.length === 0
    return { candidate, itemErrors, ready }
  })
  const readyCount = candidateStates.filter((item) => item.ready).length
  const blocked = candidateStates.some((item) => !item.ready)

  return (
    <div className="flex w-full max-w-4xl flex-col gap-5 pb-8 font-sans">
      <AdminPageHeader
        title="导入文章"
        meta={<span>导入后仅创建为草稿</span>}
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
        className={`flex flex-col gap-4 rounded-xl border p-4 transition-colors sm:p-5 ${
          dragging ? 'border-primary bg-primary/[0.04]' : 'border-hair bg-card'
        }`}
      >
        <input
          ref={fileInput}
          id="post-import-file"
          type="file"
          accept=".md,.mdx,.zip"
          disabled={busy}
          className="hidden"
          aria-describedby="post-import-hint"
          onChange={(event) => {
            pickFile(event.target.files?.[0] ?? null)
            event.target.value = ''
          }}
        />

        <button
          type="button"
          disabled={busy}
          aria-controls="post-import-file"
          onClick={() => fileInput.current?.click()}
          className={`group flex w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-5 py-8 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 ${
            dragging
              ? 'border-primary bg-primary/[0.06]'
              : file
                ? 'border-primary/35 bg-primary/[0.03] hover:border-primary/50 hover:bg-primary/[0.05]'
                : 'border-hair bg-muted/25 hover:border-primary/40 hover:bg-muted/45'
          }`}
        >
          <div
            className={`flex size-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              file || dragging
                ? 'border-primary/25 bg-primary/10 text-primary'
                : 'border-hair bg-card text-muted-foreground group-hover:text-primary'
            }`}
          >
            {file ? (
              <FileText className="size-4.5" aria-hidden="true" />
            ) : (
              <FileUp className="size-4.5" aria-hidden="true" />
            )}
          </div>
          <div className="max-w-full space-y-1">
            <p className="text-sm font-medium break-all text-foreground">{file ? file.name : '点击或拖拽文件到此处'}</p>
            <p id="post-import-hint" className="text-xs leading-relaxed text-muted-foreground">
              {file ? (
                <span className="font-mono tabular-nums">{formatFileSize(file.size)} · 点击或拖拽可更换文件</span>
              ) : (
                <>
                  支持 <span className="font-mono">.md / .mdx / .zip</span>（含 YAML frontmatter）· 上限{' '}
                  <span className="font-mono tabular-nums">20 MiB · 最多 100 篇</span>
                </>
              )}
            </p>
          </div>
        </button>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              aria-controls="post-import-file"
              onClick={() => fileInput.current?.click()}
            >
              <Upload />
              {file ? '更换文件' : '选择文件'}
            </Button>
            {file && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                className="text-muted-foreground hover:text-foreground"
                onClick={() => pickFile(null)}
              >
                <X />
                移除
              </Button>
            )}
          </div>

          <Button
            size="sm"
            disabled={!file || busy}
            pending={operation === 'preflight'}
            onClick={() => {
              void preflight()
            }}
          >
            {candidates.length > 0 ? <RotateCcw /> : <FileCheck2 />}
            {candidates.length > 0 ? '重新校验' : '校验文件'}
          </Button>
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

      {candidateStates.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold text-foreground">校验结果</h2>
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
              onClick={() => {
                void confirmImport()
              }}
            >
              导入为草稿
            </Button>
          </div>

          <div className="overflow-hidden rounded-xl border border-hair bg-card">
            <ul className="divide-y divide-hair">
              {candidateStates.map(({ candidate, itemErrors, ready }, index) => (
                <li key={candidate.filename} className="flex flex-col gap-3 px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <StatusPill tone={ready ? 'ok' : 'error'} dot>
                        {ready ? '可导入' : '待修正'}
                      </StatusPill>
                      <span className="text-sm font-medium break-words text-foreground">
                        {candidate.input?.document.title || candidate.filename}
                      </span>
                    </div>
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
                      <p key={message} className="text-xs text-rose-600 dark:text-rose-400">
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
  )
}
