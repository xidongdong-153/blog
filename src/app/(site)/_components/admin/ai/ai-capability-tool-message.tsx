import type { DynamicToolUIPart } from 'ai'
import type { ArticleAgentMessage } from '@/lib/ai-article-agent'
import { ChevronDown, ExternalLink, Wrench } from 'lucide-react'
import {
  isMcpToolName,
  LOAD_SKILL_TOOL_NAME,
  loadSkillOutputSchema,
  mcpToolOutputSchema,
  WEB_SEARCH_TOOL_NAME,
  webSearchInputSchema,
  webSearchOutputSchema,
} from '@/lib/ai-capability-tools'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { StatusPill } from '../ui/status-pill'
import { getAiChatError } from './ai-chat-errors'

/** 判断会话片段是否属于扩展工具。 */
export function isCapabilityToolPart(part: ArticleAgentMessage['parts'][number]): part is DynamicToolUIPart {
  return (
    part.type === 'dynamic-tool' &&
    (part.toolName === WEB_SEARCH_TOOL_NAME || part.toolName === LOAD_SKILL_TOOL_NAME || isMcpToolName(part.toolName))
  )
}

/** 显示联网搜索来源、MCP 文本结果和 Skill 读取状态。 */
export function AiCapabilityToolMessage({ part, active }: { part: DynamicToolUIPart; active: boolean }) {
  const search = part.toolName === WEB_SEARCH_TOOL_NAME
  const skill = part.toolName === LOAD_SKILL_TOOL_NAME
  const outputReady = part.state === 'output-available' && !part.preliminary
  const failure = part.state === 'output-error' || part.state === 'output-denied'
  const searchOutput = search && outputReady ? webSearchOutputSchema.safeParse(part.output).data : undefined
  const skillOutput = skill && outputReady ? loadSkillOutputSchema.safeParse(part.output).data : undefined
  const mcpOutput = !search && !skill && outputReady ? mcpToolOutputSchema.safeParse(part.output).data : undefined
  const searchInput = search ? webSearchInputSchema.safeParse(part.input).data : undefined
  const invalid = outputReady && !searchOutput && !skillOutput && !mcpOutput
  const error =
    part.state === 'output-error'
      ? getAiChatError(part.errorText).message
      : part.state === 'output-denied'
        ? '调用被拒绝。'
        : invalid
          ? '工具返回的结果格式无法显示。'
          : null
  const name = search
    ? '联网搜索'
    : skill
      ? '读取 Skill'
      : mcpOutput
        ? `${mcpOutput.serverName} · ${mcpOutput.toolName}`
        : part.title || 'MCP 工具'
  const status = failure || invalid ? '失败' : outputReady ? '已完成' : active ? '执行中' : '已中断'
  const tone = failure || invalid ? 'error' : outputReady ? 'ok' : active ? 'primary' : 'muted'
  const query = searchOutput?.query ?? searchInput?.query

  if (skillOutput) {
    return (
      <div className="flex w-full min-w-0 flex-wrap items-center gap-2 rounded-xl border border-hair bg-card/88 px-3 py-2.5 text-sm">
        <Wrench aria-hidden="true" className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 wrap-anywhere">已读取 Skill「{skillOutput.name}」</span>
      </div>
    )
  }

  return (
    <Collapsible defaultOpen className="w-full min-w-0 rounded-xl border border-hair bg-card/88 p-3">
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          className="group h-auto min-h-11 w-full justify-between gap-2 px-1 py-1 text-left whitespace-normal hover:bg-transparent"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <Wrench aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span className="min-w-0 font-medium wrap-anywhere">{name}</span>
            <StatusPill tone={tone} dot>
              {status}
            </StatusPill>
          </span>
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground group-data-[state=open]:rotate-180"
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-0 space-y-3 border-t border-hair pt-3 text-sm">
        {query ? <p className="wrap-anywhere text-muted-foreground">查询 · {query}</p> : null}
        {searchOutput ? (
          searchOutput.results.length > 0 ? (
            <div>
              <p className="text-xs font-medium text-muted-foreground">来源（{searchOutput.results.length}）</p>
              <ul className="mt-1 divide-y divide-hair">
                {searchOutput.results.map((result, index) => (
                  <li key={`${result.url}-${index}`} className="min-w-0 space-y-0.5 py-2.5">
                    <a
                      href={result.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block min-h-11 rounded-sm text-sm font-medium wrap-anywhere text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <span className="flex min-w-0 items-start gap-1.5">
                        <span className="min-w-0">{result.title}</span>
                        <ExternalLink aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                      </span>
                      <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                        {new URL(result.url).hostname}
                      </span>
                    </a>
                    {result.excerpt ? (
                      <p className="line-clamp-2 text-xs leading-relaxed wrap-anywhere text-muted-foreground">
                        {result.excerpt}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p>未找到匹配的网页。</p>
          )
        ) : mcpOutput ? (
          <>
            <div
              role="region"
              tabIndex={0}
              aria-label="MCP 工具输出"
              className="max-h-64 overflow-y-auto rounded-md whitespace-pre-wrap wrap-anywhere focus-visible:outline-2 focus-visible:outline-ring"
            >
              {mcpOutput.text || '工具未返回文本。'}
            </div>
            {mcpOutput.truncated ? <p className="text-xs text-muted-foreground">结果超出长度上限，已截断。</p> : null}
          </>
        ) : (
          <p className={error ? 'wrap-anywhere text-destructive' : 'text-muted-foreground'}>
            {error ?? (active ? '等待工具结果…' : '本次调用未完成。')}
          </p>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
