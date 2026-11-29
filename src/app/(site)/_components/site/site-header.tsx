'use client'

import type { HeaderPostItem } from './command-search-modal'
import type { BlogCategory } from '@/lib/blog-meta'
import { Search } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BLOG_CATEGORIES, BLOG_CATEGORY_LABELS, buildBlogListUrl } from '@/lib/blog-meta'
import { siteConfig } from '@/site.config'
import { PresenceStatus } from '../home/presence'
import { CommandSearchModal } from './command-search-modal'
import { HeaderAuth } from './header-auth'
import { PaperSurface } from './paper-surface'
import { useOverlayMotion } from './use-overlay-motion'

export interface HeaderCategoryStat {
  category: BlogCategory
  label: string
  count: number
}

interface SiteHeaderProps {
  posts?: HeaderPostItem[]
  categories?: HeaderCategoryStat[]
}

function formatShortDate(iso: string): string {
  const parts = iso.slice(0, 10).split('-')
  if (parts.length === 3) {
    return `${parts[1]}·${parts[2]}`
  }
  return iso
}

function computeTargetProgress(scrollY: number): number {
  if (scrollY <= 24) return 0
  if (scrollY >= 120) return 1
  const t = (scrollY - 24) / 96
  return t * t * (3 - 2 * t)
}

/**
 * 全站自适应页头。
 * 1. 滚动交互：顶部 72px 通透融入，随滚动以 `--header-p`（0..1）连续形变为 40px 无框书眉尺（顶部柔雾羽化背板与两端渐隐发丝线），`/admin` 保持常驻。
 * 2. 导航指示：底部精密游标细线随形变零滞后紧贴文字，切换路由时弹性滑动。
 * 3. 文章预览：悬停「文章」弹出双栏分类浮层，支持快速按分类浏览与检索跳转。
 * 4. 集成全站 ⌘K 命令搜索面板与账号入口。
 */
