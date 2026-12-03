import type { DynamicToolUIPart } from 'ai'
import type { ArticleAgentMessage } from '@/lib/ai-article-agent'
import { BookOpen, ChevronDown, ExternalLink, Globe, Terminal } from 'lucide-react'
import { memo } from 'react'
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
import { AiTextResult } from './ai-text-result'

export function isCapabilityToolPart(part: ArticleAgentMessage['parts'][number]): part is DynamicToolUIPart {
  return (
    part.type === 'dynamic-tool' &&
    (part.toolName === WEB_SEARCH_TOOL_NAME || part.toolName === LOAD_SKILL_TOOL_NAME || isMcpToolName(part.toolName))
  )
}

function CapabilityToolMessage({ part, active }: { part: DynamicToolUIPart; active: boolean }) {
  const search = part.toolName === WEB_SEARCH_TOOL_NAME
  const skill = part.toolName === LOAD_SKILL_TOOL_NAME
  const outputReady = part.state === 'output-available' && !part.preliminary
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
      ? (skillOutput?.name ?? '读取 Skill')
      : (mcpOutput?.toolName ?? part.title ?? 'MCP 工具')
  const failed = part.state === 'output-error' || part.state === 'output-denied' || invalid
  const status = failed ? '失败' : outputReady ? (skill ? '已读取' : '已完成') : active ? '执行中' : '已中断'
  const tone = failed ? 'error' : outputReady ? 'ok' : active ? 'primary' : 'muted'
  const query = searchOutput?.query ?? searchInput?.query
  const Icon = search ? Globe : skill ? BookOpen : Terminal
  const result = mcpOutput ?? searchOutput
  const information = mcpOutput?.serverName ?? (skillOutput ? 'Skill' : null)
  const heading = (
    <>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1">
        {information ? (
          <span className="block text-xs font-normal wrap-anywhere text-muted-foreground">{information}</span>
        ) : null}
        <span className="block text-sm font-medium wrap-anywhere">{name}</span>
      </span>
      <StatusPill tone={tone} dot>
        {status}
      </StatusPill>
    </>
  )
  const container = 'w-full min-w-0 rounded-lg border border-hair bg-card/88'

  if (!result) {
    return (
      <div className={container}>
        <div className="flex min-w-0 items-start gap-2.5 px-3 py-3 sm:px-4">{heading}</div>
        {error || query ? (
          <div className="space-y-1 border-t border-hair px-3 py-2.5 text-sm sm:px-4">
            {query ? <p className="wrap-anywhere text-muted-foreground">查询 · {query}</p> : null}
            {error ? <p className="wrap-anywhere text-destructive">{error}</p> : null}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <Collapsible defaultOpen={search} className={container}>
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          className="group h-auto min-h-12 w-full items-start justify-between gap-2.5 px-3 py-3 text-left whitespace-normal sm:px-4"
        >
          {heading}
          <span className="sr-only">{search ? '查看搜索来源' : '查看工具结果'}</span>
          <ChevronDown
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-muted-foreground group-data-[state=open]:rotate-180"
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-0 space-y-3 border-t border-hair px-3 pt-3 pb-3 text-sm sm:px-4">
        {searchOutput ? (
          <div className="space-y-3">
            <p className="wrap-anywhere text-muted-foreground">查询 · {searchOutput.query}</p>
            {searchOutput.results.length ? (
              <div>
                <h3 className="pb-1.5 text-xs font-medium text-muted-foreground">
                  来源（{searchOutput.results.length}）
                </h3>
                <ul className="divide-y divide-hair border-t border-hair">
                  {searchOutput.results.map((entry, index) => (
                    <li key={`${entry.url}-${index}`} className="min-w-0 py-2.5">
                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-11 min-w-0 items-start justify-between gap-2 rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <span className="min-w-0 wrap-anywhere">
                          {entry.title}
                          <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                            {new URL(entry.url).hostname}
                          </span>
                        </span>
                        <ExternalLink aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                      </a>
                      {entry.excerpt ? (
                        <p className="mt-1 text-xs leading-relaxed wrap-anywhere text-muted-foreground">
                          {entry.excerpt}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p>未找到匹配的网页。</p>
            )}
          </div>
        ) : mcpOutput ? (
          <>
            {mcpOutput.text ? (
              <AiTextResult text={mcpOutput.text} label="MCP 工具输出" />
            ) : (
              <p className="text-muted-foreground">工具未返回文本。</p>
            )}
            {mcpOutput.truncated ? (
              <p className="text-xs text-muted-foreground">这条历史记录只保留了部分输出。</p>
            ) : null}
          </>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  )
}

export const AiCapabilityToolMessage = memo(CapabilityToolMessage)
