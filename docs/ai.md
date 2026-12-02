---
description: '默认模型与凭据、文章 Agent、摘要缓存、素材管理和图片生成'
status: implemented
paths:
  - 'src/server/modules/ai/**'
  - 'src/server/infra/ai/**'
  - 'src/server/infra/db/schema/ai.ts'
  - 'src/lib/ai-agent.ts'
  - 'src/lib/ai-article.ts'
  - 'src/lib/ai-assets.ts'
  - 'src/lib/ai-images.ts'
  - 'src/lib/ai-summary.ts'
  - 'src/app/(admin)/admin/ai/**'
  - 'src/app/(site)/_components/admin/ai/**'
  - 'src/app/(admin)/admin/assets/**'
  - 'src/app/(site)/_components/admin/assets/**'
  - 'scripts/sync-summaries.ts'
---

# AI 模型、文章 Agent 与素材

## 模块目录

后端 AI 代码按职责放在 `src/server/modules/ai/` 下。Agent 编排对话并指定本轮启用的工具，每个工具调用对应的业务服务。

| 目录          | 职责                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| `agents/`     | 对话与配置的 HTTP 入口。`agents/article/` 保存文章 Agent 的定义、配置读写、消息校验和 SSE 对话编排。 |
| `tools/`      | 工具清单、每轮执行限制，以及文章操作、摘要、初稿和生图工具。文章工具复用 posts 模块的业务服务。      |
| `text-model/` | Agent、初稿和摘要共用的默认文本模型配置。                                                            |
| `summary/`    | 摘要生成、公开缓存与离线同步。                                                                       |
| `images/`     | 图片模型配置和后台试生图。                                                                           |
| `assets/`     | 素材库、图片存储和公开读取。                                                                         |
| `shared/`     | AI 模块内共用的鉴权中间件和 Agent 错误转换。                                                         |

## 默认模型与凭据

`/admin/ai` 的「模型配置」管理摘要、文章初稿和文章 Agent 共用的默认文本模型。`site_ai_summary_config` 保存协议、Base URL、模型 ID、密钥密文、IV、认证 Tag、掩码、状态和 revision。`site_ai_agent_configs` 保存 Agent 配置和 ISO 时间。表定义见 [AI Schema](../src/server/infra/db/schema/ai.ts)。

协议为 openai-completions、openai-responses、anthropic-messages。模型适配与安全边界在 [summary-model.ts](../src/server/infra/ai/summary-model.ts)，凭据使用 [credential-crypto.ts](../src/server/infra/ai/credential-crypto.ts)的 AES-256-GCM 与 32 字节 Base64 主密钥。

Base URL 必须经过 validateAiBaseUrlAsync 校验：不含账号密码、查询或 hash；生产阻断内网、私有网段和云元数据地址。受限 fetch 设置明确期限、响应大小上限与 redirect manual；模型错误分类为安全 code，不向浏览器传 Key、Prompt 或原始上游响应。连接检查只能证明对应文本请求可用，不能证明支持 Tool calling。

## 图片生成

站长在 AI 工作台的「模型配置 → 图片生成」填写服务地址、模型 ID 和 API Key 并保存，直达地址为 `/admin/ai?tab=images`。服务地址填写 API 前缀，例如 `https://api.openai.com/v1`。试生成使用已保存的配置，每次生成一张图，可在当前页预览和下载。刷新页面后可以读取已保存的配置。

生图配置保存在 `site_ai_image_config`，使用 `AI_CREDENTIAL_ENCRYPTION_KEY` 加密。浏览器读取服务地址、模型 ID、密钥掩码和 revision。更新服务来源（协议、主机或端口）时需提供新密钥。并发保存或使用过期配置生成都会收到 `409 AI_IMAGE_REVISION_CONFLICT`。

