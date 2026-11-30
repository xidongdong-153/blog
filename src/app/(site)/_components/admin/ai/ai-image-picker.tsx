'use client'

import type { ReactElement } from 'react'
import type { AiImageAsset, AiImageAssetPage } from '@/lib/ai-images'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { publicImageUrl } from '@/lib/ai-images'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { aiRequest } from './ai-request'

interface ImagePickerProps {
  children: ReactElement
  label: string
  disabled: boolean
  onPick: (image: AiImageAsset, url: string) => void
  focusAfterPick?: () => void
}

export function AiImagePicker({ children, label, disabled, onPick, focusAfterPick }: ImagePickerProps) {
  const [open, setOpen] = useState(false)
  const picked = useRef(false)
  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label={label}
        className="grid max-h-[min(65dvh,var(--radix-popover-content-available-height))] w-[min(22rem,calc(100vw-1.5rem))] gap-3 overflow-y-auto"
        onCloseAutoFocus={(event) => {
          if (picked.current && focusAfterPick) {
            event.preventDefault()
            focusAfterPick()
          }
          picked.current = false
        }}
      >
        {open && !disabled && (
          <ImageChoices
            label={label}
            onPick={(image, url) => {
              onPick(image, url)
              picked.current = true
              setOpen(false)
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

function ImageChoices({ label, onPick }: Pick<ImagePickerProps, 'label' | 'onPick'>) {
  const [items, setItems] = useState<AiImageAsset[]>([])
  const [before, setBefore] = useState<number | null>(null)
  const [nextCursor, setNextCursor] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const path = before === null ? '/assets?type=image' : `/assets?type=image&before=${before}`
    void aiRequest<AiImageAssetPage>(path, 'GET', undefined, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return
        setItems((current) => (before === null ? page.items : [...current, ...page.items]))
        setNextCursor(page.nextCursor)
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError('素材库加载失败。')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [before, attempt])

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{label}</h3>
        <Button asChild variant="link" size="sm">
          <Link href="/admin/assets?type=image" target="_blank" rel="noopener noreferrer">
            打开素材库
          </Link>
        </Button>
      </div>
      {items.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {items.map((image) => (
            <button
              key={image.assetId}
              type="button"
              onClick={() => onPick(image, publicImageUrl(image.assetId))}
              title={image.alt}
              className="min-w-0 cursor-pointer rounded-md text-left hover:text-primary focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-55"
            >
              <span className="relative block aspect-square overflow-hidden rounded-md bg-muted/40">
                <Image src={image.previewUrl} alt="" fill unoptimized className="object-contain" />
              </span>
              <span className="mt-1 block truncate text-xs">{image.alt}</span>
            </button>
          ))}
        </div>
      )}
      {loading && (
        <p role="status" className="text-sm text-muted-foreground">
          正在加载图片…
        </p>
      )}
      {!loading && !loadError && !items.length && (
        <p className="text-sm text-muted-foreground">上传和文章 Agent 生成的图片会出现在这里。</p>
      )}
      {loadError ? (
        <div className="flex items-center gap-2 text-sm" role="alert">
          {loadError}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setLoadError('')
              setLoading(true)
              setAttempt((n) => n + 1)
            }}
          >
            重试
          </Button>
        </div>
      ) : (
        nextCursor !== null &&
        !loading && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setLoading(true)
              setBefore(nextCursor)
            }}
          >
            更多图片
          </Button>
        )
      )}
    </>
  )
}
