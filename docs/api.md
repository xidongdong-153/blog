---
description: 'Hono HTTP 路由、站长文章 MCP 与 OAuth 接入、进程内 Service 调用'
status: implemented
paths:
  - 'src/server/app.ts'
  - 'src/app/api/**'
  - 'src/app/.well-known/**'
  - 'src/app/(site)/oauth/mcp/**'
  - 'src/app/(admin)/admin/mcp/**'
  - 'src/server/modules/**'
  - 'src/server/shared/response.ts'
  - 'src/server/infra/email.ts'
  - 'server.ts'
---

# API 与服务调用

[Hono 应用](../src/server/app.ts)使用 `basePath('/api')`，通过 `src/app/api/[[...route]]/route.ts` 的 `hono/vercel` 适配器接入 Next.js，runtime 为 nodejs，导出 GET/POST/PUT/PATCH/DELETE/OPTIONS。

普通 HTTP API 统一在 Hono 内承载；RSS 等非 /api 协议端点保留 Next Route Handler。访客 `/api/visitors/socket` 是 [server.ts](../server.ts)直接处理的 WebSocket upgrade，不是 Hono HTTP 端点。总体数据流见[架构](architecture.md)。

## 路由装配

| URL                    | 模块文件                                                         | app.ts 挂载                   |
| ---------------------- | ---------------------------------------------------------------- | ----------------------------- |
| `/api/system`          | system/system.route.ts                                           | /system                       |
| `/api/admin/posts`     | posts/posts.route.ts                                             | /admin/posts                  |
| `/api/admin/notes`     | notes/notes.admin.route.ts                                       | /admin/notes                  |
| `/api/admin/projects`  | projects/projects.admin.route.ts                                 | /admin/projects               |
| `/api/admin/settings`  | settings/settings.admin.route.ts                                 | /admin/settings               |
| `/api/admin/users`     | users/users.admin.route.ts                                       | /admin/users                  |
| `/api/admin/summaries` | posts/posts-summaries.admin.route.ts                             | /admin/summaries              |
| `/api/admin/monitor`   | monitor/monitor.admin.route.ts                                   | /admin/monitor                |
| `/api/admin/logs`      | system/system-log.admin.route.ts                                 | /admin/logs                   |
| `/api/admin/links`     | links/links.admin.route.ts                                       | /admin/links                  |
| `/api/admin/comments`  | comments/comments.admin.route.ts                                 | /admin/comments               |
| `/api/admin`           | admin/admin.route.ts                                             | /admin                        |
| `/api/mcp`             | mcp/mcp.route.ts                                                 | /mcp                          |
| `/api/presence`        | presence/presence.route.ts                                       | /presence                     |
| `/api/links`           | links/links.route.ts                                             | /links                        |
| `/api/visitors`        | visitors/visitors.route.ts                                       | /visitors                     |
| `/api/config/auth`     | auth/auth-config.route.ts，内部路径 /auth                        | /config                       |
| `/api/comments`        | comments/comments.route.ts                                       | /comments                     |
| `/api/auth`            | auth/auth.route.ts                                               | /auth                         |
| `/api/ai`              | ai/text-model/summary-config.route.ts、ai/agents/agents.route.ts | 两者均挂在 /ai                |
| `/api/ai`              | ai/capabilities/capabilities.route.ts                            | /ai（MCP 连接与 Skills 配置） |
| `/api/ai/images`       | ai/images/images.route.ts                                        | /ai/images                    |
| `/api/ai/assets`       | assets/assets.route.ts                                           | /ai/assets                    |
| `/api/media/ai`        | assets/assets.route.ts 的 publicAiAssetsRoute                    | /media/ai                     |

