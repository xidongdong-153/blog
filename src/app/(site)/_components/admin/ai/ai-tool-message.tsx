'use client'

import type { DraftImages } from './ai-image-tool-message'
import type { ArticleAgentMessage, ArticleToolDto } from '@/lib/ai-article-agent'
import type { GeneratedPostDraft } from '@/lib/post-draft'
import { ArrowRight, Check, ChevronDown, FileText, Sparkles, Wrench } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { BLOG_CATEGORY_LABELS, calculateReadingTime } from '@/lib/blog-meta'
import { generatedPostDraftSchema } from '@/lib/post-draft'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { ShinyText } from '../ui/shiny-text'
import { StarBorder } from '../ui/star-border'
import { StatusPill } from '../ui/status-pill'
import { getAiChatError } from './ai-chat-errors'

export interface DraftSaveState {
  slug: string
  status: 'idle' | 'saving' | 'saved' | 'error' | 'unknown'
  postId?: string
  error?: string
}

type ToolPart = Extract<ArticleAgentMessage['parts'][number], { type: 'tool-article-summary' | 'tool-post-draft' }>

/** 展示工具执行状态与结构化产物卡片，仅校验通过的初稿允许保存。 */
export function AiToolMessage({
  part,
  tools,
  active,
  images,
  saveState,
  onSlugChange,
  onSave,
}: {
  part: ToolPart
  tools: ArticleToolDto[]
  active: boolean
  images?: DraftImages
  saveState?: DraftSaveState
  onSlugChange: (slug: string) => void
  onSave: (draft: GeneratedPostDraft, slug: string) => void
}) {
  const toolId = part.type === 'tool-post-draft' ? 'post-draft' : 'article-summary'
  const tool = tools.find((item) => item.id === toolId)
  const toolName = tool?.name ?? (toolId === 'post-draft' ? '文章初稿' : '文章摘要')
  const succeeded = part.state === 'output-available' && !part.preliminary
  const failed = part.state === 'output-error' || part.state === 'output-denied'
  const pending = !succeeded && !failed
  const isRunning = pending && active
  const parsedDraft =
    part.type === 'tool-post-draft' && succeeded ? generatedPostDraftSchema.safeParse(part.output.draft) : null
  const draft = parsedDraft?.success ? parsedDraft.data : null
  const summary =
    part.type === 'tool-article-summary' && succeeded && typeof part.output.summary === 'string'
      ? part.output.summary.trim()
      : ''
  const summarySaved = part.type === 'tool-article-summary' && succeeded && part.output.saved
  const invalidOutput = succeeded && !(draft || summary)
  const status =
    failed || invalidOutput
      ? '失败'
      : succeeded
        ? '已完成'
        : active
          ? part.state === 'input-streaming'
            ? '准备参数'
            : '生成中'
          : '已中断'
  const statusTone = failed || invalidOutput ? 'error' : succeeded ? 'ok' : active ? 'primary' : 'muted'
  const input = part.input
    ? 'overview' in part.input
      ? part.input.overview
      : 'content' in part.input
        ? part.input.content
        : ''
    : ''

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* 工具执行过程 */}
      <StarBorder active={isRunning} contentClassName="p-3 sm:p-3.5">
        <Collapsible defaultOpen={toolId === 'article-summary' || failed || invalidOutput}>
          <CollapsibleTrigger asChild>
            <Button
              variant="ghost"
              className="group h-auto min-h-9 w-full justify-between gap-3 px-1 py-1 text-left whitespace-normal hover:bg-transparent"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Wrench aria-hidden="true" className="size-4 shrink-0 text-primary" />
                <span className="text-sm font-medium text-foreground">{toolName}</span>
                <StatusPill tone={statusTone} dot>
                  {status}
                </StatusPill>
                {isRunning && (
                  <ShinyText className="text-xs">
                    {part.state === 'input-streaming' ? '正在整理输入内容…' : `正在生成${toolName}…`}
                  </ShinyText>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                <span>详情</span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 transition-transform duration-(--ui-duration) group-data-[state=open]:rotate-180"
                />
              </div>
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-2 flex flex-col gap-3 border-t border-hair pt-3">
              <div className="min-w-0 rounded-md border border-hair bg-muted/35 p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">输入内容</span>
                  {input && (
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">{input.length} 字</span>
                  )}
                </div>
                <p className="max-h-52 overflow-y-auto text-sm leading-relaxed break-words whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground">
                  {input || (isRunning ? <ShinyText>正在接收输入…</ShinyText> : '无输入内容')}
                </p>
              </div>
              <div className="min-w-0 rounded-md border border-hair bg-muted/35 p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">输出结果</span>
                  {draft && (
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {calculateReadingTime(draft.content)}
                    </span>
                  )}
                </div>
                {draft ? (
                  <p className="max-h-80 overflow-y-auto font-mono text-xs leading-relaxed break-words whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground">
                    {draft.content}
                  </p>
                ) : summary ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Sparkles aria-hidden="true" className="size-3.5" />
                      <span>{summarySaved ? '已保存公开摘要' : '导读摘要'}</span>
                    </div>
                    <p className="text-sm leading-relaxed break-words whitespace-pre-wrap [overflow-wrap:anywhere] text-foreground">
                      {summary}
                    </p>
                  </div>
                ) : (
                  <p className={failed || invalidOutput ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                    {part.state === 'output-error' ? (
                      getAiChatError(part.errorText).message
                    ) : invalidOutput ? (
                      '结果格式无效，无法保存。请重新生成。'
                    ) : part.state === 'output-denied' ? (
                      '调用被拒绝。'
                    ) : pending && !active ? (
                      '本次调用未完成，没有可保存的结果。'
                    ) : (
                      <ShinyText>等待结果…</ShinyText>
                    )}
                  </p>
                )}
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </StarBorder>

      {/* 初稿产物卡片 */}
      {draft && (
        <div className="rounded-xl border border-hair bg-card p-4 sm:p-5">
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <StatusPill tone="muted">{BLOG_CATEGORY_LABELS[draft.category]}</StatusPill>
                {draft.tags.slice(0, 4).map((tag) => (
                  <span key={tag} className="text-xs break-all text-muted-foreground">
                    #{tag}
                  </span>
                ))}
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {calculateReadingTime(draft.content)}
              </span>
            </div>

            <div className="flex min-w-0 items-start gap-3">
              <FileText aria-hidden="true" className="mt-1 size-4 shrink-0 text-primary" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h3 className="text-base font-semibold tracking-tight break-words [overflow-wrap:anywhere] text-foreground">
                  {draft.title}
                </h3>
                <p className="text-sm leading-relaxed break-words [overflow-wrap:anywhere] text-muted-foreground">
                  {draft.description}
                </p>
              </div>
            </div>

            {images?.cover && (
              <figure className="grid gap-1.5">
                <div className="relative aspect-video overflow-hidden rounded-md border border-hair bg-muted/40">
                  <Image
                    src={images.cover.previewUrl}
                    alt={images.cover.alt}
                    fill
                    unoptimized
                    className="object-cover"
                  />
                </div>
                <figcaption className="text-xs text-muted-foreground">草稿封面 · 16∶9</figcaption>
              </figure>
            )}
            {Boolean(images?.illustrations.length) && (
              <p className="text-xs text-muted-foreground">
                正文末尾将插入 {images?.illustrations.length} 张图片，保存后可在编辑器调整位置。
              </p>
            )}
            <div className="border-t border-hair pt-3">
              {saveState?.status === 'saved' && saveState.postId ? (
                <Button asChild variant="outline" size="sm" className="self-start">
                  <Link href={`/admin/posts/${saveState.postId}/edit`}>
                    <Check aria-hidden="true" />
                    继续编辑草稿
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              ) : (
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    onSave(draft, saveState?.slug ?? draft.slug)
                  }}
                >
                  <div className="flex flex-col gap-2">
                    <label htmlFor={`draft-slug-${part.toolCallId}`} className="text-xs font-medium text-foreground">
                      文章地址
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex h-10 min-w-0 flex-1 items-center overflow-hidden rounded-md border border-hair bg-muted/45 transition-colors focus-within:border-primary focus-within:bg-card/90 focus-within:ring-2 focus-within:ring-primary/20">
                        <span className="flex h-full shrink-0 items-center border-r border-hair bg-muted/60 px-2.5 font-mono text-xs text-muted-foreground select-none">
                          /blog/
                        </span>
                        <input
                          id={`draft-slug-${part.toolCallId}`}
                          value={saveState?.slug ?? draft.slug}
                          required
                          maxLength={128}
                          pattern="[a-z0-9]+(-[a-z0-9]+)*"
                          aria-describedby={`draft-slug-hint-${part.toolCallId}`}
                          disabled={saveState?.status === 'saving' || saveState?.status === 'unknown'}
                          onChange={(event) => onSlugChange(event.target.value)}
                          className="h-full min-w-0 flex-1 bg-transparent px-3 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                        />
                      </div>
                      <Button
                        type="submit"
                        size="sm"
                        pending={saveState?.status === 'saving'}
                        disabled={saveState?.status === 'saving' || saveState?.status === 'unknown'}
                      >
                        保存为草稿并编辑
                        <ArrowRight aria-hidden="true" />
                      </Button>
                    </div>
                    <p id={`draft-slug-hint-${part.toolCallId}`} className="text-xs text-muted-foreground">
                      仅支持小写字母、数字和连字符；保存为草稿后不会自动公开发布。
                    </p>
                  </div>
                </form>
              )}
              {saveState?.error && (
                <AdminCallout tone="error" className="mt-3">
                  {saveState.error}
                </AdminCallout>
              )}
              {saveState?.status === 'unknown' && (
                <Button asChild variant="outline" size="sm" className="mt-2 self-start">
                  <Link href="/admin/posts" target="_blank" rel="noopener noreferrer">
                    前往文章列表核对
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
