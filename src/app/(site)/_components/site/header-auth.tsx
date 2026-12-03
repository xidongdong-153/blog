'use client'

import type { EffectiveSiteConfig } from '@/lib/settings'
import type { Profile } from '@/profile.config'
import { LayoutDashboard, LogOut, UserRound } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { signOut, useSession } from '@/lib/auth-client'
import { AuthModal } from './auth-modal'
import { PaperSurface } from './paper-surface'
import { useOverlayMotion } from './use-overlay-motion'

interface HeaderAuthProps {
  site?: EffectiveSiteConfig
  profile?: Profile
}

/**
 * 顶栏右侧轻量认证入口与用户菜单。
 * 融入页头右侧操作区，支持已登录用户快速跳转后台或退出，触发器尺寸随 `--header-p` 连续微缩。
 */
export function HeaderAuth({ site, profile }: HeaderAuthProps = {}) {
  const pathname = usePathname()
  const { data: session, isPending: sessionPending } = useSession()
  const [modalOpen, setModalOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [isOwner, setIsOwner] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const authButtonRef = useRef<HTMLButtonElement>(null)
  const { present, anchorRef, surfaceRef } = useOverlayMotion({
    open: menuOpen && Boolean(session?.user),
    triggerRef: authButtonRef,
    duration: 240,
    exitDuration: 180,
  })

  useEffect(() => {
    setMenuOpen(false)
    setModalOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!session?.user) {
      setIsOwner(false)
      return
    }

    let active = true
    fetch('/api/config/auth')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return
        if (json?.success && typeof json?.data?.isOwner === 'boolean') {
          setIsOwner(json.data.isOwner)
        }
      })
      .catch(() => {
        // 静默降级
      })

    return () => {
      active = false
    }
  }, [session?.user])

  useEffect(() => {
    if (!menuOpen) return

    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current) return
      const target = event.target
      if (target instanceof Node && !containerRef.current.contains(target)) {
        setMenuOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  const handleSignOut = async () => {
    try {
      setSigningOut(true)
      await signOut()
      setMenuOpen(false)
    } catch (err) {
      console.error('退出登录失败:', err)
    } finally {
      setSigningOut(false)
    }
  }

  if (sessionPending && !session?.user) {
    return (
      <div
        aria-hidden="true"
        className="relative flex size-8 shrink-0 items-center justify-center text-muted-foreground/60"
      >
        <UserRound className="header-tool-icon size-[15px]" strokeWidth={1.85} />
      </div>
    )
  }

  if (!session?.user) {
    return (
      <div ref={containerRef} className="relative flex size-8 shrink-0 items-center justify-center">
        <button
          ref={authButtonRef}
          type="button"
          onClick={() => setModalOpen(true)}
          aria-label="登录"
          title="登录"
          className="group/ink hit-expand relative flex size-8 cursor-pointer items-center justify-center text-muted-foreground transition-colors duration-200 hover:text-primary focus-visible:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="header-tool-icon relative inline-flex items-center justify-center">
            <UserRound
              className="ink-glide size-[15px] shrink-0 group-hover/ink:scale-110"
              strokeWidth={1.85}
              aria-hidden="true"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 -bottom-[5px] h-[1.5px] origin-left scale-x-0 rounded-full bg-primary opacity-0 transition-[transform,scale,opacity] duration-[280ms] ease-[var(--ease-spring)] group-hover/ink:scale-x-100 group-hover/ink:opacity-100 group-focus-visible/ink:scale-x-100 group-focus-visible/ink:opacity-100 motion-reduce:transition-opacity"
            />
          </span>
        </button>

        <AuthModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          triggerRef={authButtonRef}
          site={site}
          profile={profile}
        />
      </div>
    )
  }

  const user = session.user
  const fallbackLetter = (user.name || user.email || 'U').charAt(0).toUpperCase()

  return (
    <div ref={containerRef} className="relative flex size-8 shrink-0 items-center justify-center">
      <button
        ref={authButtonRef}
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-label="账号"
        aria-expanded={menuOpen}
        title={user.name || '账号'}
        className="group/avatar hit-expand relative flex size-8 cursor-pointer items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span
          className={`header-auth-avatar flex size-6 items-center justify-center overflow-hidden rounded-[6px] bg-muted text-xs font-medium leading-none text-foreground ring-1 transition-[box-shadow,border-color] duration-300 ${
            isOwner
              ? 'ring-primary/55 group-hover/avatar:ring-primary'
              : 'ring-border/80 group-hover/avatar:ring-primary/55'
          }`}
        >
          {user.image ? (
            // eslint-disable-next-line next/no-img-element
            <img
              src={user.image}
              alt={user.name || '头像'}
              className="ink-glide size-full object-cover group-hover/avatar:scale-105"
            />
          ) : (
            <span>{fallbackLetter}</span>
          )}
        </span>
      </button>

      {present && (
        <div
          ref={anchorRef}
          className={`absolute right-0 top-[calc(100%+0.6rem)] z-[80] w-52 ${!menuOpen ? 'pointer-events-none' : ''}`}
        >
          <div
            ref={surfaceRef}
            inert={!menuOpen}
            aria-hidden={!menuOpen}
            className="isolate origin-top-left rounded-lg p-2.5"
          >
            <PaperSurface className="bg-popover" />
            <div className="flex items-center gap-2 border-b border-hair pb-2">
              <div className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-[7px] bg-muted text-xs font-medium text-foreground">
                {user.image ? (
                  // eslint-disable-next-line next/no-img-element
                  <img src={user.image} alt={user.name || '头像'} className="size-full object-cover" />
                ) : (
                  <span>{fallbackLetter}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-foreground">{user.name || '未命名'}</span>
                  {isOwner && (
                    <span className="rounded bg-primary/12 px-1 py-0.5 font-mono text-[9px] font-medium text-primary">
                      作者
                    </span>
                  )}
                </div>
                {user.email && <p className="truncate font-mono text-[10px] text-muted-foreground">{user.email}</p>}
              </div>
            </div>

            <div className="flex flex-col gap-0.5 pt-1.5">
              {isOwner && (
                <>
                  <Link
                    href="/admin"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-foreground transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <LayoutDashboard className="size-3.5 text-muted-foreground" />
                    <span>控制台</span>
                  </Link>
                  <div className="my-1 border-t border-hair" />
                </>
              )}

              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
              >
                <LogOut className="size-3.5 text-muted-foreground" />
                <span>{signingOut ? '正在退出...' : '退出登录'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
