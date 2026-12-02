---
description: '临时会话、Agent 管理、文本与生图模型配置、文章摘要和素材'
status: implemented
paths:
  - 'src/server/app.ts'
  - 'src/server/ai-agents.ts'
  - 'src/server/modules/ai/**'
  - 'src/server/modules/posts/agent/**'
  - 'src/server/modules/posts/posts-summary*.ts'
  - 'src/server/modules/assets/**'
  - 'src/server/infra/ai/**'
  - 'src/server/infra/db/schema/ai.ts'
  - 'src/server/infra/db/migrations/0012_ai_workspace_config.sql'
  - 'src/server/infra/db/schema/assets.ts'
  - 'src/server/infra/db/schema/posts.ts'
  - 'src/lib/ai-agent.ts'
  - 'src/lib/ai-article-agent.ts'
  - 'src/lib/ai-article.ts'
  - 'src/lib/assets.ts'
  - 'src/lib/ai-images.ts'
  - 'src/app/(admin)/admin/ai/**'
  - 'src/app/(site)/_components/ai/**'
  - 'src/app/(site)/_components/admin/ai/**'
  - 'src/app/(admin)/admin/assets/**'
  - 'src/app/(site)/_components/admin/assets/**'
  - 'scripts/sync-summaries.ts'
---

# AI 工作台与素材

## 模块目录

应用装配层注册内置文章 Agent 及工具。HTTP 路由和后台首屏使用同一份注册表和配置服务。文章工具调用文章和素材的服务入口。[Agent 注册表](../src/server/ai-agents.ts) · [Hono 应用](../src/server/app.ts)

| 路径                                | 职责                                               |
| ----------------------------------- | -------------------------------------------------- |
| `src/server/modules/ai/agents/`     | Agent 配置、历史校验、工具限额和 SSE 对话          |
| `src/server/modules/ai/text-model/` | 文本模型、全局默认、凭据和 SDK 模型实例            |
| `src/server/modules/ai/images/`     | 单槽位生图配置、验证与生成                         |
| `src/server/modules/posts/agent/`   | 文章 Agent 定义、提示词规则、工具和历史结果 Schema |
| `src/server/modules/posts/`         | 工作稿、初稿、编辑器写作候选和公开摘要缓存         |
| `src/server/modules/assets/`        | 素材管理、文件存储和公开读取                       |
| `src/app/(site)/_components/ai/`    | 共用对话界面，由调用方提供接口、身份和工具展示     |

## 默认模型与凭据

在 `/admin/ai?tab=models` 新建文本模型，填写配置名称、协议、Base URL、模型 ID 和 API Key。可手动填写模型 ID，也可拉取上游模型列表后搜索选择。「仅保存」写入配置。「保存并测试启用」保存后进行连通验证，验证通过即可用于会话。修改连接或清除密钥后需重新验证。旧链接 `?tab=model` 仍可打开模型配置。

首条文本模型可以待验证状态设为全局默认。手动设为全局默认时，目标模型需已通过验证。跟随全局默认的 Agent、文章编辑器 AI 写作和公开摘要同步都从该位置读取模型。

删除模型时，服务在同一事务内复核配置版本、全局默认及受影响的 Agent。显式绑定到被删除模型的 Agent 会改为跟随默认。全局默认已就绪时，删除其他模型后，这些 Agent 跟随当前默认。删除默认模型，或删除有显式引用的模型且当前默认不可用时，需从其余已就绪的模型中选一个新默认。若没有可用替代项，需确认受影响的功能将暂时没有可用模型。[文本模型服务](../src/server/modules/ai/text-model/summary-config.service.ts)

