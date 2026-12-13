---
description: 'RSC/client 边界、岩石细纹背景、MDX、评论、后台通用与 AI、交互与无障碍组件约定'
status: implemented
paths:
  - 'src/app/(site)/_components/**'
  - 'src/app/(site)/layout.tsx'
  - 'src/app/(site)/template.tsx'
  - 'src/app/(admin)/layout.tsx'
  - 'src/app/(admin)/admin/layout.tsx'
  - 'src/app/layout.tsx'
  - 'src/app/globals.css'
  - 'next.config.ts'
---

# 组件约定

## RSC / client 划分

默认全部写 Server Components，不用加任何指令。只有用到浏览器 API（`localStorage`、Canvas、DOM 事件监听或前端局部交互状态）的组件才加 `'use client'`。

现状：项目中的公开/通用 client 组件包括：

- `src/app/(site)/_components/site/ambient-backdrop.tsx`（随机 fBm 不规则雾岚顶光生成、`site-backdrop-fx` 监听与跨标签同步）
- `src/app/(site)/_components/site/paper-canvas.tsx`（双主题岩石细纹、入场裂纹延展动效、`site-backdrop-fx` 与跨标签 `storage` 同步）
- `src/app/(site)/_components/site/fx-toggle.tsx`（页脚背景效果开关及同/跨标签状态同步）
- `src/app/(site)/_components/site/theme-toggle.tsx`（主题三态切换、圆形 View Transition 扩散与媒体监听）
- `src/app/(site)/_components/site/site-header.tsx`（顶置 72px 通栏与回滑 40px 无框书眉尺双态切换、文章下拉菜单、命令搜索唤起与移动端抽屉）
- `src/app/(site)/_components/site/command-search-modal.tsx`（全站 `⌘K` 命令搜索弹窗与焦点捕获）
- `src/app/(site)/_components/site/header-auth.tsx` / `auth-modal.tsx`（页头登录状态与社交登录弹窗）
- `src/app/(site)/_components/home/presence.tsx` / `hero-live-badge.tsx`（全站页头与首页徽标共享同一份公开活动状态，订阅和轮询规则见 [Mac 实时活动](presence.md)）
- `src/app/(site)/_components/home/yearly-timeline.tsx`（首页年度双轨季度刻度与节点浮卡交互）
- `src/app/(site)/_components/blog/blog-search.tsx`（站内文章搜索、内存索引过滤与结果渲染）
- `src/app/(site)/_components/blog/article-reader-shell.tsx`（专注阅读模式切换与 `data-reader-focus` 驱动）
- `src/app/(site)/_components/blog/toc.tsx` / `toc-vein.ts`（TOC 垂直分形青脉与 H3 分叉渗墨、跨章微尘、溢出渐隐、专注模式横向分形青脉与 H2 矿晶直达、点击互斥锁与按需 RAF 渲染）
- `src/app/(site)/_components/blog/floating-action-group.tsx`（移动端目录抽屉）
- `src/app/(site)/_components/comment/comment-section.tsx`（社交登录、评论树读取、平铺回复与前台管理）
- `src/app/(site)/_components/links/links-showcase.tsx` / `friends-vein-stage.tsx` / `friends-vein.ts` / `friend-links-directory.tsx` / `random-friend-button.tsx` / `friend-apply-modal.tsx`（友链分形石脉图、列表视图切换、随机访问与友链申请弹窗）

MDX 渲染走异步 RSC（`mdx-content.tsx` 的 `compileMDX`），不需要 client。高频滚动联动场景（如 TOC 进度条）使用 `requestAnimationFrame` 直接更新 DOM 样式，避免高频触发 React 整树重渲染。`SiteHeader` 外框固定 `h-[4.5rem]` 占位消除切换重排，通过 `--header-p`（`0..1`）与 `--header-hide`（`0..1`）共用自停机指数阻尼 RAF 驱动顶置 72px 透明通栏、40px（移动端 48px）无框书眉尺（顶部柔雾羽化背板、站名/路径交叉淡化与两端渐隐发丝线）以及下滑滚动耦合退隐/停滚磁吸落定之间的连续过渡，同步直写游标 DOM 保持零滞后，不使用会引发页面重排的动态 margin。

判断标准：组件要 `useState` / `useEffect` / 浏览器 API 才转 client；只展示数据、拼接 className 的都留在 server（如 `PaperSurface`、`PageHeader`、`SiteFooter`、`PostCard`、`NoteCard`）。client 边界收得越小越好，不要为了方便把整棵子树标成 client。

## 导出方式

- 页面：`export default function XxxPage()`。
- 组件：具名导出 `export function PostCard()`，消费方 `import { PostCard }`。

参考：`src/app/(site)/_components/blog/post-card.tsx`。

## Props

- 简单组件用内联类型，例如 `PostCard` 的 `post` 属性使用 `PostCardData`（`src/lib/blog-meta.ts`）。
- 页面组件的 params 等结构用 interface（如 `BlogPostPageProps`，见 `src/app/(site)/blog/[slug]/page.tsx`）。
- props 类型从数据层 import（`BlogPost`、`Note` 来自 `src/lib/content.ts`，`Profile` 来自 `src/profile.config.ts`），不在组件里重复定义数据形状。

## 注释

