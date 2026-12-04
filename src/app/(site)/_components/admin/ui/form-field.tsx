'use client'

import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './button'

export interface FormFieldProps {
  label: ReactNode
  htmlFor?: string
  required?: boolean
  locked?: boolean
  hint?: ReactNode
  error?: ReactNode
  className?: string
  children: ReactNode
}

/**
 * 后台标准表单项包装：统一标签、锁定标识、辅助说明与错误反馈。
 */
export function FormField({
  label,
  htmlFor,
  required = false,
  locked = false,
  hint,
  error,
  className,
  children,
}: FormFieldProps) {
  return (
    <div data-slot="form-field" className={cn('space-y-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
          <span>{label}</span>
          {required && (
            <span aria-hidden="true" className="text-destructive">
              *
            </span>
          )}
        </label>
        {locked && (
          <span className="inline-flex items-center gap-1 rounded border border-hair bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            <Lock className="size-3" aria-hidden="true" />
            <span>已锁定</span>
          </span>
        )}
      </div>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

export interface DirtyBarProps {
  visible: boolean
  message?: string
  onDiscard?: () => void
  discardLabel?: string
  onSave?: () => void
  saveLabel?: string
  pending?: boolean
  saveDisabled?: boolean
  extraActions?: ReactNode
  className?: string
}

/**
 * 表单未保存变更的底部粘性操作条。
 */
export function DirtyBar({
  visible,
  message = '有未保存的更改',
  onDiscard,
  discardLabel = '放弃更改',
  onSave,
  saveLabel = '保存更改',
  pending = false,
  saveDisabled = false,
  extraActions,
  className,
}: DirtyBarProps) {
  if (!visible) return null

  return (
    <div
      data-slot="dirty-bar"
      role="region"
      aria-label="未保存操作栏"
      className={cn(
        'sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hair bg-card/95 px-4 py-2.5 shadow-[var(--surface-shadow)] backdrop-blur-md',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-foreground">
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400" />
        <span className="truncate">{message}</span>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {extraActions}
        {onDiscard && (
          <Button type="button" variant="ghost" size="sm" onClick={onDiscard} disabled={pending}>
            {discardLabel}
          </Button>
        )}
        {onSave && (
          <Button type="button" size="sm" onClick={onSave} pending={pending} disabled={saveDisabled}>
            {saveLabel}
          </Button>
        )}
      </div>
    </div>
  )
}
