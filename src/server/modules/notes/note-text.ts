import type { Nodes } from 'mdast'
import remarkCjkFriendly from 'remark-cjk-friendly'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkMdx from 'remark-mdx'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { remarkGfmAlerts } from '@/server/modules/posts/mdx-plugins'

const BARE_DOMAIN = /^(?:[a-z0-9-]+\.)+[a-z]{2,63}(?:[/?#]\S*)?$/i
const COMPONENT_OR_URL = /<\/?(?:LinkCard|Figure|Video|Callout|Collapse)\b|https?:\/\/|\bwww\./i

const parser = unified()
  .use(remarkParse)
  .use(remarkMdx)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkCjkFriendly)
  .use(remarkGfmAlerts)

/** 只读 MDX 中的文字。没有正文时才使用卡片文案，纯域名只用于列表，不交给模型猜测内容。 */
export function extractNoteText(content: string, target: 'ai' | 'list' = 'ai'): string {
  if (!content.trim()) return ''
  const links: string[] = []

  function collectLink(url: string, ...labels: string[]) {
    const hostname = URL.parse(url)?.hostname.replace(/^www\./, '')
    // 排除重复网址，同时保留 Next.js 这类带点号的产品名。
    const captions = labels.filter((value) => {
      if (!value || COMPONENT_OR_URL.test(value)) return false
      return !BARE_DOMAIN.test(value) || (value.toLowerCase() !== hostname && !/[/?#]/.test(value))
    })
    const label = target === 'list' ? captions[0] || hostname : captions.join(' ')
    if (label) links.push(label)
  }

  function read(node: Nodes): string {
    switch (node.type) {
      case 'text':
        return node.value
      case 'inlineCode':
        return COMPONENT_OR_URL.test(node.value) ? '' : node.value
      case 'break':
        return ' '
      case 'heading':
      case 'footnoteDefinition':
        return ''
      case 'link': {
        const [label] = node.children
        if (node.children.length !== 1 || label.type !== 'text') break
        // GFM 会为 www 开头的裸链补上 http 协议。
        if (label.value === node.url || `http://${label.value}` === node.url) {
          collectLink(node.url)
          return ''
        }
        break
      }
      case 'mdxJsxFlowElement':
      case 'mdxJsxTextElement': {
        const attribute = (name: string) => {
          const attr = node.attributes.find((item) => item.type === 'mdxJsxAttribute' && item.name === name)
          return attr && 'value' in attr && typeof attr.value === 'string' ? attr.value.trim() : ''
        }
        if (node.name === 'LinkCard') {
          collectLink(attribute('url'), attribute('title'), attribute('description'))
          return ''
        }
        if (node.name === 'Collapse') return attribute('title')
        if (node.name === 'br') return ' '
        if (node.name === 'Figure' || node.name === 'Video' || node.name === 'figure' || node.name === 'video')
          return ''
        break
      }
    }
    if (!('children' in node)) return ''
    const block = ['root', 'list', 'listItem', 'blockquote', 'mdxJsxFlowElement', 'table', 'tableRow'].includes(
      node.type,
    )
    return node.children.map(read).join(block ? ' ' : '')
  }

  let tree
  try {
    tree = parser.runSync(parser.parse(content))
  } catch {
    // 尚未写完的 MDX 可能无法解析，不能回退到未经处理的源码。
    return ''
  }
  const body = read(tree).trim()
  const domainOnly = BARE_DOMAIN.test(body)
  if (domainOnly) collectLink(`https://${body}`)
  const text = (body && !domainOnly ? body : links.join(' · ')).replace(/\s+/g, ' ').trim()
  if (target === 'ai' || text.length <= 160) return text
  const prefix = text.slice(0, 160)
  const end = Math.max(prefix.lastIndexOf('。'), prefix.lastIndexOf('！'), prefix.lastIndexOf('？'))
  return end >= 40 ? prefix.slice(0, end + 1) : `${prefix.replace(/[\uD800-\uDBFF]$/, '')}…`
}