表中模块路径相对于 `src/server/modules/`。新增端点放对应域，route 解析并校验请求，Service 承担业务逻辑与事务边界，Repository 承担 Drizzle 数据访问。新增独立域在 app.ts 链式挂载；URL 小写，多词用 kebab-case。Agent 的 MCP 连接和 Skills 配置见[工具与技能](ai.md#工具与技能)。

## 站长文章写作接口

`POST /api/admin/posts/writing-assistance` 接收编辑器当前的 MDX 正文，返回 `ApiResponse`。按操作读取 `data` 中的候选内容。

| 请求                                    | `data`            |
| --------------------------------------- | ----------------- |
| `{ action: 'summary', content }`        | `{ summary }`     |
| `{ action: 'polish', content, range? }` | `{ replacement }` |

`content` 为非空正文，沿用文章正文的 1 MiB UTF-8 限制。`range` 为 `{ from, to }`，以 JS UTF-16 偏移指定左闭右开的选区，省略时润色整篇。服务端校验替换后的完整 MDX，再返回候选。默认模型尚未启用时返回 `AI_MODEL_NOT_READY`。[编辑器 AI](content.md#编辑器-ai) · [文章写作服务](../src/server/modules/posts/posts-writing.service.ts)

### 链接预览抓取接口

`POST /api/admin/posts/link-previews/unfurl`（挂载于 `posts/posts.route.ts`，需站长登录鉴权）接收 `{ url, forceRefresh? }` 或 `{ urls, forceRefresh? }`（单次最多 10 个 HTTP/HTTPS 链接），规范化为标准 URL 并返回 `ApiResponse<{ previews: LinkPreviewData[] }>`。服务端复用 [ssrf.ts](../src/server/infra/ssrf.ts)（规范化去除 IPv6 方括号与末尾点号再校验公网 IP）、限制手动重定向最多 3 跳、单链接 8 秒超时及响应字节上限（JSON 128 KiB / HTML 512 KiB 遇 `</head>` 截断），按平台 `oEmbed` → `OGP` → `<title>` → 降级顺序提取并持久化至 `site_link_previews`。[链接预览服务](../src/server/modules/posts/link-preview.service.ts) · [内容管理](content.md#编辑预览与-mdx)

## 站长笔记简介接口

`POST /api/admin/notes/generate-description` 仅供站长使用，严格接收 `{ title: string, content: string }`。标题可以是空串，正文沿用笔记的 1 MiB UTF-8 限制。接口返回 `ApiResponse<{ description: string }>`，不写入笔记或文章摘要缓存。

缺少可概括的文字返回 `400 NOTE_INVALID_INPUT`。默认文本模型未就绪或配置无效时，分别返回 `400 AI_MODEL_NOT_READY` 或 `400 AI_MODEL_CONFIG_INVALID`。上游未正常完成或候选不符合中文纯文本要求时返回 `502`，请求超时返回 `504`。[生成服务](../src/server/modules/notes/notes-description.service.ts) · [笔记编辑与展示](content.md#笔记)

## 站长文章 MCP

在支持远程 MCP 和 OAuth 的客户端中选择 Streamable HTTP，填写 `BETTER_AUTH_URL` 对应站点的 `/api/mcp` 地址。后台「MCP 授权」页可复制完整地址。客户端通过 `401` 响应里的 `WWW-Authenticate` 找到授权服务器，通过客户端元数据文档（CIMD）或动态注册（DCR）登记。站长在博客里用已启用的 GitHub 或 Google 账号登录，核对客户端、回调地址和权限后同意。

授权采用授权码与 PKCE S256。站长邮箱必须已验证且与 `ADMIN_EMAIL` 匹配。客户端用针对本站 `/api/mcp` 签发的令牌访问。只填地址连接时，默认申请四项文章管理权限及续期权限。客户端也可明确申请较小范围，例如 `posts:read`。站长确认后即可直接操作，权限不足时工具返回 `403 insufficient_scope` 并列出所需权限。站长可在 `/admin/mcp` 撤销某个客户端，原访问令牌和刷新令牌随即失效。

| 工具                               | 权限            | 请求与结果                                                                                                                                        |
| ---------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `posts_list`                       | `posts:read`    | `query` 搜索工作稿标题或 slug。`status` 支持 `all`、`draft`、`published`、`unpublished_changes`。`page` 从 1 开始，每页 20 篇，返回状态和版本号。 |
| `posts_get`                        | `posts:read`    | 给 `id` 或完整 `slug`，通过 `version` 选择 `draft` 或 `published`。返回所选版本的 MDX 和属性。                                                    |
| `posts_create`                     | `posts:write`   | 给 `slug` 和 `document`。新文章进入草稿，空草稿可传 `{}`。省略日期时取首次提交的 UTC 日期。                                                       |
| `posts_update`                     | `posts:write`   | 给 `id`、当前 `revision` 及要改的 `slug` 或 `document` 字段。保存只修改工作稿。                                                                   |
| `posts_publish` / `posts_withdraw` | `posts:publish` | 给 `items`，每项含 `id` 和 `revision`。发布会校验 MDX 并更新公开版本，撤回保留工作稿和评论。                                                      |
| `posts_delete`                     | `posts:delete`  | `items` 与发布相同。永久删除文章、关联评论和摘要。                                                                                                |

每次写入都要提供 `requestId`。发布、撤回和删除每次接收 1 至 20 篇文章，逐篇提交。返回的 `results` 与输入顺序一致。一次调用可能同时包含成功项和失败项，读取每项的 `success` 和 `error` 即可定位文章。版本冲突会带回 `currentRevision`，先重新读取工作稿，再决定怎样合并。

连接中断后，服务端可能仍在处理已接收的批次。用同一 `requestId` 和原参数重连，服务端返回已完成项的回执，并继续处理剩余文章。如果已经修正了正文、改用了新版本号或删掉了批次中的某篇文章，要为这次操作换一个请求号。

如果客户端用 CIMD 连接时报 `Failed to fetch metadata document`，检查博客服务器对客户端元数据域名的 DNS 解析。服务只连接可公开路由的 HTTPS 地址。本地代理若把域名解析到 `198.18.0.0/15` 等保留网段，需要给该域名使用真实公网解析。

协议入口见 [MCP 路由](../src/server/modules/mcp/mcp.route.ts)，文章校验和发布行为见[内容管理](content.md)。

## 响应封装

系统和通用接口使用 [response.ts](../src/server/shared/response.ts)：

```ts
export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  code?: string
  meta: {
    timestamp: number
    requestId?: string
  }
}

export function createSuccessResponse<T>(data: T, requestId?: string): ApiResponse<T>
export function createFailureResponse(error: string, requestId?: string, code?: string): ApiResponse<never>
```

`meta.timestamp` 是毫秒时间戳。`/api/*` 请求由全局 `requestIdMiddleware` 透传或生成 `X-Request-Id` 响应头，使用 `jsonSuccess` / `jsonFailure` / `createRouteErrorHandler` 的路由同时在 `meta.requestId` 中返回该请求号。前端保留 HTTP 状态与稳定错误码，不靠提示文案匹配恢复入口。

`/api/links/*` 与 `/api/visitors/*`（`/api/visitors/bootstrap`、`/api/visitors/stats`）统一返回 `ApiResponse` 封装。`GET /api/presence` 直接返回 `PublicPresence`，活动订阅使用 SSE。认证由 Better Auth 原生 Handler 处理，AI 对话使用 SDK 原生 UI message SSE，图片生成成功时返回图片字节。

route 捕获 Service 的领域错误并映射状态码；文章版本冲突、评论、友链与 AI 的错误范围以各 route 和公共 Schema 为准。不把数据库异常或上游敏感响应原样透传给浏览器。AI 的稳定错误码见[AI 文档](ai.md)。

## 后台系统日志

从后台「工作台 → 系统日志」进入 `/admin/logs`。默认查最近 24 小时的错误与警告，时间按 UTC 显示。首期采集从 Next 请求处理器抛到 Node HTTP 外层的异常、友链写入或通知失败、后台手动批量摘要结果。上线后开始记录，有效查询窗口最长 7 天。数据库健康历史从 `/admin/monitor?tab=health` 查。启动、原始运行输出和部署任务可分别在 blog 容器日志和 GitHub Actions 查看。

`GET /api/admin/logs` 仅供站长读，响应使用 `private, no-store`。`period` 支持 `24h` 和 `7d`，`level` 支持 `attention`（错误与警告）、`error`、`warn`、`info` 和 `all`，`source` 支持 `all`、`application`、`links` 和 `summaries`。`q` 最多 100 字符，可查摘要、事件码、事件编号或申请编号。每页最多 50 条，下一页沿用相同筛选和返回的 `nextCursor` 作为 `before`。处理器返回 `400` 表示筛选无效，`503` 表示读取失败，`data.status` 为 `not-ready` 表示事件表尚未迁移。[查询实现](../src/server/modules/system/system-log.service.ts) · [日志接口](../src/server/modules/system/system-log.admin.route.ts)

## 友链申请与审批

`POST /api/links/apply` 保存待审申请后返回 HTTP 200 和统一 `ApiResponse` 封装（`{ success: true, data: { message: '申请已受理' }, meta }`）。`GET /api/links/review` 与 `POST /api/links/review` 同样返回 `ApiResponse` 封装（审核结果在 `data.message`）。输入校验或写入失败时返回对应的 HTTP 状态和 `{ success: false, error, meta }`。站长通知在回包后发送。邮件未配置或投递失败时，服务日志记录申请 ID 与原因，站长可在 `/admin/links` 继续处理。

通知邮件中的审批链接有效期为 7 天（以 `v2:` 摘要校验）。申请通过、拒绝或后台修改状态时，审批链接同时失效；审批链接失效后，待审申请仍可在 `/admin/links` 处理。[友链路由](../src/server/modules/links/links.route.ts) · [友链服务](../src/server/modules/links/links.service.ts)

## 访客统计

同一 Blog 进程中的 HTTP 路由与 WebSocket 共用访客会话和累计访客数。广播与 `GET /api/visitors/stats` 批量核查有效会话中不同 slug 的公开状态，移除已撤回文章的在读人数。没有文章阅读会话时跳过文章查询，站点在线人数照常统计。单篇统计与 WebSocket 阅读登记通过 slug 核对已发布文章 ID。[访客服务](../src/server/modules/visitors/visitors.service.ts)

## Service 调用

RSC、Server Actions 和离线脚本直接 import Service。友链页面调用 `getApprovedFriendLinks`，状态页面调用 `getStatusPageData`，文章详情调用 `getPublicPostSummary`。公开内容保留 `src/lib/content.ts` 入口。

浏览器的评论、登录、友链申请、文章管理和 AI 设置通过 /api 发 HTTP。页面不直接拼复杂 SQL、不向自己的 localhost API 发 fetch；业务编排与状态转换归 Service，持久化读写下沉至同域 Repository。跨模块调用公开 Service 或类型，不访问私有状态。

## 外部服务

- 博客通过 `PUT /api/presence/report` 接受采集器鉴权上报。`GET /api/presence` 返回当前公开快照，`GET /api/presence/events` 提供页面使用的 SSE 订阅。读取模式、事件和过期规则见[活动接口](presence.md)。
- 友链和评论通知通过 Resend HTTP API 发送。友链邮件请求超时为 5 秒。申请通知使用 `RESEND_API_KEY` 和 `FRIEND_APPLY_NOTIFY_EMAIL`。[邮件适配](../src/server/infra/email.ts)
- 模型协议、Base URL 安全校验、重定向、凭据和错误分类由[AI 文档](ai.md)维护。Service 用安全错误码与消息隔离上游异常。

外部调用设置明确超时或取消信号，凭据来自环境变量或加密存储；日志不打印原始 Key、正文、提示词或上游响应。
