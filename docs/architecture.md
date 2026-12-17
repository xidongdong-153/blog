---
description: 'Next.js 页面、服务模块、基础设施、内容源与源码放置规则'
status: implemented
paths:
  - 'server.ts'
  - 'src/app/**'
  - 'src/server/**'
  - 'src/lib/content.ts'
  - 'src/site.config.ts'
  - 'src/profile.config.ts'
---

# 架构与目录

Next.js 16 + React 19 + TypeScript strict + Tailwind CSS 4，App Router 单应用。HTTP API 使用 Hono；数据存入 libSQL/Turso，由 Drizzle 管理。文章、笔记、项目与运行时站点/个人资料配置覆盖均由数据库持久化管理，代码默认配置作为未配置字段的回退兜底。

## 运行与数据边界

```mermaid
flowchart TD
  Browser["浏览器"] --> Pages["Next.js 页面"]
  Browser --> API["Hono HTTP API"]
  Pages --> Content["公开内容读取"]
  Content --> Services["业务 Service"]
  Pages --> Services
  API --> Services
  Services --> Repositories["数据访问 Repository"]
  Repositories --> DB["libSQL / Turso"]
  Services --> Infra["AI、邮件、Mac 活动服务"]
```

- `pnpm dev` 默认监听 `127.0.0.1:4410`，`NODE_ENV=production pnpm start` 默认监听 `127.0.0.1:4400`。两者共用启动入口，均可通过 `HOST` 和 `PORT` 覆盖。[server.ts](../server.ts)
- 普通 HTTP 交给 Next.js；`/api/*` 由 catch-all Route Handler 转发到 [Hono 应用](../src/server/app.ts)。`/api/visitors/socket` 的 WebSocket upgrade 由 `server.ts` 直接分流，不经过 Hono HTTP 路由。
- RSC、Server Actions 和离线脚本在进程内读 Service，不向自己的 `/api` 发 HTTP。浏览器动态交互走 API，搜索由 RSC 下发公开数据后在内存完成。具体调用约定见 [API](api.md)。
- [src/lib/content.ts](../src/lib/content.ts) 是公开内容读取入口；文章与笔记均异步读数据库公开数据，React cache 仅做单次 RSC 请求去重。
- `tools/mac-presence/` 在 Mac 的图形登录会话运行，向 Blog 写入当前活动。Blog 按配置读取数据库快照或旧服务。访客连接由 visitors 模块管理。

## 顶层路径

