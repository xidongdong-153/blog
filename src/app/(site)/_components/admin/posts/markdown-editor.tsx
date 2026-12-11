'use client'

import type { Editor } from '@tiptap/core'
import type { ReactNode, RefObject } from 'react'
import * as Toolbar from '@radix-ui/react-toolbar'
import { Node } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Text from '@tiptap/extension-text'
import { UndoRedo } from '@tiptap/extensions'
import { closeHistory } from '@tiptap/pm/history'
import { EditorContent, useEditor } from '@tiptap/react'
import {
  Bold,
  ChevronDown,
  Code,
  FileCode,
  Heading2,
  ImageIcon,
  Italic,
  Keyboard,
  Link2,
  List,
  ListOrdered,
  MessageSquareText,
  Minus,
  Quote,
  Redo2,
  Sigma,
  Undo2,
} from 'lucide-react'
import { useCallback, useEffect, useRef } from 'react'
import { imageMarkdown } from '@/lib/assets'
import { isHttpUrl } from '@/lib/link-cards'
import { cn } from '@/lib/utils'
import { AiImagePicker } from '../ai/ai-image-picker'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

export interface MarkdownSourceSnapshot {
  content: string
  /** 与字符串切片一致的 UTF-16 偏移，省略时代表整篇正文。 */
  range?: { from: number; to: number }
}

export interface MarkdownEditorHandle {
  jumpToOffset: (offset: number) => void
  focus: () => void
  captureSource: () => MarkdownSourceSnapshot | null
  replaceSource: (snapshot: MarkdownSourceSnapshot, replacement: string) => boolean
}

interface SnippetSpec {
  label: string
  before: string
  after: string
  block?: boolean
}

function insertSnippet(editor: Editor | null, before: string, after: string, block = false): boolean {
  if (!editor || !editor.isEditable || editor.view.composing) return false
  const { from, to } = editor.state.selection
  const selected = editor.state.doc.textBetween(from, to)
  const atLineStart = from <= 1 || editor.state.doc.textBetween(from - 1, from) === '\n'
  const prefix = block && before.startsWith('\n') && atLineStart ? before.slice(1) : before

  editor.view.dispatch(closeHistory(editor.state.tr))
  editor
    .chain()
    .focus()
    .insertContentAt({ from, to }, { type: 'text', text: prefix + selected + after })
    .setTextSelection({ from: from + prefix.length, to: from + prefix.length + selected.length })
    .run()
  editor.view.dispatch(closeHistory(editor.state.tr))
  return true
}

const MdxSource = Node.create({
  name: 'mdxSource',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  whitespace: 'pre',
  parseHTML: () => [{ tag: 'pre', preserveWhitespace: 'full' }],
  renderHTML: () => ['pre', { class: 'm-0 whitespace-pre-wrap break-words font-mono' }, ['code', {}, 0]],
  addKeyboardShortcuts() {
    const newline = () => {
      if (this.editor.view.composing) return true
      return this.editor.commands.insertContent({ type: 'text', text: '\n' })
    }
    const wrap = (before: string, after: string) => () => {
      if (this.editor.view.composing) return false
      return insertSnippet(this.editor, before, after)
    }
    return {
      Enter: newline,
      'Shift-Enter': newline,
      'Mod-Enter': newline,
      'Mod-b': wrap('**', '**'),
      'Mod-i': wrap('*', '*'),
      'Mod-e': wrap('\u0060', '\u0060'),
      'Mod-k': wrap('[', '](https://example.com)'),
    }
  },
})

const extensions = [Document.extend({ content: 'mdxSource' }), Text, MdxSource, UndoRedo]

function sourceDocument(value: string) {
  return {
    type: 'doc',
    content: [{ type: 'mdxSource', content: value ? [{ type: 'text', text: value }] : [] }],
  }
}

const HEADING_ITEMS: SnippetSpec[] = [
  { label: '二级标题 (##)', before: '\n## ', after: '', block: true },
  { label: '三级标题 (###)', before: '\n### ', after: '', block: true },
  { label: '四级标题 (####)', before: '\n#### ', after: '', block: true },
]

const INLINE_ITEMS: (SnippetSpec & { icon: typeof Bold; shortcut: string })[] = [
  { label: '粗体', shortcut: '⌘B', icon: Bold, before: '**', after: '**' },
  { label: '斜体', shortcut: '⌘I', icon: Italic, before: '*', after: '*' },
  { label: '行内代码', shortcut: '⌘E', icon: Code, before: '\u0060', after: '\u0060' },
  { label: '链接', shortcut: '⌘K', icon: Link2, before: '[', after: '](https://example.com)' },
]

