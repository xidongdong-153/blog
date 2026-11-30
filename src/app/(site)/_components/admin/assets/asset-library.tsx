'use client'

import type { AiAssetLibraryItem, AiAssetLibraryPage, AiAssetType, AiAssetVisibility } from '@/lib/ai-assets'
import { Plus, Search, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useRef, useState, useTransition } from 'react'
import { AI_ASSET_TYPES, aiAssetTypeSchema, MAX_AI_ASSET_SEARCH_LENGTH } from '@/lib/ai-assets'
import { FilterLabel } from '../../blog/filter-label'
import { aiRequest } from '../ai/ai-request'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { AssetUploadForm } from './asset-upload-form'
import { ImageDetailDialog } from './image-detail-dialog'
import { ImageLibraryCard } from './image-library-card'

interface AssetFilters {
  type?: AiAssetType
  visibility: AiAssetVisibility
  query: string
}

const VISIBILITY_OPTIONS: { value: AiAssetVisibility; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'public', label: '已公开' },
  { value: 'private', label: '仅自己' },
]

function filterParams({ type, visibility, query }: AssetFilters) {
  const params = new URLSearchParams()
  if (type) params.set('type', type)
  if (visibility !== 'all') params.set('visibility', visibility)
  if (query) params.set('q', query)
  return params
}

function assetsLink(filters: AssetFilters) {
  const params = filterParams(filters).toString()
  return params ? `/admin/assets?${params}` : '/admin/assets'
}