export function SiteHeader({ posts = [], categories = [] }: SiteHeaderProps) {
  const pathname = usePathname()
  const isAdminRoute = pathname.startsWith('/admin')

  const [visible, setVisible] = useState(true)
  const [scrolled, setScrolled] = useState(false)
  const [compact, setCompact] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [blogMenuOpen, setBlogMenuOpen] = useState(false)
  const [hoveredCategory, setHoveredCategory] = useState<BlogCategory>('tech')

  const [underline, setUnderline] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  })

  const headerRef = useRef<HTMLElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const underlineRef = useRef<HTMLDivElement>(null)
  const labelRefs = useRef<Record<string, HTMLSpanElement | null>>({})
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const searchButtonRef = useRef<HTMLButtonElement>(null)
  const blogMenuItemRef = useRef<HTMLLIElement>(null)
  const blogLinkRef = useRef<HTMLAnchorElement>(null)
  const blogMotion = useOverlayMotion({ open: blogMenuOpen, triggerRef: blogLinkRef, duration: 260, exitDuration: 180 })
  const menuMotion = useOverlayMotion({ open: expanded, triggerRef: menuButtonRef, duration: 320, exitDuration: 240 })
  const skipFocusOpenRef = useRef(false)
  const closeMenuTimerRef = useRef<number | null>(null)
  const cancelCloseBlogMenu = useCallback(() => {
    if (closeMenuTimerRef.current !== null) {
      window.clearTimeout(closeMenuTimerRef.current)
      closeMenuTimerRef.current = null
    }
  }, [])
  useEffect(() => cancelCloseBlogMenu, [cancelCloseBlogMenu])
  const handleCloseSearch = useCallback(() => setSearchOpen(false), [])
  const lastScrollY = useRef(0)
  const lastVisibleRef = useRef(true)
  const compactRef = useRef(false)
  const initializedRef = useRef(false)
  const scrollDeltaRef = useRef(0)
  const rafIdRef = useRef<number | null>(null)
  const currentPRef = useRef(0)
  const targetPRef = useRef(0)
  const currentHideRef = useRef(0)
  const targetHideRef = useRef(0)
  const morphRafRef = useRef<number | null>(null)
  const morphLastTsRef = useRef<number | null>(null)
  const idleSettleTimerRef = useRef<number | null>(null)
  const scheduleAnimRef = useRef<(() => void) | null>(null)
  const settleHideImmediateRef = useRef<((nextHide: number) => void) | null>(null)

  const isCompact = !isAdminRoute && compact
  const keepVisible = menuMotion.present || blogMotion.present || searchOpen
  const keepVisibleRef = useRef(keepVisible)
  keepVisibleRef.current = keepVisible
  const isHeaderVisible = visible || keepVisible

  const isActive = useCallback(
    (href: string): boolean => {
      if (href === '/') return pathname === '/'
      return pathname === href || pathname.startsWith(`${href}/`)
    },
    [pathname],
  )

  const activeHref = useMemo(() => {
    const matched = siteConfig.nav.find((item) => isActive(item.href))
    return matched?.href ?? null
  }, [isActive])

  const activeHrefRef = useRef<string | null>(activeHref)
  activeHrefRef.current = activeHref

  const measureUnderline = useCallback(() => {
    if (!activeHref || !navRef.current) {
      setUnderline((prev) => (prev.ready ? { ...prev, ready: false } : prev))
      return
    }
    const labelEl = labelRefs.current[activeHref]
    if (!labelEl) {
      setUnderline((prev) => (prev.ready ? { ...prev, ready: false } : prev))
      return
    }

    const navRect = navRef.current.getBoundingClientRect()
    const labelRect = labelEl.getBoundingClientRect()
    const left = labelRect.left - navRect.left
    const width = labelRect.width

    setUnderline({ left, width, ready: width > 0 })
  }, [activeHref])

  const applyBarDom = useCallback((p: number, hide: number) => {
    if (barRef.current) {
      barRef.current.style.setProperty('--header-p', p.toFixed(4))
      barRef.current.style.setProperty('--header-hide', hide.toFixed(4))
    }

    const nextCompact = p >= 0.5
    if (compactRef.current !== nextCompact) {
      compactRef.current = nextCompact
      setCompact(nextCompact)
    }

    const nextVisible = hide < 0.96
    if (lastVisibleRef.current !== nextVisible) {
      lastVisibleRef.current = nextVisible
      setVisible(nextVisible)
    }

    const currentActiveHref = activeHrefRef.current
    const navEl = navRef.current
    const cursorEl = underlineRef.current
    const labelEl = currentActiveHref ? labelRefs.current[currentActiveHref] : null
    if (navEl && cursorEl && labelEl) {
      const navRect = navEl.getBoundingClientRect()
      const labelRect = labelEl.getBoundingClientRect()
      if (labelRect.width > 0) {
        cursorEl.style.transform = `translateX(${labelRect.left - navRect.left}px)`
        cursorEl.style.width = `${Math.max(labelRect.width, 12)}px`
        cursorEl.style.opacity = '1'
      }
    }
  }, [])

  useLayoutEffect(() => {
    measureUnderline()
    const frameId = window.requestAnimationFrame(measureUnderline)
    return () => window.cancelAnimationFrame(frameId)
  }, [measureUnderline, pathname])

  useEffect(() => {
    const handleResize = () => measureUnderline()
    window.addEventListener('resize', handleResize, { passive: true })
    if (document.fonts?.ready) {
      void document.fonts.ready.then(measureUnderline)
    }
    return () => window.removeEventListener('resize', handleResize)
  }, [measureUnderline])

  // 滚动显隐与连续无级阻尼形变引擎（--header-p 形变与 --header-hide 退隐共用自停机 RAF）
  useEffect(() => {
    const clearIdleSettle = () => {
      if (idleSettleTimerRef.current !== null) {
        window.clearTimeout(idleSettleTimerRef.current)
        idleSettleTimerRef.current = null
      }
    }

    const stopAnim = () => {
      if (morphRafRef.current !== null) {
        window.cancelAnimationFrame(morphRafRef.current)
        morphRafRef.current = null
      }
      morphLastTsRef.current = null
      if (barRef.current) {
        barRef.current.dataset.morphing = 'false'
      }
    }

    const settleAnim = (p: number, hide: number) => {
      currentPRef.current = p
      targetPRef.current = p
      currentHideRef.current = hide
      targetHideRef.current = hide
      applyBarDom(p, hide)
      if (barRef.current) {
        barRef.current.dataset.morphing = 'false'
      }
      measureUnderline()
    }

    const stepAnim = (ts: number) => {
      const prevTs = morphLastTsRef.current
      morphLastTsRef.current = ts
      const dt = prevTs === null ? 1 / 60 : Math.min((ts - prevTs) / 1000, 0.05)

      const prevP = currentPRef.current
      const diffP = targetPRef.current - prevP
      const diffHide = targetHideRef.current - currentHideRef.current

      if (Math.abs(diffP) < 0.002 && Math.abs(diffHide) < 0.002) {
        morphRafRef.current = null
        morphLastTsRef.current = null
        settleAnim(targetPRef.current, targetHideRef.current)
        return
      }

      if (Math.abs(diffP) < 0.002) {
        currentPRef.current = targetPRef.current
      } else {
        const alphaP = 1 - Math.exp(-14 * dt)
        currentPRef.current += diffP * alphaP
      }

      if (Math.abs(diffHide) < 0.002) {
        currentHideRef.current = targetHideRef.current
      } else {
        // 退隐时阻尼更从容，唤出时稍利落
        const rateHide = diffHide > 0 ? 8.5 : 11
        const alphaHide = 1 - Math.exp(-rateHide * dt)
        currentHideRef.current += diffHide * alphaHide
      }

      if (barRef.current) {
        barRef.current.dataset.morphing = Math.abs(currentPRef.current - prevP) > 0.0005 ? 'true' : 'false'
      }
      applyBarDom(currentPRef.current, currentHideRef.current)
      morphRafRef.current = window.requestAnimationFrame(stepAnim)
    }

    const scheduleAnim = () => {
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (reducedMotion) {
        stopAnim()
        const snappedHide = targetHideRef.current >= 0.5 ? 1 : 0
        settleAnim(targetPRef.current, snappedHide)
        return
      }
      if (
        Math.abs(targetPRef.current - currentPRef.current) < 0.002 &&
        Math.abs(targetHideRef.current - currentHideRef.current) < 0.002
      ) {
        stopAnim()
        settleAnim(targetPRef.current, targetHideRef.current)
        return
      }
      if (morphRafRef.current === null) {
        morphLastTsRef.current = null
        morphRafRef.current = window.requestAnimationFrame(stepAnim)
      }
    }

    scheduleAnimRef.current = scheduleAnim
    settleHideImmediateRef.current = (nextHide: number) => {
      clearIdleSettle()
      stopAnim()
      settleAnim(currentPRef.current, nextHide)
    }

    const updateHeader = () => {
      const currentScrollY = window.scrollY
      setScrolled(currentScrollY > (isAdminRoute ? 12 : 40))

      if (isAdminRoute) {
        clearIdleSettle()
        stopAnim()
        settleAnim(0, 0)
        lastScrollY.current = currentScrollY
        initializedRef.current = true
        rafIdRef.current = null
        return
      }

      const blogMenu = blogMenuItemRef.current
      const holdingOverlay =
        keepVisibleRef.current || Boolean(blogMenu?.matches(':hover') || blogMenu?.contains(document.activeElement))
      if (holdingOverlay) {
        clearIdleSettle()
        if (targetHideRef.current !== 0 || currentHideRef.current !== 0) {
          targetHideRef.current = 0
          scheduleAnim()
        }
        lastScrollY.current = currentScrollY
        scrollDeltaRef.current = 0
        initializedRef.current = true
        rafIdRef.current = null
        return
      }

      const nextTargetP = computeTargetProgress(currentScrollY)

      if (!initializedRef.current) {
        initializedRef.current = true
        clearIdleSettle()
        stopAnim()
        settleAnim(nextTargetP, 0)
        lastScrollY.current = currentScrollY
        scrollDeltaRef.current = 0
        rafIdRef.current = null
        return
      }

      targetPRef.current = nextTargetP

      const delta = currentScrollY - lastScrollY.current
      if (currentScrollY <= 150) {
        targetHideRef.current = 0
        scrollDeltaRef.current = 0
      } else if (delta > 0) {
        if (scrollDeltaRef.current < 0) scrollDeltaRef.current = 0
        scrollDeltaRef.current += delta
        targetHideRef.current = Math.min(1, targetHideRef.current + delta / 110)
        if (targetHideRef.current > 0.2) {
          setBlogMenuOpen(false)
        }
      } else if (delta < 0) {
        if (scrollDeltaRef.current > 0) scrollDeltaRef.current = 0
        scrollDeltaRef.current += delta
        if (scrollDeltaRef.current < -14) {
          targetHideRef.current = 0
        } else {
          targetHideRef.current = Math.max(0, targetHideRef.current + delta / 64)
        }
      }

      clearIdleSettle()
      if (targetHideRef.current > 0 && targetHideRef.current < 1) {
        idleSettleTimerRef.current = window.setTimeout(() => {
          idleSettleTimerRef.current = null
          targetHideRef.current = targetHideRef.current >= 0.45 ? 1 : 0
          scheduleAnim()
        }, 160)
      }

      scheduleAnim()
      lastScrollY.current = currentScrollY
      rafIdRef.current = null
    }

    const handleScroll = () => {
      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(updateHeader)
      }
    }

    initializedRef.current = false
    updateHeader()
    window.addEventListener('scroll', handleScroll, { passive: true })
    window.addEventListener('resize', handleScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', handleScroll)
      window.removeEventListener('resize', handleScroll)
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current)
      }
      clearIdleSettle()
      stopAnim()
      scheduleAnimRef.current = null
      settleHideImmediateRef.current = null
    }
  }, [applyBarDom, isAdminRoute, measureUnderline, pathname])

  useLayoutEffect(() => {
    if (!searchOpen) return
    settleHideImmediateRef.current?.(0)
    scrollDeltaRef.current = 0
    setExpanded(false)
    setBlogMenuOpen(false)
  }, [searchOpen])

  // 全局 ⌘K / Ctrl+K 搜索快捷键 & 自定义打开事件
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest('[data-mdx-editor="true"]')) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (!event.repeat && !event.isComposing) setSearchOpen((prev) => !prev)
      }
    }
    const onCustomOpen = () => setSearchOpen(true)

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('open-command-search', onCustomOpen)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('open-command-search', onCustomOpen)
    }
  }, [])

  // 移动菜单外部点击与 ESC 关闭
  useEffect(() => {
    if (!expanded) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!headerRef.current) return
      const target = event.target
      if (target instanceof Node && !headerRef.current.contains(target)) {
        setExpanded(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setExpanded(false)
      menuButtonRef.current?.focus()
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [expanded])

  useEffect(() => {
    cancelCloseBlogMenu()
    setExpanded(false)
    setBlogMenuOpen(false)
  }, [pathname, cancelCloseBlogMenu])

  // 桌面端「文章」悬停/聚焦浮层按 Escape 关闭并回焦点到触发链
  useEffect(() => {
    if (!blogMenuOpen) return
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const focusInsidePopover =
        document.activeElement instanceof Node &&
        document.activeElement !== blogLinkRef.current &&
        Boolean(blogMenuItemRef.current?.contains(document.activeElement))
      cancelCloseBlogMenu()
      setBlogMenuOpen(false)
      if (focusInsidePopover) {
        skipFocusOpenRef.current = true
        blogLinkRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [blogMenuOpen, cancelCloseBlogMenu])

  const openBlogMenu = () => {
    cancelCloseBlogMenu()
    if (posts.length > 0) {
      setBlogMenuOpen(true)
    }
  }

  const scheduleCloseBlogMenu = () => {
    cancelCloseBlogMenu()
    closeMenuTimerRef.current = window.setTimeout(() => {
      closeMenuTimerRef.current = null
      const container = blogMenuItemRef.current
      if (container?.matches(':hover') || container?.contains(document.activeElement)) return
      setBlogMenuOpen(false)
    }, 180)
  }

  const resolvedCategories = useMemo<HeaderCategoryStat[]>(() => {
    if (categories.length > 0) return categories
    return BLOG_CATEGORIES.map((category) => ({
      category,
      label: BLOG_CATEGORY_LABELS[category],
      count: posts.filter((p) => p.category === category).length,
    }))
  }, [categories, posts])

  const categoryPosts = useMemo(
    () => posts.filter((post) => post.category === hoveredCategory).slice(0, 5),
    [posts, hoveredCategory],
  )

  return (
    <>
      <header
        id="site-header"
        ref={headerRef}
        onFocusCapture={() => {
          targetHideRef.current = 0
          scheduleAnimRef.current?.()
        }}
        className="pointer-events-none sticky top-0 z-[70] h-[4.5rem] w-full"
      >
        <div
          ref={barRef}
          data-admin={isAdminRoute}
          data-morphing="false"
          data-visible={isHeaderVisible}
          data-scrolled={scrolled}
          data-compact={isCompact}
          data-search-open={searchOpen}
          className={`site-header-bar group/bar relative w-full transition-[background-color,border-color] duration-300 data-[search-open=true]:transition-none data-[visible=false]:pointer-events-none data-[visible=true]:pointer-events-auto ${
            isAdminRoute
              ? 'border-b data-[scrolled=false]:border-transparent data-[scrolled=true]:border-hair data-[scrolled=true]:bg-background/85 data-[scrolled=true]:backdrop-blur-md'
              : ''
          }`}
        >
          {!isAdminRoute && (
            <div
              aria-hidden="true"
              className="header-ruler-backdrop pointer-events-none absolute inset-x-0 top-0 -z-10 h-[calc(100%+10px)]"
            />
          )}

          <div className="site-header-inner mx-auto flex h-full items-center justify-between gap-3 sm:gap-6">
            <PresenceStatus compact={isCompact} routePath={pathname} />

            <div className="flex shrink-0 items-center gap-3.5">
              {/* 桌面端主导航 + 滑动手绘书法曲线 */}
              <nav ref={navRef} aria-label="主导航" className="relative hidden text-[15px] sm:block">
                <ul className="flex list-none items-center font-medium">
                  {siteConfig.nav.map((item) => {
                    const active = isActive(item.href)
                    const isBlogLink = item.href === '/blog'

                    if (isBlogLink) {
                      return (
                        <li
                          key={item.href}
                          ref={blogMenuItemRef}
                          className="relative"
                          onMouseEnter={openBlogMenu}
                          onMouseLeave={scheduleCloseBlogMenu}
                          onBlur={(event) => {
                            const relatedTarget = event.relatedTarget
                            if (!(relatedTarget instanceof Node) || !event.currentTarget.contains(relatedTarget)) {
                              scheduleCloseBlogMenu()
                            }
                          }}
                        >
                          <Link
                            ref={blogLinkRef}
                            href={item.href}
                            aria-current={active ? 'page' : undefined}
                            aria-expanded={blogMenuOpen}
                            onFocus={() => {
                              if (skipFocusOpenRef.current) {
                                skipFocusOpenRef.current = false
                                return
                              }
                              openBlogMenu()
                            }}
                            className={`header-nav-link relative z-[1] inline-flex min-h-9 items-center whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring ${
                              active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            <span
                              ref={(el) => {
                                labelRefs.current[item.href] = el
                              }}
                              className="header-nav-label relative inline-block"
                            >
                              {item.name}
                            </span>
                          </Link>

                          {/* 悬停文章分类预览纸卡 */}
                          {blogMotion.present && posts.length > 0 && (
                            <div
                              ref={blogMotion.anchorRef}
                              onMouseEnter={openBlogMenu}
                              inert={!blogMenuOpen}
                              aria-hidden={!blogMenuOpen}
                              className={`absolute right-0 top-[calc(100%+0.45rem)] z-[80] w-[490px] before:absolute before:inset-x-0 before:-top-2 before:h-2 before:content-[''] md:left-1/2 md:right-auto md:-translate-x-1/2 ${!blogMenuOpen ? 'pointer-events-none' : ''}`}
                            >
                              <div
                                ref={blogMotion.surfaceRef}
                                className="isolate origin-top-left rounded-xl border border-hair bg-popover px-[18px] pb-3.5 pt-[18px] text-left shadow-xl"
                              >
                                <div ref={blogMotion.contentRef}>
                                  <div className="grid grid-cols-[140px_minmax(0,1fr)]">
                                    {/* 左侧分类列 */}
                                    <div className="min-w-0 border-r border-hair pr-3.5">
                                      <div className="mb-2 px-3 font-mono text-[10px] tracking-[0.28em] text-muted-foreground uppercase">
                                        分类
                                      </div>
                                      <div className="flex flex-col gap-0.5">
                                        {resolvedCategories.map((cat) => {
                                          const selected = hoveredCategory === cat.category
                                          return (
                                            <Link
                                              key={cat.category}
                                              href={buildBlogListUrl({ category: cat.category })}
                                              onMouseEnter={() => setHoveredCategory(cat.category)}
                                              onFocus={() => setHoveredCategory(cat.category)}
                                              onClick={() => setBlogMenuOpen(false)}
                                              className={`group/row relative flex h-8 items-center justify-between px-3 text-[13px] transition-colors ${
                                                selected
                                                  ? 'text-foreground font-medium'
                                                  : 'text-muted-foreground hover:text-foreground'
                                              }`}
                                            >
                                              {selected && (
                                                <span
                                                  aria-hidden="true"
                                                  className="pointer-events-none absolute left-0.5 top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-xs bg-primary"
                                                />
                                              )}
                                              <span className="truncate">{cat.label}</span>
                                              <span
                                                className={`font-mono text-xs tabular-nums transition-colors ${
                                                  selected ? 'text-primary' : 'text-muted-foreground'
                                                }`}
                                              >
                                                {cat.count}
                                              </span>
                                            </Link>
                                          )
                                        })}
                                      </div>
                                    </div>

                                    {/* 右侧当前分类近期文章 */}
                                    <div className="min-w-0 pl-4">
                                      <div className="mb-2 px-2 font-mono text-[10px] tracking-[0.16em] text-muted-foreground">
                                        {BLOG_CATEGORY_LABELS[hoveredCategory]} · 最新
                                      </div>
                                      <div className="flex flex-col gap-0.5">
                                        {categoryPosts.length > 0 ? (
                                          categoryPosts.map((post) => (
                                            <Link
                                              key={post.slug}
                                              href={`/blog/${post.slug}`}
                                              onClick={() => setBlogMenuOpen(false)}
                                              className="ink-glide flex h-8 items-center gap-2.5 px-2 text-[13px] text-foreground/85 hover:translate-x-1 hover:text-primary"
                                            >
                                              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                                                {formatShortDate(post.date)}
                                              </span>
                                              <span className="truncate">{post.title}</span>
                                            </Link>
                                          ))
                                        ) : (
                                          <div className="px-2 py-4 text-xs text-muted-foreground">暂无该分类文章</div>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="mt-3 flex items-center justify-between border-t border-hair pt-2.5 px-1 text-xs text-muted-foreground">
                                    <Link
                                      href="/blog"
                                      onClick={() => setBlogMenuOpen(false)}
                                      className="group/ink inline-flex items-center gap-1 transition-colors hover:text-primary"
                                    >
                                      <span className="ink-line">查看全部文章</span>
                                      <span aria-hidden="true" className="ink-glide group-hover/ink:translate-x-1">
                                        →
                                      </span>
                                    </Link>
                                    <span className="font-mono text-[11px] tabular-nums">{posts.length} 篇文章</span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </li>
                      )
                    }

                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          className={`header-nav-link relative z-[1] inline-flex min-h-9 items-center whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring ${
                            active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          <span
                            ref={(el) => {
                              labelRefs.current[item.href] = el
                            }}
                            className="header-nav-label relative inline-block"
                          >
                            {item.name}
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>

                {/* 随路由滑动的精密游标细线（形变帧零滞后直写 DOM） */}
                <div
                  ref={underlineRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 flex items-center transition-[transform,width,opacity] duration-[420ms] ease-[var(--ease-spring)] group-data-[morphing=true]/bar:transition-none motion-reduce:transition-none"
                  style={{
                    bottom: 'calc(2px - 2px * var(--header-p, 0))',
                    height: 'calc(2px - 0.5px * var(--header-p, 0))',
                    transform: `translateX(${underline.left}px)`,
                    width: `${Math.max(underline.width, 12)}px`,
                    opacity: underline.ready ? 1 : 0,
                  }}
                >
                  <span className="h-full w-full rounded-xs bg-primary" />
                </div>
              </nav>

              {/* 右侧分隔线与工具操作区（无框搜索 + 账号 + 移动菜单） */}
              <div className="header-tools-group flex items-center border-l border-hair">
                <button
                  ref={searchButtonRef}
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  aria-label="全站搜索 (⌘K)"
                  aria-haspopup="dialog"
                  aria-expanded={searchOpen}
                  aria-controls="command-search-dialog"
                  title="搜索 (⌘K)"
                  className="group/ink hit-expand relative flex h-8 cursor-pointer items-center justify-center text-muted-foreground transition-colors duration-200 hover:text-primary focus-visible:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:px-1"
                >
                  <span className="ink-line inline-flex items-center">
                    <Search className="ink-glide size-3.5 shrink-0 group-hover/ink:scale-110" aria-hidden="true" />
                    <span className="header-kbd-hint hidden whitespace-nowrap font-mono text-[11px] leading-none text-muted-foreground/80 transition-colors group-hover/ink:text-primary md:inline-block">
                      ⌘K
                    </span>
                  </span>
                </button>

                <HeaderAuth />

                <button
                  ref={menuButtonRef}
                  type="button"
                  aria-label="切换菜单"
                  aria-expanded={expanded}
                  aria-controls="mobile-nav"
                  onClick={() => setExpanded((prev) => !prev)}
                  className="header-auth-trigger ink-glide hit-expand flex size-8 cursor-pointer items-center justify-center text-muted-foreground hover:text-primary active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:hidden"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-4"
                  >
                    <line x1="4" x2="20" y1="12" y2="12" />
                    <line x1="4" x2="20" y1="6" y2="6" />
                    <line x1="4" x2="20" y1="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {!isAdminRoute && (
            <div aria-hidden="true" className="header-ruler-hairline-wrap pointer-events-none mx-auto w-full px-6">
              <div className="header-ruler-hairline h-px w-full" />
            </div>
          )}

          {/* 移动端折叠菜单（完全不透明背景，避免底层文字穿透重影） */}
          <div
            ref={menuMotion.anchorRef}
            id="mobile-nav"
            hidden={!menuMotion.present}
            data-expanded={expanded}
            inert={!expanded}
            aria-hidden={!expanded}
            className="absolute left-4 right-4 top-[calc(100%+0.35rem)] data-[expanded=false]:pointer-events-none sm:hidden"
          >
            <div ref={menuMotion.surfaceRef} className="isolate relative origin-top-left rounded-xl bg-popover">
              <PaperSurface className="bg-popover" />
              <div ref={menuMotion.contentRef} className="max-h-[calc(100dvh-6rem)] overflow-y-auto p-2">
                <nav aria-label="移动端主导航" className="flex flex-col gap-0.5 text-sm">
                  {siteConfig.nav.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={isActive(item.href) ? 'page' : undefined}
                      className={`flex min-h-11 items-center justify-between px-3 py-2 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                        isActive(item.href)
                          ? 'text-primary font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span>{item.name}</span>
                      {isActive(item.href) && (
                        <span aria-hidden="true" className="h-3.5 w-[2px] rounded-xs bg-primary" />
                      )}
                    </Link>
                  ))}
                </nav>
              </div>
            </div>
          </div>
        </div>
      </header>

      <CommandSearchModal isOpen={searchOpen} onClose={handleCloseSearch} posts={posts} triggerRef={searchButtonRef} />
    </>
  )
}
