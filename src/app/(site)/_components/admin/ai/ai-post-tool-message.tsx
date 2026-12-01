import type { AI_POST_TOOL_IDS, AiAgentMessage, AiAgentTools } from '@/lib/ai-agent'
import Link from 'next/link'
import { StatusPill } from '../ui/status-pill'
import { getAiChatError } from './ai-chat-errors'

const LABELS = {
  'tool-post-list': '查找文章',
  'tool-post-read': '读取文章',
  'tool-post-create': '创建工作稿',
  'tool-post-update': '更新工作稿',
}

type PostToolPart = Extract<AiAgentMessage['parts'][number], { type: `tool-${(typeof AI_POST_TOOL_IDS)[number]}` }>
type ArticleRef = AiAgentTools['post-create']['output']['post']

export function isPostToolPart(part: AiAgentMessage['parts'][number]): part is PostToolPart {
  return Object.hasOwn(LABELS, part.type)
}

function ArticleLink({ post }: { post: ArticleRef }) {
  return (
    <Link
      href={`/admin/posts/${encodeURIComponent(post.id)}/edit`}
      className="break-words text-primary underline underline-offset-4"
    >
      {post.title || post.slug}
    </Link>
  )
}

export function AiPostToolMessage({ part, active }: { part: PostToolPart; active: boolean }) {
  const result = part.state === 'output-available' && !part.preliminary ? part.output : null
  const error = part.state === 'output-error' ? getAiChatError(part.errorText).message : ''
  return (
    <div className="grid gap-2 rounded-xl border border-hair bg-card px-3.5 py-2.5 text-sm">
      <p className="font-medium text-foreground">{LABELS[part.type]}</p>
      {result ? (
        'posts' in result ? (
          result.posts.length ? (
            <ul className="grid gap-1.5">
              {result.posts.map((post) => (
                <li key={post.id} className="flex flex-wrap items-center gap-2">
                  <ArticleLink post={post} />
                  <StatusPill tone={post.published ? 'ok' : 'muted'}>{post.published ? '已发布' : '草稿'}</StatusPill>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">没有匹配的文章。</p>
          )
        ) : (
          <p className="flex flex-wrap items-center gap-2">
            <ArticleLink post={result.post} />
            <span className="text-xs text-muted-foreground">
              {'version' in result
                ? result.version === 'published'
                  ? '已读取公开版本'
                  : '已读取工作稿'
                : '工作稿已保存'}
            </span>
          </p>
        )
      ) : error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : (
        <p role="status" className="text-muted-foreground">
          {active ? '处理中…' : '操作未完成。'}
        </p>
      )}
    </div>
  )
}
