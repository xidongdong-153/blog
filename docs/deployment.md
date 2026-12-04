---
description: 'GitHub Actions 检查与手动发布、服务器安全前置条件、健康检查和回滚'
status: implemented
paths:
  - '.github/workflows/ci-cd.yml'
  - 'package.json'
  - 'pnpm-workspace.yaml'
  - 'server.ts'
  - 'next.config.ts'
  - 'scripts/deploy-docker.sh'
---

# 部署与排查

发布实现唯一来源：[ci-cd.yml](../.github/workflows/ci-cd.yml)。日常提交与发布授权见 [Git 与发布](git-workflow.md)。以下是仓库脚本和既有运维约定，不表示本轮读取了 GitHub Settings、登录服务器或执行了发布。

## 发布入口

- main push 和目标为 main 的 PR 只运行 Quality，不自动发布。
- Actions → CI/CD → Run workflow，选择 main、勾选“确认发布到生产环境”。仅 workflow_dispatch、refs/heads/main、confirm_deploy=true 且 Quality 成功时运行 Deploy production；默认不勾选只检查。
- 工作流按分支串行，不取消正在执行的发布。部署使用 Deployment Environment。
- 生产发布另获明确授权，提交或推送的授权不包含发布。

## 运行时与 Quality

| 项目      | 仓库配置                                                                  |
| --------- | ------------------------------------------------------------------------- |
| 项目 Node | setup-node 和 Docker 基础镜像均为 26.7.0，engines.node 至少该版本         |
| pnpm      | action-setup 固定 11.5.0，安装使用 frozen-lockfile                        |
| Action    | 固定 SHA，以 workflow 为准；Action 自身 runs.using 与项目 Node 是不同配置 |
| 缓存      | setup-node 管 pnpm 缓存，绑定 pnpm-lock.yaml；不新增第二套 store 缓存     |
| 依赖构建  | pnpm-workspace.yaml 的 allowBuilds 统一本地、CI 与生产                    |

Quality 依次安装依赖、typecheck、lint、format:check、db:check、db:migrate、build。数据库步骤与构建指定 runner 的 `DATABASE_URL=file:ci.db`（本地 SQLite 无需 token）；构建用固定非生产认证配置，不读生产数据库和 AI 凭据。

Action Runtime 升级与项目 Node 升级分开核对，不能用 node-version 改 Action 的 runs.using，也不设置旧 Runtime 兼容开关。缓存未命中不代替或跳过 frozen install。版本不匹配先修配置与锁文件，不跳过检查。

## GitHub 环境配置约定

Deployment branches and tags 明确限定 main，不配置 Required reviewers 或等待时间；main 允许直接推送，PR 按需使用。这里保留已确认约定，当前 GitHub 设置需在网页另查。

| 类型     | 名称                                  | 用途                                      |
| -------- | ------------------------------------- | ----------------------------------------- |
| Variable | DEPLOY_HOST、DEPLOY_PORT、DEPLOY_USER | SSH 目标；既有用户 deploy、端口 22        |
| Secret   | DEPLOY_SSH_KEY                        | Actions 专用 Ed25519 私钥                 |
| Secret   | DEPLOY_KNOWN_HOSTS                    | 人工核对指纹后的 known_hosts 行           |
| Secret   | AI_CREDENTIAL_ENCRYPTION_KEY          | 32 字节 Base64 主密钥；非空时同步到服务器 |
| Secret   | TAVILY_API_KEY                        | 可选，供 Agent 联网搜索使用               |

应用的数据库（`DATABASE_URL`、远程模式所需的 `DATABASE_AUTH_TOKEN`、可选 `DATABASE_AUTO_MIGRATE`）、Better Auth、OAuth、管理员邮箱与邮件等键按 workflow 中的 env 定义提供。部署脚本将非空环境配置写入发布目录并挂载为容器 `env_file`；当使用 Docker 默认 SQLite 部署时，容器默认落盘持久化卷 `blog-data:/app/data/blog.db` 并在启动时自动执行迁移。

Actions 密钥与服务器拉 GitHub 的密钥分开，公钥放 deploy 的 authorized_keys。SSH 使用 BatchMode、15 秒连接超时、StrictHostKeyChecking、IdentitiesOnly 和已核对 known_hosts，不临时 ssh-keyscan。临时目录 700，私钥和 known_hosts 600，不打印值。

### 素材持久化

