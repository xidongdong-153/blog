import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export type StatusPillTone = 'ok' | 'warn' | 'error' | 'muted' | 'primary'

const TONE_CLASSES: Record<StatusPillTone, string> = {
  ok: 'border-emerald-700/25 bg-emerald-700/8 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-400',
  warn: 'border-amber-700/25 bg-amber-700/8 text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-400',
  error:
    'border-rose-600/30 bg-rose-600/8 text-rose-700 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-400',
  primary: 'border-primary/25 bg-primary/10 text-primary',
  muted: 'border-hair bg-muted/60 text-muted-foreground',
}

const DOT_CLASSES: Record<StatusPillTone, string> = {
  ok: 'bg-emerald-600 dark:bg-emerald-400',
  warn: 'bg-amber-600 dark:bg-amber-400',
  error: 'bg-rose-600 dark:bg-rose-400',
  primary: 'bg-primary',
  muted: 'bg-muted-foreground/70',
}

export interface StatusPillProps extends ComponentProps<'span'> {
  tone?: StatusPillTone
  dot?: boolean
}

/**
 * 紧凑型语义状态胶囊，支持松烟墨青主色与四档双主题状态色。
 */
export function StatusPill({ tone = 'muted', dot = false, className, children, ...props }: StatusPillProps) {
  return (
    <span
      data-slot="status-pill"
      data-tone={tone}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium leading-tight whitespace-nowrap tabular-nums',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {dot && <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', DOT_CLASSES[tone])} />}
      {children}
    </span>
  )
}
