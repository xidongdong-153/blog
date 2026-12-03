import type { PresenceState } from '@/lib/presence'

interface StoredPresence {
  state: PresenceState | null
  publicEnabled: boolean
}

interface PresenceRuntime {
  current: Promise<StoredPresence> | null
  listeners: Set<() => void>
  expiry: ReturnType<typeof setTimeout> | null
}

// Next 的页面、路由和开发热更新可以各自加载模块。单个 Blog 进程共享一份快照和订阅。
const scope = globalThis as typeof globalThis & { blogPresenceRuntime?: PresenceRuntime }
const runtime = (scope.blogPresenceRuntime ??= { current: null, listeners: new Set(), expiry: null })

function notifyListeners() {
  for (const listener of runtime.listeners) listener()
}

function cancelExpiry() {
  if (runtime.expiry) clearTimeout(runtime.expiry)
  runtime.expiry = null
}

/** 成功提交变更后失效。下一次读取以数据库当前值为准，即使并发写入的响应乱序返回。 */
export function invalidateStoredPresence() {
  runtime.current = null
  cancelExpiry()
  notifyListeners()
}

export function onPresenceChange(listener: () => void) {
  runtime.listeners.add(listener)
  return () => {
    runtime.listeners.delete(listener)
    if (runtime.listeners.size === 0) cancelExpiry()
  }
}

export async function readStoredPresence(load: () => Promise<StoredPresence>): Promise<StoredPresence> {
  for (;;) {
    const reading = (runtime.current ??= load())
    const stored = await reading
    // 正在读取时有了新上报、清除或隐私设置变更，舍弃旧结果。
    if (reading !== runtime.current) continue

    if (runtime.listeners.size && !runtime.expiry && stored.publicEnabled && stored.state?.availability === 'active') {
      const remaining = Date.parse(stored.state.expiresAt) - Date.now()
      if (remaining > 0) {
        runtime.expiry = setTimeout(() => {
          runtime.expiry = null
          notifyListeners()
        }, remaining)
        runtime.expiry.unref()
      }
    }
    return stored
  }
}
