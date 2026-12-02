'use client'

import Image from 'next/image'
import { useState } from 'react'
import { cn } from '@/lib/utils'

const SIZE_CLASSES = {
  sm: 'size-8 text-xs',
  lg: 'size-12 text-sm',
} as const

/**
 * 原生 Tailwind 圆形头像组件，带加载失败回退字符。
 */
export function AiAvatar({
  src,
  alt,
  fallback,
  size = 'sm',
  tone = 'muted',
  className,
}: {
  src?: string
  alt?: string
  fallback: string
  size?: keyof typeof SIZE_CLASSES
  tone?: 'muted' | 'primary'
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const showImage = Boolean(src) && !failed

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border font-medium select-none',
        tone === 'primary' ? 'border-primary/25 bg-primary/12 text-primary' : 'border-hair bg-muted/70 text-foreground',
        SIZE_CLASSES[size],
        className,
      )}
    >
      {showImage && src ? (
        <Image
          src={src}
          alt={alt ?? fallback}
          fill
          unoptimized
          className="object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span aria-hidden={Boolean(alt)}>{fallback}</span>
      )}
    </span>
  )
}