export function AssetLibrary({ initialPage, ...filters }: AssetFilters & { initialPage: AiAssetLibraryPage | null }) {
  const { type, visibility, query } = filters
  const router = useRouter()
  const [page, setPage] = useState(initialPage)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(initialPage ? '' : '素材库加载失败。')
  const [retryCursor, setRetryCursor] = useState<number | null>(null)
  const [filtering, startFilter] = useTransition()
  const [uploadOpen, setUploadOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState<AiAssetLibraryItem | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const triggerRef = useRef<HTMLElement | null>(null)
  const uploadButtonRef = useRef<HTMLButtonElement>(null)
  const requestVersion = useRef(0)
  const closeDetail = useCallback(() => setDetailOpen(false), [])

  function openDetail(image: AiAssetLibraryItem, trigger: HTMLButtonElement) {
    triggerRef.current = trigger
    setSelected(image)
    setDetailOpen(true)
  }

  async function loadPage(before: number | null = null) {
    const request = ++requestVersion.current
    setLoading(true)
    setError('')
    const params = filterParams(filters)
    if (before !== null) params.set('before', String(before))
    try {
      const next = await aiRequest<AiAssetLibraryPage>(`/assets?${params}`)
      if (request !== requestVersion.current) return
      setPage((current) => (before !== null && current ? { ...next, items: [...current.items, ...next.items] } : next))
    } catch (cause) {
      if (request === requestVersion.current) {
        setRetryCursor(before)
        setError(cause instanceof Error ? cause.message : '素材库加载失败。')
      }
    } finally {
      if (request === requestVersion.current) setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-6 pb-8">
      <header className="flex flex-col gap-4 border-b border-hair pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="font-serif text-3xl font-medium tracking-tight text-foreground sm:text-4xl">素材</h1>
          {page && (
            <span className="font-mono text-sm tabular-nums text-muted-foreground">
              共 {page.counts.total} 项 · 已公开 {page.counts.shared} 项
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/admin/ai">
              <Sparkles aria-hidden="true" />
              文章 Agent
            </Link>
          </Button>
          <Button
            ref={uploadButtonRef}
            aria-expanded={uploadOpen}
            aria-controls={uploadOpen ? 'asset-upload' : undefined}
            onClick={() => setUploadOpen((open) => !open)}
          >
            <Plus aria-hidden="true" /> 上传图片
          </Button>
        </div>
      </header>

      {uploadOpen && (
        <AssetUploadForm
          onUploaded={() => {
            setUploadOpen(false)
            setNotice('图片已添加到素材库。')
            uploadButtonRef.current?.focus()
            void loadPage()
          }}
        />
      )}
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Select
          value={type ?? 'all'}
          onValueChange={(value) =>
            startFilter(() => router.push(assetsLink({ ...filters, type: aiAssetTypeSchema.safeParse(value).data })))
          }
        >
          <SelectTrigger aria-label="素材类型">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部类型</SelectItem>
            {Object.entries(AI_ASSET_TYPES).map(([key, { label }]) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <nav aria-label="素材公开状态" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {VISIBILITY_OPTIONS.map(({ value, label }) => {
            const active = visibility === value
            return (
              <Link
                key={value}
                href={assetsLink({ ...filters, visibility: value })}
                aria-current={active ? 'page' : undefined}
                className={`group/filter inline-flex min-h-10 items-center px-0.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring ${active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <FilterLabel active={active}>{label}</FilterLabel>
              </Link>
            )
          })}
        </nav>

        <form
          action="/admin/assets"
          method="get"
          className="flex w-full min-w-0 items-center gap-2 sm:ml-auto sm:w-auto sm:min-w-80"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const query = String(form.get('q') ?? '').trim()
            startFilter(() => router.push(assetsLink({ ...filters, query })))
          }}
        >
          {type && <input type="hidden" name="type" value={type} />}
          {visibility !== 'all' && <input type="hidden" name="visibility" value={visibility} />}
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-3.5 left-3 size-4 text-muted-foreground"
            />
            <Input
              aria-label="搜索素材描述或 ID"
              name="q"
              type="search"
              defaultValue={query}
              maxLength={MAX_AI_ASSET_SEARCH_LENGTH}
              placeholder="搜索描述或素材 ID"
              className="pl-9"
            />
          </div>
          <Button type="submit" variant="outline" pending={filtering}>
            搜索
          </Button>
        </form>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/35 bg-destructive/5 px-4 py-2.5 text-sm text-destructive"
        >
          <span className="flex-1">{error}</span>
          <Button variant="ghost" size="sm" onClick={() => void loadPage(retryCursor)}>
            重试
          </Button>
        </div>
      )}

      {page && page.items.length > 0 && (
        <ul
          aria-label="素材列表"
          aria-busy={filtering || loading || undefined}
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4"
        >
          {page.items.map((image) => (
            <ImageLibraryCard key={image.assetId} image={image} onOpen={openDetail} />
          ))}
        </ul>
      )}

      {page?.items.length === 0 && !loading && !error && (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-hair bg-card/88 px-5 py-8">
          {query || visibility !== 'all' ? (
            <>
              <p className="text-sm text-muted-foreground">没有匹配的素材。</p>
              <Button asChild size="sm" variant="outline">
                <Link href={assetsLink({ type, visibility: 'all', query: '' })}>清除筛选</Link>
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">暂无素材。上传或请文章 Agent 生成图片后，图片会出现在这里。</p>
          )}
        </div>
      )}

      {page && page.nextCursor !== null && !error && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            pending={loading}
            disabled={filtering}
            onClick={() => void loadPage(page.nextCursor)}
          >
            加载更多
          </Button>
        </div>
      )}

      {selected && (
        <ImageDetailDialog
          key={selected.assetId}
          image={selected}
          open={detailOpen}
          triggerRef={triggerRef}
          onClose={closeDetail}
          onChange={(image) => {
            setSelected(image)
            void loadPage()
          }}
          onDelete={() => {
            triggerRef.current = null
            closeDetail()
            setPage(
              (current) =>
                current && { ...current, items: current.items.filter(({ assetId }) => assetId !== selected.assetId) },
            )
            setNotice('素材已删除。')
            uploadButtonRef.current?.focus({ preventScroll: true })
            void loadPage()
          }}
        />
      )}
    </div>
  )
}
