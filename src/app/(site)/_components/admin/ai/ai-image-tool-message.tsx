'use client'

import type { ArticleAgentMessage } from '@/lib/ai-article-agent'
import type { AiImageAsset } from '@/lib/assets'
import { Download, ImageIcon } from 'lucide-react'
import Image from 'next/image'
import { useState } from 'react'
import { aiImageAssetSchema, imageMarkdown } from '@/lib/assets'
import { AI_IMAGE_FILE_EXTENSIONS } from '@/lib/image-media'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { getAiChatError } from './ai-chat-errors'
import { shareAiImage } from './ai-request'

export interface DraftImages {
  cover?: AiImageAsset
  illustrations: AiImageAsset[]
}

export type DraftImagePlacement = 'cover' | 'illustration'

type ImagePart = Extract<ArticleAgentMessage['parts'][number], { type: 'tool-generate-image' }>

export function AiImageToolMessage({
  part,
  active,
  draftTargets,
  draftImages,
  onToggle,
  onOpenImages,
}: {
  part: ImagePart
  active: boolean
  draftTargets: { key: string; title: string }[]
  draftImages: Record<string, DraftImages>
  onToggle: (key: string, image: AiImageAsset, placement: DraftImagePlacement) => void
  onOpenImages: () => void
}) {
  const [selectedDraft, setSelectedDraft] = useState('')
  const [copying, setCopying] = useState(false)
  const [notice, setNotice] = useState('')
  const [manualCopy, setManualCopy] = useState('')
  const target =
    draftTargets.length === 1 ? draftTargets[0].key : draftTargets.find(({ key }) => key === selectedDraft)?.key
  const attached = target ? draftImages[target] : undefined
  const ready = part.state === 'output-available' && !part.preliminary
  const result = ready ? aiImageAssetSchema.safeParse(part.output) : null
  const image = result?.success ? result.data : null
  const failed = part.state === 'output-error' ? getAiChatError(part.errorText) : null
  const hasCover = image && attached?.cover?.assetId === image.assetId
  const hasIllustration = image && attached?.illustrations.some((item) => item.assetId === image.assetId)

  async function copy(asset: AiImageAsset, markdown: boolean) {
    setCopying(true)
    setManualCopy('')
    setNotice('')
    try {
      const { url } = await shareAiImage(asset.assetId)
      const address = new URL(url, window.location.origin).href
      const text = markdown ? imageMarkdown(asset, address) : address
      try {
        await navigator.clipboard.writeText(text)
        setNotice(markdown ? '已复制 Markdown 插图。' : '已复制公开图片地址。')
      } catch {
        setManualCopy(text)
        setNotice('地址已就绪，请手动复制。')
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '生成公开地址失败，请重试。')
    } finally {
      setCopying(false)
    }
  }

  return (
    <section aria-label="生成图片" className="grid min-w-0 gap-3 rounded-xl border border-hair bg-card p-3 sm:p-4">
      {image ? (
        <>
          <a
            href={image.previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`查看原图，${image.alt}`}
            className="relative block aspect-4/3 overflow-hidden rounded-md bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Image src={image.previewUrl} alt={image.alt} fill unoptimized className="object-contain" />
          </a>
          <div className="flex flex-wrap items-center gap-1">
            <Button asChild size="sm" variant="ghost">
              <a href={image.previewUrl} download={`${image.assetId}.${AI_IMAGE_FILE_EXTENSIONS.get(image.mediaType)}`}>
                <Download aria-hidden="true" />
                下载
              </a>
            </Button>
            <Button size="sm" variant="ghost" disabled={copying} onClick={() => void copy(image, false)}>
              复制公开地址
            </Button>
            <Button size="sm" variant="ghost" disabled={copying} onClick={() => void copy(image, true)}>
              复制公开 Markdown
            </Button>
          </div>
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
          {draftTargets.length > 0 && (
            <div className="grid gap-2 border-t border-hair pt-3">
              {draftTargets.length > 1 ? (
                <Select value={target ?? ''} onValueChange={setSelectedDraft}>
                  <SelectTrigger aria-label="选择要配图的初稿" className="w-full min-w-0">
                    <SelectValue placeholder="选择要配图的初稿" />
                  </SelectTrigger>
                  <SelectContent>
                    {draftTargets.map((draft) => (
                      <SelectItem key={draft.key} value={draft.key}>
                        {draft.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="text-sm font-medium wrap-anywhere">{draftTargets[0].title}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  aria-pressed={Boolean(hasCover)}
                  disabled={!target}
                  onClick={() => target && onToggle(target, image, 'cover')}
                >
                  {hasCover ? '取消封面' : '用作封面'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  aria-pressed={Boolean(hasIllustration)}
                  disabled={!target}
                  onClick={() => target && onToggle(target, image, 'illustration')}
                >
                  {hasIllustration ? '移除正文插图' : '添加到正文末尾'}
                </Button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
          <ImageIcon aria-hidden="true" className="size-4 shrink-0" />
          <span>
            {failed?.message ??
              (ready
                ? '图片引用无效，请重新生成。'
                : part.state === 'output-denied'
                  ? '生图调用被拒绝。'
                  : active
                    ? '正在生成图片…'
                    : '生图已中断。')}
          </span>
          {failed?.code &&
            ['AI_IMAGE_CONFIG_REQUIRED', 'AI_IMAGE_CONFIG_INVALID', 'AI_IMAGE_GENERATION_FAILED'].includes(
              failed.code,
            ) && (
              <Button variant="link" size="sm" onClick={onOpenImages}>
                检查图片模型配置
              </Button>
            )}
        </div>
      )}
      {part.input?.prompt && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">查看生图提示词</summary>
          <p className="mt-2 whitespace-pre-wrap wrap-anywhere">{part.input.prompt}</p>
        </details>
      )}
    </section>
  )
}
