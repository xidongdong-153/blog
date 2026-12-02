import type { AiToolId } from '@/lib/ai-article-agent'
import type { AgentToolDefinition } from '@/server/modules/ai/agents/agent-definition'
import { z } from 'zod/v3'
import {
  articleSummaryToolInputSchema,
  articleSummaryToolOutputSchema,
  postCreateToolInputSchema,
  postListToolInputSchema,
  postListToolOutputSchema,
  postReadToolInputSchema,
  postReadToolOutputSchema,
  postUpdateToolInputSchema,
  postWriteToolOutputSchema,
} from '@/lib/ai-article'
import { aiImageToolInputSchema } from '@/lib/ai-images'
import { aiImageAssetSchema } from '@/lib/assets'
import { generatedPostDraftSchema, postDraftRequestSchema } from '@/lib/post-draft'

export const articleTools: readonly AgentToolDefinition<AiToolId>[] = [
  {
    id: 'post-list',
    name: '查找文章',
    description: '按标题、地址或状态查找文章',
    inputDescription: '搜索词、状态、页码均可省略',
    outputDescription: '文章标题、ID、地址、工作稿版本与发布状态',
    inputSchema: postListToolInputSchema,
    outputSchema: postListToolOutputSchema,
  },
  {
    id: 'post-read',
    name: '读取文章',
    description: '读取文章属性和 MDX 正文',
    inputDescription: '文章 ID 或完整 slug，可选择工作稿或公开版本',
    outputDescription: '属性、正文、工作稿版本与长文续读位置',
    inputSchema: postReadToolInputSchema,
    outputSchema: postReadToolOutputSchema,
  },
  {
    id: 'post-create',
    name: '创建文章',
    description: '把属性和正文保存为新工作稿',
    inputDescription: '文章 slug 与需要填写的文章字段',
    outputDescription: '新工作稿的 ID、标题和版本号',
    inputSchema: postCreateToolInputSchema,
    outputSchema: postWriteToolOutputSchema,
  },
  {
    id: 'post-update',
    name: '修改文章',
    description: '更新工作稿属性和正文，支持替换段落与插图',
    inputDescription: '文章 ID、当前工作稿版本和要修改的字段或正文片段',
    outputDescription: '更新后的工作稿标题和版本号',
    inputSchema: postUpdateToolInputSchema,
    outputSchema: postWriteToolOutputSchema,
  },
  {
    id: 'article-summary',
    name: '文章摘要',
    description: '为正文生成纯文本摘要，可保存公开文章摘要',
    inputDescription: '正文、文章 ID 或完整 slug',
    outputDescription: '80 至 260 字摘要；明确要求保存时写入已发布文章的摘要缓存',
    inputSchema: articleSummaryToolInputSchema,
    outputSchema: articleSummaryToolOutputSchema,
  },
  {
    id: 'post-draft',
    name: '文章初稿',
    description: '根据内容概述生成可继续编辑的文章初稿',
    inputDescription: '内容概述，最多 4000 字符',
    outputDescription: '标题、简介、分类、标签、正文与主题色；需手动保存',
    inputSchema: postDraftRequestSchema,
    outputSchema: z.object({ draft: generatedPostDraftSchema }).strict(),
  },
  {
    id: 'generate-image',
    name: '生成图片',
    description: '按描述创作封面、正文插图或独立图片',
    inputDescription: '自由描述画面，可指定用途、尺寸、质量、背景及替代文本',
    outputDescription: '每次生成一张可预览、下载并用于文章的图片',
    inputSchema: aiImageToolInputSchema,
    outputSchema: aiImageAssetSchema,
    maxCalls: 4,
    runTimeoutMs: 600_000,
  },
]
