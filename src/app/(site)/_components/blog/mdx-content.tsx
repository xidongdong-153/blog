import { compileMDX } from 'next-mdx-remote/rsc'
import { extractLinkCardUrlsFromMdx, getLinkPreviewMap } from '@/server/modules/posts/link-preview.service'
import { createPostMdxOptions } from '@/server/modules/posts/mdx-options'
import { mdxComponents, mdxProseClassName } from './mdx-components'

export async function MdxContent({ source }: { source: string }) {
  const linkUrls = extractLinkCardUrlsFromMdx(source)
  const linkPreviews = await getLinkPreviewMap(linkUrls)
  const { content } = await compileMDX({
    source,
    options: { parseFrontmatter: false, mdxOptions: createPostMdxOptions({ linkPreviews }) },
    components: mdxComponents,
  })
  return <div className={mdxProseClassName}>{content}</div>
}