| 路径                                 | 职责                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app/(site)/`                    | 公开页面；路由组不增加 URL 前缀                                                                                                      |
| `src/app/(admin)/`                   | 后台管理页面与独立工作台壳层（脱离公开页头、页脚与背景画布）                                                                         |
| `src/app/(site)/_components/<功能>/` | 页面组件，按 site、home、blog、notes、comment、links、visitor、admin（含 shell/overview/posts/ai/assets/mcp/ui）分组                 |
| `src/server/modules/<域>/`           | posts、notes、projects、settings、users、monitor、auth、comments、links、ai、assets、mcp、presence、visitors、admin、system 业务模块 |
| `src/server/infra/`                  | 数据库、模型客户端、凭据加密、邮件等跨模块基础设施                                                                                   |
| `src/server/shared/`                 | 跨模块无状态工具，统一响应封装等                                                                                                     |
| `src/lib/`                           | 内容读取、浏览器可用 Schema、日期、搜索与协议等入口                                                                                  |
| `src/site.config.ts`                 | 站点标题、导航、社交链接与正式域名                                                                                                   |
| `src/profile.config.ts`              | 个人简介、技术栈、经历与教育                                                                                                         |
| `scripts/`                           | 数据库连通性检查与 Docker 发布脚本                                                                                                   |
| `docs/`                              | 本项目的主题文档与索引                                                                                                               |

文章与笔记的存储、编辑与导入导出契约见[内容管理](content.md)。

`src/app/` 还包含根布局、字体加载、全局样式、not-found、sitemap、robots 和 RSS。字体文件位于 `src/app/fonts/`。路径别名 `@/*` 指向 `src/`。

## 页面与组件放置

页面文件用 `page.tsx` 和 default export，布局用 `layout.tsx`。根布局管 metadata 模板与主题防闪烁；公开站点布局（`(site)/layout.tsx`）放共享页头、页脚和背景；后台路由组（`(admin)/layout.tsx` 与 `(admin)/admin/layout.tsx`）独立挂载 `AdminUiProvider`、站长鉴权与 `AdminShell` 工作台壳层。

不在仓库根另建 `app/` 或 `pages/`，不建第二套 `src/components/`。页面私有组件不移到 `src/lib/`，也不按 ui/common 另建顶层组件分组。管理后台复用 `admin/ui/`（Radix Primitives + Tailwind 基础控件）与 `admin/shell/`（壳层导航与命令面板），业务组件按域放 `admin/overview/`、`admin/posts/`、`admin/ai/`、`admin/assets/`、`admin/mcp/`。

管理页面和 API 分别鉴权。服务端页面读取 session 并用 `isSiteAdmin` 校验站长，未登录或非站长调用 `notFound()` 隐蔽路由；metadata 禁止索引、跟随和缓存。不能只靠隐藏前端入口保护后台。

## 服务模块放置

采用轻量的 `repository -> service -> route` 分层：

| 文件                 | 职责                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `<域>.repository.ts` | 纯函数式 Drizzle 查询与数据写入；复杂多聚合域可拆子仓储（如 `posts-summary.repository.ts`） |
| `<域>.service.ts`    | 业务逻辑、输入/权限校验、外部服务编排、事务边界控制、状态转换与领域错误映射                 |
| `<域>.route.ts`      | HTTP 输入解析与校验、调用 Service、映射响应和状态码                                         |
| `<域>.types.ts`      | 该域公共入参、DTO 和展示类型；已有浏览器共享 Schema 留在 src/lib                            |

- **Repository 约束**：仅导出纯函数，末尾参数统一为 `db: DbExecutor = defaultDb`（来自 [client.ts](../src/server/infra/db/client.ts)，兼容 `AppDatabase` 与 `AppTransaction`）；超过 2 个业务参数或含可选过滤条件时收拢为具名对象。不做 Zod 校验、不调外部 API、不开事务、不抛带 HTTP 状态码的业务错误。
- **Service 约束**：事务边界留在 Service（`database.transaction(async (tx) => ...)`），将 `tx` 透传给同一 Repository 函数；SQLite 唯一约束与锁忙判断统一使用 [errors.ts](../src/server/infra/db/errors.ts) 的 `isUniqueConstraintError` 与 `isDatabaseBusyError`。Service 不再直接导入 `drizzle-orm` 或 `schema/*` 表值（仅允许 `import type` 与公共键常量）。
- **跨模块数据边界**：所有表写操作严格归属所属模块 Repository，跨模块联动写或清理通过调用目标模块 Repository 并透传 `tx` 完成；`siteSettings` 表读写统一收口至 `settings.repository.ts`。明确豁免：`comments.repository.ts` 只读关联 `user`/`account`、`admin.repository.ts` 作为后台只读聚合看板（严禁任何写操作），以及 `auth/auth.config.ts` 的 Better Auth Drizzle 适配器初始化。
- **按需拆分**：一个模块可按子功能拆文件，不强制每个域都有齐套文件；纯编排或无直接 SQL 访问的模块（如 `monitor`）不强行拆分空壳 repository。新增模块在 `src/server/app.ts` 链式挂载；`AppType` 从 `typeof app` 推导。

跨模块调用对方导出的 Service 或公共类型，不读取私有状态，不在模块外建 re-export 过渡文件。技术适配放 `infra/`，无状态跨域工具才放 `shared/`；不在 server 根目录平铺第二套 routes/services。页面不直接写复杂 SQL，公开内容不在组件里直接读文件。