Docker 镜像默认使用 `AI_IMAGE_STORAGE_DIR=/app/data/ai-images`。[Compose](../compose.yaml) 将命名卷 `blog-data` 挂载到 `/app/data`。应用以 `node` 用户创建子目录，按资源 UUID 的前两位分目录保存原始图片，例如 `/app/data/ai-images/ab/ab123456-789a-4bcd-8abc-0123456789ab.png`。文件名和格式由服务端确定。重建或回滚容器时，使用原 Compose 项目和同一数据卷即可继续读取。`docker compose down -v` 会连同卷中的图片一起删除。

本地 `pnpm dev` 默认写到仓库根的 `data/ai-images/`。自定义 `AI_IMAGE_STORAGE_DIR` 时，该目录需要对应用进程可写；在 Docker 中应位于持久卷内。SQLite 或 Turso 的 `site_ai_image_assets` 表保存素材 ID、类型、格式、替代文本和公开状态。迁机或恢复时应同时备份站点数据库与图片目录，使用 Turso 时图片文件仍在容器挂载卷内。文章导出包仅携带图片引用。[素材库](ai.md#素材库)

## 服务器发布顺序

Actions 将构建好的镜像推送到 GHCR，并在 SSH 发布前核对工作流提交仍是最新 `main`。默认发布目录为 `/home/deploy/docker/xdd-blog`，Compose 项目名为 `xdd-blog`，默认监听 `127.0.0.1:4400`。Caddy 提供 https://blog.xdd.ink 并转发 WebSocket upgrade，当前状态需现场确认。

1. SSH 传入镜像摘要、Compose 配置、应用环境配置与发布脚本。
2. 保存在新发布目录，校验 Compose 配置和端口后按摘要拉取镜像。
3. 用新镜像依次执行 `pnpm db:migrate` 和 `pnpm db:verify`，随后启动容器并检查服务。
4. 检查通过后更新 `current`。启动或检查失败时尝试恢复上一个版本。[容器部署脚本](../scripts/deploy-docker.sh)

生产容器通过 `node --import tsx server.ts` 提供 Next.js 与访客 WebSocket。文章摘要在[后台摘要缓存](ai.md#公开摘要缓存)生成和维护。[Dockerfile](../Dockerfile)

## 健康检查与失败边界

- 镜像拉取、数据库迁移或校验失败时停止发布，旧容器继续运行。
- Compose 等待容器通过 `/api/system/health` 健康检查，等待上限为 90 秒。随后检查首页、`/api/system/db-check` 和 `/api/visitors/stats` 返回 HTTP 200。
- 无 Cookie 的 `/api/visitors/socket` 升级请求应返回 HTTP 401，用于检查路由和鉴权响应。

## 只读排查入口

替换实际服务器目标后使用。以下 systemd 和 Git 工作区命令适用于旧的 systemd 部署。

```bash
export DEPLOY_HOST='<Deployment Environment 中的 DEPLOY_HOST>'
RUN_ID='<run-id>'
gh run list --repo xidongdong-153/blog --workflow ci-cd.yml --limit 10
gh run view "$RUN_ID" --repo xidongdong-153/blog --log-failed
ssh "deploy@$DEPLOY_HOST" 'cd /home/deploy/code/xdd/blog && git status --short --branch'
ssh "deploy@$DEPLOY_HOST" 'sudo systemctl status xdd-blog.service --no-pager --full'
ssh "deploy@$DEPLOY_HOST" 'sudo journalctl -u xdd-blog.service -n 80 --no-pager'
ssh "deploy@$DEPLOY_HOST" 'curl -i http://127.0.0.1:4400/'
ssh "deploy@$DEPLOY_HOST" 'sudo ss -ltnp "sport = :4400"'
curl -I https://blog.xdd.ink/
```

公网 502 先查 blog 容器、宿主机端口和 HTTP，再查 Caddy。旧 systemd 部署从服务状态查起。Mac 活动离线时按[活动接口](presence.md)核对读取模式、采集器确认时间和数据库快照。

旧记录的服务器维护文档位于仓库外 `/Users/wuwanzhu/Projects/code-server-frp-maintenance/docs/services/blog.md`，本轮未核对该位置，其他机器需另行定位。

## 回滚与修改发布脚本

回滚用 git revert 创建新提交，检查并按授权推送 main，再手动发布；不在服务器 reset/clean 覆盖未知改动，不覆盖环境文件。

修改部署脚本时核对事件条件、needs: quality、Environment、目标 SHA、工作区、密钥和健康检查分支。shell 块只做 bash -n 语法检查，不把检查变成部署；代码质量命令见[开发约定](development.md)。配置存在或检查通过不能替代真实 Actions 日志和线上用户路径。