| 接口                           | 请求与结果                                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/ai/images/config`    | 返回脱敏配置。首次配置前返回 `null`。                                                                                                   |
| `PUT /api/ai/images/config`    | 接收 `{ baseUrl, modelId, apiKey?, revision }` 并返回保存后的脱敏配置。首次保存用 `revision: 0` 并提供 API Key。                        |
| `POST /api/ai/images/generate` | 接收 `{ prompt, revision }`。提示词去掉首尾空白后最多 4000 字符。成功时返回 PNG、JPEG 或 WebP 图片字节，失败时返回 `ApiResponse` 错误。 |

模型适配调用自定义 Base URL 下的 `POST /images/generations`，读取 `data[].b64_json`。请求沿用站长鉴权、来源检查、生产地址校验和重定向限制。上游请求超时为 120 秒，响应上限为 16 MiB。模型配置页的试生成结果临时保存在浏览器，文章 Agent 生图成功后自动存入素材库。[图片模型适配](../src/server/infra/ai/image-model.ts)

### Agent 生图与文章配图

在 `/admin/ai` 的「文章 Agent」对话中，可以要求单独生图、设置文章封面或在工作稿正文特定段落后插图。`generate-image` 每次生成一张，输入包括 `prompt` 和可选的用途、替代文本、尺寸、质量、背景。成功返回 `{ assetId, previewUrl, mediaType, alt }`。图片保存在服务端，对话保留图片引用。

图片卡片可预览、下载、复制公开链接或 Markdown。未保存的初稿可选封面或将多张图追加到正文末尾，再保存草稿。编辑器的「插图」可在光标处插入素材，「文章属性 → 封面 URL」可选择封面。

### 素材库

`/admin/assets` 汇总文章 Agent 生成的图片和手动上传的图片。支持素材类型、公开状态、描述或 ID 前缀筛选，并按加入顺序倒序分页。打开详情可编辑图片描述、下载、复制链接或 Markdown。新素材默认仅站长可读。公开地址可供多篇文章和外部页面复用，撤回文章后地址仍有效。

删除会移除素材条目和原图。若素材 ID 出现在文章工作稿或公开快照的封面、正文中，删除返回 409。编辑素材描述会更新之后插入或复制的 Markdown，已有文章保留各自的替代文本。

素材类型由 `AI_ASSET_TYPES` 和数据库 `type` 字段定义，当前类型是 `image`，上传支持 PNG、JPEG 和 WebP（最多 12 MiB）。旧图片自动归为 `image`。原 `/admin/images` 地址重定向到素材库的图片筛选，旧预览路径和原图地址继续使用。[素材类型](../src/lib/ai-assets.ts) · [素材服务](../src/server/modules/ai/assets/assets.service.ts)

| 接口                                  | 用途                                                                                                                          |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/ai/assets`                  | 支持 `type`、`visibility`、`q` 和 `before`。每页最多 18 项，下一页使用 `nextCursor`。计数按类型统计，独立于搜索词和公开状态。 |
| `POST /api/ai/assets`                 | multipart 上传，字段为 `type=image`、`alt` 和 `file`。                                                                        |
| `GET /api/ai/assets/:assetId`         | 读取素材详情。                                                                                                                |
| `PATCH /api/ai/assets/:assetId`       | 提交 `{ alt }` 编辑图片描述。                                                                                                 |
| `DELETE /api/ai/assets/:assetId`      | 删除素材及文件，仍被文章引用时返回 `409 AI_ASSET_IN_USE`。                                                                    |
| `GET /api/ai/assets/:assetId/preview` | 站长预览与下载。                                                                                                              |
| `PUT /api/ai/assets/:assetId/share`   | 开放原图读取并返回稳定地址。                                                                                                  |
| `GET /api/media/ai/:assetId`          | 稳定地址。私有素材对站长可见，其他访客收到 404。                                                                              |

