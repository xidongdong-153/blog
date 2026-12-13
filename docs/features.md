---
description: '个人站点功能现状、已确认规划与待核对信息的唯一清单'
status: mixed
paths:
  - 'src/app/**'
  - 'src/lib/**'
  - 'src/server/modules/**'
  - 'server.ts'
  - '.github/workflows/ci-cd.yml'
---

# 功能状态

本表是功能状态与未实现功能的唯一清单。实现后在这里更新状态，并删除对应占位代码；README 只保留入口，不维护第二张表。

“已实现”描述仓库源码提供的能力。功能验收及数据库、模型、登录渠道、邮件和外部采集器的运行状态以对应记录为准。

| 功能                                                       | 状态   | 位置                                                                                                                                                                                                                      |
| ---------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 博文数据库存储 / 工作稿与公开版本隔离                      | 已实现 | `src/server/modules/posts/`、`src/server/infra/db/schema/posts.ts`、`src/lib/content.ts`                                                                                                                                  |
| 站长文章管理 / Tiptap 编辑 / MDX 实时预览 / 发布撤回删除   | 已实现 | `src/app/(admin)/admin/posts/`、`src/app/(site)/_components/admin/posts/`                                                                                                                                                 |
| 站长文章 MCP / OAuth 授权与撤销 / 逐篇批量操作             | 已实现 | `/api/mcp`、`/admin/mcp`、`src/server/modules/mcp/`。接入和工具参数见 [API 与服务调用](api.md#站长文章-mcp)                                                                                                               |
| MDX 单篇与 ZIP 批量导入导出                                | 已实现 | `src/server/modules/posts/posts-transfer.ts`、`src/app/(admin)/admin/posts/import/`                                                                                                                                       |
| 文章列表 / 详情 / 标签 / 归档                              | 已实现 | `src/app/(site)/blog/`                                                                                                                                                                                                    |
| 文章主题分类与多维时间排序                                 | 已实现 | `src/lib/content.ts`、`src/app/(site)/blog/`、`src/app/(site)/_components/blog/`                                                                                                                                          |
| AI 文章来源标记与主列表 / 搜索过滤                         | 已实现 | `src/lib/content.ts`、`src/lib/blog-meta.ts`、`src/app/(site)/_components/blog/`                                                                                                                                          |
| 文章目录 TOC（青脉裂隙与滚动渗墨高亮）                     | 已实现 | `src/app/(site)/_components/blog/toc.tsx`、`src/app/(site)/_components/blog/toc-vein.ts`                                                                                                                                  |
| 详情页右侧粘性 TOC 侧栏与无框进度操作栏                    | 已实现 | `src/app/(site)/blog/[slug]/page.tsx`、`src/app/(site)/_components/blog/toc.tsx`、`toc-vein.ts`                                                                                                                           |
| Hero 图 + 更新日期                                         | 已实现 | `src/lib/content.ts`、`src/app/(site)/blog/[slug]/page.tsx`                                                                                                                                                               |
| 版权落款与永久链接（CC BY-NC-SA 4.0）                      | 已实现 | `src/app/(site)/_components/blog/copyright-card.tsx`                                                                                                                                                                      |
| 笔记列表 / 详情（数据库存储与状态标记）                    | 已实现 | `src/app/(site)/notes/`、`src/server/modules/notes/`、`src/lib/content.ts`                                                                                                                                                |
| 后台笔记管理（草稿/公开、AI 生成简介、双栏预览与导入导出） | 已实现 | `/admin/notes`、`src/app/(admin)/admin/notes/`、`src/app/(site)/_components/admin/notes/`、`src/server/modules/notes/`                                                                                                    |
| 后台项目管理（CRUD、状态、排序与空库默认回退）             | 已实现 | `/admin/projects`、`/projects`、`src/app/(admin)/admin/projects/`、`src/app/(site)/_components/admin/projects/`、`src/server/modules/projects/`                                                                           |
| 站点与个人资料/关于页后台覆盖配置                          | 已实现 | `/admin/settings`、`src/app/(admin)/admin/settings/`、`src/app/(site)/_components/admin/settings/`、`src/server/modules/settings/`                                                                                        |
| 后台用户与会话管理（OAuth 绑定、会话吊销与非站长删除防护） | 已实现 | `/admin/users`、`src/app/(admin)/admin/users/`、`src/app/(site)/_components/admin/users/`、`src/server/modules/users/`                                                                                                    |
| 三态主题切换（明 / 系统 / 暗 + 圆形视图过渡）              | 已实现 | `src/app/(site)/_components/site/theme-toggle.tsx`（页脚工具条）                                                                                                                                                          |
| 随机岩石细纹 / Bokashi 顶光背景及开关                      | 已实现 | `src/app/(site)/_components/site/paper-canvas.tsx`、`rock-texture.ts`、`ambient-backdrop.tsx`、`mist-texture.ts`、`backdrop-noise.ts`、`fx-toggle.tsx`、`paper-surface.tsx`                                               |
| 岩石背景单击敲击与长按拖裂（分叉、飞屑、渐隐愈合）         | 已实现 | `src/app/(site)/_components/site/rock-impact-canvas.tsx`、`rock-impact.ts`                                                                                                                                                |
| 文章专注阅读模式（横向分形青脉、目录折叠与背景降噪）       | 已实现 | `src/app/(site)/_components/blog/article-reader-shell.tsx`、`src/app/(site)/_components/blog/toc.tsx`、`toc-vein.ts`、`src/app/globals.css`                                                                               |
| 全局 ⌘K 命令检索弹窗 / 按钮展开与收回动效                  | 已实现 | `src/app/(site)/_components/site/command-search-modal.tsx`、`src/app/(site)/_components/site/site-header.tsx`                                                                                                             |
| 全站浮层从触发位置展开与收回                               | 已实现 | `src/app/(site)/_components/site/use-overlay-motion.ts`、`src/app/(site)/_components/admin/ui/overlay-motion.tsx`；覆盖范围见[组件约定](components.md#浮层展开与收回)                                                     |
| 首页无框 Hero 与年度双轨季度时间轴                         | 已实现 | `src/app/(site)/page.tsx`、`src/app/(site)/_components/home/hero.tsx`、`yearly-timeline.tsx`、`writing-timeline.tsx`                                                                                                      |
| 首页与文章列表交错入场                                     | 已实现 | `src/app/globals.css`、`src/app/(site)/template.tsx`、`src/app/(site)/_components/home/`、`src/app/(site)/_components/blog/`                                                                                              |
| 友链分形石脉图、列表搜索切换与随机访问                     | 已实现 | `src/app/(site)/links/page.tsx`、`src/app/(site)/_components/links/links-showcase.tsx`、`friends-vein-stage.tsx`、`friends-vein.ts`、`friend-links-directory.tsx`、`random-friend-button.tsx`                             |
| sticky 页头与文章分类悬停预览                              | 已实现 | `src/app/(site)/_components/site/site-header.tsx`                                                                                                                                                                         |
| 项目 / 友链 / 关于 / 联系                                  | 已实现 | `src/app/(site)/` 对应目录                                                                                                                                                                                                |
| 五个一级页面统一布局与标题区                               | 已实现 | `src/app/(site)/_components/site/page-header.tsx`，文章、笔记、项目、友链、关于页面；设计值见 `DESIGN.md`                                                                                                                 |
| 友链申请受理 / 邮件与后台审批                              | 已实现 | `src/app/(site)/links/`、`src/server/modules/links/`、`src/server/infra/email.ts`                                                                                                                                         |
| 后台友链管理（审核、增删改、排序与连通性检测）             | 已实现 | `/admin/links`、`src/app/(admin)/admin/links/`、`src/app/(site)/_components/admin/links/`、`src/server/modules/links/`                                                                                                    |
| 无标签文章列表单列 / 搜索前后列宽一致                      | 已实现 | `src/app/(site)/blog/page.tsx`、`src/app/(site)/_components/blog/blog-search.tsx`                                                                                                                                         |
| 站内搜索（已发布正文与来源筛选）                           | 已实现 | `src/app/(site)/_components/blog/blog-search.tsx`、`src/lib/search.ts`                                                                                                                                                    |
| Better Auth 社交评论                                       | 已实现 | `src/app/(site)/_components/comment/`、`src/server/modules/comments/`、`src/server/modules/auth/`                                                                                                                         |
| 后台评论管理（筛选、楼层抽屉、直回、置顶、软删恢复与硬删） | 已实现 | `/admin/comments`、`src/app/(admin)/admin/comments/`、`src/app/(site)/_components/admin/comments/`、`src/server/modules/comments/`                                                                                        |
| RSS（含文章标签）                                          | 已实现 | `src/app/rss.xml/route.ts`                                                                                                                                                                                                |
| sitemap / robots                                           | 已实现 | `src/app/sitemap.ts`、`src/app/robots.ts`                                                                                                                                                                                 |
| OG 图自动生成                                              | 未开始 | 计划 `src/app/(site)/blog/[slug]/opengraph-image.tsx`，用 `next/og`                                                                                                                                                       |
| 代码块高亮与复制                                           | 已实现 | `src/app/(site)/_components/blog/mdx-content.tsx`                                                                                                                                                                         |
| 社交与外链预览卡片（LinkCard / Link Unfurling）            | 已实现 | `src/app/(site)/_components/blog/link-card.tsx`、`src/lib/link-cards.ts`、`src/server/modules/posts/link-preview.service.ts`、`src/server/infra/db/schema/link-previews.ts`，规则见 [内容管理](content.md#编辑预览与-mdx) |
| Mac 实时活动（自动识别上报、全站页头与首页同步）           | 已实现 | 菜单栏设置、活动订阅与旧源切换见 [Mac 实时活动](presence.md)。                                                                                                                                                            |
| AI 文章初稿生成 / 属性与正文自动填充                       | 已实现 | `src/app/(site)/_components/admin/posts/post-generate-dialog.tsx`、`src/server/modules/posts/posts-draft.tool.ts`；复用 AI 设置中的模型，强制 tool + JSON Schema + MDX 校验，最多修正一次；结果需手动保存与发布           |
| 编辑器 AI 摘要与润色                                       | 已实现 | 编辑器「AI」菜单中的「生成摘要」和「润色正文」，见 [编辑器 AI](content.md#编辑器-ai)                                                                                                                                      |
| AI 文本模型管理、连通验证与全局默认                        | 已实现 | `/admin/ai?tab=models`，见 [默认模型与凭据](ai.md#默认模型与凭据)                                                                                                                                                         |
| 内置与自定义 Agent 管理                                    | 已实现 | `/admin/ai?tab=agents`，支持提示词、工具、模型绑定和温度，见 [Agent 管理](ai.md#agent-管理)                                                                                                                               |
| AI 临时会话与模型切换                                      | 已实现 | `/admin/ai`，按 Agent 运行，切换模型可保留上下文，见 [临时会话](ai.md#临时会话)                                                                                                                                           |
| Agent 联网搜索                                             | 已实现 | 按 Agent 启用，由 Tavily 返回网页来源，见 [联网搜索](ai.md#联网搜索)                                                                                                                                                      |
| Agent MCP 连接管理与验证                                   | 已实现 | `/admin/ai?tab=capabilities`，支持带查询串的 Streamable HTTP 端点、流式验证、工具目录搜索和逐 Agent 绑定，见 [MCP 连接](ai.md#mcp-连接)                                                                                   |
| Agent Skills 管理与按需读取                                | 已实现 | `/admin/ai?tab=capabilities`，维护文本指令并逐 Agent 绑定，见 [Skills](ai.md#skills)                                                                                                                                      |
| Agent 查找、读取、创建和修改文章 / 文章摘要                | 已实现 | `/admin/ai` 的文章工具。新增和修改保存到工作稿，可按要求单独保存公开摘要。                                                                                                                                                |
| Agent 生图 / 封面与正文插图                                | 已实现 | `/admin/ai` 的 `generate-image` 和 `post-update`，编辑器保留手动选图。见 [Agent 生图与文章配图](ai.md#agent-生图与文章配图)                                                                                               |
| 生图模型配置、连通验证与临时预览                           | 已实现 | `/admin/ai?tab=models&model=images`，支持 OpenAI Images 兼容服务、凭据管理和试生成下载，见 [图片生成](ai.md#图片生成)                                                                                                     |
| 站长素材库 / 上传、查询、编辑、删除与复用                  | 已实现 | `/admin/assets`，支持图片类型与公开状态筛选，见 [素材库](ai.md#素材库)                                                                                                                                                    |
| 视频素材                                                   | 未开始 | 素材类型配置和数据库类型字段已预留，当前支持图片。                                                                                                                                                                        |
| AI 公开摘要管理与展示                                      | 已实现 | `/admin/summaries` 生成、清理和批量同步摘要，公开详情页按已发布正文哈希读取。见[公开摘要缓存](ai.md#公开摘要缓存)。                                                                                                       |
| 后台监控增强（Mac 活动开关与快照清除、访客趋势、健康历史） | 已实现 | `/admin/monitor`、`src/app/(site)/_components/admin/monitor/`、`src/server/modules/monitor/`、`src/server/modules/system/system-history.service.ts`、`src/server/modules/visitors/visitors-analytics.service.ts`          |
| 后台系统日志（错误、警告、信息、组合筛选与复制脱敏摘要）   | 已实现 | `/admin/logs`、`/api/admin/logs`。采集范围和保留期见[后台系统日志](api.md#后台系统日志)。                                                                                                                                 |
| 访客统计与实时在读人数                                     | 已实现 | `server.ts`、`src/lib/visitor.ts`、`src/server/modules/visitors/`、`src/app/(site)/_components/visitor/`                                                                                                                  |
| 顶栏站长登录入口与弹窗                                     | 已实现 | `src/app/(site)/_components/site/site-header.tsx`、`src/app/(site)/_components/site/header-auth.tsx`、`src/app/(site)/_components/site/auth-modal.tsx`                                                                    |
| 管理员管理控制台 (/admin)                                  | 已实现 | `src/app/(admin)/admin/`、`src/server/modules/admin/`、`src/app/(site)/_components/admin/`                                                                                                                                |
| CI 自动检查 / 生产发布手动确认                             | 已实现 | `.github/workflows/ci-cd.yml`                                                                                                                                                                                             |

评论配置与状态见[组件规范](components.md)；活动服务配置及验证边界见[活动规范](presence.md)。已实现不代表外部服务当前在线。

## 待核对项

- OG 图自动生成仍按原清单保留为未开始，不从已有 metadata 推断已经实现。
- 外部 `xdd-blog-writing` 技能本轮未核对安装和当前可用性。
- 文章列表间隔的设计约定与源码偏差见[搜索文档](search.md#已确认约定与现状差异)，本次不修改业务样式或替换设计决定。