const BLOCK_ITEMS: (SnippetSpec & { icon: typeof List })[] = [
  { label: '无序列表', icon: List, before: '\n- ', after: '', block: true },
  { label: '有序列表', icon: ListOrdered, before: '\n1. ', after: '', block: true },
  { label: '引用', icon: Quote, before: '\n> ', after: '', block: true },
  { label: '分割线', icon: Minus, before: '\n---\n', after: '', block: true },
]

const CODE_ITEMS: SnippetSpec[] = [
  { label: 'TypeScript (ts)', before: '\n\u0060\u0060\u0060ts\n', after: '\n\u0060\u0060\u0060\n', block: true },
  { label: 'TSX (tsx)', before: '\n\u0060\u0060\u0060tsx\n', after: '\n\u0060\u0060\u0060\n', block: true },
  { label: 'Bash / Shell', before: '\n\u0060\u0060\u0060bash\n', after: '\n\u0060\u0060\u0060\n', block: true },
  { label: 'JSON', before: '\n\u0060\u0060\u0060json\n', after: '\n\u0060\u0060\u0060\n', block: true },
  { label: 'SQL', before: '\n\u0060\u0060\u0060sql\n', after: '\n\u0060\u0060\u0060\n', block: true },
  {
    label: '带文件名代码块',
    before: '\n\u0060\u0060\u0060ts title="example.ts"\n',
    after: '\n\u0060\u0060\u0060\n',
    block: true,
  },
  {
    label: '带底部注释代码块',
    before: '\n\u0060\u0060\u0060ts title="example.ts" caption="代码说明"\n',
    after: '\n\u0060\u0060\u0060\n',
    block: true,
  },
]

const MATH_ITEMS: SnippetSpec[] = [
  { label: '行内公式 ($...$)', before: '$', after: '$' },
  { label: '块级公式 ($$...$$)', before: '\n$$\n', after: '\n$$\n', block: true },
]

const COMPONENT_ITEMS: SnippetSpec[] = [
  {
    label: '提示框 · 提示 (tip)',
    before: '\n<Callout type="tip" title="提示">\n\n',
    after: '\n\n</Callout>\n',
    block: true,
  },
  {
    label: '提示框 · 注意 (note)',
    before: '\n<Callout type="note" title="注意">\n\n',
    after: '\n\n</Callout>\n',
    block: true,
  },
  {
    label: '提示框 · 警告 (warning)',
    before: '\n<Callout type="warning" title="警告">\n\n',
    after: '\n\n</Callout>\n',
    block: true,
  },
  {
    label: '提示框 · 重要 (important)',
    before: '\n<Callout type="important" title="重要">\n\n',
    after: '\n\n</Callout>\n',
    block: true,
  },
  {
    label: '折叠块 (<Collapse>)',
    before: '\n<Collapse title="展开详情">\n\n',
    after: '\n\n</Collapse>\n',
    block: true,
  },
  {
    label: '图片（带底部注释）',
    before: '\n![图片描述](',
    after: 'https://example.com/image.png "图片注释")\n',
    block: true,
  },
  {
    label: '带注释表格 (<Figure>)',
    before: '\n<Figure caption="表格说明">\n\n| 列 1 | 列 2 |\n| --- | --- |\n| ',
    after: '内容 | 内容 |\n\n</Figure>\n',
    block: true,
  },
  {
    label: '链接卡片 (<LinkCard>)',
    before: '\n<LinkCard url="',
    after: '" />\n',
    block: true,
  },
]

const SHORTCUTS = [
  { keys: '⌘ / Ctrl + S', action: '保存草稿' },
  { keys: '⌘ / Ctrl + Shift + F', action: '专注写作' },
  { keys: '⌘ / Ctrl + Shift + K', action: '命令面板' },
  { keys: '⌘ / Ctrl + K', action: '插入链接' },
  { keys: '⌘ / Ctrl + B', action: '粗体' },
  { keys: '⌘ / Ctrl + I', action: '斜体' },
  { keys: '⌘ / Ctrl + E', action: '行内代码' },
]

function ToolbarTooltip({ label, disabled, children }: { label: string; disabled?: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={disabled ? 0 : undefined}
          className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-ring"
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent sideOffset={8}>{label}</TooltipContent>
    </Tooltip>
  )
}

