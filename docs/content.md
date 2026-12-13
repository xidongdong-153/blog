---
description: '文章工作稿与公开快照、MDX 编辑、AI 写作、导入导出与数据库笔记'
status: implemented
paths:
  - 'src/lib/content.ts'
  - 'src/lib/posts.ts'
  - 'src/lib/notes.ts'
  - 'src/lib/link-cards.ts'
  - 'src/lib/date.ts'
  - 'src/lib/blog-meta.ts'
  - 'src/server/modules/posts/**'
  - 'src/server/modules/notes/**'
  - 'src/app/(admin)/admin/posts/**'
  - 'src/app/(admin)/admin/notes/**'
  - 'src/app/(site)/_components/admin/posts/**'
  - 'src/app/(site)/_components/admin/notes/**'
---

# 内容管理

博文与笔记均存入数据库。公开页面通过 `src/lib/content.ts` 读取；文章写入、管理和导入导出由 `src/server/modules/posts/` 负责，笔记由 `src/server/modules/notes/` 负责。浏览器可用的输入类型和 Zod 校验分别在 `src/lib/posts.ts` 和 `src/lib/notes.ts`，客户端不能值导入数据库或服务端模块。

## 博文存储与发布

- `site_posts` 保存稳定 ID、唯一 slug、工作稿 `document`、当前公开快照 `published` 和版本号；两份快照各自包含完整正文、标签和其他元数据。
- `getAllBlogPosts()`、`getBlogPost(slug)` 分别读取公开文章列表和详情，查询列为 ID、slug 和已发布快照。`getAllBlogPostMetadata()` 从已发布快照提取不含正文的元数据，供首页、页头、归档、标签索引、RSS 和 sitemap 使用。查询入口见 [content.ts](../src/lib/content.ts)、[posts.service.ts](../src/server/modules/posts/posts.service.ts)。
- 公开文章返回 `draft: false`。详情、评论、单篇访客统计、RSS 和 sitemap 均以公开快照判定文章可见性。管理服务使用 `ManagedPost` 读取工作稿。
- 保存仅更新工作稿。发布检查指定版本的正文后，原子替换公开快照；版本冲突返回 409，原公开内容保持可用。
- 撤回取消公开快照，保留工作稿和评论；永久删除在事务内清理文章、关联评论和摘要。
- 文章首次发布后锁定 slug。评论的 `targetKey` 使用文章 ID，公开组件仍传 slug，由服务端解析稳定键。
- 新文章、更新、撤回不需要代码构建。文章相关公开页面采用动态 SSR，读取只做 React 单请求去重；RSS 不使用长期公开缓存。

## 字段与限制

| 字段                           | 规则                                                                       |
| ------------------------------ | -------------------------------------------------------------------------- |
| slug                           | 最长 128 字符，小写字母、数字与单个连字符分隔                              |
| title                          | 最长 240 字符；草稿允许为空，发布前必须非空                                |
| content                        | UTF-8 不超过 1 MiB；草稿允许未完成的语法，发布前完整校验                   |
| description                    | 最长 1000 字符，缺省为空                                                   |
| category                       | tech / tinkering / thoughts，缺省 tech                                     |
| date / updatedDate             | 合法 YYYY-MM-DD；更新日期允许空字符串                                      |
| tags                           | 最多 30 项，每项 1 至 60 字符，去空白并去重                                |
| heroImage                      | 最长 2048 字符；HTTP(S) URL 或站点公共资源路径；不依赖 Next 图片优化白名单 |
| heroColor                      | 空字符串或 3/6 位十六进制色值                                              |
| aiGenerated / disableAiSummary | 布尔值，缺省 false；错误类型拒绝写入                                       |

新增内容表时间存 ISO 字符串。组件显示日期调用 `formatDate`，均按 UTC 渲染。

## 编辑、预览与 MDX

后台文章台账入口为 `/admin/posts`，新建与编辑路由为 `/admin/posts/new` 与 `/admin/posts/[id]/edit`。列表、导入页与外部预览界面不展示内部并发锁版本号 `rN`（`revision` 仅保留在服务端接口与冲突检测中）。

