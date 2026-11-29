'use client'

import type { RockImpactEngine } from './rock-impact'
import { useEffect, useRef } from 'react'
import { readBackdropFxEnabled, SITE_FX_CHANGE_EVENT, SITE_FX_STORAGE_KEY } from './paper-canvas'
import { createRockImpactEngine } from './rock-impact'

const SKIP_TARGET_SELECTOR = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [data-no-rock-impact]'

/**
 * 全站「点击敲石开裂」交互层。
 * 监听全局被动指针按下事件：在背景层（-z-10）雕刻逐渐延展的分形裂纹与中心凿痕，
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

    const handlePointerDown = (event: PointerEvent) => {
      if (disposed || !event.isPrimary) return
      if (event.pointerType === 'mouse' && event.button !== 0) return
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

      // 若之前处于静置态，立即同步一次渲染首帧冲击或启动 RAF
      scheduleLoop()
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
