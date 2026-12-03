'use client'

import type { MDXRemoteSerializeResult } from 'next-mdx-remote'
import type { RefObject } from 'react'
import type { NoteStatus } from '@/lib/notes'
import { MDXRemote } from 'next-mdx-remote'
import { useEffect, useRef, useState } from 'react'
import { formatDate } from '@/lib/date'
import { NOTE_STATUS_LABELS } from '@/lib/notes'
import { cn } from '@/lib/utils'
import { mdxComponents } from '../../blog/mdx-components'
import { AdminCallout } from '../ui/callout'
import { StatusPill } from '../ui/status-pill'
import { renderNotePreview } from './note-preview-action'

export type NotePreviewState = 'empty' | 'syncing' | 'synced' | 'stale' | 'error'

export interface NotePreviewStatus {
  state: NotePreviewState
  label: string
}

interface PreviewState {
  content: MDXRemoteSerializeResult | null
  renderedSource: string | null
  attemptedSource: string | null
  error: string
}

const STATUS_TEXT_COLORS: Record<NoteStatus, string> = {
  'in-progress': 'text-amber-700 dark:text-amber-400',
  incomplete: 'text-rose-600 dark:text-rose-400',
  ready: 'text-emerald-700 dark:text-emerald-400',
  archived: 'text-muted-foreground',
}

/** 笔记实时预览面板，采用与公开详情页一致的 .field-note-prose 排版与状态色彩。 */
export function NoteLivePreview({
  source,
  title,
  description,
  date,
  status,
  tags,
  draft,
  scrollRef,
  contentClassName,
  onRendered,
  onStatusChange,
}: {
  source: string
  title: string
  description: string
  date: string
  status: NoteStatus
  tags: string[]
  draft: boolean
  scrollRef?: RefObject<HTMLDivElement | null>
  contentClassName?: string
  onRendered?: () => void
  onStatusChange?: (status: NotePreviewStatus) => void
}) {
  const [preview, setPreview] = useState<PreviewState>({
    content: null,
    renderedSource: null,
    attemptedSource: null,
    error: '',
  })
  const onStatusChangeRef = useRef(onStatusChange)
  onStatusChangeRef.current = onStatusChange

  const empty = !source.trim()
  const updating = !empty && preview.attemptedSource !== source
  const error = preview.attemptedSource === source ? preview.error : ''
  const stale = !empty && preview.renderedSource !== null && preview.renderedSource !== source

  useEffect(() => {
    if (!source.trim()) return
    let active = true
    const timer = window.setTimeout(async () => {
      try {
        const result = await renderNotePreview(source)
        if (!active) return
        setPreview((previous) =>
          result.error
            ? { ...previous, attemptedSource: source, error: result.error }
            : { content: result.content, renderedSource: source, attemptedSource: source, error: '' },
        )
        if (!result.error && onRendered) {
          window.requestAnimationFrame(() => onRendered())
        }
      } catch {
        if (active) {
          setPreview((previous) => ({
            ...previous,
            attemptedSource: source,
            error: '预览请求失败，请检查网络后继续编辑',
          }))
        }
      }
    }, 350)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [source, onRendered])

  const statusState: NotePreviewState = empty
    ? 'empty'
    : error
      ? 'error'
      : updating
        ? 'syncing'
        : stale
          ? 'stale'
          : 'synced'

  const statusLabel = empty
    ? '等待正文'
    : error
      ? stale
        ? '语法错误 · 上次成功预览'
        : '语法错误'
      : updating
        ? '更新中…'
        : stale
          ? '上次成功预览'
          : '已同步'

  useEffect(() => {
    onStatusChangeRef.current?.({ state: statusState, label: statusLabel })
  }, [statusState, statusLabel])

  return (
    <section
      aria-label="笔记实时预览"
      className="relative isolate flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card/55"
    >
      {error && (
        <div className="shrink-0 px-4 pt-3 sm:px-6">
          <AdminCallout tone="error" title="MDX 语法错误">
            <p className="whitespace-pre-wrap break-words font-mono text-xs text-foreground">{error}</p>
          </AdminCallout>
        </div>
      )}

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]"
        aria-busy={updating}
      >
        <div className={cn('mx-auto w-full max-w-3xl px-5 py-6 pb-20 sm:px-8 sm:py-8 sm:pb-24', contentClassName)}>
          <header className="border-b border-hair pb-6">
            <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-muted-foreground">
              <time dateTime={date}>{formatDate(date)}</time>
              <span aria-hidden="true">·</span>
              <span className={STATUS_TEXT_COLORS[status]}>{NOTE_STATUS_LABELS[status]}</span>
              {draft && (
                <>
                  <span aria-hidden="true">·</span>
                  <StatusPill tone="muted">草稿</StatusPill>
                </>
              )}
              {tags.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="[overflow-wrap:anywhere]">{tags.map((t) => `#${t}`).join(' ')}</span>
                </>
              )}
            </div>

            <h2 className="font-serif text-2xl font-medium tracking-tight text-foreground [overflow-wrap:anywhere] sm:text-3xl">
              {title.trim() || '未命名笔记'}
            </h2>

            {description.trim() && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{description}</p>}
          </header>

          {empty ? (
            <p className="py-12 text-center text-sm text-muted-foreground">输入正文后在此呈现笔记排版</p>
          ) : preview.content ? (
            <div className="field-note-prose pb-8 pt-6 [contain:layout]">
              <MDXRemote {...preview.content} components={mdxComponents} />
            </div>
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">
              {updating ? '正在渲染…' : '修正正文语法后继续预览'}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
