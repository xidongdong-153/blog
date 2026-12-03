import { z } from 'zod/v3'

export const PROJECT_STATUSES = ['active', 'maintained', 'experimental', 'archived'] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  active: '在写',
  maintained: '维护中',
  experimental: '实验中',
  archived: '已归档',
}

export interface PublicProject {
  id: string
  title: string
  description: string
  tags: string[]
  href: string | null
  github: string | null
  period: string
  status: ProjectStatus
}

export interface ManagedProject extends PublicProject {
  sortOrder: number
  visible: boolean
  createdAt: string
  updatedAt: string
}

export interface AdminProjectCounts {
  all: number
  visible: number
  hidden: number
}

export interface AdminProjectListResult {
  projects: ManagedProject[]
  counts: AdminProjectCounts
  isEmpty: boolean
}

export const DEFAULT_PROJECTS: PublicProject[] = [
  {
    id: 'default-pi-meme',
    title: 'Pi meme',
    description:
      '基于 Pi SDK 构建的 AI Agent Desktop 工作台，面向桌面与 Web 编码场景，提供可恢复会话、计划与目标推进、子代理协作、文件与终端面板及插件扩展。',
    tags: ['TypeScript', 'Pi SDK', 'AI Agent', 'Desktop'],
    href: null,
    github: 'https://github.com/xidongdong-153/Pi-meme',
    period: '2026',
    status: 'active',
  },
  {
    id: 'default-personal-blog',
    title: '个人站点',
    description:
      '当前正在浏览的个人博客，基于 Next.js 与 libSQL/Turso 构建，支持 MDX 文章管理、本地笔记、站内搜索、评论友链、AI 摘要与实时活动状态。',
    tags: ['Next.js 16', 'React 19', 'Tailwind CSS 4', 'Turso'],
    href: null,
    github: 'https://github.com/xidongdong-153/blog',
    period: '2026',
    status: 'active',
  },
]

function hasUnsafeUrlChars(value: string): boolean {
  return [...value].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127 || char === '\\')
}

export function isProjectHrefValid(value: string): boolean {
  if (!value) return true
  if (hasUnsafeUrlChars(value)) return false
  if (value.startsWith('/') && !value.startsWith('//')) return true
  try {
    const parsed = new URL(value)
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export function isExternalHttpUrlValid(value: string): boolean {
  if (!value) return true
  if (hasUnsafeUrlChars(value)) return false
  try {
    const parsed = new URL(value)
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

const optionalProjectHrefSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null) return null
    const trimmed = value.trim()
    return trimmed || null
  })
  .refine((value) => value === null || value.length <= 500, '项目链接不能超过 500 字')
  .refine((value) => value === null || isProjectHrefValid(value), '项目链接需为 http(s):// 地址或站内相对路径')

const optionalGithubUrlSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === undefined || value === null) return null
    const trimmed = value.trim()
    return trimmed || null
  })
  .refine((value) => value === null || value.length <= 500, '源码链接不能超过 500 字')
  .refine((value) => value === null || isExternalHttpUrlValid(value), '源码链接需以 http:// 或 https:// 开头')

export const projectStatusSchema = z.enum(PROJECT_STATUSES, {
  errorMap: () => ({ message: '请选择有效的项目状态' }),
})

const projectBaseFields = {
  title: z.string().trim().min(1, '请输入项目名称').max(120, '项目名称不能超过 120 字'),
  description: z.string().trim().max(1000, '项目简介不能超过 1000 字').default(''),
  tags: z
    .array(z.string().trim().min(1, '标签不能为空').max(40, '单个标签不能超过 40 字'))
    .max(20, '标签最多 20 个')
    .transform((tags) => [...new Set(tags)])
    .default([]),
  href: optionalProjectHrefSchema,
  github: optionalGithubUrlSchema,
  period: z.string().trim().max(40, '时间周期不能超过 40 字').default(''),
  status: projectStatusSchema.default('active'),
  sortOrder: z
    .number({ invalid_type_error: '排序权重需为整数' })
    .int('排序权重需为整数')
    .min(-9999, '排序权重范围为 -9999 到 9999')
    .max(9999, '排序权重范围为 -9999 到 9999')
    .default(0),
  visible: z.boolean().default(true),
}

export const projectInputSchema = z.object(projectBaseFields).strict()

export const projectPatchSchema = z
  .object({
    title: projectBaseFields.title,
    description: z.string().trim().max(1000, '项目简介不能超过 1000 字'),
    tags: z
      .array(z.string().trim().min(1, '标签不能为空').max(40, '单个标签不能超过 40 字'))
      .max(20, '标签最多 20 个')
      .transform((tags) => [...new Set(tags)]),
    href: optionalProjectHrefSchema,
    github: optionalGithubUrlSchema,
    period: z.string().trim().max(40, '时间周期不能超过 40 字'),
    status: projectStatusSchema,
    sortOrder: z
      .number({ invalid_type_error: '排序权重需为整数' })
      .int('排序权重需为整数')
      .min(-9999, '排序权重范围为 -9999 到 9999')
      .max(9999, '排序权重范围为 -9999 到 9999'),
    visible: z.boolean(),
  })
  .partial()
  .strict()

export type ProjectInput = z.infer<typeof projectInputSchema>
export type ProjectPatchInput = z.infer<typeof projectPatchSchema>
