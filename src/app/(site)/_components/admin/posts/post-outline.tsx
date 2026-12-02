'use client'

import GithubSlugger from 'github-slugger'
import { ListTree, X } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

export interface OutlineItem {
  depth: 2 | 3 | 4
  text: string
  /** 锚点 id，使用 github-slugger 生成，与 rehype-slug 保持一致 */
  id: string
  /** 标题行在原文中的字符偏移，用于编辑器定位 */
  offset: number
}

function stripInlineMarkdown(raw: string): string {
  return raw
    .replace(/\s+#+\s*$/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .trim()
}

/**
 * 纯客户端解析 Markdown/MDX 标题（跳过 ``` 与 ~~~ 围栏代码块），
 * 返回 ## / ### / #### 章节层级、slug id 与原文字符偏移。
 */
export function extractOutlineHeadings(content: string): OutlineItem[] {
  if (!content) return []

  const items: OutlineItem[] = []
  const slugger = new GithubSlugger()
  let fenceChar: '`' | '~' | null = null
  let fenceLength = 0
  let cursor = 0

  while (cursor <= content.length) {
    const newlineIndex = content.indexOf('\n', cursor)
    const lineEnd = newlineIndex === -1 ? content.length : newlineIndex
    const rawLine = content.slice(cursor, lineEnd)
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    const trimmedStart = line.trimStart()

    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmedStart)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      const char = marker[0] as '`' | '~'
      if (!fenceChar) {
        fenceChar = char
        fenceLength = marker.length
      } else if (
        fenceChar === char &&
        marker.length >= fenceLength &&
        trimmedStart.slice(marker.length).trim() === ''
      ) {
        fenceChar = null
        fenceLength = 0
      }
    } else if (!fenceChar) {
      const headingMatch = /^(#{2,4})\s+(\S.*)$/.exec(line)
      if (headingMatch) {
        const depth = headingMatch[1].length as 2 | 3 | 4
        const text = stripInlineMarkdown(headingMatch[2])
        if (text) {
          items.push({
            depth,
            text,
            id: slugger.slug(text),
            offset: cursor,
          })
        }
      }
    }

    if (newlineIndex === -1) break
    cursor = newlineIndex + 1
  }

  return items
}

function OutlineList({
  items,
  activeId,
  onSelect,
}: {
  items: OutlineItem[]
  activeId?: string | null
  onSelect: (item: OutlineItem) => void
}) {
  if (items.length === 0) {
    return (
      <div className="px-3 py-6 text-center">
        <p className="text-xs text-muted-foreground">暂无章节标题</p>
        <p className="mt-1.5 font-mono text-[11px] text-muted-foreground/75">使用 ## 添加标题后自动生成</p>
      </div>
    )
  }

  return (
    <nav aria-label="文章大纲">
      <ul className="space-y-0.5">
        {items.map((item) => {
          const isActive = activeId === item.id
          return (
            <li key={`${item.id}-${item.offset}`}>
              <button
                type="button"
                onClick={() => onSelect(item)}
                title={item.text}
                className={cn(
                  'group relative flex w-full cursor-pointer items-center rounded-md py-1.5 pr-2.5 text-left text-xs leading-snug transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                  item.depth === 2 && 'pl-2.5 font-medium',
                  item.depth === 3 && 'pl-5',
                  item.depth === 4 && 'pl-7 text-[11px]',
                  isActive
                    ? 'bg-primary/10 text-primary'
                    : item.depth === 2
                      ? 'text-foreground/85 hover:bg-muted/70 hover:text-foreground'
                      : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute inset-y-1.5 left-0 w-0.5 rounded-full transition-opacity',
                    isActive ? 'bg-primary opacity-100' : 'bg-primary/50 opacity-0 group-hover:opacity-60',
                  )}
                />
                <span className="truncate">{item.text}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** 桌面端可折叠文章大纲左轨。 */
export function PostOutlineRail({
  items,
  activeId,
  onSelect,
  onClose,
}: {
  items: OutlineItem[]
  activeId?: string | null
  onSelect: (item: OutlineItem) => void
  onClose: () => void
}) {
  return (
    <aside
      aria-label="文章大纲导航"
      className="hidden h-full min-h-0 w-52 shrink-0 flex-col border-r border-hair bg-muted/20 lg:flex"
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-hair px-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-xs font-medium text-foreground">大纲</span>
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{items.length}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="收起大纲"
          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2.5">
        <OutlineList items={items} activeId={activeId} onSelect={onSelect} />
      </div>
    </aside>
  )
}

/** 窄屏轻浮层文章大纲。 */
export function PostOutlinePopover({
  items,
  activeId,
  onSelect,
  className,
}: {
  items: OutlineItem[]
  activeId?: string | null
  onSelect: (item: OutlineItem) => void
  className?: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant={open ? 'secondary' : 'ghost'}
          size="sm"
          aria-label="文章大纲"
          aria-expanded={open}
          className={cn('h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground', className)}
        >
          <ListTree className="size-3.5" aria-hidden="true" />
          <span className="hidden md:inline">大纲</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-64 border-hair bg-popover p-0 shadow-[var(--surface-shadow)]"
      >
        <div className="flex items-center justify-between border-b border-hair px-3 py-2">
          <span className="text-xs font-medium text-foreground">文章大纲</span>
          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{items.length} 节</span>
        </div>
        <div className="max-h-[60dvh] overflow-y-auto overscroll-contain p-2">
          <OutlineList
            items={items}
            activeId={activeId}
            onSelect={(item) => {
              setOpen(false)
              onSelect(item)
            }}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}
