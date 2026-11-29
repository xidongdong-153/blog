import type { ComponentProps, ReactNode } from 'react'
import { CopyButton } from './copy-button'
import { FIGURE_CAPTION_CLASS } from './figure'

interface CodeTitleHeaderProps {
  as: 'figcaption' | 'div'
  children: ReactNode
  className?: string
}

/**
 * 代码块顶部文件名栏共享渲染结构。
 * rehype-pretty-code 在仅有 title 时生成 figcaption，同时存在 title 与 caption 时生成 div，两者共用此样式。
 */
function CodeTitleHeader({
  as: Tag,
  children,
  className = '',
  ...props
}: CodeTitleHeaderProps & Record<string, unknown>) {
  return (
    <Tag
      className={`flex min-h-11 min-w-0 items-center gap-2 border-b border-hair bg-foreground/[0.025] py-2.5 pl-4 pr-12 font-mono text-xs leading-5 text-foreground/85 ${className}`}
      {...props}
    >
      <span aria-hidden="true" className="shrink-0 select-none text-primary/70">
        //
      </span>
      <span
        className="min-w-0 truncate font-medium tracking-[0.01em]"
        title={typeof children === 'string' ? children : undefined}
      >
        {children}
      </span>
    </Tag>
  )
}

/**
 * MDX figure 外层容器组件（RSC）。
 * 分别处理 rehype-pretty-code 代码块与独占行图片 figure。
 */
export function CodeFigure({ children, className = '', ...props }: ComponentProps<'figure'>) {
  if ('data-rehype-pretty-code-figure' in props) {
    return (
      <figure
        className={`relative my-7 overflow-hidden rounded-xl border border-hair bg-code-bg/95 text-code-fg ${className}`}
        {...props}
      >
        {children}
        <CopyButton className="code-copy-btn absolute right-2.5 top-2.5" />
      </figure>
    )
  }

  if ('data-image-figure' in props) {
    return (
      <figure className={`my-7 flex flex-col items-center ${className}`} {...props}>
        {children}
      </figure>
    )
  }

  return (
    <figure className={className} {...props}>
      {children}
    </figure>
  )
}

/**
 * MDX figcaption 组件（RSC）。
 * 分别处理代码块顶部文件名、代码块底部注释与图片/通用注释。
 */
export function CodeTitle({ children, className = '', ...props }: ComponentProps<'figcaption'>) {
  if ('data-rehype-pretty-code-title' in props) {
    return (
      <CodeTitleHeader as="figcaption" className={className} {...props}>
        {children}
      </CodeTitleHeader>
    )
  }

  if ('data-rehype-pretty-code-caption' in props) {
    return (
      <figcaption
        className={`border-t border-hair bg-foreground/[0.025] px-4 py-2.5 text-xs leading-relaxed text-muted-foreground ${className}`}
        {...props}
      >
        {children}
      </figcaption>
    )
  }

  if ('data-image-caption' in props) {
    return (
      <figcaption className={`${FIGURE_CAPTION_CLASS} ${className}`} {...props}>
        {children}
      </figcaption>
    )
  }

  return (
    <figcaption className={`${FIGURE_CAPTION_CLASS} ${className}`} {...props}>
      {children}
    </figcaption>
  )
}

/**
 * MDX div 组件（RSC）。
 * 当代码块同时配置了 title 与 caption 时，rehype-pretty-code 会将文件名输出为带 data-rehype-pretty-code-title 的 div。
 */
export function CodeDiv({ children, className = '', ...props }: ComponentProps<'div'>) {
  if ('data-rehype-pretty-code-title' in props) {
    return (
      <CodeTitleHeader as="div" className={className} {...props}>
        {children}
      </CodeTitleHeader>
    )
  }

  return (
    <div className={className || undefined} {...props}>
      {children}
    </div>
  )
}

/**
 * 代码块正文区域 pre 组件。
 * 保持 relative 定位以确保右下角语言标识始终贴合 pre，不与底部 caption 重叠。
 */
export function CodePre({ children, className = '', ...props }: ComponentProps<'pre'>) {
  return (
    <pre
      className={`relative overflow-x-auto p-4 pb-7 pr-14 font-mono text-sm leading-relaxed subpixel-antialiased [tab-size:2] ${className}`}
      {...props}
    >
      {children}
    </pre>
  )
}
