'use client'

import type { AiImageLibraryItem, AiImageLibraryPage, AiImageVisibility } from '@/lib/ai-images'
import { Search, Sparkles, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { MAX_AI_IMAGE_SEARCH_LENGTH } from '@/lib/ai-images'
import { FilterLabel } from '../../blog/filter-label'
import { aiRequest } from '../ai/ai-request'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { ImageDetailDialog } from './image-detail-dialog'
import { ImageLibraryCard } from './image-library-card'

const VISIBILITY_TABS: { value: AiImageVisibility; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'public', label: '已公开' },
  { value: 'private', label: '仅自己' },
]

function buildImagesUrl({
  visibility,
  query,
  cursor,
}: {
  visibility: AiImageVisibility
  query: string
  cursor?: number | null
}) {
  const params = new URLSearchParams()
  if (query.trim()) params.set('q', query.trim())
  if (visibility !== 'all') params.set('visibility', visibility)
  if (cursor) params.set('before', String(cursor))
  const search = params.toString()
  return search ? `/admin/images?${search}` : '/admin/images'
}

/** 站长图片库：筛选、搜索与按游标续读，详情在浮层中查看原图与复用引用。 */
export function ImageLibrary({
  initialPage,
  initialError,
  query,
  visibility,
}: {
  initialPage: AiImageLibraryPage | null
  initialError: boolean
  query: string
  visibility: AiImageVisibility
}) {
  const router = useRouter()
  const [items, setItems] = useState<AiImageLibraryItem[]>(initialPage?.items ?? [])
  const [cursor, setCursor] = useState<number | null>(initialPage?.nextCursor ?? null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(initialError ? '图片库加载失败。' : '')
  const [filtering, startFilter] = useTransition()
  const [counts, setCounts] = useState(initialPage?.counts ?? null)
  const [selected, setSelected] = useState<AiImageLibraryItem | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const triggerRef = useRef<HTMLElement | null>(null)
  const filtered = Boolean(query.trim()) || visibility !== 'all'

  function openDetail(image: AiImageLibraryItem, trigger: HTMLButtonElement) {
    triggerRef.current = trigger
    setSelected(image)
    setDetailOpen(true)
  }

  function markShared(assetId: string) {
    const wasShared = items.find((item) => item.assetId === assetId)?.shared ?? false
    setItems((current) =>
      current
        .map((item) => (item.assetId === assetId ? { ...item, shared: true } : item))
        .filter((item) => !(visibility === 'private' && item.shared)),
    )
    setSelected((current) => (current?.assetId === assetId ? { ...current, shared: true } : current))
    if (!wasShared) setCounts((current) => (current ? { ...current, shared: current.shared + 1 } : current))
  }

  async function loadMore() {
    if (cursor === null || loading) return
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ before: String(cursor) })
      if (query.trim()) params.set('q', query.trim())
      if (visibility !== 'all') params.set('visibility', visibility)
      const page = await aiRequest<AiImageLibraryPage>(`/images/assets?${params.toString()}`)
      setItems((current) => [...current, ...page.items])
      setCursor(page.nextCursor)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '加载更多图片失败，请稍后重试。')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 pb-8">
      <header className="flex flex-col gap-4 border-b border-hair pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 font-mono text-xs tracking-[0.22em] text-muted-foreground uppercase">
            <span>// ADMIN</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-primary">图片</span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="font-serif text-3xl font-medium tracking-tight text-foreground sm:text-4xl">图片</h1>
            {counts && (
              <span className="font-mono text-sm tabular-nums text-muted-foreground">
                共 {counts.total} 张 · 已公开 {counts.shared} 张
              </span>
            )}
          </div>
        </div>

        <Button asChild variant="outline">
          <Link href="/admin/ai">
            <Sparkles aria-hidden="true" />
            打开 AI 工作台
          </Link>
        </Button>
      </header>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="图片公开状态筛选" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          {VISIBILITY_TABS.map((item) => {
            const active = visibility === item.value
            return (
              <Link
                key={item.value}
                href={buildImagesUrl({ visibility: item.value, query })}
                aria-current={active ? 'page' : undefined}
                className={`group/filter inline-flex min-h-10 items-center px-0.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring ${
                  active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <FilterLabel active={active}>{item.label}</FilterLabel>
              </Link>
            )
          })}
        </nav>

        <form
          action="/admin/images"
          method="get"
          className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:min-w-80"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const nextQuery = String(form.get('q') ?? '').trim()
            startFilter(() => router.push(buildImagesUrl({ visibility, query: nextQuery })))
          }}
        >
          {visibility !== 'all' && <input type="hidden" name="visibility" value={visibility} />}
          <label htmlFor="images-search" className="sr-only">
            搜索图片描述或图片 ID
          </label>
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-3.5 left-3 size-4 text-muted-foreground"
            />
            <Input
              key={query}
              id="images-search"
              name="q"
              type="search"
              defaultValue={query}
              maxLength={MAX_AI_IMAGE_SEARCH_LENGTH}
              placeholder="搜索描述或图片 ID"
              className="pl-9 pr-9"
            />
            {query && (
              <Link
                href={buildImagesUrl({ visibility, query: '' })}
                aria-label="清空搜索"
                className="absolute top-1.5 right-1.5 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
          <Button type="submit" variant="outline" pending={filtering}>
            筛选
          </Button>
        </form>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/35 bg-destructive/5 px-4 py-2.5 text-sm text-destructive"
        >
          <span className="flex-1">{error}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setError('')
              if (initialError) startFilter(() => router.refresh())
              else void loadMore()
            }}
          >
            重试
          </Button>
        </div>
      )}

      {items.length > 0 && (
        <ul
          aria-label="图片列表"
          aria-busy={filtering || undefined}
          className={`grid grid-cols-2 gap-4 transition-opacity sm:grid-cols-3 xl:grid-cols-4 ${filtering ? 'opacity-60' : ''}`}
        >
          {items.map((image) => (
            <ImageLibraryCard key={image.assetId} image={image} onOpen={openDetail} />
          ))}
        </ul>
      )}

      {!items.length && !error && (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-hair bg-card/88 px-5 py-8">
          {filtered ? (
            <>
              <p className="text-sm text-muted-foreground">没有匹配的图片。</p>
              <Button asChild size="sm" variant="outline">
                <Link href={buildImagesUrl({ visibility: 'all', query: '' })}>清除筛选</Link>
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">还没有生成过图片。写作助手生图后，图片会出现在这里。</p>
              <Button asChild size="sm" variant="outline">
                <Link href="/admin/ai">打开 AI 工作台</Link>
              </Button>
            </>
          )}
        </div>
      )}

      {cursor !== null && !error && (
        <div className="flex justify-center">
          <Button variant="outline" pending={loading} disabled={filtering} onClick={() => void loadMore()}>
            加载更多
          </Button>
        </div>
      )}

      {selected && (
        <ImageDetailDialog
          image={selected}
          open={detailOpen}
          triggerRef={triggerRef}
          onClose={() => setDetailOpen(false)}
          onShared={markShared}
        />
      )}
    </div>
  )
}
