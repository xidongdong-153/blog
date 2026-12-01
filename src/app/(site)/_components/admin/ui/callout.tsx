import type { ReactNode } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { cn } from '@/lib/utils'

export type AdminCalloutTone = 'info' | 'warn' | 'error' | 'ok'

const CALLOUT_STYLES: Record<AdminCalloutTone, string> = {
  info: 'border-primary/25 bg-primary/[0.06] text-foreground',
  warn: 'border-amber-700/25 bg-amber-700/[0.07] text-foreground dark:border-amber-400/25 dark:bg-amber-400/[0.08]',
  error: 'border-rose-600/30 bg-rose-600/[0.07] text-foreground dark:border-rose-400/30 dark:bg-rose-400/[0.08]',
  ok: 'border-emerald-700/25 bg-emerald-700/[0.07] text-foreground dark:border-emerald-400/25 dark:bg-emerald-400/[0.08]',
}

const CALLOUT_ICON_CLASSES: Record<AdminCalloutTone, string> = {
  info: 'text-primary',
  warn: 'text-amber-700 dark:text-amber-400',
  error: 'text-rose-700 dark:text-rose-400',
  ok: 'text-emerald-700 dark:text-emerald-400',
}

function CalloutIcon({ tone }: { tone: AdminCalloutTone }) {
  const iconClass = cn('mt-0.5 size-4 shrink-0', CALLOUT_ICON_CLASSES[tone])
  switch (tone) {
    case 'warn':
      return <AlertTriangle className={iconClass} aria-hidden="true" />
    case 'error':
      return <AlertCircle className={iconClass} aria-hidden="true" />
    case 'ok':
      return <CheckCircle2 className={iconClass} aria-hidden="true" />
    case 'info':
      return <Info className={iconClass} aria-hidden="true" />
  }
}

export interface AdminCalloutProps {
  tone?: AdminCalloutTone
  title?: string
  children: ReactNode
  className?: string
}

/**
 * 后台提示横幅：1px 全边框配柔和语义底色，不使用厚左边框。
 */
export function AdminCallout({ tone = 'info', title, children, className }: AdminCalloutProps) {
  return (
    <div
      data-slot="admin-callout"
      data-tone={tone}
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex items-start gap-3 rounded-lg border px-3.5 py-3 text-sm', CALLOUT_STYLES[tone], className)}
    >
      <CalloutIcon tone={tone} />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="text-xs font-semibold text-foreground">{title}</p>}
        <div className="text-xs leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </div>
  )
}
