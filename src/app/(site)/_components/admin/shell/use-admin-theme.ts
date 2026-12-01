'use client'

import { useCallback, useEffect, useState } from 'react'

export type AdminThemeMode = 'light' | 'system' | 'dark'

export const ADMIN_THEME_OPTIONS: { key: AdminThemeMode; label: string }[] = [
  { key: 'light', label: '浅色' },
  { key: 'system', label: '随系统' },
  { key: 'dark', label: '深色' },
]

function resolveIsDark(mode: AdminThemeMode): boolean {
  if (mode === 'dark') return true
  if (mode === 'light') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

/**
 * 同步后台明暗主题至 documentElement 与 localStorage('theme')，逻辑与前台 ThemeToggle 保持一致。
 */
export function useAdminTheme() {
  const [theme, setTheme] = useState<AdminThemeMode>('system')

  useEffect(() => {
    const initial = (document.documentElement.dataset.theme as AdminThemeMode) || 'system'
    setTheme(initial === 'light' || initial === 'dark' ? initial : 'system')

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleMediaChange = (event: MediaQueryListEvent) => {
      if (document.documentElement.dataset.theme === 'system') {
        document.documentElement.classList.toggle('dark', event.matches)
      }
    }

    const observer = new MutationObserver(() => {
      const next = document.documentElement.dataset.theme
      if (next === 'light' || next === 'dark' || next === 'system') {
        setTheme(next)
      }
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    mediaQuery.addEventListener('change', handleMediaChange)
    return () => {
      observer.disconnect()
      mediaQuery.removeEventListener('change', handleMediaChange)
    }
  }, [])

  const applyTheme = useCallback((next: AdminThemeMode) => {
    setTheme(next)
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem('theme', next)
    } catch {
      // localStorage 不可用时仅更新当前文档状态
    }
    document.documentElement.classList.toggle('dark', resolveIsDark(next))
  }, [])

  const toggleLightDark = useCallback(() => {
    const currentlyDark = document.documentElement.classList.contains('dark')
    applyTheme(currentlyDark ? 'light' : 'dark')
  }, [applyTheme])

  const cycleTheme = useCallback(() => {
    const order: AdminThemeMode[] = ['light', 'system', 'dark']
    const index = order.indexOf(theme)
    const next = order[(index + 1) % order.length]
    applyTheme(next)
  }, [theme, applyTheme])

  return { theme, applyTheme, toggleLightDark, cycleTheme }
}
