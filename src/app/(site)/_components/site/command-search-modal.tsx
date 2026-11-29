'use client'

import type { RefObject } from 'react'
import type { BlogCategory } from '@/lib/blog-meta'
import { Search, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BLOG_CATEGORY_LABELS } from '@/lib/blog-meta'
import { formatDate } from '@/lib/date'
import { lockOverlayScroll } from './overlay-scroll-lock'
import { PaperSurface } from './paper-surface'
import { useSearchMotion } from './use-search-motion'

const INPUT_DIVIDER_VEIN_PATH =
  'M 0 3 L 48 2.4 L 96 3.5 L 148 2.6 L 204 3.4 L 264 2.5 L 320 3.6 L 378 2.7 L 434 3.4 L 492 2.5 L 540 3.3 L 576 2.9'

export interface HeaderPostItem {
  slug: string
  title: string
  description: string
  category: BlogCategory
  date: string
  tags: string[]
  aiGenerated: boolean
}

const QUICK_ROUTES = [
  { name: '首页', href: '/', hint: 'Home' },
  { name: '文章', href: '/blog', hint: 'Blog' },
  { name: '归档', href: '/blog/archives', hint: 'Archives' },
  { name: '笔记', href: '/notes', hint: 'Notes' },
  { name: '项目', href: '/projects', hint: 'Projects' },
  { name: '友链', href: '/links', hint: 'Links' },
  { name: '关于', href: '/about', hint: 'About' },
] as const

interface CommandSearchModalProps {
  isOpen: boolean
  onClose: () => void
  posts: HeaderPostItem[]
  triggerRef: RefObject<HTMLButtonElement | null>
}

/**
 * 全站命令搜索面板 (⌘K / Ctrl+K)。
 * 纯客户端内存检索传入的已发布文章元数据，支持 Tab 焦点捕获、方向键导航与 Escape 焦点归还。
 */
