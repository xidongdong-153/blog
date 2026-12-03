import { ChevronDown, ChevronUp, Download } from 'lucide-react'
import { useDeferredValue, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../ui/button'
import { AiCatalogPagination, AiCatalogSearch } from './ai-catalog-controls'

const PAGE_SIZE = 10_000

// 相邻页共享同一个边界，避免把代理对拆到两页。
function pageBoundary(text: string, offset: number) {
  const code = text.charCodeAt(offset)
  const previous = text.charCodeAt(offset - 1)
  return code >= 0xdc00 && code <= 0xdfff && previous >= 0xd800 && previous <= 0xdbff ? offset + 1 : offset
}

function downloadText(text: string, filename: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 按页渲染文本，全文仍可查找和下载。 */
export function AiTextResult({
  text,
  label,
  downloadName = 'mcp-output.txt',
}: {
  text: string
  label: string
  downloadName?: string
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [manualPage, setManualPage] = useState<number | null>(null)
  const [matchOffset, setMatchOffset] = useState<number | null>(null)
  const reader = useRef<HTMLPreElement>(null)
  const highlight = useRef<HTMLElement>(null)
  const needle = useDeferredValue(query)
  const firstMatch = useMemo(() => (needle ? text.indexOf(needle) : -1), [text, needle])
  const located = query === needle ? (matchOffset ?? firstMatch) : firstMatch
  const previousMatch = useMemo(
    () => (located > 0 ? text.lastIndexOf(needle, located - 1) : -1),
    [text, needle, located],
  )
  const nextMatch = useMemo(() => (located >= 0 ? text.indexOf(needle, located + 1) : -1), [text, needle, located])
  const pageCount = Math.ceil(text.length / PAGE_SIZE)
  const page = Math.min(Math.max(0, pageCount - 1), manualPage ?? (located >= 0 ? Math.floor(located / PAGE_SIZE) : 0))
  const start = pageBoundary(text, page * PAGE_SIZE)
  const end = pageBoundary(text, (page + 1) * PAGE_SIZE)
  const matchOnPage = located >= start && located < end
  const matchEnd = Math.min(end, located + needle.length)

  useLayoutEffect(() => {
    const element = reader.current
    if (!element) return
    const position = highlight.current?.offsetTop
    element.scrollTop = position === undefined ? 0 : Math.max(0, position - 20)
  }, [located, page, needle])

  function goToMatch(offset: number) {
    setMatchOffset(offset)
    setManualPage(null)
  }

  return (
    <div className="min-w-0 space-y-2.5">
      {pageCount > 1 ? (
        <div className="space-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-2">
            <div className="min-w-0 flex-1 basis-44">
              <AiCatalogSearch
                label="查找全文（区分大小写）"
                value={query}
                onChange={(value) => {
                  setQuery(value)
                  setManualPage(null)
                  setMatchOffset(null)
                }}
              />
            </div>
            <div className="flex items-center">
              <Button
                variant="ghost"
                size="icon"
                aria-label="查找上一个匹配"
                aria-controls={id}
                disabled={previousMatch < 0 || needle !== query}
                onClick={() => goToMatch(previousMatch)}
              >
                <ChevronUp aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="查找下一个匹配"
                aria-controls={id}
                disabled={nextMatch < 0 || needle !== query}
                onClick={() => goToMatch(nextMatch)}
              >
                <ChevronDown aria-hidden="true" />
              </Button>
              <Button variant="outline" size="sm" className="min-h-11" onClick={() => downloadText(text, downloadName)}>
                <Download aria-hidden="true" /> 下载全文
              </Button>
            </div>
          </div>
          {needle ? (
            <p role="status" className="text-xs text-muted-foreground">
              {located >= 0 ? '已找到匹配。' : '没有匹配的内容。'}
            </p>
          ) : null}
        </div>
      ) : null}
      <pre
        id={id}
        ref={reader}
        role="region"
        tabIndex={0}
        aria-label={label}
        className="relative max-h-96 overflow-auto rounded-md border border-hair bg-muted/40 px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {matchOnPage ? (
          <>
            {text.slice(start, located)}
            <mark ref={highlight} className="bg-primary/20 text-foreground">
              {text.slice(located, matchEnd)}
            </mark>
            {text.slice(matchEnd, end)}
          </>
        ) : (
          text.slice(start, end)
        )}
      </pre>
      <AiCatalogPagination page={page} pageCount={pageCount} onChange={setManualPage} />
    </div>
  )
}
