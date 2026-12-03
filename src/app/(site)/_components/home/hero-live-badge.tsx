'use client'

import { Terminal } from 'lucide-react'
import { usePublicPresence } from './use-public-presence'

interface HeroLiveBadgeProps {
  location: string
}

/** 首页 Hero 工位状态行，与页头共用当前标签页的订阅。 */
export function HeroLiveBadge({ location }: HeroLiveBadgeProps) {
  const presence = usePublicPresence()

  const isActive = presence?.status === 'active'
  const activeTool = presence?.foregroundTool?.label ?? presence?.desktopApp?.label

  return (
    <div className="flex flex-wrap items-center gap-2.5 font-mono text-xs text-muted-foreground">
      <span aria-hidden="true" className="h-px w-4 bg-primary" />
      {location && <span className="text-foreground/90">{location}</span>}
      {location && (
        <span aria-hidden="true" className="text-muted-foreground/45">
          ·
        </span>
      )}
      <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground/80">
        <Terminal
          aria-hidden="true"
          className={`size-3.5 shrink-0 ${isActive ? 'text-primary' : 'text-muted-foreground'}`}
          strokeWidth={1.75}
        />
        <span className="truncate">
          {isActive ? (activeTool ? `工位在线 · ${activeTool}` : '工位在线') : '工位待机'}
        </span>
      </span>
    </div>
  )
}