export function CommandSearchModal({ isOpen, onClose, posts, triggerRef }: CommandSearchModalProps) {
  const router = useRouter()
  const [mounted, setMounted] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const { present, anchorRef, dialogRef, contentRef, backdropRef } = useSearchMotion(isOpen, mounted, triggerRef)
  const inputRef = useRef<HTMLInputElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const navigatedRef = useRef(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!present) {
      setQuery('')
      setActiveIndex(0)
      return
    }
    return lockOverlayScroll()
  }, [present])

  useEffect(() => {
    if (!mounted) return
    if (isOpen) {
      if (!previousFocusRef.current) {
        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      }
      navigatedRef.current = false
      inputRef.current?.focus({ preventScroll: true })
    } else if (previousFocusRef.current) {
      if (!navigatedRef.current) {
        const previous = previousFocusRef.current
        const target = previous.isConnected && previous !== document.body ? previous : triggerRef.current
        target?.focus({ preventScroll: true })
      }
      previousFocusRef.current = null
    }
  }, [isOpen, mounted, triggerRef])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) {
      return posts.slice(0, 6)
    }

    const tokens = q.split(/\s+/).filter(Boolean)
    return posts
      .filter((post) => {
        const haystack = [post.title, post.description, BLOG_CATEGORY_LABELS[post.category], ...post.tags]
          .join(' ')
          .toLowerCase()
        return tokens.every((token) => haystack.includes(token))
      })
      .slice(0, 10)
  }, [posts, query])

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return QUICK_ROUTES
    return QUICK_ROUTES.filter((r) => r.name.toLowerCase().includes(q) || r.hint.toLowerCase().includes(q))
  }, [query])

  const totalItems = results.length + (query.trim() ? 0 : filteredRoutes.length)
  const safeActiveIndex = totalItems > 0 ? Math.min(activeIndex, totalItems - 1) : 0

  const navigateTo = useCallback(
    (href: string) => {
      navigatedRef.current = true
      onClose()
      router.push(href)
    },
    [onClose, router],
  )

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  // 预取首条与当前高亮条目，消除首次键盘 Enter 跳转冷启动延迟
  useEffect(() => {
    if (!isOpen) return
    const firstPost = results[0]
    if (firstPost) {
      router.prefetch(`/blog/${firstPost.slug}`)
    }
    const activePost = safeActiveIndex < results.length ? results[safeActiveIndex] : undefined
    const targetHref = activePost
      ? `/blog/${activePost.slug}`
      : !query.trim()
        ? filteredRoutes[safeActiveIndex - results.length]?.href
        : undefined
    if (targetHref) {
      router.prefetch(targetHref)
    }
  }, [isOpen, safeActiveIndex, results, filteredRoutes, query, router])

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'input:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null)
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement
        if (!dialogRef.current.contains(active)) {
          event.preventDefault()
          first.focus()
          return
        }
        if (event.shiftKey && active === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && active === last) {
          event.preventDefault()
          first.focus()
        }
        return
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActiveIndex((prev) => (totalItems > 0 ? (Math.min(prev, totalItems - 1) + 1) % totalItems : 0))
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActiveIndex((prev) => (totalItems > 0 ? (Math.min(prev, totalItems - 1) - 1 + totalItems) % totalItems : 0))
        return
      }
      if (event.key === 'Enter' && event.target === inputRef.current && totalItems > 0) {
        event.preventDefault()
        if (safeActiveIndex < results.length) {
          const post = results[safeActiveIndex]
          if (post) {
            navigateTo(`/blog/${post.slug}`)
          }
        } else {
          const route = filteredRoutes[safeActiveIndex - results.length]
          if (route) {
            navigateTo(route.href)
          }
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, totalItems, safeActiveIndex, results, filteredRoutes, onClose, navigateTo])

  if (!mounted) return null

  const hasQuery = query.trim().length > 0

  return createPortal(
    <div
      hidden={!present}
      onClick={isOpen ? onClose : undefined}
      data-state={isOpen ? 'open' : 'closed'}
      className="fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[12dvh] pb-4 data-[state=closed]:pointer-events-none"
    >
      <div ref={backdropRef} className="absolute inset-0 bg-background/60 backdrop-blur-sm" aria-hidden="true" />
      <div ref={anchorRef} className="relative w-full max-w-xl">
        <div
          id="command-search-dialog"
          ref={dialogRef}
          role="dialog"
          aria-modal={isOpen ? true : undefined}
          aria-label="全站搜索"
          aria-hidden={!isOpen}
          inert={!isOpen}
          onClick={(e) => e.stopPropagation()}
          className="relative isolate origin-top-left overflow-hidden rounded-lg text-left"
        >
          <PaperSurface className="bg-popover/96 backdrop-blur-md" />

          {/* 顶部松烟墨青洗墨顶光与渐隐顶脊发丝线 */}
          <span
            aria-hidden="true"
            className="header-card-fx pointer-events-none absolute inset-x-0 top-0 -z-10 h-24 bg-[linear-gradient(180deg,color-mix(in_oklch,hsl(var(--primary))_5%,transparent)_0%,transparent_100%)] dark:bg-[linear-gradient(180deg,color-mix(in_oklch,hsl(var(--primary))_7.5%,transparent)_0%,transparent_100%)]"
          />
          <span
            aria-hidden="true"
            className="header-card-fx pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent_6%,color-mix(in_oklch,hsl(var(--primary))_34%,transparent)_50%,transparent_94%)]"
          />

          {/* 左下角极淡岩纹留白水印 */}
          <svg
            aria-hidden="true"
            viewBox="0 0 176 112"
            fill="none"
            className="header-card-fx pointer-events-none absolute bottom-0 left-0 -z-10 h-28 w-44 text-foreground/[0.07] dark:text-foreground/[0.08]"
          >
            <path
              d="M 10 106 L 28 91 L 46 84 L 68 69 L 85 63 L 106 49"
              stroke="currentColor"
              strokeWidth="0.9"
              strokeLinecap="round"
            />
            <path
              d="M 46 84 L 59 92 L 77 97"
              stroke="currentColor"
              strokeWidth="0.7"
              strokeLinecap="round"
              opacity="0.75"
            />
            <path
              d="M 18 76 L 34 65 L 49 62"
              stroke="currentColor"
              strokeWidth="0.65"
              strokeLinecap="round"
              opacity="0.6"
            />
          </svg>

          <div ref={contentRef} className="flex max-h-[calc(88dvh-1rem)] flex-col">
            {/* 顶部输入框 */}
            <div className="flex shrink-0 items-center gap-3 px-4 py-3.5">
              <Search
                className={`size-4 shrink-0 transition-colors duration-150 ${hasQuery ? 'text-primary' : 'text-muted-foreground/75'}`}
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索文章、标签或页面..."
                aria-label="搜索文章、标签或页面"
                className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:font-serif placeholder:text-muted-foreground/65"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <X className="size-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭搜索"
                className="hit-expand relative shrink-0 cursor-pointer text-muted-foreground/80 transition-colors hover:text-primary focus-visible:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
              >
                <span aria-hidden="true" className="hidden font-mono text-[10px] tracking-[0.14em] sm:inline-block">
                  ESC
                </span>
                <X className="size-4 sm:hidden" aria-hidden="true" />
              </button>
            </div>

            {/* 输入框底部横向微折石脉分隔线：有输入时沿石缝渗墨 */}
            <svg
              aria-hidden="true"
              viewBox="0 0 576 6"
              preserveAspectRatio="none"
              fill="none"
              className="h-[6px] w-full shrink-0 overflow-visible"
            >
              <path
                d={INPUT_DIVIDER_VEIN_PATH}
                transform="translate(0 0.65)"
                stroke="currentColor"
                strokeWidth="0.65"
                className="text-white/55 dark:text-white/[0.06]"
              />
              <path
                d={INPUT_DIVIDER_VEIN_PATH}
                stroke="currentColor"
                strokeWidth="0.9"
                className="text-foreground/15"
              />
              <path
                d={INPUT_DIVIDER_VEIN_PATH}
                pathLength={100}
                stroke="hsl(var(--primary))"
                strokeWidth="2.8"
                opacity="0.16"
                strokeDasharray="100"
                strokeDashoffset={hasQuery ? 0 : 100}
                className="transition-[stroke-dashoffset] duration-300 ease-[var(--ease-spring)] motion-reduce:transition-none"
              />
              <path
                d={INPUT_DIVIDER_VEIN_PATH}
                pathLength={100}
                stroke="hsl(var(--primary))"
                strokeWidth="1.25"
                opacity="0.88"
                strokeDasharray="100"
                strokeDashoffset={hasQuery ? 0 : 100}
                className="transition-[stroke-dashoffset] duration-300 ease-[var(--ease-spring)] motion-reduce:transition-none"
              />
            </svg>

            {/* 搜索结果列表 */}
            <div className="no-scrollbar min-h-0 max-h-[56dvh] overflow-y-auto overscroll-contain px-3 py-2.5">
              {results.length > 0 ? (
                <div className="flex flex-col gap-0.5">
                  <div className="px-3 py-1.5 font-mono text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
                    {hasQuery ? `匹配文章 (${results.length})` : '近期文章'}
                  </div>
                  {results.map((post, idx) => {
                    const selected = idx === safeActiveIndex
                    return (
                      <button
                        key={post.slug}
                        type="button"
                        data-selected={selected ? 'true' : undefined}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => navigateTo(`/blog/${post.slug}`)}
                        className={`group relative flex w-full items-center justify-between gap-3 py-2.5 pl-3 pr-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                          selected ? 'bg-primary/[0.05] text-foreground' : 'text-foreground/85 hover:bg-muted/25'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute left-0.5 top-2 bottom-2 w-[2px] rounded-xs bg-primary transition-[scale,opacity] duration-200 ease-[var(--ease-spring)] motion-reduce:transition-opacity ${
                            selected ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0'
                          }`}
                        />
                        <div className="min-w-0">
                          <div
                            className={`truncate text-sm font-medium transition-colors duration-150 ${
                              selected ? 'text-foreground' : 'text-foreground/88'
                            }`}
                          >
                            {post.title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                            <span className={selected ? 'text-primary' : undefined}>
                              {BLOG_CATEGORY_LABELS[post.category]}
                            </span>
                            <span aria-hidden="true">·</span>
                            <time dateTime={post.date} className={selected ? 'text-primary/85' : undefined}>
                              {formatDate(post.date)}
                            </time>
                          </div>
                        </div>
                        <span
                          aria-hidden="true"
                          className={`shrink-0 font-mono text-xs transition-[color,opacity] duration-150 ${
                            selected ? 'text-primary opacity-100' : 'opacity-0'
                          }`}
                        >
                          →
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div className="py-12 text-center font-serif text-sm text-muted-foreground">
                  未找到与「{query.trim()}」相关的文章
                </div>
              )}

              {!hasQuery && (
                <div className="mt-2 border-t border-hair pt-2">
                  <div className="px-3 py-1.5 font-mono text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
                    快速直达
                  </div>
                  <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                    {filteredRoutes.map((route, idx) => {
                      const overallIndex = results.length + idx
                      const selected = overallIndex === safeActiveIndex
                      return (
                        <button
                          key={route.href}
                          type="button"
                          data-selected={selected ? 'true' : undefined}
                          onMouseEnter={() => setActiveIndex(overallIndex)}
                          onClick={() => navigateTo(route.href)}
                          className={`relative flex items-center justify-between py-2 pl-3 pr-2.5 text-xs transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                            selected
                              ? 'bg-primary/[0.05] text-foreground'
                              : 'text-muted-foreground hover:bg-muted/25 hover:text-foreground'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none absolute left-0.5 top-1.5 bottom-1.5 w-[2px] rounded-xs bg-primary transition-[scale,opacity] duration-200 ease-[var(--ease-spring)] motion-reduce:transition-opacity ${
                              selected ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0'
                            }`}
                          />
                          <span>{route.name}</span>
                          <span className={`font-mono text-[10px] ${selected ? 'text-primary/80' : 'opacity-60'}`}>
                            {route.hint}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 底栏：快捷键与文章统计 */}
            <div className="flex shrink-0 items-center justify-between border-t border-hair px-4 py-2 font-mono text-[11px] text-muted-foreground/80">
              <span className="hidden sm:inline">↑↓ 选择 · ↵ 打开 · ESC 关闭</span>
              <span className="ml-auto tabular-nums">
                {hasQuery ? `${results.length} 条匹配` : `共 ${posts.length} 篇文章`}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
