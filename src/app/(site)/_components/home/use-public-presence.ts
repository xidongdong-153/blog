'use client'

import type { PublicPresence } from '@/lib/presence'
import { useSyncExternalStore } from 'react'
import { createOfflinePresence, parsePublicPresence, PRESENCE_TTL_MS } from '@/lib/presence'

export const PRESENCE_UPDATE_EVENT = 'xdd-presence-update'
const OFFLINE = createOfflinePresence()
const POLL_INTERVAL_MS = 2_000
const REQUEST_TIMEOUT_MS = 6_000

let latestSnapshot: PublicPresence | null = null
let subscriberCount = 0
let stopWatching: (() => void) | undefined

/** 读取同一标签页中页头和首页徽标共享的公开工位快照。 */
export function getLatestPresenceSnapshot(): PublicPresence | null {
  return latestSnapshot
}

function publish(next: PublicPresence) {
  if (latestSnapshot === next) return
  latestSnapshot = next
  window.dispatchEvent(new CustomEvent<PublicPresence>(PRESENCE_UPDATE_EVENT, { detail: next }))
}

function watchVisiblePresence() {
  const source = new EventSource('/api/presence/events')
  let closed = false
  let expiry: number | undefined
  let pollInterval: number | undefined
  let request: AbortController | undefined

  function receive(value: unknown) {
    if (closed) return
    window.clearTimeout(expiry)
    const next = parsePublicPresence(value)
    const remainingMs = next?.expiresAt ? Date.parse(next.expiresAt) - Date.now() : 0
    if (!next || remainingMs <= 0) {
      publish(OFFLINE)
      return
    }
    expiry = window.setTimeout(publish, Math.min(remainingMs, PRESENCE_TTL_MS), OFFLINE)
    publish(next)
  }

  async function poll() {
    if (closed || request) return
    const controller = new AbortController()
    request = controller
    const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      const response = await fetch('/api/presence', { cache: 'no-store', signal: controller.signal })
      receive(response.ok ? await response.json() : null)
    } catch {
      receive(null)
    } finally {
      window.clearTimeout(timeout)
      request = undefined
    }
  }

  source.addEventListener('presence', (event: MessageEvent<string>) => {
    try {
      receive(JSON.parse(event.data))
    } catch {
      receive(null)
    }
  })
  source.onerror = () => receive(null)
  source.addEventListener('pull', () => {
    if (closed || pollInterval !== undefined) return
    source.close()
    pollInterval = window.setInterval(poll, POLL_INTERVAL_MS)
    void poll()
  })

  return () => {
    closed = true
    source.close()
    request?.abort()
    window.clearInterval(pollInterval)
    window.clearTimeout(expiry)
    publish(OFFLINE)
  }
}

function watchPage() {
  let disconnect: (() => void) | undefined
  let disposed = false
  const suspend = () => {
    disconnect?.()
    disconnect = undefined
  }
  const syncVisibility = () => {
    if (disposed) return
    if (document.visibilityState === 'visible') disconnect ??= watchVisiblePresence()
    else suspend()
  }

  document.addEventListener('visibilitychange', syncVisibility)
  window.addEventListener('pagehide', suspend)
  window.addEventListener('pageshow', syncVisibility)
  queueMicrotask(syncVisibility)
  return () => {
    disposed = true
    document.removeEventListener('visibilitychange', syncVisibility)
    window.removeEventListener('pagehide', suspend)
    window.removeEventListener('pageshow', syncVisibility)
    suspend()
  }
}

function subscribe(listener: () => void) {
  window.addEventListener(PRESENCE_UPDATE_EVENT, listener)
  subscriberCount++
  stopWatching ??= watchPage()
  return () => {
    window.removeEventListener(PRESENCE_UPDATE_EVENT, listener)
    subscriberCount--
    if (!subscriberCount) {
      stopWatching?.()
      stopWatching = undefined
    }
  }
}

const getServerSnapshot = () => null

/** 在可见页面共享一个订阅，只有服务端显式选择旧 pull 源时才轮询。 */
export function usePublicPresence(): PublicPresence | null {
  return useSyncExternalStore(subscribe, getLatestPresenceSnapshot, getServerSnapshot)
}
