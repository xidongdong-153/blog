import type { AiImageLibraryItem } from '@/lib/ai-images'
import Image from 'next/image'
import { formatDate } from '@/lib/date'

const MEDIA_TYPE_LABELS: Record<AiImageLibraryItem['mediaType'], string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
}

/** 图片库网格卡片：缩略图、描述与公开状态，点击交给上层打开详情浮层。 */
export function ImageLibraryCard({
  image,
  onOpen,
}: {
  image: AiImageLibraryItem
  onOpen: (image: AiImageLibraryItem, trigger: HTMLButtonElement) => void
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={(event) => onOpen(image, event.currentTarget)}
        aria-label={`查看图片：${image.alt}`}
        className="group/card block w-full min-w-0 cursor-pointer rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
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
        <span className="mt-2 block truncate text-sm text-foreground">{image.alt}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 font-mono text-xs tabular-nums text-muted-foreground">
          <span>{MEDIA_TYPE_LABELS[image.mediaType]}</span>
          <span aria-hidden="true">·</span>
          <span>{formatDate(image.createdAt)}</span>
          <span aria-hidden="true">·</span>
          <span className={image.shared ? 'text-primary' : undefined}>{image.shared ? '公开' : '仅自己'}</span>
        </span>
      </button>
    </li>
  )
}
