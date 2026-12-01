'use client'

/* eslint-disable next/no-img-element */
import type { PostDocument } from '@/lib/posts'
import { ChevronDown, PanelRightClose, Plus, WandSparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BLOG_CATEGORY_LABELS } from '@/lib/blog-meta'
import { isMediaUrl, postSlugSchema } from '@/lib/posts'
import { sanitizeCssColor } from '@/lib/utils'
import { AiImagePicker } from '../ai/ai-image-picker'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { DatePicker } from '../ui/date-picker'
import { FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { StatusPill } from '../ui/status-pill'
import { Switch } from '../ui/switch'

const HERO_COLOR_PRESETS = [
  { label: '默认松烟', value: '' },
  { label: '松烟墨青', value: '#2d6a5c' },
  { label: '远山青', value: '#659eb9' },
  { label: '暖赭石', value: '#b8764b' },
  { label: '秋香茶', value: '#8b7d4b' },
  { label: '暮云紫', value: '#7b6d8d' },
]

function expandHexColor(value: string | null): string {
  if (!value) return '#2d6a5c'
  if (/^#[0-9a-f]{6}$/i.test(value)) return value
  if (/^#[0-9a-f]{3}$/i.test(value)) {
    const [, r, g, b] = value
    return `#${r}${r}${g}${g}${b}${b}`
  }
  return '#2d6a5c'
}

function suggestSlugFromTitle(title: string, date?: string): string {
  const ascii = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036F]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 128)
    .replace(/-+$/g, '')

  if (ascii && postSlugSchema.safeParse(ascii).success) return ascii

  const trimmed = title.trim()
  if (!trimmed) return ''

  let hash = 0x811c9dc5
  for (let i = 0; i < trimmed.length; i += 1) {
    hash ^= trimmed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  const suffix = (hash >>> 0).toString(36)
  const datePrefix = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date.replace(/-/g, '')}-` : ''
  return `post-${datePrefix}${suffix}`
}

/** 文章属性侧边检查器，按使用频率分层收纳地址、分类标签、日期、视觉与 AI 选项。 */
export function PostPropertiesPanel({
  slug,
  slugLocked,
  document: doc,
  availableTags = [],
  busy,
  focusTargetRequest,
  onSlugChange,
  onDocumentChange,
  onTagsTextChange,
  onClose,
}: {
  slug: string
  slugLocked: boolean
  document: PostDocument
  tagsText?: string
  availableTags?: string[]
  busy: boolean
  focusTargetRequest?: { targetId: string; nonce: number } | null
  onSlugChange: (value: string) => void
  onDocumentChange: <K extends keyof PostDocument>(field: K, value: PostDocument[K]) => void
  onTagsTextChange: (value: string) => void
  onClose: () => void
}) {
  const [failedThumb, setFailedThumb] = useState('')
  const [tagDraft, setTagDraft] = useState('')
  const [visualOpen, setVisualOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const isComposingRef = useRef(false)

  useEffect(() => {
    if (!focusTargetRequest) return
    if (focusTargetRequest.targetId === 'post-cover' || focusTargetRequest.targetId === 'post-color') {
      setVisualOpen(true)
    } else if (
      focusTargetRequest.targetId === 'post-ai-generated' ||
      focusTargetRequest.targetId === 'post-disable-summary'
    ) {
      setAdvancedOpen(true)
    }
  }, [focusTargetRequest])

  const trimmedCover = doc.heroImage.trim()
  const canShowCover = Boolean(trimmedCover && isMediaUrl(trimmedCover) && failedThumb !== trimmedCover)
  const safeHex = sanitizeCssColor(doc.heroColor)
  const pickerHex = expandHexColor(safeHex)
  const slugInvalid = Boolean(slug.trim() && !postSlugSchema.safeParse(slug).success)
  const enabledAiCount = (doc.aiGenerated ? 1 : 0) + (doc.disableAiSummary ? 1 : 0)

  const unselectedTags = useMemo(() => {
    const selected = new Set(doc.tags)
    const remaining = availableTags.filter((tag) => !selected.has(tag))
    const q = tagDraft.trim().toLowerCase()
    if (!q) return remaining
    return remaining.filter((tag) => tag.toLowerCase().includes(q))
  }, [availableTags, doc.tags, tagDraft])

  function updateTags(nextTags: string[]) {
    const unique = [...new Set(nextTags.map((tag) => tag.trim().slice(0, 60)).filter(Boolean))].slice(0, 30)
    onDocumentChange('tags', unique)
    onTagsTextChange(unique.join(', '))
  }

  function commitTagDraft(raw = tagDraft) {
    const parsed = raw
      .split(/[,，]/)
      .map((tag) => tag.trim().slice(0, 60))
      .filter(Boolean)
    if (parsed.length > 0) {
      updateTags([...doc.tags, ...parsed])
    }
    setTagDraft('')
  }

  return (
    <div className="flex flex-col rounded-xl border border-hair bg-card p-5 font-sans">
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-hair pb-3">
        <span className="text-xs font-semibold tracking-wide text-foreground">文章属性</span>
        <Button variant="ghost" size="icon-sm" aria-label="收起文章属性" onClick={onClose}>
          <PanelRightClose className="hidden xl:block" aria-hidden="true" />
          <X className="xl:hidden" aria-hidden="true" />
        </Button>
      </div>

      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-5">
        {/* 1. 核心发布 */}
        <div className="flex flex-col gap-4">
          <FormField
            label="文章地址"
            htmlFor="post-slug"
            required
            locked={slugLocked}
            error={slugInvalid ? '仅支持小写字母、数字和连字符（如 my-first-post）' : undefined}
            hint={
              <span className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] break-all">
                <span>
                  /blog/{slug || '…'} · {slugLocked ? '发布后地址固定' : '小写字母、数字和连字符'}
                </span>
                {!slugLocked && (
                  <button
                    type="button"
                    disabled={busy || !doc.title.trim()}
                    onClick={() => {
                      const suggested = suggestSlugFromTitle(doc.title, doc.date)
                      if (suggested) onSlugChange(suggested)
                    }}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-sans text-[11px] font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <WandSparkles className="size-3" aria-hidden="true" />
                    从标题建议
                  </button>
                )}
              </span>
            }
          >
            <Input
              id="post-slug"
              value={slug}
              maxLength={128}
              required
              disabled={slugLocked || busy}
              aria-invalid={slugInvalid || undefined}
              onChange={(event) => onSlugChange(event.target.value)}
              placeholder="my-first-post"
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              className="font-mono text-xs"
            />
          </FormField>

          <FormField label="分类" htmlFor="post-category">
            <Select
              value={doc.category}
              disabled={busy}
              onValueChange={(value) => onDocumentChange('category', value as PostDocument['category'])}
            >
              <SelectTrigger id="post-category" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(BLOG_CATEGORY_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField
            label="标签"
            htmlFor="post-tags"
            hint={doc.tags.length >= 30 ? '已达到 30 个标签上限' : '输入标签后按回车或逗号添加，支持从已有标签点击加入'}
          >
            <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-hair bg-muted/45 px-2.5 py-2 transition-[background-color,border-color,box-shadow] focus-within:border-primary focus-within:bg-card/90 focus-within:ring-2 focus-within:ring-primary/20">
              {doc.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-hair bg-card px-2 py-0.5 font-mono text-xs text-foreground"
                >
                  <span className="truncate">#{tag}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => updateTags(doc.tags.filter((item) => item !== tag))}
                    aria-label={`移除标签 ${tag}`}
                    className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              ))}
              <input
                id="post-tags"
                type="text"
                value={tagDraft}
                maxLength={120}
                disabled={busy || doc.tags.length >= 30}
                placeholder={doc.tags.length === 0 ? '输入标签，回车或逗号确认…' : '添加标签…'}
                className="min-w-[7rem] flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
                onCompositionStart={() => {
                  isComposingRef.current = true
                }}
                onCompositionEnd={() => {
                  isComposingRef.current = false
                }}
                onChange={(event) => {
                  const val = event.target.value
                  if (!isComposingRef.current && /[,，]/.test(val)) {
                    commitTagDraft(val)
                  } else {
                    setTagDraft(val)
                  }
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || isComposingRef.current) return
                  if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
                    event.preventDefault()
                    commitTagDraft()
                  } else if (event.key === 'Backspace' && !tagDraft && doc.tags.length > 0) {
                    event.preventDefault()
                    updateTags(doc.tags.slice(0, -1))
                  }
                }}
                onBlur={() => {
                  if (tagDraft.trim()) commitTagDraft()
                }}
              />
            </div>

            {unselectedTags.length > 0 && (
              <div className="space-y-1.5 pt-1.5">
                <span className="block text-[11px] text-muted-foreground">已有标签（点击添加）</span>
                <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                  {unselectedTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      disabled={busy || doc.tags.length >= 30}
                      onClick={() => updateTags([...doc.tags, tag])}
                      className="inline-flex cursor-pointer items-center gap-0.5 rounded-md border border-hair bg-background/70 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus className="size-2.5" aria-hidden="true" />
                      <span>{tag}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </FormField>

          <FormField label="文章日期" htmlFor="post-date" required>
            <DatePicker
              id="post-date"
              value={doc.date}
              required
              disabled={busy}
              onValueChange={(value) => onDocumentChange('date', value)}
            />
          </FormField>

          <FormField label="内容更新日期" htmlFor="post-updated-date">
            <DatePicker
              id="post-updated-date"
              value={doc.updatedDate}
              disabled={busy}
              onValueChange={(value) => onDocumentChange('updatedDate', value)}
            />
          </FormField>
        </div>

        {/* 2. 视觉与封面（默认折叠） */}
        <Collapsible open={visualOpen} onOpenChange={setVisualOpen} className="border-t border-hair pt-3.5">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md py-1 text-left text-xs font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span>视觉与封面</span>
              <span className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-normal text-muted-foreground">
                  {trimmedCover ? '已设封面' : '无封面'}
                </span>
                <span
                  aria-hidden="true"
                  title={safeHex || '默认松烟'}
                  className="size-3 shrink-0 rounded-full border border-hair"
                  style={{ backgroundColor: safeHex || '#2d6a5c' }}
                />
                <ChevronDown
                  aria-hidden="true"
                  className={`size-4 text-muted-foreground transition-transform duration-150 ${visualOpen ? 'rotate-180' : ''}`}
                />
              </span>
            </button>
          </CollapsibleTrigger>

          <CollapsibleContent className="pt-3">
            <div className="flex flex-col gap-4">
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="post-cover" className="text-xs font-medium text-foreground">
                    封面 URL
                  </label>
                  <AiImagePicker
                    label="从素材库选择封面"
                    disabled={busy}
                    onPick={(_image, url) => onDocumentChange('heroImage', url)}
                  >
                    <Button size="sm" variant="link" disabled={busy} className="h-auto p-0 text-xs">
                      从素材库选择
                    </Button>
                  </AiImagePicker>
                </div>
                <Input
                  id="post-cover"
                  value={doc.heroImage}
                  maxLength={2048}
                  onChange={(event) => onDocumentChange('heroImage', event.target.value)}
                  placeholder="https:// 或 /images/…"
                  className="font-mono text-xs"
                />
                {trimmedCover && (
                  <div className="mt-1 overflow-hidden rounded-lg border border-hair bg-muted/30">
                    {canShowCover ? (
                      <img
                        src={trimmedCover}
                        alt="封面预览"
                        className="aspect-video w-full object-cover"
                        onError={() => setFailedThumb(trimmedCover)}
                      />
                    ) : (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-muted-foreground">
                        <span>封面图片暂不可加载，请检查路径</span>
                        {isMediaUrl(trimmedCover) && (
                          <button
                            type="button"
                            onClick={() => setFailedThumb('')}
                            className="cursor-pointer font-mono text-primary underline-offset-4 hover:underline"
                          >
                            重试
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex min-w-0 flex-col gap-2">
                <label htmlFor="post-color" className="text-xs font-medium text-foreground">
                  主题色
                </label>
                <div className="flex items-center gap-2">
                  <label className="relative flex size-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-hair bg-muted/45">
                    <span className="sr-only">拾取主题色</span>
                    <input
                      type="color"
                      value={pickerHex}
                      disabled={busy}
                      onChange={(event) => onDocumentChange('heroColor', event.target.value)}
                      className="absolute inset-0 size-full cursor-pointer opacity-0"
                    />
                    <span className="size-5 rounded-sm border border-hair" style={{ backgroundColor: pickerHex }} />
                  </label>
                  <Input
                    id="post-color"
                    value={doc.heroColor}
                    maxLength={7}
                    onChange={(event) => onDocumentChange('heroColor', event.target.value)}
                    placeholder="#6fa996"
                    className="font-mono text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="预设主题色">
                  {HERO_COLOR_PRESETS.map((preset) => {
                    const selected = doc.heroColor.toLowerCase() === preset.value.toLowerCase()
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        disabled={busy}
                        title={preset.label}
                        aria-label={preset.label}
                        aria-pressed={selected}
                        onClick={() => onDocumentChange('heroColor', preset.value)}
                        className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 font-mono text-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                          selected
                            ? 'border-primary bg-primary/10 text-foreground'
                            : 'border-hair bg-background/60 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {preset.value && (
                          <span
                            aria-hidden="true"
                            className="size-2.5 rounded-full border border-hair"
                            style={{ backgroundColor: preset.value }}
                          />
                        )}
                        <span>{preset.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>

        {/* 3. AI 与高级选项（默认折叠） */}
        <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen} className="border-t border-hair pt-3.5">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md py-1 text-left text-xs font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span>AI 与高级选项</span>
              <span className="flex items-center gap-2">
                {enabledAiCount > 0 ? (
                  <StatusPill tone="primary">{enabledAiCount} 项开启</StatusPill>
                ) : (
                  <span className="font-mono text-[11px] font-normal text-muted-foreground tabular-nums">0 项开启</span>
                )}
                <ChevronDown
                  aria-hidden="true"
                  className={`size-4 text-muted-foreground transition-transform duration-150 ${advancedOpen ? 'rotate-180' : ''}`}
                />
              </span>
            </button>
          </CollapsibleTrigger>

          <CollapsibleContent className="pt-2">
            <div className="flex flex-col divide-y divide-hair">
              <label
                htmlFor="post-ai-generated"
                className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-xs text-foreground"
              >
                <span>AI 生成</span>
                <Switch
                  id="post-ai-generated"
                  disabled={busy}
                  checked={doc.aiGenerated}
                  onCheckedChange={(checked) => onDocumentChange('aiGenerated', checked)}
                />
              </label>
              <label
                htmlFor="post-disable-summary"
                className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-xs text-foreground"
              >
                <span>关闭 AI 摘要</span>
                <Switch
                  id="post-disable-summary"
                  disabled={busy}
                  checked={doc.disableAiSummary}
                  onCheckedChange={(checked) => onDocumentChange('disableAiSummary', checked)}
                />
              </label>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </fieldset>
    </div>
  )
}
