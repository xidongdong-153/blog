'use client'

import type { FormEvent, RefObject } from 'react'
import type { AiAssetLibraryItem } from '@/lib/ai-assets'
import { Download, ExternalLink, Trash2, X } from 'lucide-react'
import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AI_IMAGE_FILE_EXTENSIONS, imageMarkdown, MAX_AI_IMAGE_ALT_LENGTH } from '@/lib/ai-images'
import { formatDate } from '@/lib/date'
import { lockOverlayScroll } from '../../site/overlay-scroll-lock'
import { PaperSurface } from '../../site/paper-surface'
import { useOverlayMotion } from '../../site/use-overlay-motion'
import { aiRequest, shareAiImage } from '../ai/ai-request'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

const MEDIA_TYPE_LABELS: Record<AiAssetLibraryItem['mediaType'], string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
}

interface ImageDetailDialogProps {
  image: AiAssetLibraryItem
  open: boolean
  triggerRef: RefObject<HTMLElement | null>
  onClose: () => void
  onChange: (image: AiAssetLibraryItem) => void
  onDelete: () => void
}

export function ImageDetailDialog({ image, open, triggerRef, onClose, onChange, onDelete }: ImageDetailDialogProps) {
  const [mounted, setMounted] = useState(false)
  const [operation, setOperation] = useState<'copy' | 'save' | 'delete' | null>(null)
  const [alt, setAlt] = useState(image.alt)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [manualCopy, setManualCopy] = useState('')
  const [pendingShare, setPendingShare] = useState<{ markdown: boolean } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const deleteTrigger = useRef<HTMLButtonElement>(null)
  const busy = operation !== null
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
    if (!open) return
    setAlt(image.alt)
  }, [open, image.alt])

  useEffect(() => {
    if (!open) return
    setNotice('')
    setError('')
    setManualCopy('')
    setPendingShare(null)
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }))
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    if (!open || confirmDelete) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (!busy) onClose()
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
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [busy, confirmDelete, open, onClose])

  useEffect(() => {
    if (!open && triggerRef.current?.isConnected) triggerRef.current.focus({ preventScroll: true })
  }, [open, triggerRef])

  async function copyPublic(markdown: boolean) {
    setOperation('copy')
    setError('')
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
      if (!image.shared) onChange({ ...image, shared: true })
    } catch (error) {
      setError(error instanceof Error ? error.message : '生成公开地址失败，请重试。')
    } finally {
      setOperation(null)
    }
  }

  async function saveDescription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !alt.trim() || alt.trim() === image.alt) return
    setOperation('save')
    setError('')
    setNotice('')
    setManualCopy('')
    try {
      const updated = await aiRequest<AiAssetLibraryItem>(`/assets/${image.assetId}`, 'PATCH', { alt })
      onChange(updated)
      setNotice('图片描述已保存。')
    } catch (error) {
      setError(error instanceof Error ? error.message : '图片描述保存失败。')
    } finally {
      setOperation(null)
    }
  }

  async function removeAsset() {
    if (busy) return
    setOperation('delete')
    setDeleteError('')
    try {
      await aiRequest(`/assets/${image.assetId}`, 'DELETE')
      setConfirmDelete(false)
      onDelete()
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : '素材删除失败。')
    } finally {
      setOperation(null)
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
      onClick={open && !busy && !confirmDelete ? onClose : undefined}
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
                <Button variant="ghost" size="icon-sm" aria-label="关闭图片详情" disabled={busy} onClick={onClose}>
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
                <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void saveDescription(event)}>
                  <label className="grid min-w-48 flex-1 gap-1.5 text-sm font-medium">
                    图片描述
                    <Input
                      value={alt}
                      onChange={(event) => setAlt(event.target.value)}
                      maxLength={MAX_AI_IMAGE_ALT_LENGTH}
                      required
                      disabled={busy}
                    />
                  </label>
                  <Button
                    type="submit"
                    variant="outline"
                    pending={operation === 'save'}
                    disabled={busy || !alt.trim() || alt.trim() === image.alt}
                  >
                    保存描述
                  </Button>
                </form>

                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 border-t border-hair pt-4 font-mono text-xs sm:grid-cols-2">
                  <div className="flex min-w-0 gap-2">
                    <dt className="shrink-0 text-muted-foreground">格式</dt>
                    <dd className="min-w-0 text-foreground">{MEDIA_TYPE_LABELS[image.mediaType]}</dd>
                  </div>
                  <div className="flex min-w-0 gap-2">
                    <dt className="shrink-0 text-muted-foreground">添加时间</dt>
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
                      <Button size="sm" disabled={busy} onClick={() => void copyPublic(pendingShare.markdown)}>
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
                      disabled={busy}
                      onClick={() => (image.shared ? void copyPublic(false) : setPendingShare({ markdown: false }))}
                    >
                      {image.shared ? '复制公开地址' : '公开并复制地址'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => (image.shared ? void copyPublic(true) : setPendingShare({ markdown: true }))}
                    >
                      {image.shared ? '复制 Markdown' : '公开并复制 Markdown'}
                    </Button>
                    <Button
                      ref={deleteTrigger}
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      disabled={busy}
                      onClick={() => {
                        setDeleteError('')
                        setConfirmDelete(true)
                      }}
                    >
                      <Trash2 aria-hidden="true" /> 删除素材
                    </Button>
                  </div>
                )}

                {operation === 'copy' && (
                  <p role="status" className="text-xs text-muted-foreground">
                    正在获取公开地址…
                  </p>
                )}
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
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
      <AlertDialog
        triggerRef={deleteTrigger}
        open={open && confirmDelete}
        onOpenChange={(next) => {
          if (!next && !busy) setConfirmDelete(false)
        }}
      >
        <AlertDialogContent
          className="z-[110]"
          overlayClassName="z-[110]"
          onClick={(event) => event.stopPropagation()}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>删除图片素材？</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              将永久删除「{image.alt}」和原图。已分发的图片链接会失效。
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
            <Button variant="destructive" pending={operation === 'delete'} onClick={() => void removeAsset()}>
              确认删除
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>,
    document.body,
  )
}
