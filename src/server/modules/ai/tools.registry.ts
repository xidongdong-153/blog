import type { ReadySummaryConfig } from './summary-config.service'
import type { AiToolDto, AiToolId } from '@/lib/ai-agent'
import type { AppDatabase } from '@/server/infra/db/client'
import { tool, zodSchema } from 'ai'
import { AI_MAX_IMAGE_TOOL_CALLS, AI_MAX_TOOL_CALLS } from '@/lib/ai-agent'
import {
  articleSummaryToolInputSchema,
  postCreateToolInputSchema,
  postListToolInputSchema,
  postReadToolInputSchema,
  postUpdateToolInputSchema,
} from '@/lib/ai-article'
import { aiImageToolInputSchema } from '@/lib/ai-images'
import { postDraftRequestSchema } from '@/lib/post-draft'
import { generateAiImage } from '@/server/infra/ai/image-model'
import { generatePostDraft } from '@/server/modules/posts/posts-draft.service'
import { AiAgentServiceError, imageToolError, safeAgentError } from './agents.errors'
import { createArticle, listArticles, readArticle, summarizeArticle, updateArticle } from './article-tools.service'
import { saveImageAsset } from './assets.service'
import { getConfiguredImageModel } from './images.service'

const TOOLS: AiToolDto[] = [
  {
    id: 'post-list',
    name: '查找文章',
    description: '按标题、地址或状态查找文章',
    inputDescription: '搜索词、状态、页码均可省略',
    outputDescription: '文章标题、ID、地址、工作稿版本与发布状态',
  },
  {
    id: 'post-read',
    name: '读取文章',
    description: '读取文章属性和 MDX 正文',
    inputDescription: '文章 ID 或完整 slug，可选择工作稿或公开版本',
    outputDescription: '属性、正文、工作稿版本与长文续读位置',
  },
  {
    id: 'post-create',
    name: '创建文章',
    description: '把属性和正文保存为新工作稿',
    inputDescription: '文章 slug 与需要填写的文章字段',
    outputDescription: '新工作稿的 ID、标题和版本号',
  },
  {
    id: 'post-update',
    name: '修改文章',
    description: '更新工作稿属性和正文，支持替换段落与插图',
    inputDescription: '文章 ID、当前工作稿版本和要修改的字段或正文片段',
    outputDescription: '更新后的工作稿标题和版本号',
  },
  {
    id: 'article-summary',
    name: '文章摘要',
    description: '为正文生成纯文本摘要，可保存公开文章摘要',
    inputDescription: '正文、文章 ID 或完整 slug',
    outputDescription: '80 至 260 字摘要；明确要求保存时写入已发布文章的摘要缓存',
  },
  {
    id: 'post-draft',
    name: '文章初稿',
    description: '根据内容概述生成可继续编辑的文章初稿',
    inputDescription: '内容概述，最多 4000 字符',
    outputDescription: '标题、简介、分类、标签、正文与主题色；需手动保存',
  },
  {
    id: 'generate-image',
    name: '生成图片',
    description: '按描述创作封面、正文插图或独立图片',
    inputDescription: '自由描述画面，可指定用途、尺寸、质量、背景及替代文本',
    outputDescription: '每次生成一张可预览、下载并用于文章的图片',
  },
]

export function getAiTools(): AiToolDto[] {
  return TOOLS.map((item) => ({ ...item }))
}

