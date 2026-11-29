'use client'

import type { RefObject } from 'react'
import type { HeaderPostItem } from './command-search-modal'
import type { BlogCategory } from '@/lib/blog-meta'
import Link from 'next/link'
import { BLOG_CATEGORY_LABELS, buildBlogListUrl } from '@/lib/blog-meta'
import { PaperSurface } from './paper-surface'

export interface HeaderCategoryStat {
  category: BlogCategory
  label: string
  count: number
}

interface HeaderBlogCardProps {
  posts: HeaderPostItem[]
  categories: HeaderCategoryStat[]
  hoveredCategory: BlogCategory
  onHoverCategory: (category: BlogCategory) => void
  onClose: () => void
  surfaceRef: RefObject<HTMLDivElement | null>
  contentRef: RefObject<HTMLDivElement | null>
}

interface VeinAxisNode {
  branchD: string
  seepPercent: number
}

const AXIS_MAIN_PATH =
  'M 9.2 2 L 8.6 18 L 9.8 31 L 8.9 42 L 9.7 56 L 8.5 68 L 9.3 76 L 8.4 91 L 9.6 102 L 8.8 111 L 9.5 130 L 8.6 148 L 9.4 168 L 8.7 188 L 9.1 204'

const AXIS_DRY_TWIGS = ['M 8.9 56 L 4.4 64 L 2.2 69', 'M 9.4 138 L 13.8 147 L 15.6 154'] as const

const AXIS_NODES: readonly VeinAxisNode[] = [
  {
    branchD: 'M 8.9 42 L 12.6 40.2 L 15.8 41.4',
    seepPercent: 26,
  },
  {
    branchD: 'M 9.3 76 L 12.9 74.4 L 16.1 75.5',
    seepPercent: 44,
  },
  {
    branchD: 'M 8.8 111 L 12.4 109.2 L 15.7 110.4',
    seepPercent: 62,
  },
]

function formatShortDate(iso: string): string {
  const parts = iso.slice(0, 10).split('-')
  if (parts.length === 3) {
    return `${parts[1]}·${parts[2]}`
  }
  return iso
}

/**
 * 顶栏「文章」悬停/聚焦预览卡。
 * 采用「青脉中轴 + 墨迹竖线」与「左列快捷视图 + 淡岩纹留白」组合，
 * 与全站暖宣石/青玄炭底纹、目录导轨及友链石脉保持同一套视觉语言。
 */