每个组件、每个导出函数写中文 JSDoc，说明它做什么、关键约定是什么（存储键、锚点规则、防闪烁时序这类）。参考 `mdx-content.tsx`、`paper-canvas.tsx`、`theme-toggle.tsx` 的注释风格。

## Tailwind 与设计系统对齐

- 常规色系统一使用 HSL 语义 token（`background`、`foreground`、`muted`、`muted-foreground`、`primary`、`border`、`hair` 等），不硬编码底色。既有状态色是设计规范列明的例外，必须伴随文字并检查对比度。
- 正文排版用 `prose prose-stone dark:prose-invert`（`@tailwindcss/typography`），笔记详情使用 `.field-note-prose`（`globals.css`）。
- 颜色、字号、间距、圆角与页面宽度以[设计规范](../DESIGN.md)为准。
- 提示框与卡片避免使用 `border-l-4` 等单侧粗边框，采用完整发丝线 `border-hair`（或配合 `PaperSurface`）与语义背景色。
- 公开一级页面外框统一 `max-w-5xl`；狭幅阅读区在外框内左对齐。文章列表有标签时 `lg` 起双栏，无标签时单列；搜索前后列宽一致。首页与五个一级页面共用 `max-w-5xl` 主外框，详情页保留各自阅读宽度，不在共享 `<main>` 上硬编码限宽。
- 样式走 Tailwind 工具类与 `data-*` 变体（如 `data-[scrolled=true]:`、`data-[reader-focus=true]:`、`theme-system:` 等）；`src/app/globals.css` 存放 `@property` 注册、设计 token、prose / `.field-note-prose` 排版映射、keyframes、视图过渡规则、浏览器选区与光标主题（`::selection` / `caret-color`）以及共享交互动效、滚动与触控工具类（`entrance`、`ink-link`、`ink-line`、`ink-row`、`ink-glide`、`hit-expand`、`no-scrollbar`、`toc-label-in`）。`src/app/layout.tsx` 在根节点统一启用 `[scrollbar-gutter:stable]` 与 `data-[scroll-locked]:mr-0!`，配合 `header-auth.tsx` 固定 `size-8` 占位避免加载与浮层锁滚时的水平抖动。

## 通用模式与组件

- **全站背景底座（`AmbientBackdrop` + `PaperCanvas` + `RockImpactCanvas` + `PaperSurface`）**：
  - `SiteLayout`（`src/app/(site)/layout.tsx`）先挂载 `AmbientBackdrop`（`-z-20`），再挂载 `PaperCanvas`（`-z-10`），纹理画布保持透明，让底色和文章氛围光透出。
  - [RockImpactCanvas](../src/app/%28site%29/_components/site/rock-impact-canvas.tsx) 在底纹上叠加敲击裂痕，前景仅绘制短暂的冲击波与碎屑。单击立即敲击，在空白处按住鼠标左键 320 毫秒后，[岩石动效引擎](../src/app/%28site%29/_components/site/rock-impact.ts) 从按下点向外延展裂纹。拖动时主缝沿路径分叉，裂尖飞出碎屑，松开后从末端向起点逐渐收拢。文字和控件上不启动拖裂。静止后停止逐帧绘制，关闭背景特效或开启减弱动态效果时清空两层画布。
  - `AmbientBackdrop` 接收可选 `color` 或读取 `--page-highlight`，通过 `src/lib/utils.ts` 的 `sanitizeCssColor` 与 `globals.css` 的 `@property` `<color>` 校验双层兜底；文章页与预览页注入 `post.heroColor` 时同样经 `sanitizeCssColor` 过滤。组件在客户端挂载时通过 `mist-texture.ts`（复用 `backdrop-noise.ts` 的随机种子与分形噪声）按随机种子生成四层域扭曲 fBm 不规则雾岚 Alpha 遮罩（`data:image/png`），使用完即释放离屏画布，容器仅在宽高比变化达 20% 以上时防抖重算；四层雾岚与顶部洗墨底光由 CSS `mask-image` 结合 `globals.css` 互质周期关键帧驱动 GPU 合成层呼吸与慢漂，在 `data-backdrop-fx="off"`、专注模式（`data-reader-focus="true"` / `data-writer-focus="true"`）或 `prefers-reduced-motion: reduce` 下自动暂停或定格。
  - `PaperCanvas` 使用 `rock-texture.ts` 绘制双主题岩石细纹：每次挂载生成随机种子，站内跳转、主题切换与尺寸变化保持同一种子；入场或重新开启背景特效时通过 `createRockScene` 预计算矿物纹理并按种子派生的随机节奏（整场包络约 0.75 至 3.6 秒，24 条裂纹按物理弧长各自随机速度、起裂次序与断裂曲线，分支按父裂纹分叉点二分求逆同步起裂）逐帧绘制，生长沿途随裂尖散出柔和粉尘微雾与细粒并缓慢受重力下沉消隐（开启 `prefers-reduced-motion: reduce` 时跳过过程直接定格），全部落定后渲染双主题静态画布并调用 `dispose` 释放离屏材质；背景关闭或页面隐藏时暂停，恢复后从当前进度继续或按需补绘，定格后的防抖 `resize` 直接重绘终态。单画布最多 300 万像素且边长不超过 4096，材质采样最多 80 万像素，绘制失败时保留站点底色；`FxToggle` 与 `PaperCanvas` 共同通过 `readBackdropFxEnabled`、`site-fx-change` 自定义事件及 `storage`（含 `key === null`）保持同标签与跨标签状态一致，配合 `src/app/layout.tsx` 隔离 `try/catch` 的防闪烁脚本同步 `html.dataset.backdropFx`。
  - `PaperSurface` 仅用于需要明确层叠区隔的浮层与弹出面板（`bg-popover`、工位 HUD、移动菜单抽屉等）；公开正文列表、页脚与信息区块不再套用卡片外框。
