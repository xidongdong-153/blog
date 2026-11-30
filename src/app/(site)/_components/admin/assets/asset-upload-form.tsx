'use client'

import type { FormEvent } from 'react'
import { useState } from 'react'
import { AI_ASSET_TYPES, MAX_AI_IMAGE_UPLOAD_BYTES } from '@/lib/ai-assets'
import { MAX_AI_IMAGE_ALT_LENGTH } from '@/lib/ai-images'
import { aiRequest } from '../ai/ai-request'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

export function AssetUploadForm({ onUploaded }: { onUploaded: () => void }) {
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (uploading) return
    setError('')
    const form = new FormData(event.currentTarget)
    const file = form.get('file')
    if (!(file instanceof File) || !file.size || file.size > MAX_AI_IMAGE_UPLOAD_BYTES) {
      setError('请选择不超过 12 MiB 的图片。')
      return
    }
    setUploading(true)
    try {
      await aiRequest('/assets', 'POST', form)
      onUploaded()
    } catch (error) {
      setError(error instanceof Error ? error.message : '上传图片失败。')
    } finally {
      setUploading(false)
    }
  }

  return (
    <form
      id="asset-upload"
      onSubmit={(event) => void upload(event)}
      className="grid gap-3 rounded-xl border border-hair bg-card/88 p-4"
    >
      <input type="hidden" name="type" value="image" />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">
          图片文件
          <Input
            name="file"
            type="file"
            accept={AI_ASSET_TYPES.image.mediaTypes.join(',')}
            aria-describedby="asset-upload-limits"
            required
            disabled={uploading}
          />
          <span id="asset-upload-limits" className="text-xs font-normal text-muted-foreground">
            PNG、JPEG 或 WebP，最多 12 MiB
          </span>
        </label>
        <label className="grid content-start gap-1.5 text-sm font-medium">
          图片描述
          <Input name="alt" maxLength={MAX_AI_IMAGE_ALT_LENGTH} required disabled={uploading} />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="sm" pending={uploading} className="justify-self-start">
        添加到素材库
      </Button>
    </form>
  )
}