/** 基于 Tiptap 纯源码块的 MDX 编辑器，支持题头同纸滚动、大纲定位与精简排版工具栏。 */
export function MarkdownEditor({
  value,
  onChange,
  disabled,
  scrollRef,
  headerSlot,
  contentClassName,
  editorHandleRef,
}: {
  value: string
  onChange: (value: string) => void
  disabled: boolean
  scrollRef?: RefObject<HTMLDivElement | null>
  focusMode?: boolean
  headerSlot?: ReactNode
  contentClassName?: string
  editorHandleRef?: RefObject<MarkdownEditorHandle | null>
}) {
  const internalScrollRef = useRef<HTMLDivElement | null>(null)

  const setScrollContainer = useCallback(
    (node: HTMLDivElement | null) => {
      internalScrollRef.current = node
      if (scrollRef) scrollRef.current = node
    },
    [scrollRef],
  )

  const editor = useEditor({
    extensions,
    content: sourceDocument(value),
    immediatelyRender: false,
    editable: !disabled,
    enableInputRules: false,
    enablePasteRules: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': 'MDX 正文',
        'aria-multiline': 'true',
        spellcheck: 'false',
        class:
          'min-h-[12rem] py-1 font-mono text-[14px] leading-[1.85] text-foreground caret-primary selection:bg-primary/20 outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-0',
      },
      handleDOMEvents: {
        keydown(view, event) {
          if ((event.isComposing || view.composing) && event.key === 'Enter') {
            event.preventDefault()
            return true
          }
          return false
        },
      },
      handlePaste(view, event) {
        if (!view.editable || !event.clipboardData) return false
        event.preventDefault()
        const pastedText = event.clipboardData.getData('text/plain')
        view.dispatch(view.state.tr.insertText(pastedText))
        const trimmed = pastedText.trim()
        if (trimmed && !/\s/.test(trimmed) && isHttpUrl(trimmed)) {
          void fetch('/api/admin/posts/link-previews/unfurl', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: trimmed }),
          }).catch(() => {})
        }
        return true
      },
    },
    onUpdate: ({ editor: instance }) => onChange(instance.state.doc.textContent),
  })

  useEffect(() => {
    if (editor && editor.state.doc.textContent !== value) {
      editor.commands.setContent(sourceDocument(value), { emitUpdate: false })
    }
  }, [editor, value])

  useEffect(() => {
    editor?.setEditable(!disabled)
  }, [editor, disabled])

  useEffect(() => {
    if (!editorHandleRef) return
    if (!editor) {
      editorHandleRef.current = null
      return
    }
    editorHandleRef.current = {
      captureSource: () => {
        if (editor.isDestroyed || editor.view.composing) return null
        const { doc, selection } = editor.state
        const content = doc.textContent
        const { from, to } = selection
        // 唯一的 mdxSource 节点从位置 1 开始，内部位置与 UTF-16 偏移一一对应。
        const range = from >= 1 && from < to && to <= content.length + 1 ? { from: from - 1, to: to - 1 } : undefined
        return { content, range }
      },
      replaceSource: (snapshot, replacement) => {
        if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return false
        const { doc, tr } = editor.state
        if (doc.textContent !== snapshot.content) return false
        const { from, to } = snapshot.range ?? { from: 0, to: snapshot.content.length }
        if (from < 0 || to > snapshot.content.length || from >= to) return false
        if (snapshot.content.slice(from, to) === replacement) return true
        editor.view.dispatch(closeHistory(tr.insertText(replacement, from + 1, to + 1)))
        editor.view.dispatch(closeHistory(editor.state.tr))
        return true
      },
      focus: () => {
        if (!editor.isDestroyed) editor.commands.focus('end')
      },
      jumpToOffset: (offset: number) => {
        if (editor.isDestroyed) return
        const maxPos = Math.max(1, editor.state.doc.content.size - 1)
        const docTextLength = editor.state.doc.textContent.length
        const clampedOffset = Math.max(0, Math.min(offset, docTextLength))
        const pmPos = Math.max(1, Math.min(clampedOffset + 1, maxPos))

        editor.chain().focus().setTextSelection(pmPos).run()

        window.requestAnimationFrame(() => {
          const container = internalScrollRef.current
          if (!container || editor.isDestroyed) return
          try {
            const coords = editor.view.coordsAtPos(pmPos)
            const containerRect = container.getBoundingClientRect()
            const relativeTop = coords.top - containerRect.top + container.scrollTop
            const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
            container.scrollTo({
              top: Math.max(0, relativeTop - 72),
              behavior: reducedMotion ? 'auto' : 'smooth',
            })
          } catch {
            // 坐标计算异常时保留已聚焦选区
          }
        })
      },
    }
    return () => {
      editorHandleRef.current = null
    }
  }, [editor, editorHandleRef])

  const toolbarDisabled = disabled || !editor

  return (
    <div data-mdx-editor="true" className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background">
      <Toolbar.Root
        aria-label="正文格式"
        className="flex min-h-10 shrink-0 flex-wrap items-center gap-0.5 border-b border-hair bg-muted/20 px-2 py-1 sm:px-3"
      >
        {/* 组 1：结构与行内格式 */}
        <DropdownMenu>
          <ToolbarTooltip label="标题级别" disabled={toolbarDisabled}>
            <DropdownMenuTrigger asChild>
              <Toolbar.Button asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="标题级别"
                  disabled={toolbarDisabled}
                  className="h-8 gap-1 px-2 text-muted-foreground hover:text-foreground"
                >
                  <Heading2 className="size-3.5" />
                  <ChevronDown className="size-3 opacity-60" />
                </Button>
              </Toolbar.Button>
            </DropdownMenuTrigger>
          </ToolbarTooltip>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel className="font-mono text-xs text-muted-foreground">标题</DropdownMenuLabel>
            {HEADING_ITEMS.map((item) => (
              <DropdownMenuItem
                key={item.label}
                onSelect={() => insertSnippet(editor, item.before, item.after, item.block)}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {INLINE_ITEMS.map(({ label, shortcut, icon: Icon, before, after }) => (
          <ToolbarTooltip key={label} label={`${label} (${shortcut})`} disabled={toolbarDisabled}>
            <Toolbar.Button asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={label}
                disabled={toolbarDisabled}
                onClick={() => insertSnippet(editor, before, after)}
                className="size-8 text-muted-foreground hover:text-foreground"
              >
                <Icon className="size-3.5" />
              </Button>
            </Toolbar.Button>
          </ToolbarTooltip>
        ))}

        <Toolbar.Separator className="mx-0.5 h-4 w-px shrink-0 bg-hair" />

        {/* 组 2：段落与插图 */}
        <ToolbarTooltip label="从素材库插入正文" disabled={toolbarDisabled}>
          <AiImagePicker
            label="从素材库插入正文"
            disabled={toolbarDisabled}
            onPick={(image) => {
              if (!editor?.isEditable) return
              editor.commands.setTextSelection(editor.state.selection.to)
              insertSnippet(editor, `\n\n${imageMarkdown(image)}\n\n`, '', true)
            }}
            focusAfterPick={() => editor?.commands.focus()}
          >
            <Toolbar.Button asChild>
              <Button
                variant="ghost"
                size="sm"
                disabled={toolbarDisabled}
                aria-label="从素材库插入正文"
                className="h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <ImageIcon className="size-3.5" aria-hidden="true" />
                <span>插图</span>
              </Button>
            </Toolbar.Button>
          </AiImagePicker>
        </ToolbarTooltip>

        {BLOCK_ITEMS.map(({ label, icon: Icon, before, after, block }) => (
          <ToolbarTooltip key={label} label={label} disabled={toolbarDisabled}>
            <Toolbar.Button asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={label}
                disabled={toolbarDisabled}
                onClick={() => insertSnippet(editor, before, after, block)}
                className="size-8 text-muted-foreground hover:text-foreground"
              >
                <Icon className="size-3.5" />
              </Button>
            </Toolbar.Button>
          </ToolbarTooltip>
        ))}

        <Toolbar.Separator className="mx-0.5 h-4 w-px shrink-0 bg-hair" />

        {/* 组 3：代码块、公式与 MDX 组件 */}
        <DropdownMenu>
          <ToolbarTooltip label="代码块" disabled={toolbarDisabled}>
            <DropdownMenuTrigger asChild>
              <Toolbar.Button asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="代码块模板"
                  disabled={toolbarDisabled}
                  className="h-8 gap-1 px-2 text-muted-foreground hover:text-foreground"
                >
                  <FileCode className="size-3.5" />
                  <ChevronDown className="size-3 opacity-60" />
                </Button>
              </Toolbar.Button>
            </DropdownMenuTrigger>
          </ToolbarTooltip>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel className="font-mono text-xs text-muted-foreground">代码块</DropdownMenuLabel>
            {CODE_ITEMS.map((item) => (
              <DropdownMenuItem
                key={item.label}
                onSelect={() => insertSnippet(editor, item.before, item.after, item.block)}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <ToolbarTooltip label="数学公式 (KaTeX)" disabled={toolbarDisabled}>
            <DropdownMenuTrigger asChild>
              <Toolbar.Button asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="数学公式"
                  disabled={toolbarDisabled}
                  className="h-8 gap-1 px-2 text-muted-foreground hover:text-foreground"
                >
                  <Sigma className="size-3.5" />
                  <ChevronDown className="size-3 opacity-60" />
                </Button>
              </Toolbar.Button>
            </DropdownMenuTrigger>
          </ToolbarTooltip>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel className="font-mono text-xs text-muted-foreground">KaTeX 公式</DropdownMenuLabel>
            {MATH_ITEMS.map((item) => (
              <DropdownMenuItem
                key={item.label}
                onSelect={() => insertSnippet(editor, item.before, item.after, item.block)}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <ToolbarTooltip label="插入 Callout / Collapse 组件" disabled={toolbarDisabled}>
            <DropdownMenuTrigger asChild>
              <Toolbar.Button asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="MDX 组件"
                  disabled={toolbarDisabled}
                  className="h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <MessageSquareText className="size-3.5" />
                  <span className="hidden sm:inline">组件</span>
                  <ChevronDown className="size-3 opacity-60" />
                </Button>
              </Toolbar.Button>
            </DropdownMenuTrigger>
          </ToolbarTooltip>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel className="font-mono text-xs text-muted-foreground">MDX 提示与折叠</DropdownMenuLabel>
            {COMPONENT_ITEMS.slice(0, 4).map((item) => (
              <DropdownMenuItem
                key={item.label}
                onSelect={() => insertSnippet(editor, item.before, item.after, item.block)}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            {COMPONENT_ITEMS.slice(4).map((item) => (
              <DropdownMenuItem
                key={item.label}
                onSelect={() => insertSnippet(editor, item.before, item.after, item.block)}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* 组 4：撤销、重做与快捷键参考 */}
        <div className="ml-auto flex shrink-0 items-center gap-0.5 pl-1">
          <Toolbar.Separator className="mr-1 h-4 w-px shrink-0 bg-hair" />

          <ToolbarTooltip label="撤销" disabled={toolbarDisabled}>
            <Toolbar.Button asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="撤销"
                disabled={toolbarDisabled}
                onClick={() => editor?.chain().focus().undo().run()}
                className="size-8 text-muted-foreground hover:text-foreground"
              >
                <Undo2 className="size-3.5" />
              </Button>
            </Toolbar.Button>
          </ToolbarTooltip>

          <ToolbarTooltip label="重做" disabled={toolbarDisabled}>
            <Toolbar.Button asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="重做"
                disabled={toolbarDisabled}
                onClick={() => editor?.chain().focus().redo().run()}
                className="size-8 text-muted-foreground hover:text-foreground"
              >
                <Redo2 className="size-3.5" />
              </Button>
            </Toolbar.Button>
          </ToolbarTooltip>

          <Popover>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="快捷键参考"
                    className="size-8 text-muted-foreground hover:text-foreground"
                  >
                    <Keyboard className="size-3.5" />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent sideOffset={8}>快捷键参考</TooltipContent>
            </Tooltip>
            <PopoverContent align="end" className="w-72">
              <p className="mb-2.5 font-mono text-xs font-medium text-foreground">编辑器快捷键</p>
              <dl className="flex flex-col gap-2 text-xs">
                {SHORTCUTS.map((item) => (
                  <div key={item.keys} className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">{item.action}</dt>
                    <dd className="rounded border border-hair bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                      {item.keys}
                    </dd>
                  </div>
                ))}
              </dl>
            </PopoverContent>
          </Popover>
        </div>
      </Toolbar.Root>

      <div ref={setScrollContainer} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          className={cn(
            'mx-auto flex min-h-full w-full max-w-[48rem] flex-col px-5 pt-6 sm:px-8 sm:pt-8',
            contentClassName,
          )}
        >
          {headerSlot}
          <div className="relative min-w-0 flex-1">
            {!value && (
              <p
                aria-hidden="true"
                className="pointer-events-none absolute top-1 left-0 font-mono text-[14px] leading-[1.85] text-muted-foreground/55 select-none"
              >
                在此撰写正文，支持 Markdown 与 MDX 组件…
              </p>
            )}
            <EditorContent editor={editor} className="min-w-0" />
          </div>
          <div
            aria-hidden="true"
            onClick={() => {
              if (!disabled) editor?.commands.focus('end')
            }}
            className="min-h-32 flex-1 cursor-text pb-32"
          />
        </div>
      </div>
    </div>
  )
}
