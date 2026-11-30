import { serialize } from 'next-mdx-remote/serialize'
import { postMdxOptions } from './mdx-options'
import { collectPostImageSources } from './mdx-plugins'
import { validatePostMdx } from './posts-mdx'

export async function validatePostCompilation(source: string, collectImage?: (url: string) => void): Promise<void> {
  await validatePostMdx(source)
  const mdxOptions: typeof postMdxOptions = collectImage
    ? {
        ...postMdxOptions,
        rehypePlugins: [...(postMdxOptions.rehypePlugins ?? []), [collectPostImageSources, collectImage]],
      }
    : postMdxOptions
  await serialize(source, { parseFrontmatter: false, mdxOptions })
}
