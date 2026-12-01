'use client'

import type { DragEvent, FormEvent } from 'react'
import type { AiAssetLibraryItem } from '@/lib/ai-assets'
import { ImagePlus, Trash2, Upload } from 'lucide-react'
import Image from 'next/image'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { AI_ASSET_TYPES, MAX_AI_IMAGE_UPLOAD_BYTES } from '@/lib/ai-assets'
import { MAX_AI_IMAGE_ALT_LENGTH } from '@/lib/ai-images'
import { cn } from '@/lib/utils'
import { aiRequest } from '../ai/ai-request'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { SideDrawer } from '../ui/side-drawer'

const SUPPORTED_MEDIA_TYPES = new Set<string>(AI_ASSET_TYPES.image.mediaTypes)

function isSupportedImageFile(candidate: File): boolean {
  if (candidate.type) {
    return SUPPORTED_MEDIA_TYPES.has(candidate.type.toLowerCase())
  }
  return /\.(?:png|jpe?g|webp)$/i.test(candidate.name)
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(0.1, bytes / 1024).toFixed(1)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

interface AssetUploadFormProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onUploaded: (asset: AiAssetLibraryItem) => void
}

export function AssetUploadForm({ open, onOpenChange, onUploaded }: AssetUploadFormProps) {
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null)
  const [alt, setAlt] = useState('')
  const [fileError, setFileError] = useState('')
  const [altError, setAltError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [uploading, setUploading] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const altRef = useRef(alt)
  altRef.current = alt

  const formId = useId()
  const fileInputId = useId()
  const altInputId = useId()

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null)
      setDimensions(null)
      return
    }
    const objectUrl = URL.createObjectURL(file)
    setPreviewUrl(objectUrl)
    setDimensions(null)
    return () => {
      URL.revokeObjectURL(objectUrl)
    }
  }, [file])

  useEffect(() => {
    if (open) return
    setFile(null)
    setPreviewUrl(null)
    setDimensions(null)
    setAlt('')
    setFileError('')
    setAltError('')
    setSubmitError('')
    setIsDragging(false)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }, [open])

  const clearSelectedFile = useCallback(() => {
    setFile(null)
    setFileError('')
    setSubmitError('')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }, [])

  const handleFileCandidate = useCallback((candidate: File | null | undefined) => {
    if (!candidate) return
    setSubmitError('')

    if (!isSupportedImageFile(candidate)) {
      setFile(null)
      setFileError('仅支持 PNG、JPEG 或 WebP 格式的图片。')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    if (candidate.size === 0) {
      setFile(null)
      setFileError('图片文件内容为空，请重新选择。')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    if (candidate.size > MAX_AI_IMAGE_UPLOAD_BYTES) {
      setFile(null)
      setFileError(`图片体积为 ${formatFileSize(candidate.size)}，超过了 12 MiB 上限。`)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    setFileError('')
    setFile(candidate)

    if (!altRef.current.trim() && candidate.name) {
      const baseName = candidate.name.replace(/\.[^/.]+$/, '').trim()
      if (baseName && baseName.toLowerCase() !== 'image' && baseName.toLowerCase() !== 'blob') {
        setAlt(baseName.slice(0, MAX_AI_IMAGE_ALT_LENGTH))
        setAltError('')
      }
    }
  }, [])

  useEffect(() => {
    if (!open) return

    function handlePaste(event: ClipboardEvent) {
      if (uploading) return
      const items = event.clipboardData?.items
      let imageFile: File | null = null
      if (items) {
        for (const item of Array.from(items)) {
          if (item.kind === 'file' && item.type.startsWith('image/')) {
            imageFile = item.getAsFile()
            if (imageFile) break
          }
        }
      }
      if (!imageFile && event.clipboardData?.files?.length) {
        const first = event.clipboardData.files[0]
        if (first.type.startsWith('image/')) {
          imageFile = first
        }
      }
      if (!imageFile) return
      event.preventDefault()
      handleFileCandidate(imageFile)
    }

    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [open, uploading, handleFileCandidate])

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!uploading && !isDragging) {
      setIsDragging(true)
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    setIsDragging(false)
    if (uploading) return
    const dropped = event.dataTransfer.files?.[0]
    handleFileCandidate(dropped)
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (uploading) return

    setFileError('')
    setAltError('')
    setSubmitError('')

    let valid = true
    if (!file) {
      setFileError('请选择或粘贴一张图片。')
      valid = false
    } else if (!isSupportedImageFile(file) || file.size === 0 || file.size > MAX_AI_IMAGE_UPLOAD_BYTES) {
      setFileError('请选择不超过 12 MiB 的 PNG、JPEG 或 WebP 图片。')
      valid = false
    }

    const trimmedAlt = alt.trim()
    if (!trimmedAlt) {
      setAltError('请填写图片描述（Alt）。')
      valid = false
    }

    if (!valid || !file) return

    const form = new FormData()
    form.set('type', 'image')
    form.set('file', file)
    form.set('alt', trimmedAlt)

    setUploading(true)
    try {
      const uploaded = await aiRequest<AiAssetLibraryItem>('/assets', 'POST', form)
      onUploaded(uploaded)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '上传图片失败，请稍后重试。')
    } finally {
      setUploading(false)
    }
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={(next) => {
        if (!next && uploading) return
        onOpenChange(next)
      }}
      title="上传图片"
      description="支持点击选择、拖放文件或直接使用 ⌘V / Ctrl+V 粘贴剪贴板图片。"
      footer={
        <>
          <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="submit" form={formId} size="sm" pending={uploading}>
            添加到素材库
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void upload(event)} className="space-y-5" noValidate>
        <input
          ref={fileInputRef}
          id={fileInputId}
          type="file"
          accept={AI_ASSET_TYPES.image.mediaTypes.join(',')}
          className="sr-only"
          disabled={uploading}
          onChange={(event) => handleFileCandidate(event.currentTarget.files?.[0])}
        />

        <FormField
          label="图片文件"
          htmlFor={fileInputId}
          required
          error={fileError}
          hint="支持 PNG、JPEG、WebP 格式，单张体积不超过 12 MiB。"
        >
          <div
            onDragEnter={handleDragOver}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={cn(
              'rounded-xl border transition-colors duration-(--ui-duration) motion-reduce:transition-none',
              isDragging
                ? 'border-primary bg-primary/[0.06] ring-2 ring-primary/20'
                : fileError
                  ? 'border-destructive/60 bg-destructive/[0.03]'
                  : 'border-dashed border-hair bg-muted/25',
            )}
          >
            {previewUrl && file ? (
              <div className="space-y-3 p-3">
                <div className="relative aspect-4/3 w-full overflow-hidden rounded-lg border border-hair bg-card">
                  <Image
                    src={previewUrl}
                    alt={alt.trim() || file.name || '待上传图片预览'}
                    fill
                    unoptimized
                    sizes="28rem"
                    onLoad={(event) => {
                      setDimensions({
                        width: event.currentTarget.naturalWidth,
                        height: event.currentTarget.naturalHeight,
                      })
                    }}
                    onError={() => {
                      setFile(null)
                      setFileError('图片预览失败，文件可能已损坏。')
                    }}
                    className="object-contain"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hair bg-card px-3 py-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate text-xs font-medium text-foreground">{file.name || '剪贴板图片'}</p>
                    <p className="font-mono text-xs tabular-nums text-muted-foreground">
                      <span>{formatFileSize(file.size)}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{dimensions ? `${dimensions.width} × ${dimensions.height} px` : '正在读取原始尺寸…'}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      更换
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="移除已选图片"
                      disabled={uploading}
                      onClick={clearSelectedFile}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 px-4 py-10 text-center transition-colors hover:bg-muted/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
              >
                <span className="inline-flex size-10 items-center justify-center rounded-lg border border-hair bg-card text-muted-foreground">
                  {isDragging ? (
                    <ImagePlus className="size-5 text-primary" aria-hidden="true" />
                  ) : (
                    <Upload className="size-5" aria-hidden="true" />
                  )}
                </span>
                <span className="text-sm font-medium text-foreground">
                  {isDragging ? '松开鼠标即可放入图片' : '点击选择或拖拽图片到此处'}
                </span>
                <span className="text-xs text-muted-foreground">也可按 ⌘V / Ctrl+V 直接粘贴剪贴板图片</span>
              </button>
            )}
          </div>
        </FormField>

        <FormField
          label="图片描述（Alt）"
          htmlFor={altInputId}
          required
          error={altError}
          hint={`用于无障碍朗读、素材检索与默认 MDX 图注（${alt.trim().length}/${MAX_AI_IMAGE_ALT_LENGTH}）。`}
        >
          <Input
            id={altInputId}
            name="alt"
            value={alt}
            onChange={(event) => {
              setAlt(event.target.value)
              if (altError && event.target.value.trim()) setAltError('')
            }}
            maxLength={MAX_AI_IMAGE_ALT_LENGTH}
            placeholder="例如：暮色下的书房桌面与墨砚"
            aria-invalid={Boolean(altError) || undefined}
            disabled={uploading}
          />
        </FormField>

        {submitError && (
          <AdminCallout tone="error" title="上传失败">
            {submitError}
          </AdminCallout>
        )}
      </form>
    </SideDrawer>
  )
}