export function createArticleTools(options: {
  config: ReadySummaryConfig
  database: AppDatabase
  enabledToolIds: AiToolId[]
  signal: AbortSignal
}) {
  let calls = 0
  let imageCalls = 0
  let imageConfig: ReturnType<typeof getConfiguredImageModel> | undefined
  let imageFailure: AiAgentServiceError | undefined
  function beforeTool(id: AiToolId, toolSignal?: AbortSignal) {
    const signal = toolSignal ? AbortSignal.any([options.signal, toolSignal]) : options.signal
    signal.throwIfAborted()
    if (!options.enabledToolIds.includes(id)) throw new AiAgentServiceError('AI_TOOL_DISABLED', '此 Tool 已停用')
    if (calls >= AI_MAX_TOOL_CALLS || (id === 'generate-image' && imageCalls >= AI_MAX_IMAGE_TOOL_CALLS))
      throw new AiAgentServiceError('AI_TOOL_LIMIT', '本轮 Tool 调用已达上限，请开启下一轮对话')
    calls++
    if (id === 'generate-image') imageCalls++
    return signal
  }
  return {
    'post-list': tool({
      description: '按标题或 slug 查找文章，每页 20 篇，返回文章 ID 和工作稿版本。',
      inputSchema: zodSchema(postListToolInputSchema),
      execute: (input, { abortSignal }) => {
        beforeTool('post-list', abortSignal)
        return listArticles(input, options.database)
      },
    }),
    'post-read': tool({
      description: '按文章 ID 或完整 slug 读取属性与 MDX 正文。默认读取工作稿，长文章用 nextOffset 继续读取。',
      inputSchema: zodSchema(postReadToolInputSchema),
      execute: (input, { abortSignal }) => {
        beforeTool('post-read', abortSignal)
        return readArticle(input, options.database)
      },
    }),
    'post-create': tool({
      description: '站长明确要求创建时，把给定的属性和 MDX 正文直接保存为新工作稿。',
      inputSchema: zodSchema(postCreateToolInputSchema),
      execute: (input, { abortSignal }) => {
        beforeTool('post-create', abortSignal)
        return createArticle(input, options.database)
      },
    }),
    'post-update': tool({
      description:
        '站长明确要求修改时，使用最新工作稿版本按字段更新。精确修改片段用 replaceText；在正文插入已生成图片用 insertImage。',
      inputSchema: zodSchema(postUpdateToolInputSchema),
      execute: (input, { abortSignal }) => {
        const signal = beforeTool('post-update', abortSignal)
        return updateArticle(input, options.database, signal)
      },
    }),
    'generate-image': tool({
      description:
        '按用户需要生成一张图片并保存到素材库。可独立作图、用作封面，或配合 post-update 插入正文。返回素材 ID 和私有预览。',
      inputSchema: zodSchema(aiImageToolInputSchema),
      execute: async (input, { abortSignal }) => {
        const signal = beforeTool('generate-image', abortSignal)
        if (imageFailure) throw imageFailure
        try {
          imageConfig ??= getConfiguredImageModel(options.database)
          const config = await imageConfig
          signal.throwIfAborted()
          const prompt = input.purpose ? `${input.prompt}\n\n图片用途：${input.purpose}` : input.prompt
          const image = await generateAiImage(config, prompt, signal, input)
          try {
            const { assetId, previewUrl, mediaType, alt } = await saveImageAsset(
              image,
              input.alt || 'AI 生成图片',
              options.database,
              signal,
            )
            return { assetId, previewUrl, mediaType, alt }
          } catch {
            signal.throwIfAborted()
            throw new AiAgentServiceError(
              'AI_IMAGE_STORAGE_FAILED',
              '图片保存失败，请检查图片目录的写入权限、剩余空间和数据库连接',
              500,
            )
          }
        } catch (error) {
          imageFailure = imageToolError(signal.aborted ? signal.reason : error)
          throw imageFailure
        }
      },
    }),
    'article-summary': tool({
      description: '为指定文章或粘贴的正文生成中文纯文本摘要。站长明确要求保存时才使用已发布正文写入公开摘要。',
      inputSchema: zodSchema(articleSummaryToolInputSchema),
      execute: async (input, { abortSignal }) => {
        const signal = beforeTool('article-summary', abortSignal)
        try {
          return await summarizeArticle(input, options.config, options.database, signal)
        } catch (error) {
          throw safeAgentError(error)
        }
      },
    }),
    'post-draft': tool({
      description: '根据内容概述及写作要求生成完整文章初稿。返回结构化成稿供用户检查，不保存或发布。',
      inputSchema: zodSchema(postDraftRequestSchema),
      execute: async ({ overview }, { abortSignal }) => {
        const signal = beforeTool('post-draft', abortSignal)
        try {
          const draft = await generatePostDraft(
            { overview },
            { database: options.database, signal, config: options.config },
          )
          signal.throwIfAborted()
          return { draft }
        } catch (error) {
          throw safeAgentError(error)
        }
      },
    }),
  }
}
