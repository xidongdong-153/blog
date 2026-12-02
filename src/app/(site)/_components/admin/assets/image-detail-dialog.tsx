'use client'

import type { FormEvent } from 'react'
import type { AiAssetLibraryItem } from '@/lib/assets'
import { ChevronLeft, ChevronRight, Copy, Download, ExternalLink, Globe, Trash2 } from 'lucide-react'
import Image from 'next/image'
import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { imageMarkdown, MAX_AI_IMAGE_ALT_LENGTH, publicImageUrl } from '@/lib/assets'
import { formatDate } from '@/lib/date'
import { AI_IMAGE_FILE_EXTENSIONS } from '@/lib/image-media'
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
import { AdminCallout } from '../ui/callout'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { SideDrawer } from '../ui/side-drawer'
import { StatusPill } from '../ui/status-pill'

const MEDIA_TYPE_LABELS: Record<AiAssetLibraryItem['mediaType'], string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
}

interface ImageDetailDialogProps {
  image: AiAssetLibraryItem
  open: boolean
  hasPrev?: boolean
  hasNext?: boolean
  positionLabel?: string
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
  onChange: (image: AiAssetLibraryItem) => void
  onDelete: () => void
}

export function ImageDetailDialog({
  image,
  open,
  hasPrev = false,
  hasNext = false,
  positionLabel,
  onPrev,
  onNext,
  onClose,
  onChange,
  onDelete,
}: ImageDetailDialogProps) {
  const [operation, setOperation] = useState<'copy' | 'save' | 'share' | 'delete' | null>(null)
  const [alt, setAlt] = useState(image.alt)
  const [altError, setAltError] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [manualCopy, setManualCopy] = useState('')
  const [pendingShare, setPendingShare] = useState<{ mode: 'url' | 'markdown' | 'only' } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const deleteTrigger = useRef<HTMLButtonElement>(null)
  const altInputId = useId()
  const busy = operation !== null

  useEffect(() => {
    setAlt(image.alt)
    setAltError('')
  }, [image.assetId, image.alt])

  useEffect(() => {
    if (!open) return
    setNotice('')
    setError('')
    setManualCopy('')
    setPendingShare(null)
    setConfirmDelete(false)
    setDeleteError('')
  }, [open, image.assetId])

  // 确认删除弹窗打开时隔离 Escape / Tab，避免底层 SideDrawer 抢焦点或误关。
  useEffect(() => {
    if (!open || !confirmDelete) return

    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.stopPropagation()
      }
    }

    document.addEventListener('keydown', handleDocumentKeyDown)
    return () => document.removeEventListener('keydown', handleDocumentKeyDown)
  }, [open, confirmDelete])

  // 抽屉内支持左右方向键快速切换上下张素材。
  useEffect(() => {
    if (!open || confirmDelete || busy) return

    function handleArrowKey(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const active = document.activeElement
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return
      }
      if (event.key === 'ArrowLeft' && hasPrev) {
        event.preventDefault()
        onPrev?.()
      } else if (event.key === 'ArrowRight' && hasNext) {
        event.preventDefault()
        onNext?.()
      }
    }

    window.addEventListener('keydown', handleArrowKey)
    return () => window.removeEventListener('keydown', handleArrowKey)
  }, [open, confirmDelete, busy, hasPrev, hasNext, onPrev, onNext])

  async function copyPublic(mode: 'url' | 'markdown' | 'only') {
    setOperation(mode === 'only' ? 'share' : 'copy')
    setError('')
    setNotice('')
    setManualCopy('')
    setPendingShare(null)
    try {
      const { url } = await shareAiImage(image.assetId)
      const address = new URL(url, window.location.origin).href
      if (!image.shared) {
        onChange({ ...image, shared: true })
      }
      if (mode === 'only') {
        setNotice('已设为公开素材，任何持有链接的人均可访问。')
        toast.success('已设为公开素材')
        return
      }
      const text = mode === 'markdown' ? imageMarkdown(image, address) : address
      try {
        await navigator.clipboard.writeText(text)
        const successMessage = mode === 'markdown' ? '已复制 Markdown 插图。' : '已复制公开图片地址。'
        setNotice(successMessage)
        toast.success(successMessage)
      } catch {
        setManualCopy(text)
        setNotice('地址已就绪，请手动复制。')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '生成公开地址失败，请重试。')
    } finally {
      setOperation(null)
    }
  }

  async function saveDescription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = alt.trim()
    if (!trimmed) {
      setAltError('请填写图片描述（Alt）。')
      return
    }
    if (busy || trimmed === image.alt) return
    setOperation('save')
    setAltError('')
    setError('')
    setNotice('')
    setManualCopy('')
    try {
      const updated = await aiRequest<AiAssetLibraryItem>(`/assets/${image.assetId}`, 'PATCH', { alt: trimmed })
      onChange(updated)
      setNotice('图片描述已保存。')
      toast.success('图片描述已保存')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '图片描述保存失败。')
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
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : '素材删除失败。')
    } finally {
      setOperation(null)
    }
  }

  const extension = AI_IMAGE_FILE_EXTENSIONS.get(image.mediaType) ?? 'png'
  const relativePublicPath = publicImageUrl(image.assetId)
  const mdxSnippet = imageMarkdown(image)

  return (
    <>
      <SideDrawer
        open={open}
        onOpenChange={(next) => {
          if (!next && (busy || confirmDelete)) return
          if (!next) onClose()
        }}
        title="图片详情"
        width="lg"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Button
              ref={deleteTrigger}
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={busy}
              onClick={() => {
                setDeleteError('')
                setConfirmDelete(true)
              }}
            >
              <Trash2 aria-hidden="true" />
              删除素材
            </Button>
            <div className="flex items-center gap-2">
              <Button asChild size="sm" variant="outline">
                <a href={image.previewUrl} download={`${image.assetId}.${extension}`}>
                  <Download aria-hidden="true" />
                  下载
                </a>
              </Button>
              <Button asChild size="sm" variant="outline">
                <a href={image.previewUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden="true" />
                  打开原图
                </a>
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          {/* 顶部状态与相邻素材快速切换栏 */}
          <div className="-mx-5 -mt-4 flex flex-wrap items-center justify-between gap-2 border-b border-hair bg-muted/25 px-5 py-2.5">
            <div className="flex items-center gap-2">
              <StatusPill tone={image.shared ? 'primary' : 'muted'} dot>
                {image.shared ? '已公开' : '仅自己'}
              </StatusPill>
              {positionLabel && (
                <span className="font-mono text-xs tabular-nums text-muted-foreground">{positionLabel}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !hasPrev}
                onClick={onPrev}
                aria-label="上一张"
              >
                <ChevronLeft aria-hidden="true" />
                上一张
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !hasNext}
                onClick={onNext}
                aria-label="下一张"
              >
                下一张
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          </div>

          {/* 预览图 */}
          <a
            href={image.previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`在新标签打开原图，${image.alt}`}
            className="relative block aspect-4/3 w-full overflow-hidden rounded-xl border border-hair bg-muted/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Image
              src={image.previewUrl}
              alt={image.alt}
              fill
              unoptimized
              sizes="(min-width: 640px) 36rem, 100vw"
              className="object-contain"
            />
          </a>

          {/* 编辑 Alt 描述 */}
          <form onSubmit={(event) => void saveDescription(event)} className="space-y-3" noValidate>
            <FormField
              label="图片描述（Alt）"
              htmlFor={altInputId}
              required
              error={altError}
              hint={`用于无障碍朗读、检索与默认 Markdown 图注（${alt.trim().length}/${MAX_AI_IMAGE_ALT_LENGTH}）。`}
            >
              <div className="flex items-center gap-2">
                <Input
                  id={altInputId}
                  value={alt}
                  onChange={(event) => {
                    setAlt(event.target.value)
                    if (altError && event.target.value.trim()) setAltError('')
                  }}
                  maxLength={MAX_AI_IMAGE_ALT_LENGTH}
                  aria-invalid={Boolean(altError) || undefined}
                  disabled={busy}
                />
                <Button
                  type="submit"
                  variant="outline"
                  pending={operation === 'save'}
                  disabled={busy || !alt.trim() || alt.trim() === image.alt}
                >
                  保存描述
                </Button>
              </div>
            </FormField>
          </form>

          {/* 元数据与引用情况 */}
          <section aria-label="素材属性与引用" className="space-y-3 rounded-xl border border-hair bg-muted/25 p-4">
            <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-2">
              <div className="flex min-w-0 items-baseline justify-between gap-2 sm:block sm:space-y-0.5">
                <dt className="text-muted-foreground">格式</dt>
                <dd className="font-mono tabular-nums text-foreground">{MEDIA_TYPE_LABELS[image.mediaType]}</dd>
              </div>
              <div className="flex min-w-0 items-baseline justify-between gap-2 sm:block sm:space-y-0.5">
                <dt className="text-muted-foreground">添加时间</dt>
                <dd className="font-mono tabular-nums text-foreground">
                  <time dateTime={image.createdAt}>{formatDate(image.createdAt)}</time>
                </dd>
              </div>
              <div className="space-y-0.5 sm:col-span-2">
                <dt className="text-muted-foreground">图片 ID</dt>
                <dd className="font-mono tabular-nums break-all text-foreground">{image.assetId}</dd>
              </div>
              <div className="space-y-0.5 sm:col-span-2">
                <dt className="text-muted-foreground">MDX 引用语法</dt>
                <dd className="rounded-md border border-hair bg-card px-2.5 py-1.5 font-mono text-xs break-all text-foreground select-all">
                  {mdxSnippet}
                </dd>
              </div>
              <div className="space-y-0.5 sm:col-span-2">
                <dt className="text-muted-foreground">可见性与引用保护</dt>
                <dd className="leading-relaxed text-muted-foreground">
                  {image.shared ? (
                    <>
                      已公开，任何访问{' '}
                      <code className="font-mono text-foreground [overflow-wrap:anywhere]">{relativePublicPath}</code>{' '}
                      的用户均可读取。若素材被文章草稿或公开版本引用，删除操作将被自动拦截。
                    </>
                  ) : (
                    '仅站长后台可见；当插入已发布文章或手动设为公开后，公开路径才会生效。若已被文章引用，删除操作将被自动拦截。'
                  )}
                </dd>
              </div>
            </dl>
          </section>

          {/* 公开与复制操作 */}
          {pendingShare ? (
            <AdminCallout tone="warn" title="确认公开图片">
              <div className="space-y-3">
                <p>公开后，任何拿到地址的人都能访问，且不会随文章撤回失效（当前不支持退回为仅自己）。</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    pending={operation === 'share' || operation === 'copy'}
                    disabled={busy}
                    onClick={() => void copyPublic(pendingShare.mode)}
                  >
                    确认公开
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setPendingShare(null)}
                  >
                    取消
                  </Button>
                </div>
              </div>
            </AdminCallout>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {!image.shared && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setPendingShare({ mode: 'only' })}
                >
                  <Globe aria-hidden="true" />
                  设为公开
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                pending={operation === 'copy'}
                disabled={busy}
                onClick={() => (image.shared ? void copyPublic('url') : setPendingShare({ mode: 'url' }))}
              >
                <Copy aria-hidden="true" />
                {image.shared ? '复制公开地址' : '公开并复制地址'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                pending={operation === 'copy'}
                disabled={busy}
                onClick={() => (image.shared ? void copyPublic('markdown') : setPendingShare({ mode: 'markdown' }))}
              >
                <Copy aria-hidden="true" />
                {image.shared ? '复制 Markdown' : '公开并复制 Markdown'}
              </Button>
            </div>
          )}

          {operation === 'copy' && (
            <p role="status" className="text-xs text-muted-foreground">
              正在获取公开地址…
            </p>
          )}
          {error && <AdminCallout tone="error">{error}</AdminCallout>}
          {notice && <AdminCallout tone="ok">{notice}</AdminCallout>}
          {manualCopy && (
            <Input
              aria-label="手动复制图片引用"
              readOnly
              value={manualCopy}
              className="font-mono text-xs"
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </div>
      </SideDrawer>

      <AlertDialog
        triggerRef={deleteTrigger}
        open={open && confirmDelete}
        onOpenChange={(next) => {
          if (!next && !busy) setConfirmDelete(false)
        }}
      >
        <AlertDialogContent
          className="z-[100]"
          overlayClassName="z-[100]"
          onClick={(event) => event.stopPropagation()}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>删除图片素材？</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              将永久删除「{image.alt}」和原图。已分发的图片链接会失效；若仍被文章草稿或公开版本引用，系统将拒绝删除。
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && <AdminCallout tone="error">{deleteError}</AdminCallout>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
            <Button variant="destructive" pending={operation === 'delete'} onClick={() => void removeAsset()}>
              确认删除
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
