import type { ReactNode } from 'react'
import type { LinkPlatform } from '@/lib/link-cards'
import { ArrowUpRight, Globe } from 'lucide-react'
import { isHttpUrl, matchLinkPlatform } from '@/lib/link-cards'
import { GithubIcon } from '../comment/comment-icons'

interface LinkCardProps {
  url: string
  platform?: LinkPlatform
  title?: string
  description?: string
}

function XIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

function YouTubeIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  )
}

function BilibiliIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.756 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373z" />
    </svg>
  )
}

const PLATFORM_ICONS: Record<LinkPlatform, ReactNode> = {
  x: <XIcon className="size-4" />,
  github: <GithubIcon className="size-4" />,
  youtube: <YouTubeIcon className="size-4" />,
  bilibili: <BilibiliIcon className="size-4" />,
  web: <Globe className="size-4" strokeWidth={1.75} aria-hidden="true" />,
}

function extractDisplayHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * MDX 链接预览书签卡片组件（RSC）。
 * 展示平台品牌图标、标题与可选摘要，自动适配明暗主题与无障碍外链提示。
 */
export function LinkCard({ url, platform, title, description }: LinkCardProps) {
  const safeUrl = typeof url === 'string' ? url.trim() : ''
  if (!isHttpUrl(safeUrl)) return null

  const hostname = extractDisplayHostname(safeUrl)
  const resolvedPlatform = platform && platform in PLATFORM_ICONS ? platform : matchLinkPlatform(safeUrl)
  const displayTitle = title?.trim() || hostname || safeUrl
  const trimmedDescription = description?.trim() ?? ''

  return (
    <a
      data-link-card=""
      href={safeUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="not-prose group/link-card my-6 flex items-start gap-3.5 rounded-xl border border-hair bg-card/45 px-4 py-3.5 no-underline transition-[border-color,background-color] duration-200 hover:border-border hover:bg-card/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <span
        aria-hidden="true"
        className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border border-hair bg-muted/45 text-muted-foreground transition-colors group-hover/link-card:text-primary"
      >
        {PLATFORM_ICONS[resolvedPlatform]}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0 flex-1 text-[15px] font-medium leading-snug text-foreground line-clamp-1 [overflow-wrap:anywhere] transition-colors group-hover/link-card:text-primary">
            {displayTitle}
          </span>
          <span className="sr-only">（新标签页打开 · {hostname}）</span>
          <ArrowUpRight
            aria-hidden="true"
            className="ink-glide mt-0.5 size-3.5 shrink-0 text-muted-foreground/60 group-hover/link-card:translate-x-0.5 group-hover/link-card:-translate-y-0.5 group-hover/link-card:text-primary"
          />
        </span>
        {trimmedDescription && (
          <span className="mt-1 block text-[13px] leading-relaxed text-muted-foreground line-clamp-2 [overflow-wrap:anywhere]">
            {trimmedDescription}
          </span>
        )}
      </span>
    </a>
  )
}
