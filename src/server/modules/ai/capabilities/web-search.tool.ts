import { dynamicTool } from 'ai'
import { z } from 'zod/v3'
import { MAX_WEB_SEARCH_RESULTS, webSearchInputSchema, webSearchResultSchema } from '@/lib/ai-capability-tools'
import { createRestrictedFetch } from '@/server/infra/ai/summary-model'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'

const TAVILY_SEARCH_URL = 'https://api.tavily.com/search'
const fetchSearch = createRestrictedFetch({ timeoutMs: 10_000, maxResponseBytes: 128 * 1024 })
const tavilyResponseSchema = z.object({ results: z.array(z.unknown()) })
const tavilyResultSchema = z.object({ title: z.string(), url: z.string(), content: z.string() })

export function isWebSearchAvailable(): boolean {
  return Boolean(process.env.TAVILY_API_KEY?.trim())
}

export function createWebSearchTool() {
  const apiKey = process.env.TAVILY_API_KEY?.trim()
  if (!apiKey) return null

  return dynamicTool({
    title: '联网搜索',
    description: '搜索公开网页，返回标题、来源地址和摘要。只提交完成站长当前请求所需的公开查询词。',
    inputSchema: webSearchInputSchema,
    async execute(input, { abortSignal }) {
      const { query } = webSearchInputSchema.parse(input)
      try {
        const response = await fetchSearch(TAVILY_SEARCH_URL, {
          method: 'POST',
          signal: abortSignal,
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, search_depth: 'basic', max_results: MAX_WEB_SEARCH_RESULTS }),
        })
        if (!response.ok) {
          await response.body?.cancel().catch(() => {})
          throw new AiAgentServiceError(
            'AI_WEB_SEARCH_FAILED',
            response.status === 401 || response.status === 403
              ? '搜索服务未授权，请检查 Tavily 密钥。'
              : '搜索服务暂时不可用。',
            502,
          )
        }
        const { results } = tavilyResponseSchema.parse(await response.json())
        const sources = results.slice(0, MAX_WEB_SEARCH_RESULTS).flatMap((item) => {
          const parsed = tavilyResultSchema.safeParse(item)
          if (!parsed.success) return []
          const { title, url, content } = parsed.data
          const source = webSearchResultSchema.safeParse({
            title: title.trim().slice(0, 240) || URL.parse(url)?.hostname,
            url,
            excerpt: content.trim().slice(0, 600),
          })
          return source.success ? [source.data] : []
        })
        return { query, results: sources }
      } catch (error) {
        abortSignal?.throwIfAborted()
        if (error instanceof AiAgentServiceError) throw error
        throw new AiAgentServiceError('AI_WEB_SEARCH_FAILED', '未能获取搜索结果，请稍后重试。', 502)
      }
    },
  })
}
