'use server'

import type { MDXRemoteSerializeResult } from 'next-mdx-remote'
import { serialize } from 'next-mdx-remote/serialize'
import { headers } from 'next/headers'
import { MAX_NOTE_BYTES } from '@/lib/notes'
import { getSession, isSiteAdmin } from '@/server/modules/auth/auth.service'
import { extractLinkCardUrlsFromMdx, getLinkPreviewMap } from '@/server/modules/posts/link-preview.service'
import { createPostMdxOptions } from '@/server/modules/posts/mdx-options'

/** 后台笔记编辑器的实时 MDX 编译预览服务端动作。 */
export async function renderNotePreview(
  source: string,
): Promise<{ content: MDXRemoteSerializeResult | null; error: string }> {
  const session = await getSession(await headers())
  if (!session?.user?.id) return { content: null, error: '请先登录后预览' }
  if (!isSiteAdmin(session.user)) return { content: null, error: '仅站长可预览笔记' }
  if (typeof source !== 'string') return { content: null, error: '正文格式无效' }
  if (new TextEncoder().encode(source).length > MAX_NOTE_BYTES) return { content: null, error: '正文不能超过 1 MiB' }
  if (!source.trim()) return { content: null, error: '' }

  try {
    const linkUrls = extractLinkCardUrlsFromMdx(source)
    const linkPreviews = await getLinkPreviewMap(linkUrls)
    return {
      content: await serialize(source, {
        parseFrontmatter: false,
        mdxOptions: createPostMdxOptions({ linkPreviews }),
      }),
      error: '',
    }
  } catch (cause) {
    return {
      content: null,
      error: cause instanceof Error ? cause.message.slice(0, 600) : 'MDX 预览失败，请检查正文语法',
    }
  }
}