| 接口                                                                               | 请求与结果                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/ai/text-models`                                                          | 返回模型清单、默认模型 ID、凭据状态和引用的 Agent。                                                                                                                                                                                |
| `POST /api/ai/text-models` · `PUT /api/ai/text-models/:id`                         | 提交 `{ name, protocol, baseUrl, modelId, apiKey? }`。更新时另带 `revision`。                                                                                                                                                      |
| `POST /api/ai/text-models/upstream-models`                                         | 提交 `{ id?, revision?, baseUrl?, apiKey? }`，返回上游模型列表。                                                                                                                                                                   |
| `POST /api/ai/text-models/:id/check` · `DELETE /api/ai/text-models/:id/credential` | 提交 `{ revision }`，返回验证或清除密钥后的配置。                                                                                                                                                                                  |
| `PUT /api/ai/text-models/:id/default`                                              | 提交 `{ revision, expectedDefaultModelId }`，返回清单。                                                                                                                                                                            |
| `DELETE /api/ai/text-models/:id`                                                   | 提交 `revision`、`expectedDefaultModelId`、`explicitAgentIds`。删除或更换全局默认时必传 `followingAgentIds`，空清单传 `[]`。需要替代项或无替代确认时，传 `replacementDefaultId` 或 `confirmWithoutReplacement`。返回更新后的清单。 |

旧 `/api/ai/summary-config` 系列接口读取或维护当前全局默认项。[文本模型路由](../src/server/modules/ai/text-model/summary-config.route.ts)

`site_ai_summary_config` 以独立 ID 保存每条文本模型的名称、协议、Base URL、模型 ID、密钥密文、IV、认证 Tag、掩码、验证状态及 revision。数据库约束最多一条全局默认模型。`site_ai_agent_configs.model_config_id` 为 `null` 时跟随全局默认，指定 ID 时通过外键引用文本模型。[AI Schema](../src/server/infra/db/schema/ai.ts)

迁移 `0012` 保留旧 `default` 文本模型的 ID、密文、验证状态和版本号，并将它标记为全局默认。旧文章 Agent 的配置转为跟随全局默认，保留提示词、工具选择和版本号。已有生图配置保留密钥和版本号，验证时间为空。[迁移 SQL](../src/server/infra/db/migrations/0012_ai_workspace_config.sql)

协议为 openai-completions、openai-responses、anthropic-messages。凭据用 32 字节 Base64 主密钥与 AES-256-GCM 加密，浏览器只读取掩码。相同来源可沿用已保存的密钥，换来源时重新填写。[凭据加密](../src/server/infra/ai/credential-crypto.ts)

Base URL 校验账号密码、查询参数和片段，生产环境阻断内网、私有网段和云元数据地址。受限 fetch 设置期限、响应大小上限和手动重定向策略。基础文本探测只反映文本请求是否可用，工具兼容性在实际调用时确定。[模型适配](../src/server/infra/ai/summary-model.ts)

## 图片生成

在「模型配置 → 生图模型」维护一套与文本模型独立的 OpenAI Images 兼容配置。直达地址为 `/admin/ai?tab=models&model=images`，旧链接 `?tab=images` 也会选中生图模型。服务地址填写 API 前缀，如 `https://api.openai.com/v1`。

可以仅保存，也可以保存后发起一次生图验证。验证成功会写入时间。上游验证失败时保留已保存的配置，可修正后再验证。清除密钥会保留服务地址和模型 ID。重置配置会清空地址、模型 ID、密钥与验证时间，并递增 revision。更换服务来源（协议、主机或端口）需填写新密钥。

配置保存在 `site_ai_image_config`，凭据用 `AI_CREDENTIAL_ENCRYPTION_KEY` 加密。后台只读取连接配置、密钥状态和掩码、验证状态和时间以及 revision。已保存的配置有可用密钥时，可试生成一张图，在当前页预览和下载。预览临时保存在浏览器。文章 Agent 生图成功后自动存入素材库。

