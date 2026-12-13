'use client'

import type { RockImpactEngine } from './rock-impact'
import { useEffect, useRef } from 'react'
import { readBackdropFxEnabled, SITE_FX_CHANGE_EVENT, SITE_FX_STORAGE_KEY } from './paper-canvas'
import { createRockImpactEngine } from './rock-impact'

const SKIP_TARGET_SELECTOR = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [data-no-rock-impact]'
const HOLD_MS = 320

function isBackground(target: EventTarget | null) {
  // 主题过渡期间 Chromium 会把正文上的按下事件交给 html，此时无法判断起点是否空白。
  if (!(target instanceof Element) || target === document.documentElement) return false
  if (
    target.closest(
      'a, button, label, summary, img, video, audio, [role="button"], [role="link"], [draggable="true"], [contenteditable]',
    )
  ) {
    return false
  }
  // 保留从文字起选的原生行为，空白容器内可以自由拉出裂纹。
  return !Array.from(target.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
}

/**
 * 全站点击敲石与长按拖裂交互层。
 * 在背景层（-z-10）雕刻逐渐延展的分形裂纹与中心凿痕，
 * 在瞬态层（z-20）渲染敲击应力环、迸发碎石屑与下落石粉；
 * 遵循页脚背景开关、明暗双主题、专注模式及减弱动态效果偏好，静置停留时自动停止 RAF 零空转。
 */
export function RockImpactCanvas() {
  const bgCanvasRef = useRef<HTMLCanvasElement>(null)
  const fxCanvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const bgCanvas = bgCanvasRef.current
    const fxCanvas = fxCanvasRef.current
    if (!bgCanvas || !fxCanvas) return

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let engine: RockImpactEngine | null = null
    let rafId = 0
    let wakeTimer = 0
    let resizeTimer = 0
    let lastFrameTime = 0
    let disposed = false
    let isFxOn = readBackdropFxEnabled()
    let finishPress: (() => void) | null = null

    const isDarkActive = () => document.documentElement.classList.contains('dark')
    const isThemeTransitioning = () => document.documentElement.dataset.themeTransition === 'true'
    const isSuppressedContext = () =>
      Boolean(document.querySelector('[data-slot="admin-layout"], [data-writer-focus="true"]'))

    const cancelRaf = () => {
      if (!rafId) return
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }

    const cancelWakeTimer = () => {
      if (!wakeTimer) return
      window.clearTimeout(wakeTimer)
      wakeTimer = 0
    }

    const clearCanvases = () => {
      bgCanvas.width = 0
      fxCanvas.width = 0
    }

    const getViewportSize = () => {
      const width = window.innerWidth
      const height = window.innerHeight
      const rawDpr = window.devicePixelRatio
      const dpr = Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1
      return { width, height, dpr }
    }

    const ensureEngine = (): RockImpactEngine | null => {
      if (disposed) return null
      engine ??= createRockImpactEngine()
      return engine
    }

    const resetAndClear = () => {
      finishPress?.()
      cancelRaf()
      cancelWakeTimer()
      lastFrameTime = 0
      engine?.clear()
      clearCanvases()
    }

    const stepFrame = (now: number) => {
      rafId = 0
      if (disposed || document.hidden || !isFxOn || reducedMotionQuery.matches || isSuppressedContext()) {
        lastFrameTime = 0
        return
      }
      if (!engine) return

      const dtSeconds = lastFrameTime > 0 ? Math.min(0.1, Math.max(0, (now - lastFrameTime) / 1000)) : 0
      lastFrameTime = now

      const { width, height, dpr } = getViewportSize()
      const dark = isDarkActive()
      const state = engine.step(dtSeconds, now)

      if (state.cracksDirty) {
        engine.renderCracks(bgCanvas, dark, width, height, dpr)
      }
      if (state.hasActiveEffects) {
        engine.renderEffects(fxCanvas, dark, width, height, dpr)
      }

      if (state.needsNextFrame) {
        rafId = window.requestAnimationFrame(stepFrame)
      } else {
        lastFrameTime = 0
        cancelWakeTimer()
        if (state.nextWakeDelayMs !== null) {
          wakeTimer = window.setTimeout(() => {
            wakeTimer = 0
            if (
              !disposed &&
              !document.hidden &&
              isFxOn &&
              !reducedMotionQuery.matches &&
              engine?.hasCracks() &&
              !rafId
            ) {
              lastFrameTime = 0
              rafId = window.requestAnimationFrame(stepFrame)
            }
          }, state.nextWakeDelayMs)
        }
      }
    }

    const scheduleLoop = () => {
      if (rafId || disposed || document.hidden || !isFxOn || reducedMotionQuery.matches) return
      cancelWakeTimer()
      lastFrameTime = 0
      rafId = window.requestAnimationFrame(stepFrame)
    }

    const repaintStaticCracks = () => {
      if (!engine || !engine.hasCracks() || !isFxOn || reducedMotionQuery.matches || isSuppressedContext()) return
      const { width, height, dpr } = getViewportSize()
      engine.renderCracks(bgCanvas, isDarkActive(), width, height, dpr)
    }

    const trackPress = (event: PointerEvent, activeEngine: RockImpactEngine) => {
      const { pointerId, clientX, clientY } = event
      const controller = new AbortController()
      const { signal } = controller
      const pending = [{ x: clientX, y: clientY }]
      let holdTimer: number | null = null

      const finish = () => {
        controller.abort()
        finishPress = null
        if (holdTimer !== null) {
          window.clearTimeout(holdTimer)
        } else {
          activeEngine.endTear(performance.now())
          scheduleLoop()
        }
      }

      holdTimer = window.setTimeout(() => {
        if (document.hidden || isThemeTransitioning() || isSuppressedContext()) {
          finish()
          return
        }
        holdTimer = null
        const now = performance.now()
        activeEngine.beginTear(clientX, clientY, now)
        for (const point of pending) activeEngine.pullTear(point.x, point.y, now)
        scheduleLoop()
      }, HOLD_MS)

      const move = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return
        if (!(e.buttons & 1)) {
          finish()
          return
        }
        if (holdTimer === null) {
          activeEngine.pullTear(e.clientX, e.clientY, performance.now())
          scheduleLoop()
        } else {
          // 先移动再达到长按阈值时也保留沿途转折，短按则直接丢弃。
          const last = pending[pending.length - 1]
          if (Math.hypot(e.clientX - last.x, e.clientY - last.y) >= 10) {
            pending.push({ x: e.clientX, y: e.clientY })
          }
        }
      }
      const release = (e: PointerEvent) => {
        if (e.pointerId === pointerId) finish()
      }

      finishPress = finish
      const options = { capture: true, passive: true, signal }
      window.addEventListener('pointermove', move, options)
      window.addEventListener('pointerup', release, options)
      window.addEventListener('pointercancel', release, options)
      window.addEventListener('blur', finish, { signal })
      document.addEventListener('pointerleave', release, { signal })
      // 阻止空白起拖时跨过正文误选字，也会阻止浏览器取消旧选区，先保留单击清空选区的行为。
      const selection = document.getSelection()
      if (selection && !selection.isCollapsed) selection.removeAllRanges()
      document.addEventListener('selectstart', (e) => e.preventDefault(), { signal })
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (disposed || !event.isPrimary) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
      finishPress?.()
      if (!isFxOn || reducedMotionQuery.matches || document.hidden || isThemeTransitioning() || isSuppressedContext()) {
        return
      }

      const target = event.target
      if (target instanceof Element && target.closest(SKIP_TARGET_SELECTOR)) {
        return
      }

      const activeEngine = ensureEngine()
      if (!activeEngine) return

      const now = performance.now()
      activeEngine.strike(event.clientX, event.clientY, now)

      scheduleLoop()
      const modified = event.ctrlKey || event.shiftKey || event.altKey || event.metaKey
      if (event.pointerType === 'mouse' && !modified && isBackground(target)) {
        trackPress(event, activeEngine)
      }
    }

    const handleResize = () => {
      window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(() => {
        if (disposed || document.hidden || !isFxOn) return
        repaintStaticCracks()
      }, 150)
    }

    const applyFxState = (nextEnabled: boolean) => {
      if (nextEnabled === isFxOn) return
      isFxOn = nextEnabled
      if (!nextEnabled) {
        resetAndClear()
      }
    }

    const handleFxChange = (event: Event) => {
      const custom = event as CustomEvent<{ enabled?: boolean }>
      const nextEnabled = typeof custom.detail?.enabled === 'boolean' ? custom.detail.enabled : readBackdropFxEnabled()
      applyFxState(nextEnabled)
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === SITE_FX_STORAGE_KEY) {
        applyFxState(readBackdropFxEnabled())
      }
    }

    const handleVisibility = () => {
      if (document.hidden) {
        finishPress?.()
        cancelRaf()
        cancelWakeTimer()
        lastFrameTime = 0
        return
      }
      if (!isFxOn || reducedMotionQuery.matches || !engine?.hasCracks()) return
      const now = performance.now()
      const state = engine.step(0, now)
      const { width, height, dpr } = getViewportSize()
      engine.renderCracks(bgCanvas, isDarkActive(), width, height, dpr)
      if (state.hasActiveEffects) {
        engine.renderEffects(fxCanvas, isDarkActive(), width, height, dpr)
      }
      if (state.needsNextFrame) {
        scheduleLoop()
      } else if (state.nextWakeDelayMs !== null) {
        cancelWakeTimer()
        wakeTimer = window.setTimeout(() => {
          wakeTimer = 0
          if (!disposed && !document.hidden && isFxOn && engine?.hasCracks()) {
            scheduleLoop()
          }
        }, state.nextWakeDelayMs)
      }
    }

    const handleMotionChange = () => {
      if (reducedMotionQuery.matches) {
        resetAndClear()
      }
    }

    const themeObserver = new MutationObserver(() => {
      if (disposed || document.hidden || !isFxOn || reducedMotionQuery.matches) return
      repaintStaticCracks()
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme-transition'],
    })

    window.addEventListener('pointerdown', handlePointerDown, { passive: true })
    window.addEventListener('resize', handleResize, { passive: true })
    window.addEventListener(SITE_FX_CHANGE_EVENT, handleFxChange)
    window.addEventListener('storage', handleStorage)
    document.addEventListener('visibilitychange', handleVisibility)
    reducedMotionQuery.addEventListener('change', handleMotionChange)

    return () => {
      disposed = true
      finishPress?.()
      themeObserver.disconnect()
      cancelRaf()
      cancelWakeTimer()
      window.clearTimeout(resizeTimer)
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('resize', handleResize)
      window.removeEventListener(SITE_FX_CHANGE_EVENT, handleFxChange)
      window.removeEventListener('storage', handleStorage)
      document.removeEventListener('visibilitychange', handleVisibility)
      reducedMotionQuery.removeEventListener('change', handleMotionChange)
      engine?.dispose()
      engine = null
      clearCanvases()
    }
  }, [])

  return (
    <>
      <canvas
        id="site-rock-impact-bg"
        ref={bgCanvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 block size-full select-none transition-opacity duration-300 motion-reduce:transition-none print:hidden"
      />
      <canvas
        id="site-rock-impact-fx"
        ref={fxCanvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-20 block size-full select-none transition-opacity duration-300 motion-reduce:transition-none print:hidden"
      />
    </>
  )
}