- **一级页面标题 `PageHeader`**（`src/app/(site)/_components/site/page-header.tsx`）：接收 `title` 和 `description`，输出衬线 H1、说明和分隔线，保持 Server Component。
- **文章搜索 `BlogSearch`**：接收 RSC 的 `sourceSwitch`、`toolbar`、`sidebar` 和列表 `children`；不把整个页面改成 client，详情见[站内搜索](search.md)。
- **文章卡片 `PostCard`**（`src/app/(site)/_components/blog/post-card.tsx`）：采用无框发丝线排版（`.ink-row` 悬停竖线与轻右移），标题配备 SVG 动态箭头，分类与标签悬停生长墨线。可选 `hit` prop 接收搜索命中区间，标题按区间高亮，正文命中片段替换摘要位；组件自身不感知搜索状态。
- **目录导轨 `TableOfContents`**（`src/app/(site)/_components/blog/toc.tsx`、`toc-vein.ts`）：复用 `backdrop-noise.ts` 与背景同源的中点位移分形折线算法，按文章目录哈希生成确定性垂直主脉、H3 收尖分叉支脉与极淡微末暗裂，随真实章节视口位置以 1:1 弧长比例沿石缝渗染松烟墨青，主激活区段与 H2 菱形矿晶高亮，同屏次级章节柔亮提示，入场裂开（约 `560ms`）及跨章/点击跳转时轻散矿物微尘，动画与渗墨落定后自动停止 RAF 零空转；同步响应双主题、`FxToggle`（`data-backdrop-fx="off"`）与 `prefers-reduced-motion`。桌面端使用 `no-scrollbar` 隐藏原生滚动条并在溢出端施加 `18px` 渐隐遮罩，开启 `showRailTools` 时附带锁定 `h-7` 高度的刊头（目录与等宽百分比）、`border-t border-hair` 分隔线及无框文字操作栏（`专注 / 退出 · 复制 · 评论` 与滚过 4% 淡入的 `↑ 顶部`）。开启专注阅读（或无标题文章）时，垂直目录通过 CSS Grid `0fr` 与交错位移平滑折叠（附 `inert`），同时展开 `22px` 高的横向分形青脉（`buildHorizontalVeinGeometry` / `renderHorizontalVein`）与按相邻中点无缝划分的 H2 矿晶热点按钮，悬停或聚焦矿晶时在刊头双层绝对定位槽内叠化预览章名（不改变行高、零间隙抖动）并支持点击直达，整条紧凑栏降为 75% 透明度并在悬停或聚焦时恢复。移动端 `FloatingActionGroup` 抽屉（`z-[80]`）传入 `inDrawer` 复用垂直青脉目录列表。
- **笔记档案条目 `NoteCard`**（`src/app/(site)/_components/notes/note-card.tsx`）：左侧展示编号（`NOTE #001`）、日期与语义状态，右侧展示标题、正文摘要与 `#标签` 文本，无外层卡片框线。
- 列表渲染 key 用稳定业务键（`post.slug`、`tag`、`note.slug`），不用数组下标。
- 日期显示统一 `<time dateTime={post.date}>{formatDate(post.date)}</time>`，见 `post-card.tsx` 和详情页。
- 链接用 `next/link` 的 `Link`，站内跳转不写 `<a>`。
- 空列表使用中文说明，区分没有内容和筛选无匹配；保留适用的清除、来源切换或申请入口。

## 动态路由页

参考 `src/app/(site)/blog/[slug]/page.tsx` 的完整结构：

- 文章、标签及聚合页使用 `dynamic = 'force-dynamic'`，支持数据库运行时新增内容。
- 不在构建时枚举文章、笔记或标签；文章与笔记公开页面均使用 `dynamic = 'force-dynamic'` 从数据库动态读取。
- `generateMetadata` 读单条数据生成 title / description。
- Next.js 16 的 `params` 是 Promise，取值要 `await`。

## draft 过滤

博文公开查询在 service 层只返回已发布快照，笔记公开查询只返回 `draft = false` 记录，详情页均不能直接访问草稿。管理读取必须走站长鉴权。

## MDX 渲染

正文渲染统一走 `MdxContent`，管理预览复用同一组件。共享编译配置通过 `src/server/modules/posts/mdx-options.ts` 的 `createPostMdxOptions`（及默认导出 `postMdxOptions`）生成；发布前进行 AST 与编译校验，不能等公开访问时才发现错误。