- **全视口融合顶栏与视图切换**（`post-editor.tsx`）：编辑路由在 `AdminShell` 中隐藏壳层顶栏并切换为全视口无框画布（`h-dvh`）。单行融合顶栏（`h-11`）左侧承载返回文章列表（专注态切为「退出专注」）、发布状态与保存节律；中部提供视图分段切换（桌面端 `编辑 / 分栏 / 预览`，`< lg` 收敛为 `编辑 / 预览`，`< sm` 下沉至紧凑二级条）；右侧聚合大纲、属性抽屉、专注写作、AI 菜单、外部预览、保存与发布（发布前经 `post-publish-dialog.tsx` 做标题、摘要、slug、封面与未保存状态就绪检查，点击条目可直接跳转对应输入）。
- **纸面题头与正文编辑**（`markdown-editor.tsx`）：Tiptap 仅在编辑页客户端按需加载（`ssr: false`），以纯文本节点保留 MDX 原文，切至纯预览态时隐藏但保持挂载以保留撤销历史与光标。分类、日期、slug 入口、衬线标题与导语组成纸面题头，直接嵌入编辑区滚动流顶部随正文滚动；正文工具栏提供标题、行内格式、插图、段落块、代码块/KaTeX/MDX 组件片段、撤销重做与快捷键参考。支持显式保存、保存失败保留输入，以及未保存离开拦截（覆盖 `beforeunload`、链接点击捕获及后台命令面板派发的 `admin:before-navigate` 事件）。
- **可拖拽分栏与双向同步滚动**：桌面端分栏提供可拖拽发丝线隔条（范围 `35%–65%`，支持键盘方向键/`Home`/`End`/`Enter`/`0` 调节，双击隔条或点击底栏比例可重置为 `50:50`，比例持久化到 `localStorage`），并支持开关双向比例同步滚动。
- **纯前端大纲跳转轨**（`post-outline.tsx`）：在客户端直接扫描正文 `##`–`####` 标题（跳过围栏代码块），复用 `github-slugger` 生成与 `rehype-slug` 一致的锚点 ID；桌面端以可折叠左侧大纲轨展开，`< lg` 收进顶栏轻浮层，点击节点同步定位编辑器原文偏移与预览对应标题。
- **专注写作模式**：可通过顶栏按钮或 `⌘⇧F` / `Ctrl+Shift+F` 切换（无打开浮层时按 `Esc` 退出），开启时自动收起属性抽屉，并通过 `data-writer-focus="true"` 联动 `globals.css` 隐藏 `AdminShell` 侧栏与顶栏。
- **文章属性抽屉**（`post-properties-panel.tsx`）：复用共享 `SideDrawer` 按需从右侧滑出，以四组发丝线分区收纳元数据——默认展开「基础信息」（slug 与标题建议生成、分类、标签输入与已有标签点选）与「发布设置」（文章日期与内容更新日期双列 `DatePicker`）；默认折叠「封面与色调」（封面 URL、素材库选图与缩略图预览、主题色拾色器与预设）与「AI 选项」（AI 生成、关闭 AI 摘要）。点击题头元信息、发布检查项或保存校验报错字段时，自动打开抽屉、展开对应折叠组并聚焦目标控件。
- **快捷键与统一底栏**：正文编辑器内 `⌘K` / `Ctrl+K` 用于插入 Markdown 链接，`⌘⇧K` / `Ctrl+Shift+K` 唤起后台全局命令面板（详见[组件约定](components.md#admin-通用界面与表单约定)）；`⌘S` 保存草稿、`⌘⇧F` 切换专注写作。底部状态栏统一汇总字数、阅读时长、行数与体积配额（`KB / 1024 KB`，超 85%/100% 语义警示），分栏态附同步滚动开关与比例重置，预览/分栏态同步显示实时预览状态。

正文工具栏的「插图」可以从素材库选图，在光标处插入带替代文本的 Markdown。封面在属性抽屉的「封面与色调 → 封面 URL → 从素材库选择」设置。也可以在 AI 工作台请文章 Agent 把图片插到工作稿的指定段落。私有图片随引用它的文章发布而开放。[Agent 生图与文章配图](ai.md#agent-生图与文章配图)

内部预览（`live-mdx-preview.tsx`）在正文变化后防抖 350ms，通过鉴权 Server Action 渲染当前 MDX，不保存工作稿；忽略过期响应，语法错误时保留并标记上次成功内容，在写作台内隐藏独立预览顶栏并将状态统一汇报至底栏，顶部同步渲染封面、元信息、标题、摘要与 `heroColor` 顶光。独立的「保存并外部预览」按钮保存后在新窗口打开工作稿预览页（`/admin/posts/[id]/preview`），仅站长可访问；该页置于纯净居中预览壳层（无站点与后台导航、不挂评论或触发访客登记），顶部展示「工作稿预览」与文章发布状态，不暴露 `rN`，若检测到工作稿版本变化则提示返回编辑器保存并刷新预览。内部预览接收服务端编译结果，由 `MDXRemote` 渲染；公开正文与外部预览继续使用 `MdxContent`。三处共用 `mdx-components.tsx` 组件映射及 `posts/mdx-options.ts` 编译配置，保持代码高亮、公式、表格、图片、目录锚点一致。

MDX 允许 Markdown、预设 HTML 元素和现有 `Callout`、`Collapse`、`Figure`、`Video`、`LinkCard`；拒绝任意 JavaScript、import/export、属性表达式、展开属性、事件处理器、未知组件和危险 URL。布尔属性使用简写，例如 `<Collapse title="详情" defaultOpen>`。`Callout` `type` 只支持 `note` / `tip` / `warning` / `important`。`LinkCard` 仅允许块级空节点写法，必填字符串属性 `url`（HTTP/HTTPS，最长 2048 字符），支持可选 `title`、`description`、`platform`（`x` / `github` / `youtube` / `bilibili` / `web`），且不允许布尔简写或重复属性。校验基于 AST，发布时还需通过实际编译。

- **链接预览卡片与元数据快照**：正文支持显式 `<LinkCard url="https://..." />` 与独占一行裸链（作为 `root`、`Callout` 或 `Collapse` 下段落的唯一非空节点）自动升格为 `<LinkCard>`；段落内行内链接及 `[url](url)` / `[label](url)` 保持普通 `<a>`。编辑器工具栏提供 `<LinkCard url="" />` 片段，粘贴独立 `http(s)://` 链接时非阻塞调用预览抓取接口预热缓存；文章创建、保存与发布时按最多 20 条、并发 3 的上限尽力抓取外链元数据并写入 `site_link_previews`（导入不发外网请求），超时或失败自动降级。页面渲染与后台预览通过 `createPostMdxOptions({ linkPreviews })` 注入单次只读数据库快照，作者显式传入的属性始终优先于缓存。

## 编辑器 AI

在新建或编辑文章页面打开「AI 写作」菜单，入口位于桌面顶栏或窄屏次栏。先在 AI 工作台启用默认模型。[默认模型与凭据](ai.md#默认模型与凭据)

- **生成初稿**根据写作概述填充文章属性和正文，继续编辑后手动保存。
- **生成摘要**读取编辑器里当前的正文，包括未保存的改动。查看候选后用「填入导语」更新题头导语（`description`）。
- **润色正文**在编辑或分栏中选中文本时润色选区。预览模式或没有选区时润色整篇。查看候选后点「替换正文」或「替换选中内容」，可用编辑器的撤销恢复原文。

取消或生成失败时保留编辑器原内容。生成期间若修改了请求对应的内容，重新生成候选再应用。用原有「保存」和「发布」操作写入工作稿和公开快照。公开详情的 AI 摘要基于已发布正文，有独立生成和读取入口。[公开摘要缓存](ai.md#公开摘要缓存)

## 导入导出

- 单篇支持 .md / .mdx，以 YAML frontmatter 携带元数据，正文保留原文。批量 ZIP 内使用 `<slug>/post.mdx`，manifest 版本为 1。
- 导出必须选择工作稿或公开版本。该功能导出文章，不包含账号、评论、AI 凭据或媒体附件。
- 导入只创建草稿，不信任文件中的发布状态。先预检，再确认写入；重名不能自动覆盖，批量写入失败整体回滚。
- 单次最多 100 篇，文件及解压后总量均不超过 20 MiB。ZIP 拒绝非法路径、链接、重复条目及非内容文件；不解压到项目目录、不自动抓取外链。
- YAML 使用不自动转换日期的 schema，避免将 2026-02-30 静默转成其他日期。导出再导入应保持正文字符、标签、日期和 AI 开关一致。

## 来源与搜索

`aiGenerated` 与主题标签、摘要开关独立。主要由 AI 起草的文章保留来源标记，纠错或排版辅助不改变人工来源。`/blog?source=human` 只显示非 AI 文章；顺序为已发布、来源、分类计数与筛选、排序、每页 8 篇分页。

`getBlogListData(allPosts, options)` 是列表数据的唯一排序与分页入口，`allPosts` 来自 `getAllBlogPosts()`。列表页复用同一批公开快照统计侧栏标签。标签、归档、首页、RSS 和 sitemap 保留全部已发布来源。正文检索的数据与范围见[站内搜索](search.md#数据流)。

## 笔记

- `site_notes` 保存笔记稳定 ID、唯一 `slug`、标题（非空，最多 240 字符）、简介（最多 1000 字符）、日期（合法 `YYYY-MM-DD`）、进度状态（`in-progress` / `incomplete` / `ready` / `archived`）、标签（最多 30 项）、`draft` 开关、Markdown/MDX 正文（UTF-8 不超过 1 MiB）以及 ISO 创建和更新时间。校验规则见 [notes.ts](../src/lib/notes.ts)。
- 公开页面通过 `getAllNotes()` 和 `getNote(slug)` 从数据库读取 `draft = false` 的记录，按日期与更新时间倒序排列，采用动态 SSR（`force-dynamic`）。
- 站长在 `/admin/notes` 管理笔记：支持按进度状态、公开状态、标签和关键词筛选与分页，支持新建与编辑页双栏实时预览、`⌘S` 保存及属性抽屉；草稿/公开切换与导入在公开前校验正文 MDX 编译。
- 在标题下方选择「AI 生成简介」，[编辑器](<../src/app/(site)/_components/admin/notes/note-description-field.tsx>)将当前标题和正文交给[站长接口](api.md#站长笔记简介接口)。接口提取文字后调用已验证的默认文本模型，建议生成一至两句、约 30 至 80 字的中文简介。可以停止、重新生成或取消。修改标题、正文或手写简介会使旧候选失效。选择「填入简介」或「替换简介」后仍可编辑，保存笔记时才写入 `description`。
- [公开列表](<../src/app/(site)/_components/notes/note-card.tsx>)最多显示两行简介。未填写或仅含空白时，从 [MDX 语法树](../src/server/modules/notes/note-text.ts)摘录正文，跳过链接卡片、代码块和媒体。没有正文时可使用卡片标题或描述，只有网址时列表显示域名，AI 生成需要补充文字。无可用摘录时隐藏简介。浏览和普通保存不会触发生成。
- 笔记支持 `.md` / `.mdx` 单篇或 `.zip` 批量导入导出（单次最多 100 篇、总大小不超过 20 MiB），先预检再整体事务写入，重名不可自动覆盖。

内容变更的真实路径需覆盖工作/公开版本隔离、版本冲突、发布失败保留旧内容、撤回后的公开接口、关联删除、MDX 约束、导入事务与正文往返保真。编辑器同时核对中文输入、撤销、键盘保存和窄屏预览；不为这些要求新增测试文件。

源码入口：[公开内容读取](../src/lib/content.ts)、[文章输入 Schema](../src/lib/posts.ts)、[文章 Service](../src/server/modules/posts/posts.service.ts)、[链接卡片工具](../src/lib/link-cards.ts)、[链接预览服务](../src/server/modules/posts/link-preview.service.ts)、[笔记输入 Schema](../src/lib/notes.ts)、[笔记 Service](../src/server/modules/notes/notes.service.ts)、[导入导出](../src/server/modules/posts/posts-transfer.ts)、[MDX 校验](../src/server/modules/posts/posts-mdx.ts)。
