'use client'

import type { AiAssetLibraryItem, AiAssetLibraryPage, AiAssetType, AiAssetVisibility } from '@/lib/ai-assets'
import { LoaderCircle, Plus, Search, Sparkles, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { AI_ASSET_TYPES, aiAssetTypeSchema, MAX_AI_ASSET_SEARCH_LENGTH } from '@/lib/ai-assets'
import { imageMarkdown } from '@/lib/ai-images'
import { cn } from '@/lib/utils'
import { aiRequest } from '../ai/ai-request'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { Input } from '../ui/input'
import { AdminPageHeader } from '../ui/page-header'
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
  const [selected, setSelected] = useState<AiAssetLibraryItem | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [searchText, setSearchText] = useState(query)

  const searchInputRef = useRef<HTMLInputElement>(null)
  const uploadButtonRef = useRef<HTMLButtonElement>(null)
  const requestVersion = useRef(0)
  const debounceTimerRef = useRef<number | null>(null)
  const prevQueryRef = useRef(query)
  const pendingQueryRef = useRef<string | null>(null)

  useEffect(() => {
    setPage(initialPage)
    setError(initialPage ? '' : '素材库加载失败。')
  }, [initialPage])

  useEffect(() => {
    if (query !== prevQueryRef.current) {
      prevQueryRef.current = query
      if (pendingQueryRef.current === query) {
        pendingQueryRef.current = null
      } else {
        setSearchText(query)
      }
    }
  }, [query])

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
      }
    }
  }, [])

  const closeDetail = useCallback(() => setDetailOpen(false), [])

  const navigateWithFilters = useCallback(
    (nextFilters: AssetFilters, replace = false) => {
      const target = assetsLink(nextFilters)
      startFilter(() => {
        if (replace) {
          router.replace(target, { scroll: false })
        } else {
          router.push(target, { scroll: false })
        }
      })
    },
    [router],
  )

  function handleSearchChange(nextValue: string) {
    setSearchText(nextValue)
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
    }
    const normalized = nextValue.trim()
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null
      if (normalized === query) return
      pendingQueryRef.current = normalized
      navigateWithFilters({ type, visibility, query: normalized }, true)
    }, 300)
  }

  function handleClearSearch() {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    setSearchText('')
    if (query !== '') {
      pendingQueryRef.current = ''
      navigateWithFilters({ type, visibility, query: '' }, true)
    }
    searchInputRef.current?.focus({ preventScroll: true })
  }

  function openDetail(image: AiAssetLibraryItem) {
    setSelected(image)
    setDetailOpen(true)
  }

  async function loadPage(before: number | null = null) {
    const request = ++requestVersion.current
    setLoading(true)
    setError('')
    const params = filterParams({ type, visibility, query })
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

  const items = page?.items ?? []
  const selectedIndex = selected ? items.findIndex((item) => item.assetId === selected.assetId) : -1
  const hasPrev = selectedIndex > 0
  const hasNext = selectedIndex >= 0 && selectedIndex < items.length - 1
  const positionLabel = selectedIndex >= 0 ? `${selectedIndex + 1} / ${items.length}` : undefined

  return (
    <div className="flex flex-col gap-6 pb-8">
      <AdminPageHeader
        title="素材库"
        meta={
          page && (
            <span className="font-mono tabular-nums">
              共 {page.counts.total} 项 · 已公开 {page.counts.shared} 项
            </span>
          )
        }
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/ai?tab=images">
                <Sparkles aria-hidden="true" />
                AI 生图
              </Link>
            </Button>
            <Button ref={uploadButtonRef} size="sm" onClick={() => setUploadOpen(true)}>
              <Plus aria-hidden="true" />
              上传图片
            </Button>
          </>
        }
      />

      <AssetUploadForm
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        onUploaded={(uploaded) => {
          setUploadOpen(false)
          void loadPage()
          toast.success('图片已添加到素材库', {
            action: {
              label: '复制 MDX 语法',
              onClick: () => {
                const mdx = imageMarkdown(uploaded)
                void navigator.clipboard
                  .writeText(mdx)
                  .then(() => {
                    toast.success('已复制 MDX 图片语法')
                  })
                  .catch(() => {
                    toast.error('无法写入剪贴板，请在图片详情中手动复制。')
                  })
              },
            },
          })
        }}
      />

      {/* 单行筛选与防抖即时搜索工具条 */}
      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={type ?? 'all'}
          onValueChange={(value) => {
            navigateWithFilters({ type: aiAssetTypeSchema.safeParse(value).data, visibility, query })
          }}
        >
          <SelectTrigger size="sm" aria-label="素材类型" className="h-9 min-w-28 bg-card">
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

        <nav
          aria-label="素材公开状态"
          className="inline-flex h-9 items-center rounded-lg border border-hair bg-muted/55 p-0.5"
        >
          {VISIBILITY_OPTIONS.map(({ value, label }) => {
            const active = visibility === value
            return (
              <Link
                key={value}
                href={assetsLink({ type, visibility: value, query })}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex h-full items-center rounded-md px-3 text-xs font-medium transition-colors duration-(--ui-duration) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-reduce:transition-none',
                  active
                    ? 'border border-hair bg-card text-foreground shadow-xs'
                    : 'border border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </Link>
            )
          })}
        </nav>

        <form
          action="/admin/assets"
          method="get"
          className="w-full min-w-0 sm:ml-auto sm:w-72"
          onSubmit={(event) => {
            event.preventDefault()
            if (debounceTimerRef.current !== null) {
              window.clearTimeout(debounceTimerRef.current)
              debounceTimerRef.current = null
            }
            const nextQuery = searchText.trim()
            if (nextQuery === query) return
            pendingQueryRef.current = nextQuery
            navigateWithFilters({ type, visibility, query: nextQuery })
          }}
        >
          {type && <input type="hidden" name="type" value={type} />}
          {visibility !== 'all' && <input type="hidden" name="visibility" value={visibility} />}
          <div className="relative min-w-0">
            {filtering ? (
              <LoaderCircle
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground motion-reduce:animate-none"
              />
            ) : (
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
            )}
            <Input
              ref={searchInputRef}
              aria-label="搜索素材描述或 ID"
              name="q"
              type="text"
              role="searchbox"
              value={searchText}
              onChange={(event) => handleSearchChange(event.target.value)}
              maxLength={MAX_AI_ASSET_SEARCH_LENGTH}
              placeholder="搜索描述或素材 ID"
              className="h-9 bg-card pr-8 pl-9 text-sm"
            />
            {searchText.length > 0 && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={handleClearSearch}
                className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </form>
      </div>

      {error && (
        <AdminCallout tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={() => void loadPage(retryCursor)}>
              重试
            </Button>
          </div>
        </AdminCallout>
      )}

      {page && page.items.length > 0 && (
        <ul
          aria-label="素材列表"
          aria-busy={filtering || loading || undefined}
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4"
        >
          {page.items.map((image) => (
            <ImageLibraryCard
              key={image.assetId}
              image={image}
              active={detailOpen && selected?.assetId === image.assetId}
              onOpen={(item) => openDetail(item)}
            />
          ))}
        </ul>
      )}

      {page?.items.length === 0 && !loading && !error && (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-hair bg-card px-5 py-8">
          {query || visibility !== 'all' || type ? (
            <>
              <p className="text-sm text-muted-foreground">没有匹配的素材。</p>
              <Button asChild size="sm" variant="outline">
                <Link
                  href="/admin/assets"
                  onClick={() => {
                    if (debounceTimerRef.current !== null) {
                      window.clearTimeout(debounceTimerRef.current)
                      debounceTimerRef.current = null
                    }
                    pendingQueryRef.current = null
                    setSearchText('')
                  }}
                >
                  清除筛选
                </Link>
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">暂无素材。上传图片或前往 AI 生图后，图片会出现在这里。</p>
          )}
        </div>
      )}

      {page && page.nextCursor !== null && !error && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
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
          image={selected}
          open={detailOpen}
          hasPrev={hasPrev}
          hasNext={hasNext}
          positionLabel={positionLabel}
          onPrev={() => {
            if (hasPrev) setSelected(items[selectedIndex - 1])
          }}
          onNext={() => {
            if (hasNext) setSelected(items[selectedIndex + 1])
          }}
          onClose={closeDetail}
          onChange={(updated) => {
            setSelected(updated)
            setPage(
              (current) =>
                current && {
                  ...current,
                  items: current.items.map((item) => (item.assetId === updated.assetId ? updated : item)),
                },
            )
            void loadPage()
          }}
          onDelete={() => {
            const deletedId = selected.assetId
            closeDetail()
            setPage(
              (current) =>
                current && {
                  ...current,
                  items: current.items.filter(({ assetId }) => assetId !== deletedId),
                },
            )
            toast.success('素材已删除')
            void loadPage()
          }}
        />
      )}
    </div>
  )
}
