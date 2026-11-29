'use client'

interface ScrollLock {
  count: number
  overflow: string
  priority: string
  paddingRight: string
  paddingRightPriority: string
}

const locks = new WeakMap<HTMLElement, ScrollLock>()

/** 共用背景滚动锁，最后一个浮层退场后才恢复原样式，并在存在原生滚动条宽度时补偿右内边距以防页面水平跳动。 */
export function lockOverlayScroll() {
  const body = document.body
  let lock = locks.get(body)
  if (!lock) {
    const scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth)
    const computedPaddingRight = Number.parseFloat(window.getComputedStyle(body).paddingRight) || 0

    lock = {
      count: 0,
      overflow: body.style.getPropertyValue('overflow'),
      priority: body.style.getPropertyPriority('overflow'),
      paddingRight: body.style.getPropertyValue('padding-right'),
      paddingRightPriority: body.style.getPropertyPriority('padding-right'),
    }
    locks.set(body, lock)
    if (scrollbarWidth > 0) {
      body.style.setProperty('padding-right', `${computedPaddingRight + scrollbarWidth}px`)
    }
    body.style.setProperty('overflow', 'hidden')
  }
  lock.count++
  let released = false
  return () => {
    if (released) return
    released = true
    lock.count--
    if (lock.count > 0) return
    if (lock.overflow) body.style.setProperty('overflow', lock.overflow, lock.priority)
    else body.style.removeProperty('overflow')
    if (lock.paddingRight) body.style.setProperty('padding-right', lock.paddingRight, lock.paddingRightPriority)
    else body.style.removeProperty('padding-right')
    locks.delete(body)
  }
}
