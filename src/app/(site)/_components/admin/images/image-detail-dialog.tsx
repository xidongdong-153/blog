'use client'

import type { RefObject } from 'react'
import type { AiImageLibraryItem } from '@/lib/ai-images'
import { Download, ExternalLink, X } from 'lucide-react'
import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AI_IMAGE_FILE_EXTENSIONS, imageMarkdown } from '@/lib/ai-images'
import { formatDate } from '@/lib/date'
import { lockOverlayScroll } from '../../site/overlay-scroll-lock'
import { PaperSurface } from '../../site/paper-surface'
import { useOverlayMotion } from '../../site/use-overlay-motion'
import { shareAiImage } from '../ai/ai-request'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

const MEDIA_TYPE_LABELS: Record<AiImageLibraryItem['mediaType'], string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
}

interface ImageDetailDialogProps {
  image: AiImageLibraryItem
  open: boolean
  triggerRef: RefObject<HTMLElement | null>
  onClose: () => void
  onShared: (assetId: string) => void
}

/**
 * 图片详情浮层：从缩略图位置展开，展示原图、元信息与复用操作。
 * 私有图片先就地确认再公开；公开地址可能已被外部引用，因此不提供撤回。
 */
export function ImageDetailDialog({ image, open, triggerRef, onClose, onShared }: ImageDetailDialogProps) {
  const [mounted, setMounted] = useState(false)
  const [copying, setCopying] = useState(false)
  const [notice, setNotice] = useState('')
  const [manualCopy, setManualCopy] = useState('')
  const [pendingShare, setPendingShare] = useState<{ markdown: boolean } | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const { present, anchorRef, surfaceRef, contentRef, backdropRef } = useOverlayMotion({
    open,
    ready: mounted,
    triggerRef,
    hideTrigger: true,
  })

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!present) return
    return lockOverlayScroll()
  }, [present])

  useEffect(() => {
    setNotice('')
    setManualCopy('')
    setPendingShare(null)
  }, [image.assetId])

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }))

    function handleKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((element) => element.offsetParent !== null)
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement
        if (!dialogRef.current.contains(active)) {
          event.preventDefault()
          first.focus()
        } else if (event.shiftKey && active === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && active === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [open, onClose])

  useEffect(() => {
    if (!open && triggerRef.current?.isConnected) triggerRef.current.focus({ preventScroll: true })
  }, [open, triggerRef])

  async function copyPublic(markdown: boolean) {
    setCopying(true)
    setNotice('')
    setManualCopy('')
    setPendingShare(null)
    try {
      const { url } = await shareAiImage(image.assetId)
      const address = new URL(url, window.location.origin).href
      const text = markdown ? imageMarkdown(image, address) : address
      try {
        await navigator.clipboard.writeText(text)
        setNotice(markdown ? '已复制 Markdown 插图。' : '已复制公开图片地址。')
      } catch {
        setManualCopy(text)
        setNotice('地址已就绪，请手动复制。')
      }
      onShared(image.assetId)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '生成公开地址失败，请重试。')
    } finally {
      setCopying(false)
    }
  }

  if (!mounted || !present) return null

  const extension = AI_IMAGE_FILE_EXTENSIONS.get(image.mediaType) ?? 'png'

  return createPortal(
    <div
      role="dialog"
      aria-modal={open ? true : undefined}
      aria-hidden={!open}
      inert={!open}
      aria-labelledby="image-detail-title"
      data-state={open ? 'open' : 'closed'}
      onClick={open ? onClose : undefined}
      className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto p-4 data-[state=closed]:pointer-events-none sm:items-center"
    >
      <div ref={backdropRef} aria-hidden="true" className="fixed inset-0 bg-background/85 backdrop-blur-md" />
      <div ref={anchorRef} className="relative w-full max-w-2xl">
        <div
          ref={surfaceRef}
          className="relative isolate max-h-[calc(100dvh-2rem)] overflow-hidden rounded-xl"
          onClick={(event) => event.stopPropagation()}
        >
          <PaperSurface className="bg-popover/96 backdrop-blur-md" />
          <div ref={contentRef} className="flex max-h-[calc(100dvh-2rem)] flex-col">
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-hair px-5 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <h2 id="image-detail-title" className="font-serif text-lg font-medium tracking-tight text-foreground">
                  图片详情
                </h2>
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-xs ${image.shared ? 'bg-primary/10 text-primary' : 'bg-muted/60 text-muted-foreground'}`}
                >
                  {image.shared ? '公开' : '仅自己'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <kbd className="hidden rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 font-mono text-xs text-muted-foreground sm:inline-block">
                  Esc
                </kbd>
                <Button variant="ghost" size="icon-sm" aria-label="关闭图片详情" onClick={onClose}>
                  <X aria-hidden="true" />
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <a
                href={image.previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`在新标签打开原图，${image.alt}`}
                className="relative block aspect-4/3 w-full bg-muted/25 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <Image
                  src={image.previewUrl}
                  alt={image.alt}
                  fill
                  unoptimized
                  sizes="(min-width: 640px) 42rem, 100vw"
                  className="object-contain"
                />
              </a>

              <div className="grid gap-4 px-5 py-4">
                <p className="text-sm leading-6 break-words text-foreground">{image.alt}</p>

                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 border-t border-hair pt-4 font-mono text-xs sm:grid-cols-2">
                  <div className="flex min-w-0 gap-2">
                    <dt className="shrink-0 text-muted-foreground">格式</dt>
                    <dd className="min-w-0 text-foreground">{MEDIA_TYPE_LABELS[image.mediaType]}</dd>
                  </div>
                  <div className="flex min-w-0 gap-2">
                    <dt className="shrink-0 text-muted-foreground">生成时间</dt>
                    <dd className="min-w-0 text-foreground">
                      <time dateTime={image.createdAt}>{formatDate(image.createdAt)}</time>
                    </dd>
                  </div>
                  <div className="flex min-w-0 gap-2 sm:col-span-2">
                    <dt className="shrink-0 text-muted-foreground">图片 ID</dt>
                    <dd className="min-w-0 break-all text-foreground">{image.assetId}</dd>
                  </div>
                </dl>

                {pendingShare ? (
                  <div role="alertdialog" aria-label="确认公开图片" className="grid gap-3 border-t border-hair pt-4">
                    <p className="text-sm leading-6 text-foreground">
                      公开后，任何拿到地址的人都能访问，且不会随文章撤回失效。
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" pending={copying} onClick={() => void copyPublic(pendingShare.markdown)}>
                        确认公开
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setPendingShare(null)}>
                        取消
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1 border-t border-hair pt-3">
                    <Button asChild size="sm" variant="ghost">
                      <a href={image.previewUrl} download={`${image.assetId}.${extension}`}>
                        <Download aria-hidden="true" />
                        下载
                      </a>
                    </Button>
                    <Button asChild size="sm" variant="ghost">
                      <a href={image.previewUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink aria-hidden="true" />
                        打开原图
                      </a>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={copying}
                      onClick={() => (image.shared ? void copyPublic(false) : setPendingShare({ markdown: false }))}
                    >
                      {image.shared ? '复制公开地址' : '公开并复制地址'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={copying}
                      onClick={() => (image.shared ? void copyPublic(true) : setPendingShare({ markdown: true }))}
                    >
                      {image.shared ? '复制 Markdown' : '公开并复制 Markdown'}
                    </Button>
                  </div>
                )}

                {notice && (
                  <p role="status" className="text-xs text-muted-foreground">
                    {notice}
                  </p>
                )}
                {manualCopy && (
                  <Input
                    aria-label="手动复制图片引用"
                    readOnly
                    value={manualCopy}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
