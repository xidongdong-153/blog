import type { AiAssetLibraryItem } from '@/lib/ai-assets'
import Image from 'next/image'
import { formatDate } from '@/lib/date'
import { cn } from '@/lib/utils'
import { StatusPill } from '../ui/status-pill'

const MEDIA_TYPE_LABELS: Record<AiAssetLibraryItem['mediaType'], string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
}

export function ImageLibraryCard({
  image,
  active = false,
  onOpen,
}: {
  image: AiAssetLibraryItem
  active?: boolean
  onOpen: (image: AiAssetLibraryItem, trigger: HTMLButtonElement) => void
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={(event) => onOpen(image, event.currentTarget)}
        aria-label={`查看图片：${image.alt}`}
        className={cn(
          'group/card block w-full min-w-0 cursor-pointer rounded-xl border bg-card p-2.5 text-left transition-colors duration-(--ui-duration) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none',
          active ? 'border-primary/60 ring-2 ring-primary/20' : 'border-hair hover:border-primary/40',
        )}
      >
        <span className="relative block aspect-4/3 overflow-hidden rounded-lg border border-hair bg-muted/35">
          <Image
            src={image.previewUrl}
            alt=""
            fill
            unoptimized
            loading="lazy"
            sizes="(min-width: 1280px) 25vw, (min-width: 640px) 33vw, 50vw"
            className="object-contain transition-transform duration-300 ease-out group-hover/card:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover/card:scale-100"
          />
        </span>
        <span className="mt-2.5 block truncate text-sm font-medium text-foreground">{image.alt}</span>
        <span className="mt-1.5 flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 font-mono text-xs tabular-nums text-muted-foreground">
            <span>{MEDIA_TYPE_LABELS[image.mediaType]}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={image.createdAt} className="truncate">
              {formatDate(image.createdAt)}
            </time>
          </span>
          <StatusPill tone={image.shared ? 'primary' : 'muted'} className="shrink-0">
            {image.shared ? '已公开' : '仅自己'}
          </StatusPill>
        </span>
      </button>
    </li>
  )
}