- **插件链**：
  - Remark：`remark-gfm`（表格/任务列表/脚注）、`remark-math`（数学公式）、`remark-cjk-friendly`（修复全角标点加粗）、`remarkSafeMdx`（AST 安全白名单）、`remarkGfmAlerts`（将 `> [!NOTE]` / `> [!TIP]` / `> [!WARNING]` / `> [!IMPORTANT]` / `> [!CAUTION]` 转为 `<Callout>`）、`remarkLinkCards`（将独占一行裸链升格为 `<LinkCard>` 并按快照或同步降级规则补全缺失的 `platform` / `title` / `description`）、`remarkBlockquoteAttribution`（将引用块末尾以 `— ` 或 `-- ` 开头的出处行转为 `<footer data-blockquote-attribution>`）。
  - Rehype：`rehype-slug`（标题语义 id）、`rehype-autolink-headings`（标题悬停直达锚点 `#`）、`rehype-katex`（LaTeX 渲染）、`rehype-external-links`（外链新标签打开与安全防护）、`rehype-pretty-code`（Shiki 双主题语法高亮）、`rehypeImageFigure`（将独占行图片提升为 `<figure data-image-figure>`，支持 Markdown `title` 与 JSX `caption` 生成可选底部图注，并同步透传 `data-caption` 给灯箱）。
- **目录（TOC）一致性**：
  - 目录提取必须使用 `github-slugger` 实例生成 id（见 `src/lib/content.ts` 的 `extractHeadings`），与 `rehype-slug` 生成规则及重名序号处理严格一致。
- **自定义组件映射**：
  - `figure` / `figcaption` / `div` / `pre`：统一处理代码块容器/文件名/底部注释（`data-rehype-pretty-code-caption`）与独立图片 figure/图注（`src/app/(site)/_components/blog/code-block.tsx`、`copy-button.tsx`、`figure.tsx`）。代码块外层统一使用 `bg-code-bg/95`、`border-hair` 与 `rounded-xl`；`div` 映射用于在代码块同时存在文件名与底部注释时承接 `rehype-pretty-code` 输出的标题节点，文件名栏保持微色阶底色、`//` 等宽前缀与细分隔线并与 `44px` 标题栏内的复制按钮垂直居中对齐，复制按钮始终可见并扩展 44px 触控热区。`pre` 保持 `relative` 并为右上复制按钮（无文件名栏时）和右下语言标识保留内边距，避免语言标识与底部注释重叠。
  - `a`：站内链接走 Next.js `Link`，外部链接安全打开。
  - `table`：使用带 `role="region"`、`aria-label` 和 `tabIndex={0}` 的局部横向滚动容器，原生 `<table>` 保持 `w-full` 和 `min-w-[40rem]`。表头不换行，数据单元格允许自然换行；窄屏滚动表格，不撑宽页面根节点。`@tailwindcss/typography` 会给 `table` 添加上下外边距，必须在 `globals.css` 的 `.prose :where(table)` 中设置 `margin-block: 0`，避免边框容器内出现空白。需要表格注释时可用 `<Figure caption="...">` 包裹。
  - `img`：点击可唤起全屏平滑放大灯箱预览（`image-zoom.tsx`），带有图注时在灯箱底部同步展示。
  - 内置组件：`<Callout>`（`callout.tsx`）、`<Collapse>`（`collapse.tsx`，同时通过 `details` 映射接管 MDX 原生 `<details>`/`<summary>`，以 CSS Grid `0fr <-> 1fr` 与内容微位移淡入提供双向平滑展开/收起动画并支持 `prefers-reduced-motion` 降级）、`<Figure>`（`figure.tsx`）、`<Video>`（`video.tsx`，与图注共用同一套正文小字注释样式）与 `<LinkCard>`（`link-card.tsx`，纯 Server Component，渲染带 `data-link-card=""` 与 `not-prose` 的整卡外链：左侧平台图标 + 右侧单行截断标题、外链箭头、`sr-only` 域名提示及可选两行摘要；`globals.css` 中的 `.prose :where(a)` 与 `.field-note-prose a` 通过 `:not([data-link-card])` 排除卡片样式）。
  - 脚注：通过 `remarkRehypeOptions` 中文化标题与回跳标签，并在 `globals.css` 统一 `.prose` 与 `.field-note-prose` 的脚注区发丝线与排版。
- **阅读时间**：
  - 博客详情页统一通过 `calculateReadingTime` 推算正文用时并在 Hero 日期旁呈现。

## 评论组件

文章详情页挂载自建 Better Auth 社交评论组件（`src/app/(site)/_components/comment/comment-section.tsx`）：

- **认证与会话契约**：
  - 核心环境变量：`BETTER_AUTH_URL`、`BETTER_AUTH_SECRET`、`ADMIN_EMAIL`。
  - OAuth 凭证：`OAUTH_GITHUB_CLIENT_ID` / `OAUTH_GITHUB_CLIENT_SECRET`、`OAUTH_GOOGLE_CLIENT_ID` / `OAUTH_GOOGLE_CLIENT_SECRET`；成对存在才启用对应 provider。
  - 前端通过 `/api/config/auth` 检测已启用的登录渠道，仅渲染已配置 provider 的登录按钮。
  - 未登录访客可公开读取评论列表；提交评论、回复和站长操作必须校验 session。
