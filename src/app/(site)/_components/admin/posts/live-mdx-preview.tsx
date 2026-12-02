'use client'

/* eslint-disable next/no-img-element */
import type { MDXRemoteSerializeResult } from 'next-mdx-remote'
import type { RefObject } from 'react'
import type { PostDocument } from '@/lib/posts'
import { MDXRemote } from 'next-mdx-remote'
import { useEffect, useRef, useState } from 'react'
import { BLOG_CATEGORY_LABELS, calculateReadingTime } from '@/lib/blog-meta'
import { formatDate } from '@/lib/date'
import { isMediaUrl } from '@/lib/posts'
import { cn, sanitizeCssColor } from '@/lib/utils'
import { AiGeneratedLabel } from '../../blog/ai-generated-label'
import { mdxComponents, mdxProseClassName } from '../../blog/mdx-components'
import { AmbientBackdrop } from '../../site/ambient-backdrop'
import { AdminCallout } from '../ui/callout'
import { renderMdxPreview } from './preview-action'

export type LivePreviewState = 'empty' | 'syncing' | 'synced' | 'stale' | 'error'

export interface LivePreviewStatus {
  state: LivePreviewState
  label: string
}

interface PreviewState {
  content: MDXRemoteSerializeResult | null
  renderedSource: string | null
  attemptedSource: string | null
  error: string
}

/** 文章级实时 MDX 预览，同步标题、摘要、元信息与 heroColor 顶光效果。 */
export function LiveMdxPreview({
  source,
  title,
  description,
  category,
  date,
  updatedDate,
  tags,
  heroImage,
  heroColor,
  aiGenerated,
  scrollRef,
  hideHeader = false,
  contentClassName,
  onRendered,
  onStatusChange,
}: {
  source: string
  title: string
  description: string
  category: PostDocument['category']
  date: string
  updatedDate?: string
  tags: string[]
  heroImage?: string
  heroColor?: string
  aiGenerated?: boolean
  scrollRef?: RefObject<HTMLDivElement | null>
  focusMode?: boolean
  hideHeader?: boolean
  contentClassName?: string
  onRendered?: () => void
  onStatusChange?: (status: LivePreviewStatus) => void
}) {
  const [preview, setPreview] = useState<PreviewState>({
    content: null,
    renderedSource: null,
    attemptedSource: null,
    error: '',
  })
  const [failedImageUrl, setFailedImageUrl] = useState('')
  const onStatusChangeRef = useRef(onStatusChange)
  onStatusChangeRef.current = onStatusChange

  const empty = !source.trim()
  const updating = !empty && preview.attemptedSource !== source
  const error = preview.attemptedSource === source ? preview.error : ''
  const stale = !empty && preview.renderedSource !== null && preview.renderedSource !== source
  const safeHeroColor = sanitizeCssColor(heroColor)
  const trimmedHeroImage = heroImage?.trim() ?? ''
  const showHeroImage = Boolean(trimmedHeroImage && isMediaUrl(trimmedHeroImage) && failedImageUrl !== trimmedHeroImage)

  useEffect(() => {
    if (!source.trim()) return
    let active = true
    const timer = window.setTimeout(async () => {
      try {
        const result = await renderMdxPreview(source)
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

  const statusState: LivePreviewState = empty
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

  const readingTime = calculateReadingTime(source)

  return (
    <section
      aria-label="MDX 实时预览"
      className="relative isolate flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card/55"
    >
      <AmbientBackdrop color={safeHeroColor ?? undefined} className="!h-52 !-z-10 !opacity-30 dark:!opacity-40" />

      {!hideHeader && (
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-hair bg-muted/25 px-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="font-medium text-foreground">实时预览</span>
            {safeHeroColor && (
              <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                <span
                  aria-hidden="true"
                  className="size-2.5 rounded-full border border-hair"
                  style={{ backgroundColor: safeHeroColor }}
                />
                {safeHeroColor}
              </span>
            )}
          </div>
          <span role="status" className="font-mono text-xs">
            {statusLabel}
          </span>
        </div>
      )}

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
        <div className={cn('mx-auto w-full max-w-3xl px-5 py-6 pb-24 sm:px-8 sm:py-8 sm:pb-28', contentClassName)}>
          <header className="mb-7 flex flex-col items-start gap-3 border-b border-hair pb-6 text-left">
            {trimmedHeroImage && isMediaUrl(trimmedHeroImage) && (
              <div className="relative mb-2 w-full overflow-hidden rounded-xl border border-hair bg-muted/30">
                {showHeroImage ? (
                  <img
                    src={trimmedHeroImage}
                    alt={title || '文章封面预览'}
                    className="aspect-video w-full object-cover"
                    onError={() => setFailedImageUrl(trimmedHeroImage)}
                  />
                ) : (
                  <div className="flex items-center justify-between gap-2 px-4 py-3 text-xs text-muted-foreground">
                    <span>封面图片暂不可加载</span>
                    <button
                      type="button"
                      onClick={() => setFailedImageUrl('')}
                      className="cursor-pointer font-mono text-primary underline-offset-4 hover:underline"
                    >
                      重试
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted-foreground">
              <span className="text-primary">{BLOG_CATEGORY_LABELS[category]}</span>
              {date && (
                <>
                  <span aria-hidden="true">·</span>
                  <time dateTime={date} className="tabular-nums">
                    {formatDate(date)}
                  </time>
                </>
              )}
              {updatedDate && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>更新于 {formatDate(updatedDate)}</span>
                </>
              )}
              {tags.length > 0 && (
                <>
                  <span aria-hidden="true">/</span>
                  <span>{tags.slice(0, 4).join(', ')}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{readingTime}</span>
              {aiGenerated && (
                <>
                  <span aria-hidden="true">·</span>
                  <AiGeneratedLabel aiGenerated />
                </>
              )}
            </div>

            <h2 className="font-serif text-2xl font-medium leading-[1.25] tracking-tight text-foreground sm:text-3xl lg:text-[2.125rem]">
              {title.trim() || '未命名文章'}
            </h2>

            {description.trim() && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
          </header>

          {empty ? (
            <p className="py-12 text-center text-sm text-muted-foreground">输入正文后在此呈现完整文章排版</p>
          ) : preview.content ? (
            <div className={`${mdxProseClassName} relative [contain:layout]`}>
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
