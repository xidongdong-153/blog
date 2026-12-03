import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

export function AiCatalogSearch({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="relative min-w-0">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        className="h-11 pl-9"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
        }}
      />
    </div>
  )
}

export function AiCatalogPagination({
  page,
  pageCount,
  onChange,
}: {
  page: number
  pageCount: number
  onChange: (page: number) => void
}) {
  if (pageCount < 2) return null
  return (
    <div className="flex items-center justify-between gap-2 border-t border-hair pt-1.5">
      <span aria-live="polite" className="text-xs text-muted-foreground tabular-nums">
        第 {page + 1} / {pageCount} 页
      </span>
      <div className="flex">
        <Button
          variant="ghost"
          size="icon"
          aria-label="上一页"
          disabled={page === 0}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="下一页"
          disabled={page + 1 === pageCount}
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}