- **数据与交互契约**：
  - 内容关联：通过文章 `slug` 由服务端校验公开快照，实际 `targetKey` 使用文章数据库 ID。撤回后不再允许公开评论查询和提交。
  - 层级结构：顶级评论与平铺单层回复；回复回复时通过 `replyToId` 提示被回复人，不产生多级缩进。
  - 排序规则：默认置顶优先且时间倒序，最新模式纯倒序，最早模式正序；讨论下的回复始终按时间正序。
  - 容错与限制：评论去除首尾空白后限制 1 至 1000 字；支持软删除占位。
- **客户端依赖边界**：评论等 client component 不直接 import `src/lib/content.ts`，因为该模块导入了服务端数据库与服务模块（`posts.service` / `notes.service`），会被 Turbopack 尝试打进浏览器包。客户端需要日期格式化时使用无 Node 依赖的 `src/lib/date.ts`，需要分类标签或阅读时间时使用 `src/lib/blog-meta.ts`；内容层从这两个文件 re-export，服务端页面仍可从 `src/lib/content.ts` 引用。
- **邮件提醒与安全管理**：
  - 新评论触发 Resend 邮件投递至 `ADMIN_EMAIL`，包含 7 天有效期的一次性删除链接。
  - 确认页（`/comments/delete`）GET 只读，POST 经 SHA-256 哈希比对后执行软删除并销毁凭证。

## 占位页

未实现的功能在页面注释里写实现方案，用一个临时占位组件渲染「待实现」状态，并登记到[功能状态](features.md)。实现后删掉占位组件和注释，把状态改成「已实现」。

## Admin 通用界面与表单约定

适用于 `/admin` 下全部后台页面（总览、实时监控、文章管理与编辑器、素材库、AI、MCP 及后续新增后台页），作为后台界面与基础表单组件的唯一约定来源：

- **独立后台壳层（`AdminShell`）与外框**：
  - 后台路由独立置于 `src/app/(admin)/`，脱离公开页头、页脚与全站背景画布。`src/app/(admin)/layout.tsx` 挂载 `AdminUiProvider`，`src/app/(admin)/admin/layout.tsx` 校验站长权限并装配 `AdminShell`（`admin/shell/admin-shell.tsx`）。
  - `AdminShell` 提供桌面端可折叠左侧轨（`AdminSidebar`，`220px` / 折叠 `56px`，折叠态持久化至 `localStorage`；编辑路由与 `/admin/ai` 默认自动收窄）、`44px` 粘性顶栏（路由面包屑、命令面板入口、`AdminHealthPopover` 遥测探活与快捷「新建文章」）、`< 768px` 移动端滑出侧栏抽屉（`z-[90]`）与全局命令面板（`AdminCommandPalette`，`z-[100]`）。
  - 普通后台页主区域由 `AdminShell` 统一提供 `max-w-7xl` 外框；复用全站语义 token 与双主题配色，不硬编码底色，内容区块卡片采用 `rounded-xl border border-hair bg-card`（或 `bg-card/88`），避免多层嵌套卡片与无意义阴影叠加。
  - **编辑路由与外部预览路由例外**：`/admin/posts/new` 与 `/admin/posts/[id]/edit` 自动隐藏壳层顶栏并切换为 `h-dvh overflow-hidden` 全视口画布，由编辑器单行融合顶栏接管操作；专注写作态（`data-writer-focus="true"`）进一步联动 `globals.css` 隐藏壳层侧栏与顶栏。`/admin/posts/[id]/preview` 使用纯净居中预览壳层，不渲染侧栏、顶栏与命令面板。
