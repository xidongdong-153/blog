'use client'

import type { PublicActivityItem, PublicPresence } from '@/lib/presence'
import type { EffectiveSiteConfig } from '@/lib/settings'
import type { Profile } from '@/profile.config'
import { Terminal } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { createOfflinePresence, parsePublicPresence } from '@/lib/presence'
import { profileConfig } from '@/profile.config'
import { siteConfig } from '@/site.config'
import { PaperSurface } from '../site/paper-surface'
import { useOverlayMotion } from '../site/use-overlay-motion'

const PRESENCE_REQUEST_TIMEOUT_MS = 6_000
export const PRESENCE_UPDATE_EVENT = 'xdd-presence-update'

let latestPresenceSnapshot: PublicPresence | null = null

export function getLatestPresenceSnapshot(): PublicPresence | null {
  return latestPresenceSnapshot
}

function publishPresenceSnapshot(next: PublicPresence) {
  latestPresenceSnapshot = next
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<PublicPresence>(PRESENCE_UPDATE_EVENT, { detail: next }))
  }
}

const IDLE_MESSAGES = ['暂时离开键盘', '这会儿没写代码', '电脑歇着呢', '出门透口气去了'] as const

const TOOL_ICON_MAP: Partial<Record<string, string>> = {
  pi: '/images/presence/pi.png',
  agy: '/images/presence/antigravity.png',
  antigravity: '/images/presence/antigravity.png',
  claude: '/images/presence/claude.png',
  codex: '/images/presence/chatgpt.png',
}

function getToolLabel(tool: PublicActivityItem): string {
  if (tool.id === 'agy' || tool.id === 'antigravity') return 'Antigravity'
  return tool.label
}

function ActivityIcon({ activity, className }: { activity: PublicActivityItem; className?: string }) {
  const iconSrc = activity.icon ?? TOOL_ICON_MAP[activity.id]

  if (iconSrc) {
    return (
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border/70 bg-background/80 p-0.5 shadow-2xs"
      >
        <Image src={iconSrc} alt="" width={20} height={20} className="size-5 rounded object-cover" />
      </span>
    )
  }

  return (
    <span
      aria-hidden="true"
      className={`flex size-6 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/50 font-mono text-xs font-semibold text-foreground/80 shadow-2xs ${className ?? ''}`}
    >
      &gt;_
    </span>
  )
}

interface PresenceStatusProps {
  /** 书眉缩略态：缩小头像并将站名切换为等宽当前路径 */
  compact?: boolean
  /** 缩略态下展示的等宽路径（如 `/blog`、`/blog/slug`） */
  routePath?: string
  site?: EffectiveSiteConfig
  profile?: Profile
}

/**
 * 顶栏实时工位遥测头像组件（Squircle 纸感底托）。
 * 有活动时环绕柔和琥珀微光，悬停或聚焦展开极简工位面板；支持无框书眉缩略态。
 */