| 接口                                                                       | 请求与结果                                                                                                                      |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/ai/images/config`                                                | 返回脱敏配置。首次配置前返回 `null`。                                                                                           |
| `PUT /api/ai/images/config`                                                | 提交 `{ baseUrl, modelId, apiKey?, revision }`，返回保存后的配置。首次保存用 `revision: 0` 并提供 API Key。                     |
| `POST /api/ai/images/check`                                                | 提交 `{ revision }`，使用已保存的配置验证可生成图片。成功返回更新后的配置。                                                     |
| `DELETE /api/ai/images/config/credential` · `DELETE /api/ai/images/config` | 提交 `{ revision }`，分别清除密钥和重置配置。返回操作后的配置。                                                                 |
| `POST /api/ai/images/generate`                                             | 提交 `{ prompt, revision }`。提示词去掉首尾空白后最多 4000 字符。成功返回 PNG、JPEG 或 WebP 字节，失败返回 `ApiResponse` 错误。 |

使用过期 revision 会收到 `409 AI_IMAGE_REVISION_CONFLICT`。模型适配调用自定义 Base URL 下的 `POST /images/generations`，读取 `data[].b64_json`。请求沿用站长鉴权、来源检查、生产地址校验和重定向限制。上游请求超时为 120 秒，响应上限为 16 MiB。[图片模型路由](../src/server/modules/ai/images/images.route.ts) · [图片模型适配](../src/server/infra/ai/image-model.ts)

### Agent 生图与文章配图

在 `/admin/ai` 的临时会话选择启用了 `generate-image` 的 Agent，可以要求单独生图、设置文章封面或在工作稿正文特定段落后插图。`generate-image` 每次生成一张，输入包括 `prompt` 和可选的用途、替代文本、尺寸、质量、背景。成功返回 `{ assetId, previewUrl, mediaType, alt }`。图片保存在服务端，对话保留图片引用。

图片卡片可预览、下载、复制公开链接或 Markdown。未保存的初稿可选封面或将多张图追加到正文末尾，再保存草稿。编辑器的「插图」可在光标处插入素材，「文章属性 → 封面 URL」可选择封面。

### 素材库

`/admin/assets` 汇总文章 Agent 生成的图片和手动上传的图片。支持素材类型、公开状态、描述或 ID 前缀筛选，并按加入顺序倒序分页。打开详情可编辑图片描述、下载、复制链接或 Markdown。新素材默认仅站长可读。公开地址可供多篇文章和外部页面复用，撤回文章后地址仍有效。

删除会移除素材条目和原图。若素材 ID 出现在文章工作稿或公开快照的封面、正文中，删除返回 409。编辑素材描述会更新之后插入或复制的 Markdown，已有文章保留各自的替代文本。

素材类型由 `AI_ASSET_TYPES` 和数据库 `type` 字段定义，当前类型是 `image`，上传支持 PNG、JPEG 和 WebP（最多 12 MiB）。旧图片自动归为 `image`。原 `/admin/images` 地址重定向到素材库的图片筛选，旧预览路径和原图地址继续使用。[素材类型](../src/lib/assets.ts) · [素材服务](../src/server/modules/assets/assets.service.ts)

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

公开详情按已发布正文的哈希读取摘要缓存。站长可调用 `POST /api/admin/posts/:id/summary`，也可明确要求文章 Agent 保存公开摘要。生成完成后，服务按稳定文章 ID 在同一事务复查已发布正文和摘要开关，再写缓存。[摘要生成与同步](../src/server/modules/posts/posts-summary.service.ts) · [公开缓存读取](../src/server/modules/posts/posts-summary-cache.ts)

```bash
pnpm summary:sync
```

部署拉取已构建镜像后，依次执行 `pnpm db:migrate`、`pnpm db:verify` 和 `pnpm summary:sync`，随后启动新容器。普通 `pnpm build` 只构建应用。公开正文更新后需显式生成或同步，读者页面才会显示匹配正文的新摘要。[部署脚本](../scripts/deploy-docker.sh) · [摘要同步命令](../scripts/sync-summaries.ts)

缓存以 slug 为主键，保存正文 UTF-8 SHA-256、摘要、协议、模型与时间。哈希只包含正文。结果计数为 `total`、`generated`、`skipped`、`disabled` 和 `failed`。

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

## Agent 管理

从 `/admin/ai?tab=agents` 选择内置文章 Agent 或自定义 Agent。配置包括名称、说明、模型绑定、温度、系统提示词和工具开关。内置 Agent 的名称与 ID 固定，支持复制及恢复默认配置。自定义 Agent 支持新建、编辑、复制和删除。工具能力来自站点注册清单，运行时会追加优先于系统提示词的服务端规则。[配置服务](../src/server/modules/ai/agents/agent-config.service.ts) · [文章 Agent 定义](../src/server/modules/posts/agent/article.agent.ts)

`modelConfigId` 为 `null` 时跟随当前全局默认，也可绑定一个具体的文本模型。`temperature` 取 `0` 至 `1`，留空时沿用模型默认值。名称最多 80 字符、说明最多 240 字符、系统提示词最多 12000 字符。有未保存的编辑时，可在切换条目前保存、放弃更改或留在此页。保存失败会保留原条目和编辑内容。[Agent 类型](../src/lib/ai-agent.ts)

| 接口                                                             | 请求与结果                                                                                             |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET /api/ai/agents`                                             | 返回内置与自定义 Agent 清单。                                                                          |
| `POST /api/ai/agents` · `PUT /api/ai/agents/:id`                 | 提交 `{ name, description, modelConfigId, temperature, systemPrompt, toolIds }`，更新另带 `revision`。 |
| `POST /api/ai/agents/:id/copy` · `POST /api/ai/agents/:id/reset` | 提交 `{ revision }`，复制当前已保存配置或恢复内置默认值。                                              |
| `DELETE /api/ai/agents/:id`                                      | 提交 `{ revision }` 删除自定义 Agent，返回删除的 ID。                                                  |
| `GET /api/ai/tools`                                              | 返回工具名称、用途与输入输出说明。                                                                     |

原 `writer` ID 继续指向 `article`。旧版四字段配置请求及回包沿用 `modelConfigId: 'default'` 表示跟随全局默认。新版配置请求和清单用 `null` 表示跟随。新版请求传 `'default'` 是显式绑定迁移保留的文本模型记录。[Agent 路由](../src/server/modules/ai/agents/agents.route.ts)

## 临时会话

