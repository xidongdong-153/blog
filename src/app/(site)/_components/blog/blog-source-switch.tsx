import type { BlogCategory, BlogSortOrder, BlogSourceFilter } from '@/lib/blog-meta'
import Link from 'next/link'
import { buildBlogListUrl } from '@/lib/blog-meta'

const SOURCE_OPTIONS = [
  { value: 'all', label: '全部文章' },
  { value: 'human', label: '非 AI 写作' },
] as const

/** 切换文章来源，保留分类和排序并回到第一页；搜索态仍显示。 */
export function BlogSourceSwitch({
  currentSource,
  currentCategory,
  currentSort,
}: {
  currentSource: BlogSourceFilter
  currentCategory?: BlogCategory
  currentSort: BlogSortOrder
}) {
  const isHuman = currentSource === 'human'

  return (
    <nav
      aria-label="文章来源筛选"
      className="relative inline-grid shrink-0 grid-cols-2 items-center self-start rounded-lg border border-hair bg-muted/65 p-[3px] text-xs sm:self-auto dark:bg-background/60"
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-[3px] left-[3px] w-[calc(50%-3px)] rounded-[5px] bg-card shadow-[0_1px_2px_rgba(29,32,30,0.06)] transition-transform duration-[280ms] ease-[var(--ease-spring)] motion-reduce:transition-none dark:bg-muted dark:shadow-none dark:ring-1 dark:ring-inset dark:ring-white/8 ${isHuman ? 'translate-x-full' : 'translate-x-0'}`}
      >
        <span className="absolute bottom-[3px] left-1/2 h-[1.5px] w-4 -translate-x-1/2 rounded-full bg-primary/85" />
      </span>
      {SOURCE_OPTIONS.map(({ value, label }) => {
        const isActive = currentSource === value
        return (
          <Link
            key={value}
            href={buildBlogListUrl({ source: value, category: currentCategory, sort: currentSort })}
            scroll={false}
            aria-current={isActive ? 'page' : undefined}
            className={`relative z-10 inline-flex h-7 items-center justify-center whitespace-nowrap rounded-[5px] px-3 transition-colors duration-200 before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${isActive ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
