'use client'

import type { ComponentProps, ReactNode } from 'react'
import { Children, isValidElement, useId, useState } from 'react'

interface CollapseProps {
  /** 折叠面板标题（支持纯文本或来自 summary 的行内节点） */
  title: ReactNode
  /** 是否默认展开，默认收起 */
  defaultOpen?: boolean
  className?: string
  children: ReactNode
}

/**
 * MDX 折叠手风琴面板组件（客户端叶子组件）。
 * 使用 CSS Grid `0fr <-> 1fr` 与内容层微位移淡入实现双向平滑展开与收起动画，
 * 并在收起态为内容区附加 `inert`，防止键盘焦点误入隐藏区域。
 */
export function Collapse({ title, defaultOpen = false, className = '', children }: CollapseProps) {
  const [open, setOpen] = useState(defaultOpen)
  const triggerId = useId()
  const panelId = useId()

  return (
    <div
      data-collapse=""
      data-open={open ? 'true' : 'false'}
      className={`my-5 overflow-hidden rounded-xl border bg-card/45 text-sm transition-[border-color,background-color] duration-200 ${
        open ? 'border-border bg-card/60' : 'border-hair hover:border-border'
      } ${className}`}
    >
      <button
        type="button"
        id={triggerId}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        className="group/collapse-trigger flex min-h-11 w-full cursor-pointer select-none items-center justify-between gap-3 px-4 py-3 text-left font-medium text-foreground transition-colors duration-200 hover:bg-muted/45 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1 leading-snug">{title}</span>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`size-4 shrink-0 transition-[transform,color] duration-300 ease-[var(--ease-spring)] motion-reduce:transition-colors motion-reduce:duration-150 ${
            open ? 'rotate-90 text-primary' : 'text-muted-foreground group-hover/collapse-trigger:text-foreground'
          }`}
        >
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>
      <div
        id={panelId}
        role="region"
        aria-labelledby={triggerId}
        data-open={open ? 'true' : 'false'}
        className={`collapse-panel grid min-w-0 ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
      >
        <div className="min-w-0 overflow-hidden" inert={!open ? true : undefined}>
          <div
            data-open={open ? 'true' : 'false'}
            className="collapse-body border-t border-hair px-4 py-3.5 text-muted-foreground [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * 原生 `<details>` / `<summary>` 的 MDX 映射组件（客户端叶子组件）。
 * 提取首个 `<summary>` 作为触发标题并委托给 `Collapse`，使 Markdown 原生折叠语法拥有一致的展开/收起动画与无障碍语义。
 */
export function MdxDetails({ open, children, className = '' }: ComponentProps<'details'>) {
  const childList = Children.toArray(children)
  let summaryContent: ReactNode = null
  const bodyChildren: ReactNode[] = []

  for (const child of childList) {
    if (summaryContent === null && isValidElement<{ children?: ReactNode }>(child) && child.type === 'summary') {
      summaryContent = child.props.children ?? '详细信息'
      continue
    }
    if (typeof child === 'string' && child.trim() === '') {
      continue
    }
    bodyChildren.push(child)
  }

  return (
    <Collapse title={summaryContent ?? '详细信息'} defaultOpen={Boolean(open)} className={className}>
      {bodyChildren}
    </Collapse>
  )
}
