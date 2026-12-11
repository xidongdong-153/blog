import type { Root } from 'mdast'
import type { Plugin } from 'unified'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkMdx from 'remark-mdx'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import { isHttpUrl, LINK_PLATFORMS } from '@/lib/link-cards'
import { isContentUrl, isMediaUrl } from '@/lib/posts'

const LINK_CARD_MAX_URL_LENGTH = 2048
const LINK_CARD_MAX_TITLE_LENGTH = 300
const LINK_CARD_MAX_DESCRIPTION_LENGTH = 1000
const LINK_CARD_PLATFORM_SET = new Set<string>(LINK_PLATFORMS)

const allowedElements = new Set([
  'Callout',
  'Collapse',
  'LinkCard',
  'Figure',
  'Video',
  'figure',
  'figcaption',
  'video',
  'source',
  'img',
  'a',
  'div',
  'span',
  'p',
  'br',
  'hr',
  'strong',
  'em',
  'b',
  'i',
  'del',
  's',
  'kbd',
  'mark',
  'sup',
  'sub',
  'details',
  'summary',
  'blockquote',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
])
const allowedAttributes = new Set([
  'type',
  'title',
  'defaultOpen',
  'url',
  'description',
  'platform',
  'src',
  'href',
  'alt',
  'width',
  'height',
  'poster',
  'controls',
  'autoPlay',
  'loop',
  'muted',
  'playsInline',
  'preload',
  'className',
  'id',
  'colSpan',
  'rowSpan',
  'open',
  'target',
  'rel',
  'aria-label',
  'caption',
])

interface MdxElement {
  name?: string | null
  attributes?: Array<{ type: string; name?: string; value?: unknown }>
  children?: unknown[]
}

export const remarkSafeMdx: Plugin<[], Root> = () => (tree, file) => {
  visit(tree, (node) => {
    const type: string = node.type
    if (['mdxjsEsm', 'mdxFlowExpression', 'mdxTextExpression'].includes(type)) {
      file.fail('正文不支持 JavaScript 表达式或 import/export', node)
    }
    if ('url' in node && typeof node.url === 'string' && !isContentUrl(node.url)) {
      file.fail('链接或图片地址不受支持，请使用 HTTP(S) URL 或公共资源路径', node)
    }
    if (type !== 'mdxJsxFlowElement' && type !== 'mdxJsxTextElement') return
    const element = node as unknown as MdxElement
    if (!element.name || !allowedElements.has(element.name)) {
      file.fail('正文包含不支持的组件', node)
    }
    if (element.name === 'Callout') {
      const calloutType = element.attributes?.find((attr) => attr.name === 'type')?.value
      if (calloutType !== undefined && !['note', 'tip', 'warning', 'important'].includes(String(calloutType)))
        file.fail('Callout 类型必须为 note、tip、warning 或 important', node)
    }
    if (element.name === 'LinkCard') {
      if (type === 'mdxJsxTextElement') {
        file.fail('LinkCard 必须独占一行使用，不能嵌入段落行内', node)
      }
      if ((element.children?.length ?? 0) > 0) {
        file.fail('LinkCard 不支持嵌套子节点', node)
      }
    }
    const seenLinkCardAttrs = element.name === 'LinkCard' ? new Set<string>() : null
    for (const attr of element.attributes ?? []) {
      const attrName = attr.name
      if (attr.type !== 'mdxJsxAttribute' || !attrName || !allowedAttributes.has(attrName)) {
        file.fail('组件包含不支持的属性', node)
        continue
      }
      if (attr.value !== null && attr.value !== undefined && typeof attr.value !== 'string') {
        file.fail('组件属性只支持字符串或布尔简写，不支持 JavaScript 表达式', node)
      }
      if (seenLinkCardAttrs) {
        if (attr.value === null || attr.value === undefined) {
          file.fail('LinkCard 属性不支持布尔简写，必须提供字符串值', node)
        }
        if (seenLinkCardAttrs.has(attrName)) {
          file.fail('LinkCard 不能包含重复属性', node)
        }
        seenLinkCardAttrs.add(attrName)
      }
      if (
        ['href', 'src', 'poster', 'url'].includes(attrName) &&
        typeof attr.value === 'string' &&
        !isContentUrl(attr.value)
      ) {
        file.fail('组件包含无效的链接地址', node)
      }
      if (['src', 'poster'].includes(attrName) && typeof attr.value === 'string' && !isMediaUrl(attr.value))
        file.fail('图片和视频只支持 HTTP(S) URL 或公共资源路径', node)
      if (attrName === 'target' && attr.value !== '_blank' && attr.value !== '_self') {
        file.fail('链接 target 只支持 _blank 或 _self', node)
      }
    }
    if (element.name === 'LinkCard') {
      const attrMap = new Map<string, string>()
      for (const attr of element.attributes ?? []) {
        if (attr.name && typeof attr.value === 'string') {
          attrMap.set(attr.name, attr.value)
        }
      }
      const url = attrMap.get('url')
      if (!url || url.length > LINK_CARD_MAX_URL_LENGTH || !isHttpUrl(url)) {
        file.fail('LinkCard 必须提供有效的 HTTP(S) url 属性（不超过 2048 字符）', node)
      }
      const platform = attrMap.get('platform')
      if (platform !== undefined && !LINK_CARD_PLATFORM_SET.has(platform)) {
        file.fail('LinkCard platform 必须为 x、github、youtube、bilibili 或 web', node)
      }
      const title = attrMap.get('title')
      if (title !== undefined && title.length > LINK_CARD_MAX_TITLE_LENGTH) {
        file.fail('LinkCard title 不能超过 300 字符', node)
      }
      const description = attrMap.get('description')
      if (description !== undefined && description.length > LINK_CARD_MAX_DESCRIPTION_LENGTH) {
        file.fail('LinkCard description 不能超过 1000 字符', node)
      }
    }
  })
}

export async function validatePostMdx(source: string): Promise<void> {
  const processor = unified().use(remarkParse).use(remarkMdx).use(remarkGfm).use(remarkMath).use(remarkSafeMdx)
  await processor.run(processor.parse(source))
}