`/admin/ai` 默认进入临时会话，另有「Agent 管理」和「模型配置」两个标签。会话保存在当前页面内存，切换标签可继续，刷新或离开后清空。可按 Agent 绑定选用模型，也可为会话临时选另一条已验证模型。切模型保留消息，在消息流显示分界。切换 Agent 时需要确认清空已有会话。[会话状态](<../src/app/(site)/_components/admin/ai/use-ai-session.ts>)

从 Agent 管理点「保存并试跑」可以保存并打开临时会话。同一 Agent 保留已有消息并标出配置变更，新的配置从下一轮起生效。可用「清空重测」从空上下文开始。[Agent 管理组件](<../src/app/(site)/_components/admin/ai/ai-agent-management.tsx>)

`POST /api/ai/agents/:id/chat` 接收 SDK 的 `{ messages, modelConfigId? }`，返回 UI message SSE。统一入口 `/api/ai/agents/chat` 另接收 `agentId`。省略 `modelConfigId` 时沿用该 Agent 的绑定。每轮开始读取 Agent 和模型配置并附上实际配置 ID 及 revision。请求最多 512 KiB、40 条消息，单条文字最多 32000 字符。[对话路由](../src/server/modules/ai/agents/agents.route.ts) · [对话服务](../src/server/modules/ai/agents/agent-chat.service.ts)

## 文章 Agent

文章 Agent 提供下表工具。自定义 Agent 按配置启用同一工具清单。

| 工具              | 操作                                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| `post-list`       | 按标题、slug 或状态分页查找文章，返回 ID、标题和工作稿版本。                                                         |
| `post-read`       | 按 ID 或完整 slug 读取工作稿或公开版本的文章属性和正文，使用 `nextOffset` 续读长正文。                               |
| `post-create`     | 根据 slug、文章属性和正文直接创建工作稿。                                                                            |
| `post-update`     | 使用当前工作稿版本只保存指定字段，可替换整篇正文、精确替换片段或插入图片。发布在原编辑器中进行。                     |
| `article-summary` | 按文章 ID、slug 或给出的完整正文生成摘要。指定文章时默认用工作稿。明确要求保存公开摘要时，用已发布正文更新摘要缓存。 |
| `post-draft`      | 根据概述生成可审阅的初稿，用户可从卡片保存为新工作稿。                                                               |
| `generate-image`  | 每次生成一张图片并保存到素材库。                                                                                     |

AI SDK 串行执行工具，每轮最多调用 8 次工具，其中最多 4 次生图。单步模型输出上限为 4000 token。启用生图时总期限为 600 秒，其余为 180 秒。工具开关控制当前轮可执行的工具，历史消息按站点注册工具的输入和输出 Schema 校验。关闭工具后仍可携带上轮的已完成结果。[文章工具 Schema](../src/lib/ai-article.ts)

## 校验与错误

| 条件                                              | 行为                                                                                |
| ------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 未登录 / 非站长                                   | 401 `AI_AUTH_REQUIRED` / 403 `AI_FORBIDDEN`。                                       |
| 跨来源请求                                        | 403 `AI_ORIGIN_REJECTED`。                                                          |
| 请求体超限                                        | 413 `AI_REQUEST_TOO_LARGE`。                                                        |
| 空消息、system 角色、未知 Tool、重复消息或调用 ID | 400 `AI_INVALID_MESSAGES`。                                                         |
| 消息含上轮未完成或失败的 Tool                     | 转成明确的未完成/失败历史文字，不重新执行旧调用。                                   |
| 所选模型缺失、未验证或缺少可用凭据                | `AI_MODEL_NOT_READY`，提供模型配置入口。                                            |
| 并发更新 Agent 或文本模型                         | 返回 409 `AI_REVISION_CONFLICT` 或 `AI_MODEL_REVISION_CONFLICT`，重新加载后再修改。 |
| 绑定的模型已不存在                                | 返回 409 `AI_AGENT_MODEL_NOT_FOUND`，需要重新选择模型。                             |
| 文本模型删除需要替换或确认                        | 返回 409 `AI_MODEL_REPLACEMENT_REQUIRED` 或 `AI_MODEL_CONFIRMATION_REQUIRED`。      |
| Tool 停用 / 达到调用上限                          | `AI_TOOL_DISABLED` / `AI_TOOL_LIMIT`，不执行该 Tool。                               |
| 停止 / 超时                                       | `AI_RUN_CANCELLED` / `AI_RUN_TIMEOUT`，不把部分结果当成功初稿。                     |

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

[通用 Agent 类型](../src/lib/ai-agent.ts) · [文章 Agent 类型](../src/lib/ai-article-agent.ts) · [对话路由](../src/server/modules/ai/agents/agents.route.ts) · [配置服务](../src/server/modules/ai/agents/agent-config.service.ts) · [对话服务](../src/server/modules/ai/agents/agent-chat.service.ts) · [文章 Agent 定义](../src/server/modules/posts/agent/article.agent.ts)
