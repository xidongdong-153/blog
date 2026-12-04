'use client'

import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { lockOverlayScroll } from '@/app/(site)/_components/site/overlay-scroll-lock'
import { cn } from '@/lib/utils'

export interface SideDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  width?: 'md' | 'lg'
  footer?: ReactNode
  children: ReactNode
  className?: string
}

const WIDTH_CLASSES = {
  md: 'max-w-md',
  lg: 'max-w-xl',
} as const

const NESTED_OVERLAY_SELECTOR = [
  '[data-radix-popper-content-wrapper] > [data-state="open"]:not([data-slot="tooltip-content"])',
  '[data-slot="popover-content"][data-state="open"]',
  '[data-slot="select-content"][data-state="open"]',
  '[data-slot="dropdown-menu-content"][data-state="open"]',
  '[role="listbox"]:not([data-state="closed"]):not([data-state="closed"] *)',
  '[role="menu"]:not([data-state="closed"]):not([data-state="closed"] *)',
  '[role="alertdialog"]:not([data-state="closed"]):not([data-state="closed"] *)',
  '[data-slot="admin-command-palette"][data-open="true"]',
].join(', ')

/**
 * 后台右侧工作抽屉：支持 Portal 挂载、180ms 显隐过渡、Escape 关闭、焦点捕获与归还以及背景滚动锁。
 */
export function SideDrawer({
  open,
  onOpenChange,
  title,
  description,
  width = 'md',
  footer,
  children,
  className,
}: SideDrawerProps) {
  const [mounted, setMounted] = useState(false)
  const [present, setPresent] = useState(open)
  const [entered, setEntered] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!mounted) return

    if (open) {
      setPresent(true)
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (reducedMotion) {
        setEntered(true)
        return
      }
      const frame = requestAnimationFrame(() => setEntered(true))
      return () => cancelAnimationFrame(frame)
    }

    setEntered(false)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      setPresent(false)
      return
    }
    const timer = window.setTimeout(setPresent, 180, false)
    return () => window.clearTimeout(timer)
  }, [open, mounted])

  useEffect(() => {
    if (!present) return
    return lockOverlayScroll()
  }, [present])

  useEffect(() => {
    if (!mounted) return
    if (open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const frame = requestAnimationFrame(() => {
        const panel = panelRef.current
        if (!panel) return
        const firstFocusable = panel.querySelector<HTMLElement>(
          'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]):not([data-drawer-close]), a[href], [tabindex]:not([tabindex="-1"])',
        )
        ;(firstFocusable ?? closeButtonRef.current ?? panel).focus({ preventScroll: true })
      })
      return () => cancelAnimationFrame(frame)
    }

    const previous = previousFocusRef.current
    if (previous && previous.isConnected && previous !== document.body) {
      previous.focus({ preventScroll: true })
    }
    previousFocusRef.current = null
  }, [open, mounted])

  const close = useCallback(() => onOpenChange(false), [onOpenChange])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        if (document.querySelector(NESTED_OVERLAY_SELECTOR)) return
        event.preventDefault()
        event.stopPropagation()
        close()
        return
      }
      if (event.key === 'Tab' && panelRef.current) {
        const active = document.activeElement
        if (active?.closest(NESTED_OVERLAY_SELECTOR)) return
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null)
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (!panelRef.current.contains(active)) {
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
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, close])

  if (!mounted || !present) return null

  return createPortal(
    <div
      data-slot="side-drawer"
      data-state={entered ? 'open' : 'closed'}
      className="fixed inset-0 z-[75] flex justify-end"
    >
      <div
        aria-hidden="true"
        onClick={close}
        className={cn(
          'fixed inset-0 bg-background/60 backdrop-blur-[2px] transition-opacity duration-[180ms] ease-out motion-reduce:transition-none',
          entered ? 'opacity-100' : 'opacity-0',
        )}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          'relative z-10 flex h-full w-full flex-col border-l border-hair bg-popover text-popover-foreground shadow-[var(--surface-shadow)] outline-none transition-[transform,opacity] duration-[180ms] ease-out motion-reduce:transition-none',
          WIDTH_CLASSES[width],
          entered ? 'translate-x-0 opacity-100' : 'translate-x-full opacity-0',
          className,
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-hair px-5 py-4">
          <div className="min-w-0 space-y-1">
            <h2 id={titleId} className="text-base font-semibold tracking-tight text-foreground">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="text-xs leading-relaxed text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            data-drawer-close="true"
            onClick={close}
            aria-label="关闭抽屉"
            className="hit-expand inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>

        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hair bg-muted/25 px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