封面和正文存稳定地址。发布时从封面和编译后的正文收集图片 ID，在公开文章的同一事务内开放图片。文件保存与备份见[部署与排查](deployment.md#素材持久化)。

## 公开摘要缓存

[summary.service.ts](../src/server/modules/ai/summary/summary.service.ts)生成摘要并管理缓存，[sync-summaries.ts](../scripts/sync-summaries.ts)是显式命令入口，正文哈希来自 [ai-summary.ts](../src/lib/ai-summary.ts)。页面只读取缓存，不在用户请求中调用模型，也不把摘要写回 MDX。

```bash
pnpm summary:sync
```

部署脚本在迁移、连通性检查后和 build 前执行同步；通用 pnpm build 不调用模型。正文修改后旧哈希失效，需显式同步，不能声称保存正文会自动生成新摘要。

缓存以 slug 为主键，保存正文 UTF-8 SHA-256、摘要、协议、模型与时间。只哈希正文，frontmatter/属性变化不单独触发生成。结果计数为 total/generated/skipped/disabled/failed。

摘要目标为中文纯文本 2–3 句，约 120–180 字；当前校验允许 80–260 字，拒绝空文本、代码围栏、标题、列表和非 stop 结束。不是完整 Markdown 解析器，不能据此声称拒绝所有行内 Markdown。

| 条件                         | 当前处理                                  |
| ---------------------------- | ----------------------------------------- |
| disableAiSummary 为 true     | 计入 disabled，不生成，页面不显示         |
| 缓存哈希等于当前正文         | 计入 skipped，不调用模型                  |
| 没有 ready 配置              | 跳过调用并统计，保留正文可读              |
| 单篇模型或写缓存错误         | try 内计入 failed，保留旧记录，继续下一篇 |
| 配置读取或读取缓存异常       | 可能中断整轮；命令顶层捕获并最终退出 0    |
| 详情读取失败或正文哈希不匹配 | 不显示摘要，继续渲染正文                  |

成功生成、通过校验后才 upsert，不先删旧缓存。命令退出 0 只代表 best-effort 不阻断部署，不证明全部生成成功，也不证明模型或数据库在线。

## 文章 Agent

`/admin/ai` 默认打开「文章 Agent」。默认文本模型由「模型配置」管理，工具开关与系统提示词由「助手配置」管理。

| 接口                               | 请求与结果                                                                               |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /api/ai/agents`               | 返回 `AiAgentDto[]`，包含内置的 `article`。                                              |
| `PUT /api/ai/agents/article`       | 接收 `{ revision, modelConfigId: 'default', systemPrompt, toolIds }`，返回保存后的配置。 |
| `GET /api/ai/tools`                | 返回工具名称、用途和输入输出说明。                                                       |
| `POST /api/ai/agents/article/chat` | 接收 SDK 的 `{ messages }`，返回 UI message SSE。                                        |

原 `/agents/writer` 配置和对话地址指向同一 Agent。迁移将已保存的 `writer` 改为 `article`，保留自定义提示词和旧工具选择，并加入文章查改增四项工具。保存配置使用 revision 条件更新。[数据库迁移](../src/server/infra/db/migrations/0011_ai_assets_article_agent.sql)

| 工具              | 操作                                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| `post-list`       | 按标题、slug 或状态分页查找文章，返回 ID、标题和工作稿版本。                                                         |
| `post-read`       | 按 ID 或完整 slug 读取工作稿或公开版本的文章属性和正文，使用 `nextOffset` 续读长正文。                               |
| `post-create`     | 根据 slug、文章属性和正文直接创建工作稿。                                                                            |
| `post-update`     | 使用当前工作稿版本只保存指定字段，可替换整篇正文、精确替换片段或插入图片。发布在原编辑器中进行。                     |
| `article-summary` | 按文章 ID、slug 或给出的完整正文生成摘要。指定文章时默认用工作稿。明确要求保存公开摘要时，用已发布正文更新摘要缓存。 |
| `post-draft`      | 根据概述生成可审阅的初稿，用户可从卡片保存为新工作稿。                                                               |
| `generate-image`  | 每次生成一张图片并保存到素材库。                                                                                     |

每轮固定模型和 Agent 配置快照。AI SDK 串行执行工具，每轮最多 8 次工具调用，其中最多 4 次生图。启用生图时总期限 600 秒，其余为 180 秒。请求最多 512 KiB、40 条历史消息、单条文字 32000 字符，系统提示词最多 12000 字符。摘要缓存成功写入后使用已发布正文的哈希匹配读者页面。[工具注册](../src/server/modules/ai/tools/tools.registry.ts) · [文章工具规则](../src/lib/ai-article.ts)

## 校验与错误

| 条件                                              | 行为                                                            |
| ------------------------------------------------- | --------------------------------------------------------------- |
| 未登录 / 非站长                                   | 401 `AI_AUTH_REQUIRED` / 403 `AI_FORBIDDEN`。                   |
| 跨来源请求                                        | 403 `AI_ORIGIN_REJECTED`。                                      |
| 请求体超限                                        | 413 `AI_REQUEST_TOO_LARGE`。                                    |
| 空消息、system 角色、未知 Tool、重复消息或调用 ID | 400 `AI_INVALID_MESSAGES`。                                     |
| 消息含上轮未完成或失败的 Tool                     | 转成明确的未完成/失败历史文字，不重新执行旧调用。               |
| 无已启用模型                                      | `AI_MODEL_NOT_READY`，提供模型配置入口。                        |
| 并发保存 Agent 配置                               | 条件更新失败返回 409 `AI_REVISION_CONFLICT`。                   |
| Tool 停用 / 达到调用上限                          | `AI_TOOL_DISABLED` / `AI_TOOL_LIMIT`，不执行该 Tool。           |
| 停止 / 超时                                       | `AI_RUN_CANCELLED` / `AI_RUN_TIMEOUT`，不把部分结果当成功初稿。 |

连接检查只证明文本请求可用，不能据此宣称模型支持 Tool calling。

在首个文字返回前停止时，SDK 会留下 `parts: []` 的助手消息。服务端忽略这类历史空助手消息，使下一轮能够恢复；原始请求末条仍必须是非空用户消息，不能把尾部空助手消息过滤后当作新请求。不要对全部消息使用 `parts.min(1)`，否则停止后的正常重发会被拒绝。

## 正常、初始与失败场景

- 正常：对话产生完整初稿，用户点击「保存为草稿并编辑」，适配为既有 `{ slug, document }` 后创建草稿，进入原编辑器。
- 初始：数据库没有 Agent 记录时显示内置角色；没有可用模型时显示配置入口。
- 失败：停止生成后保留已收到的内容，未完成调用显示中断，不提供保存。创建草稿响应丢失时先核对文章列表，不自动重复 POST。

## 业务变更的真实路径

不新增测试文件。由未编写被验收功能的人或代理，走真实 Admin 对话、Tool 状态、摘要缓存隔离、初稿保存和编辑器；另构造鉴权、超限、未知 Tool、配置并发、取消、重放和重复保存反例，记录实际输出。

静态检查、构建和历史测试只提供变更线索，不能替代用户路径。交付报告写明 oracle、Hacker 与未验范围。

## 容易写错的地方

聊天摘要默认调用 `generateSummaryText`。公开摘要的同步和显式保存使用 `generateSummaryForPost` 写入缓存。

错误：以 `error.includes('AI 设置')` 判断是否展示配置入口。

正确：客户端保留 HTTP 状态和稳定错误码，使用 `isAiModelError(code)` 选择入口。

Agent 的请求与消息类型见 [共享 Agent Schema](../src/lib/ai-agent.ts)。服务端入口见 [对话路由](../src/server/modules/ai/agents/agents.route.ts) · [配置服务](../src/server/modules/ai/agents/article/article-config.service.ts) · [对话服务](../src/server/modules/ai/agents/article/article-chat.service.ts)。
