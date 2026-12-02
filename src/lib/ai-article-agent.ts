import type { z } from 'zod/v3'
import type { AiAgentConfigInput, AiAgentDto, AiAgentFields, AiAgentMessage, AiToolDto } from './ai-agent'
import type {
  articleSummaryToolInputSchema,
  articleSummaryToolOutputSchema,
  postCreateToolInputSchema,
  postListToolInputSchema,
  postListToolOutputSchema,
  postReadToolInputSchema,
  postReadToolOutputSchema,
  postUpdateToolInputSchema,
  postWriteToolOutputSchema,
} from './ai-article'
import type { AiImageToolInput } from './ai-images'
import type { AiImageAsset } from './assets'
import type { GeneratedPostDraft } from './post-draft'
import { aiAgentRevisionSchema, createAiAgentFieldsSchema } from './ai-agent'

export const AI_AGENT_ID = 'article'
export const AI_AGENT_NAME = '文章 Agent'
export const AI_TOOL_IDS = [
  'post-list',
  'post-read',
  'post-create',
  'post-update',
  'article-summary',
  'post-draft',
  'generate-image',
] as const
export type AiToolId = (typeof AI_TOOL_IDS)[number]

export const siteAiAgentFieldsSchema = createAiAgentFieldsSchema(AI_TOOL_IDS)
export const siteAiAgentConfigInputSchema = siteAiAgentFieldsSchema.extend(aiAgentRevisionSchema.shape)
export type SiteAiAgentFields = AiAgentFields<AiToolId>
export type SiteAiAgentInput = AiAgentConfigInput<AiToolId>
export type SiteAiAgentDto = AiAgentDto<AiToolId>
export type ArticleAgentDto = AiAgentDto<AiToolId, typeof AI_AGENT_ID>
export type ArticleToolDto = AiToolDto<AiToolId>

interface ArticleTool<Input, Output> {
  input: Input
  output: Output
}

export type AiAgentTools = Record<
  'post-list',
  ArticleTool<z.input<typeof postListToolInputSchema>, z.output<typeof postListToolOutputSchema>>
> &
  Record<'post-read', ArticleTool<z.input<typeof postReadToolInputSchema>, z.output<typeof postReadToolOutputSchema>>> &
  Record<
    'post-create',
    ArticleTool<z.input<typeof postCreateToolInputSchema>, z.output<typeof postWriteToolOutputSchema>>
  > &
  Record<
    'post-update',
    ArticleTool<z.input<typeof postUpdateToolInputSchema>, z.output<typeof postWriteToolOutputSchema>>
  > &
  Record<
    'article-summary',
    ArticleTool<z.input<typeof articleSummaryToolInputSchema>, z.output<typeof articleSummaryToolOutputSchema>>
  > &
  Record<'post-draft', ArticleTool<{ overview: string }, { draft: GeneratedPostDraft }>> &
  Record<'generate-image', ArticleTool<AiImageToolInput, AiImageAsset>>

export type ArticleAgentMessage = AiAgentMessage<AiAgentTools>