export function HeaderBlogCard({
  posts,
  categories,
  hoveredCategory,
  onHoverCategory,
  onClose,
  surfaceRef,
  contentRef,
}: HeaderBlogCardProps) {
  const activeIndex = Math.max(
    0,
    categories.findIndex((cat) => cat.category === hoveredCategory),
  )
  const clampedIndex = Math.min(activeIndex, AXIS_NODES.length - 1)
  const activeAxisNode = AXIS_NODES[clampedIndex] ?? AXIS_NODES[0]

  const categoryPosts = posts.filter((post) => post.category === hoveredCategory).slice(0, 5)
  const humanCount = posts.filter((post) => !post.aiGenerated).length

  return (
    <div
      ref={surfaceRef}
      className="relative isolate origin-top-left overflow-hidden rounded-lg px-[18px] pb-3.5 pt-[18px] text-left"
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
        className="header-card-fx pointer-events-none absolute bottom-0 left-0 -z-10 h-28 w-44 text-foreground/[0.08] dark:text-foreground/[0.09]"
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

      <div ref={contentRef}>
        <div className="grid grid-cols-[152px_18px_minmax(0,1fr)] items-stretch">
          {/* 左栏：分类索引 + 快捷视图 */}
          <div className="flex min-w-0 flex-col justify-between pr-1">
            <div>
              <div className="mb-2 pl-3 pr-2 font-mono text-[10px] tracking-[0.28em] text-muted-foreground">分类</div>
              <div className="flex flex-col gap-0.5">
                {categories.map((cat) => {
                  const selected = hoveredCategory === cat.category
                  return (
                    <Link
                      key={cat.category}
                      href={buildBlogListUrl({ category: cat.category })}
                      onMouseEnter={() => onHoverCategory(cat.category)}
                      onFocus={() => onHoverCategory(cat.category)}
                      onClick={onClose}
                      className={`group/row relative flex h-8 items-center justify-between pl-3 pr-2 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                        selected ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none absolute left-0.5 top-1/2 h-3.5 w-[2px] -translate-y-1/2 rounded-xs bg-primary transition-[scale,opacity] duration-200 ease-[var(--ease-spring)] motion-reduce:transition-opacity ${
                          selected ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0'
                        }`}
                      />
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

            <div className="mt-3 border-t border-hair pt-2.5">
              <div className="flex flex-col gap-0.5">
                <Link
                  href={buildBlogListUrl({ source: 'human' })}
                  onClick={onClose}
                  className="group/quick flex h-7 items-center justify-between pl-3 pr-2 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="truncate">非 AI 写作</span>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground/85 transition-colors group-hover/quick:text-primary">
                    {humanCount}
                  </span>
                </Link>
                <Link
                  href="/blog/archives"
                  onClick={onClose}
                  className="group/quick flex h-7 items-center justify-between pl-3 pr-2 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="truncate">写作归档</span>
                  <span
                    aria-hidden="true"
                    className="ink-glide font-mono text-[11px] text-muted-foreground/85 group-hover/quick:translate-x-0.5 group-hover/quick:text-primary"
                  >
                    →
                  </span>
                </Link>
              </div>
            </div>
          </div>

          {/* 中栏：18px 分形青脉中轴 SVG */}
          <div aria-hidden="true" className="flex items-stretch justify-center">
            <svg viewBox="0 0 18 206" fill="none" className="h-full w-[18px] overflow-visible">
              {/* 石缘微高光 */}
              <path
                d={AXIS_MAIN_PATH}
                transform="translate(0.65 0.35)"
                stroke="currentColor"
                strokeWidth="0.7"
                strokeLinecap="round"
                className="text-white/55 dark:text-white/[0.06]"
              />
              {/* 干石主裂纹与毛细支纹 */}
              <path
                d={AXIS_MAIN_PATH}
                stroke="currentColor"
                strokeWidth="0.95"
                strokeLinecap="round"
                className="text-foreground/15"
              />
              {AXIS_DRY_TWIGS.map((twig) => (
                <path
                  key={twig}
                  d={twig}
                  stroke="currentColor"
                  strokeWidth="0.65"
                  strokeLinecap="round"
                  opacity="0.55"
                  className="text-foreground/15"
                />
              ))}

              {/* 渗墨青脉：柔晕 + 凝墨主缝 */}
              <path
                d={AXIS_MAIN_PATH}
                pathLength={100}
                stroke="hsl(var(--primary))"
                strokeWidth="3.2"
                strokeLinecap="round"
                opacity="0.16"
                strokeDasharray="100"
                strokeDashoffset={100 - activeAxisNode.seepPercent}
                className="transition-[stroke-dashoffset] duration-300 ease-[var(--ease-spring)] motion-reduce:transition-none"
              />
              <path
                d={AXIS_MAIN_PATH}
                pathLength={100}
                stroke="hsl(var(--primary))"
                strokeWidth="1.35"
                strokeLinecap="round"
                opacity="0.88"
                strokeDasharray="100"
                strokeDashoffset={100 - activeAxisNode.seepPercent}
                className="transition-[stroke-dashoffset] duration-300 ease-[var(--ease-spring)] motion-reduce:transition-none"
              />

              {/* 当前分类向右微折支脉 */}
              <path
                d={activeAxisNode.branchD}
                stroke="hsl(var(--primary))"
                strokeWidth="1.15"
                strokeLinecap="round"
                opacity="0.85"
              />
            </svg>
          </div>

          {/* 右栏：当前分类近期最多 5 篇文章 */}
          <div className="min-w-0 pl-1">
            <div className="mb-2 pl-3 pr-2 font-mono text-[10px] tracking-[0.16em] text-muted-foreground">
              {BLOG_CATEGORY_LABELS[hoveredCategory]} · 最新
            </div>
            <div className="flex flex-col gap-0.5">
              {categoryPosts.length > 0 ? (
                categoryPosts.map((post) => (
                  <Link
                    key={post.slug}
                    href={`/blog/${post.slug}`}
                    onClick={onClose}
                    className="group/post relative grid h-8 grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-2 pl-3 pr-2 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-0.5 top-1/2 h-3.5 w-[2px] -translate-y-1/2 scale-y-0 rounded-xs bg-primary opacity-0 transition-[scale,opacity] duration-200 ease-[var(--ease-spring)] group-hover/post:scale-y-100 group-hover/post:opacity-100 group-focus-visible/post:scale-y-100 group-focus-visible/post:opacity-100 motion-reduce:transition-opacity"
                    />
                    <time
                      dateTime={post.date}
                      className="font-mono text-[11px] tabular-nums text-muted-foreground transition-colors duration-150 group-hover/post:text-primary group-focus-visible/post:text-primary"
                    >
                      {formatShortDate(post.date)}
                    </time>
                    <span className="truncate text-foreground/82 transition-colors duration-150 group-hover/post:text-foreground group-focus-visible/post:text-foreground">
                      {post.title}
                    </span>
                  </Link>
                ))
              ) : (
                <div className="px-3 py-4 text-xs text-muted-foreground">暂无该分类文章</div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-hair px-1 pt-2.5 text-xs text-muted-foreground">
          <Link
            href="/blog"
            onClick={onClose}
            className="group/ink inline-flex items-center gap-1 transition-colors hover:text-primary focus-visible:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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
  )
}