export function PresenceStatus({
  compact = false,
  routePath = '/',
  site = siteConfig,
  profile = profileConfig,
}: PresenceStatusProps) {
  const [presence, setPresence] = useState<PublicPresence | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [idleMessage, setIdleMessage] = useState<string>(IDLE_MESSAGES[0])
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLAnchorElement>(null)
  const { present, anchorRef, surfaceRef } = useOverlayMotion({
    open: expanded,
    triggerRef,
    duration: 240,
    exitDuration: 180,
  })
  const requestRef = useRef<AbortController | null>(null)
  const inFlightRef = useRef(false)

  const handleOpen = () => {
    setExpanded(true)
    const next = IDLE_MESSAGES[Math.floor(Math.random() * IDLE_MESSAGES.length)] ?? IDLE_MESSAGES[0]
    setIdleMessage(next)
  }

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      if (inFlightRef.current || document.visibilityState !== 'visible') return
      inFlightRef.current = true
      requestRef.current?.abort()
      const controller = new AbortController()
      requestRef.current = controller
      let timedOut = false
      const timeoutId = window.setTimeout(() => {
        timedOut = true
        controller.abort()
      }, PRESENCE_REQUEST_TIMEOUT_MS)
      try {
        const response = await fetch('/api/presence', {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) throw new Error(`活动接口返回 HTTP ${response.status}`)
        const parsed = parsePublicPresence((await response.json()) as unknown)
        if (!cancelled) {
          const next = parsed ?? createOfflinePresence()
          setPresence(next)
          publishPresenceSnapshot(next)
        }
      } catch {
        if (!cancelled && (!controller.signal.aborted || timedOut)) {
          const offline = createOfflinePresence()
          setPresence(offline)
          publishPresenceSnapshot(offline)
        }
      } finally {
        window.clearTimeout(timeoutId)
        if (!cancelled) inFlightRef.current = false
      }
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void load()
    }

    void load()
    const interval = window.setInterval(() => void load(), 2_000)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      cancelled = true
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibility)
      requestRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!expanded) return

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && !containerRef.current?.contains(target)) {
        setExpanded(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [expanded])

  const active = presence?.status === 'active'
  const desktopApp = active ? presence.desktopApp : null
  const foregroundTool = active ? presence.foregroundTool : null
  const backgroundTools = active ? presence.backgroundTools : []

  const summaryText = foregroundTool
    ? `前台终端 ${getToolLabel(foregroundTool)}`
    : desktopApp
      ? `前台应用 ${desktopApp.label}`
      : active
        ? '工位在线'
        : '工位待机'

  const displayPath = routePath || '/'
  const avatar = profile.avatar
  const unoptimizedAvatar = Boolean(
    avatar && (avatar.startsWith('http://') || avatar.startsWith('https://') || avatar.startsWith('/api/')),
  )

  return (
    <div
      ref={containerRef}
      className="relative min-w-0"
      onMouseEnter={handleOpen}
      onMouseLeave={() => setExpanded(false)}
      onFocus={handleOpen}
      onBlur={(event) => {
        const relatedTarget = event.relatedTarget
        if (!(relatedTarget instanceof Node) || !event.currentTarget.contains(relatedTarget)) {
          setExpanded(false)
        }
      }}
    >
      <Link
        ref={triggerRef}
        href="/"
        aria-label={`${site.title}首页，实时工位：${summaryText}`}
        className="ink-glide hit-expand group relative flex h-8 min-w-0 items-center gap-2.5 rounded-lg active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <div className="relative flex size-[26px] shrink-0 items-center justify-center">
          <div
            className={`header-brand-avatar relative flex size-full items-center justify-center overflow-hidden rounded-[7px] ring-1 transition-[box-shadow,border-color] duration-300 ${
              active ? 'ring-primary/70' : 'ring-border/80 group-hover:ring-primary/45'
            }`}
          >
            {avatar ? (
              <Image
                src={avatar}
                alt={site.author}
                width={26}
                height={26}
                priority
                unoptimized={unoptimizedAvatar}
                className="ink-glide size-full object-cover group-hover:scale-105"
              />
            ) : (
              <div className="flex size-full select-none items-center justify-center bg-muted/60 font-serif text-xs font-semibold leading-none text-foreground">
                {site.author.trim().slice(0, 1)}
              </div>
            )}
          </div>
        </div>

        <span className="header-brand-stack relative grid min-w-0 items-center">
          <span
            aria-hidden={compact}
            className="header-brand-title col-start-1 row-start-1 truncate font-serif text-base font-medium leading-none tracking-[0.02em] text-foreground transition-colors group-hover:text-primary"
          >
            {site.title}
          </span>
          <span
            aria-hidden={!compact}
            title={displayPath}
            className="header-brand-path col-start-1 row-start-1 max-w-[10rem] truncate font-mono text-xs leading-none text-muted-foreground transition-colors group-hover:text-primary sm:max-w-[14rem] md:max-w-[18rem] lg:max-w-[22rem]"
          >
            {displayPath}
          </span>
        </span>
      </Link>

      {/* 悬停展开的纸片感工位 HUD */}
      {present && (
        <div
          ref={anchorRef}
          className={`absolute left-0 top-[calc(100%+0.65rem)] z-50 w-64 before:absolute before:-top-3 before:inset-x-0 before:h-3 before:content-[''] ${!expanded ? 'pointer-events-none' : ''}`}
        >
          <div
            ref={surfaceRef}
            role="dialog"
            aria-label="实时工位状态"
            aria-hidden={!expanded}
            inert={!expanded}
            className="isolate origin-top-left overflow-hidden rounded-lg p-3.5 text-left"
          >
            <PaperSurface className="bg-popover" />
            <div className="flex items-center justify-between border-b border-hair pb-2">
              <span className="font-mono text-[10px] tracking-[0.2em] text-muted-foreground">工位</span>
              <span
                className={`inline-flex items-center gap-1 font-mono text-[10px] font-medium ${
                  active ? 'text-primary' : 'text-muted-foreground'
                }`}
              >
                <Terminal className="size-3" aria-hidden="true" strokeWidth={1.75} />
                <span>{active ? '在线' : '待机'}</span>
              </span>
            </div>

            <div className="pt-2.5">
              {active && foregroundTool ? (
                <div className="flex items-center gap-2.5 py-0.5">
                  {desktopApp && <ActivityIcon activity={desktopApp} />}
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-semibold text-foreground">
                      &gt;_ {getToolLabel(foregroundTool)}
                    </p>
                    {desktopApp && (
                      <p className="truncate font-mono text-[11px] text-muted-foreground">{desktopApp.label}</p>
                    )}
                  </div>
                </div>
              ) : active && desktopApp ? (
                <div className="flex items-center gap-2.5 py-0.5">
                  <ActivityIcon activity={desktopApp} />
                  <p className="truncate font-mono text-xs font-medium text-foreground">{desktopApp.label}</p>
                </div>
              ) : (
                <p className="py-1 text-xs leading-relaxed text-muted-foreground">
                  {active ? '在看别的内容，没在写代码' : idleMessage}
                </p>
              )}

              {backgroundTools.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-hair pt-2">
                  {backgroundTools.map((activity) => {
                    const icon = activity.icon ?? TOOL_ICON_MAP[activity.id]
                    return (
                      <span
                        key={activity.id}
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground"
                      >
                        {icon ? (
                          <Image src={icon} alt="" width={12} height={12} className="size-3 rounded-xs object-cover" />
                        ) : (
                          <span>&gt;_</span>
                        )}
                        <span>{getToolLabel(activity)}</span>
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