- **快捷键分工**：
  - 后台全局按 `⌘K` / `Ctrl+K` 唤起 `AdminCommandPalette`（支持页面跳转、按标题/Slug 检索文章与快捷操作，路由跳转前派发可取消的 `admin:before-navigate` 事件供编辑器拦截未保存离开）。
  - 当焦点位于正文编辑器（`contentEditable` 或 `[data-mdx-editor]`）内时，`⌘K` / `Ctrl+K` 留给编辑器插入 Markdown 链接，改由 `⌘⇧K` / `Ctrl+Shift+K` 唤起命令面板。文章写作台其余快捷键与交互细节见[内容管理](content.md#编辑预览与-mdx)。
- **桌面端布局**：配置类页面不把单列表单强行限窄导致右侧大面积留白；桌面端优先采用全宽双栏（如 `lg:grid-cols-[minmax(0,1fr)_22rem]`，左主表单、右吸顶状态/摘要与影响范围），窄屏自动回落为单列。
- **基础表单控件与复用边界（`admin/ui/`）**：所有后台页面统一复用 `src/app/(site)/_components/admin/ui/` 中的共享控件（`Button`、`Input`、`Textarea`、`Select`、`Switch`、`Tabs`、`Popover`、`Collapsible`、`AlertDialog`、`DropdownMenu`、`DatePicker`、`SideDrawer` 等），不另造同义控件：
  - `Input`、`Textarea` 默认采用 `border-hair` + `bg-muted/45`，悬停 `bg-muted/65`，聚焦转为 `bg-card/90` 并提供柔和主色焦点环（`focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20`）；校验失败使用 `aria-invalid` 红色语义边框与文字。
  - `FormField`（`form-field.tsx`，同文件提供未保存底部粘性操作条 `DirtyBar`）：统一标签、必填星标、只读锁定标识（如已发布文章的 slug）、辅助说明与 `role="alert"` 错误反馈。
  - `AdminPageHeader`（`page-header.tsx`）：用于普通后台页的单行紧凑页头（`title`、`meta`、`actions`），无英文眉标装饰；文章写作台等全视口融合顶栏路由不使用该组件。
  - `StatusPill`（`status-pill.tsx`）：紧凑语义状态胶囊（`ok` / `warn` / `error` / `muted` / `primary`，可选 `dot`），用于发布状态、健康探活与校验结果。
  - `AdminCallout`（`callout.tsx`）：`1px` 全边框配柔和语义底色提示横幅（`info` / `warn` / `error` / `ok`），不使用厚左边框，用于页面级错误与状态反馈。
- **弹框与浮层分流**：
  - 危险操作与二次确认（删除、清空、发布前检查、未保存离开、清除凭据等）使用 `admin/ui/alert-dialog.tsx`（`z-[80]`），说明操作对象与后果。
  - 右侧工作抽屉（如文章属性）统一使用 `admin/ui/side-drawer.tsx`（`SideDrawer`）：经 `createPortal(..., document.body)` 挂载于 `z-[75]`（位于 `z-[80]` 的 Radix `Select` / `Popover` / `DropdownMenu` / `AlertDialog` / `Tooltip` 与 `z-[100]` 的命令面板之下），提供 `180ms` 显隐过渡、滚动锁与焦点捕获/归还；当抽屉内部打开嵌套 Radix 弹层或命令面板时，`Esc` 与 `Tab` 自动让位于内层浮层，保证逐层 `Esc` 关闭不误关整个抽屉。
  - 通过 `createPortal(..., document.body)` 挂载的后台弹框与抽屉直接使用标准 Tailwind 与全站语义 token，不依赖局部样式 Provider。
- **表单流程与文案**：
  - 字段按真实依赖顺序从上到下分组（例如先连接与凭据、再拉取与选择），禁用态在旁侧写明前置条件，不默默置灰。
  - 强依赖的多步操作（如保存并验证）合并为单一主路径按钮并实时展示阶段文案，同时保留「仅保存」「放弃修改」等次操作；成功与错误反馈放在操作栏上方就近提示。
  - 标题直接写模块名称，不堆砌装饰性英文 eyebrow/kicker；不向界面暴露内部并发锁字段（如 `rN` / `版本 rN`）或研发视角标签。
- **样式技术栈边界**：后台页面与通用组件全面使用标准 Tailwind + `admin/ui/`（Radix Primitives），不再引入 Radix Themes 依赖，避免样式体系混用。
- **素材库**在 `/admin/assets` 管理图片。类型、公开状态和搜索词写入 URL，首屏由 RSC 读取，后续页按游标续读。详情浮层复用 `site/use-overlay-motion.ts`、`PaperSurface` 与 `site/overlay-scroll-lock.ts`（`z-[100]`），从缩略图展开并归还焦点。删除使用共享 `AlertDialog`。

## Admin AI 组件

在遵循上方「Admin 通用界面与表单约定」的基础上，`/admin/ai`（`_components/admin/ai/`）的特有约定如下：

- `AiWorkspace` 提供临时会话、Agent 管理和模型配置三个入口。管理页使用主从布局，在窄屏改用条目选择器与全宽表单，复用 `DirtyBar` 和 `AlertDialog` 处理未保存改动。模型与 Agent 的操作规则见 [AI 工作台](ai.md)。
- `use-ai-session.ts` 持有临时会话与初稿状态。切换标签保留会话、初稿及表单改动，切换模型保留上下文。切换 Agent 或清空已有会话前显示确认。
- 有未保存的配置或初稿时，普通链接和命令面板离开走工作台确认，跨文档导航与刷新走浏览器 `beforeunload` 提示。同文档浏览器后退在 Navigation API 提供可取消的遍历事件时也走工作台确认。点击确认后继续到原历史条目。
- 对话使用 AI SDK `useChat` 和 typed tool parts。已完整生成且通过校验的初稿可保存为工作稿。输入区普通 Enter 换行，Ctrl/Meta+Enter 发送，输入法组合期间不发送。快捷任务根据当前 Agent 启用的工具显示。
- 窄屏检查对话滚动区、模型 ID 和工具结果的实际换行。界面使用 HTTP 状态及稳定错误码提供相应恢复入口。

## Metadata

- 静态标题用 `export const metadata: Metadata = { title: '文章' }`，根布局的模板会拼成「文章 - 站点标题」。
- 详情页用 `generateMetadata`，数据缺失返回 `{}`。
- 不在页面里手写完整 title 字符串。

## 页面切换视图过渡 (View Transitions)

- 采用 Next.js 路由模板 `src/app/(site)/template.tsx` 重新挂载机制驱动入场，并在 `next.config.ts` 开启 `experimental.viewTransition: true` 配合原生 CSS 视图过渡，不引入 Framer Motion 等客户端动画库。
- 原生视图过渡在 `globals.css` 中定义：`::view-transition-old(root)` 为 `180ms` 微上移淡出，`::view-transition-new(root)` 为 `340ms` 微上移聚显；模板节点对不含 `[data-page-entrance]` 的页面执行 `240ms` `.page-transition-enter` 透明度淡入，避免与首页和 `/blog` 的区块入场动画叠加（排除条件写在原 CSS 选择器上，不用 Tailwind 分层工具类覆盖）。
- 首页与文章列表中的分段元素使用共享工具类 `entrance` 执行 `520ms var(--ease-spring)` 淡入与 `10px` 上移，通过 `--entrance-delay`（`PostCard` 从 `180ms` 起每项增加 `60ms`、封顶 `360ms`）控制交错节奏。主列表 `section` 的 key 包含来源、分类、排序和页码，搜索结果以 `slug` 作 key 以保留输入状态。
- `entrance` 使用 `backwards` 填充，结束后不保留 `transform` 或 `opacity`；键盘焦点进入时强制立即可见。
- **常驻组件隔离与主题切换解耦**：`#site-header`、`#site-footer`、`#global-ambient-backdrop` 与 `#site-film-backdrop` 仅在 `html:not([data-theme-transition='true'])` 时各自挂载 `view-transition-name`（`site-header` / `site-footer` / `site-ambient-backdrop` / `site-film-backdrop`）且 `animation: none`，保证路由切换时顶栏、页脚与背景静止稳定，而在点击 `ThemeToggle` 触发全屏圆形扩散切换主题时不遮挡扩散层。
- 必须包含 `@media (prefers-reduced-motion: reduce)` 无障碍媒体查询，开启减少动态效果时禁用 `.page-transition-enter` 并将视图过渡时长缩至 `0.01ms`。

## 页面设计约定

五个一级页面的视觉值统一见[设计规范](../DESIGN.md)。这里仅保留组件行为与首页特有结构：

- 列表与导航交互统一去卡片、去按钮化；文章和笔记的标题、摘要组成主要链接，分类及可点击标签独立，不嵌套链接。
- 项目条目不假设整条可点击，只为真实目的地提供反馈；友链整条作为单一外链。
- 元信息保留等宽字体和必要的 `·` 或 `/` 刻度，不堆砌重复的英文眉标与章节序号。纯展示标签使用 `#标签` 文本，可点击标签通过悬停墨线生长提示交互。
- `SiteHeader` 的移动菜单关闭时使用 `inert`，`Escape` 关闭并恢复按钮焦点；展开时保持完全不透明背景并确保页头可见，路由切换后关闭。桌面端「文章」悬停/聚焦预览支持鼠标移出与键盘失焦自动关闭。
- **首页无卡片造物室 Hero**（`src/app/(site)/_components/home/hero.tsx`）：
  - 桌面端采用 `lg:grid-cols-[minmax(0,1fr)_248px]` 非对称双栏：左栏依次呈现 `HeroLiveBadge`（细线锚点 + 城市 + 实时 `presence` 状态，无循环脉冲圆点）、衬线宣言主标题、中文简介与无框线性图标通道（悬停展开底部短墨线与微标签）；右栏以发丝线分隔，无卡片外壳地呈现作者头像与文章 / 笔记 / 标签计数链接。
  - Hero 直接透出底层 `AmbientBackdrop` 与 `PaperCanvas` 的岩石细纹与顶光质感。
- **首页单列台账与年度创作脉络**（`src/app/(site)/page.tsx`）：
  - Hero 下方仅保留单列 `最近更新`（`WritingTimeline`，按 ISO 日期倒序合并文章与笔记后的前 5 条，使用 `${kind}-${slug}` 作 key 与 `divide-y divide-hair` 细线台账，悬停触发 `.ink-row` 左墨线生长与轻右移），移除首页重复的随记栏、技术栈胶囊与底部重复导航条。
  - 主体下方接入无卡片外壳的 `YearlyTimeline` 双轨季度脉络（上轨文章实心节点、下轨笔记空心节点，带 `Q1–Q4` 刻度与当年进度指针）。

## 浮层展开与收回

来源：用户确认搜索按钮展开／收回效果后，要求所有应用内浮层沿用这一交互。浮层从真实触发按钮、链接或图片的位置展开，关闭时收回原入口；无固定触发入口的通知按自身位置展开与收起。

| 类型                                                        | 入口与实现                                                                                                     |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 搜索、登录、友链申请                                        | `site/command-search-modal.tsx`、`site/auth-modal.tsx`、`links/friend-apply-modal.tsx`                         |
| 图片灯箱、移动文章目录                                      | `blog/image-zoom.tsx`、`blog/floating-action-group.tsx`；图片以原图为起终点                                    |
| 页头文章预览、移动导航、账号菜单                            | `site/site-header.tsx`、`site/header-auth.tsx`                                                                 |
| 工位、访客与文章在读说明                                    | `home/presence.tsx`、`visitor/visitor-stats.tsx`、`visitor/article-viewer-count.tsx`                           |
| 年度记录节点、首页图标标签                                  | `home/yearly-timeline.tsx`、`home/hero.tsx`                                                                    |
| 后台确认框、下拉及子菜单、日历与快捷键浮窗、Tooltip、Select | `admin/ui/` 共享组件；覆盖文章管理、编辑器和 AI 设置入口                                                       |
| 后台图片详情                                                | `admin/assets/image-detail-dialog.tsx`；从缩略图展开并收回                                                     |
| 后台文章属性与助手配置抽屉                                  | `admin/ui/side-drawer.tsx`（`z-[75]`）；被 `post-editor.tsx` 与 `ai-agent-config-panel.tsx` 复用               |
| 后台命令面板、健康探活、通知                                | `admin/shell/admin-command-palette.tsx`、`admin/shell/admin-health-popover.tsx`、`admin/admin-ui-provider.tsx` |

上表路径均相对 `src/app/(site)/_components/`。正文内的 `details`、章节折叠与浏览器原生选择器不属于浮层。

公开浮层使用 [useOverlayMotion](../src/app/%28site%29/_components/site/use-overlay-motion.ts)：无变换的 `anchorRef` 提供最终布局，`surfaceRef` 执行缩放位移，内容与遮罩可独立淡入淡出。搜索适配器保留原按钮交接效果。普通弹窗默认入场 420ms、退场 300ms，小型提示与菜单缩短时长。

- 打开状态与节点存留状态分开：退出结束前保留布局，关闭后立即禁用浮层交互，不清空正在收回的内容。公开弹窗及属性抽屉通过 `site/overlay-scroll-lock.ts` 共用计数锁，最后一个浮层退场后恢复背景滚动。
- 快速反向从当前画面继续；动态节点提示收回当前节点，触发节点已移除时使用最后有效位置。需要避让视口边缘的说明框通过 `prepareLayout` 先定位，再测量动画起点。
- 文章悬停菜单在入口和面板之间保留 8px 连续 hover 区域；离开后延迟 180ms，再检查鼠标及焦点是否都已离开。返回入口或浮层会取消关闭，菜单内切分类不触发收回。
- 后台 Radix 组件保留其焦点、键盘导航和退出挂载机制；受控确认框由调用点提供触发元素，避免父组件先卸载。菜单项会先卸载时，在选择事件内保存其矩形用于动效，回焦目标可单独指定为管理按钮。
- 减少动态效果时停止空间运动。Radix 用于保留退出节点的非视觉动画计时保持不变，避免切换系统偏好时漏掉卸载事件；视觉动画立即结束。窗口尺寸变化、后台切换与组件卸载需清理动画，恢复被隐藏的触发元素和背景滚动。
- 真实验收按入口记录实际覆盖范围；静态检查通过不表示所有登录态或内容场景均已验收。

## 友链申请弹窗与邮件通知规范

友链页面（`/links`）提供交互式申请弹窗（`src/app/(site)/_components/links/friend-apply-modal.tsx`）与轻量触发按键（`friend-apply-button.tsx`）：

- **交互与无障碍契约**：
  - 弹窗外层使用 `role="dialog"`、`aria-modal="true"`，进入时聚焦首个输入项，支持 ESC 键与点击遮罩退出，并自动锁定背景 `body` 滚动。
  - 内置「本站信息参考」区，提供一键复制站点名称、网址与简介功能，降低对方添加本站链接的摩擦。
  - 文案遵循亲切客观的技术交流口吻，提交按钮采用「发送 ↗」。
- **API 与邮件投递契约**：
  - 后端接口：`POST /api/links/apply`，校验 `nickname`、`siteName`、`siteUrl`、`email`、`description` 等必填字段与合法 URL / 邮箱格式，并附带基于 IP 的简易滑动窗口频控（10 分钟最多 3 次）。
  - 申请受理、邮件通知和后台审核见 [API 与服务调用](api.md#友链申请与审批)。

## 界面文案规范

全站界面文本（含顶栏菜单、管理面板、按钮、眉标、卡片说明、空状态和弹窗提示）遵循克制、直观和事实优先原则，不堆砌营销与管理话术。

- **文风基准**：
  - 用词直接陈述功能或状态。例如写"文章"不写"文章资产"；写"快捷入口"不写"控制台矩阵"；写"审核"不写"处理审核"。
  - 严禁互联网八股词汇与黑话：大盘、矩阵、资产、全链路、赋能、抓手、闭环、护城河、体感、心智、赛道等。
  - 严禁在界面代码、文案、标题和占位提示中写入 emoji。
- **结构化文案约定**：
  - **技术眉标**：保持打字机等宽格式，仅包含必要的位置或编号标示，如 `// ADMIN • 控制台`、`// 01. 总览`、`// 02. 待审友链`，不堆叠多层修饰短语。
  - **标题与说明**：主标题只标明当前模块功能；说明段落只写实际数据或直接用途（如"查看内容数据、待办审批与系统状态。"），不写假大空愿景。
  - **操作按钮**：动词 + 宾语或单一明确动作，如"审核"、"管理友链"、"退出登录"、"前往配置"。
  - **空状态**：客观陈述当前为空的实际原因（如"暂无待审核的友链申请。"、"暂无评论。"），不写过度包装的修饰句。

源码入口：[根布局](../src/app/layout.tsx)、[站点布局](../src/app/%28site%29/layout.tsx)、[岩石底纹](../src/app/%28site%29/_components/site/paper-canvas.tsx)、[MDX 渲染](../src/app/%28site%29/_components/blog/mdx-content.tsx)、[全局样式](../src/app/globals.css)。字体与五页视觉值以 [DESIGN.md](../DESIGN.md) 为准，西文由 Next 字体加载器与本地可变字体提供，中文与等宽通过 Unicode-Range 分片加载以保证跨设备一致。
