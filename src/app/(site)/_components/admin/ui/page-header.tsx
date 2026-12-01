import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface AdminPageHeaderProps {
  title: string
  meta?: ReactNode
  actions?: ReactNode
  className?: string
}

/**
 * 后台 Operate 单行紧凑页头，无眉标装饰。
 */
export function AdminPageHeader({ title, meta, actions, className }: AdminPageHeaderProps) {
  return (
    <header
      data-slot="admin-page-header"
      className={cn(
        'flex flex-col gap-3 border-b border-hair pb-4 sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
        {meta && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{meta}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
