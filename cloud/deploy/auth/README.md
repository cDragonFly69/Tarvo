# 部署 Tavro 账号后端

这里提供单台主机的 Docker Compose 部署。服务以普通用户运行，根文件系统只读，SQLite 位于独立持久卷，HTTP 仅发布到宿主的回环地址。现有 HTTPS 代理或附带的 Caddy 配置负责公网入口。

## 1. 准备环境

目标主机需要 Docker Engine 与支持 `up --wait` 的 Compose 插件、可访问的 HTTPS 域名，以及 Tavro 名下的 WorkOS/GitHub 应用。单实例运行同一个数据卷，不横向扩容共享 SQLite。

把 [auth.env.example](auth.env.example) 保存到仓库外的受保护配置文件，例如 `/etc/tavro/auth.env`，权限设为 `0600`。填写 `AUTH_ORIGIN`、`WORKOS_CLIENT_ID`、`WORKOS_API_KEY` 和 `AUTH_SESSION_KEY`；空值会导致启动失败。会话密钥至少 32 字节，可在部署机器用 `openssl rand -base64 32` 生成一次，并与数据库备份一起安全保管，升级时沿用。

WorkOS 回调必须登记为 `AUTH_ORIGIN` 加 `/auth/callback`，邮件与直接登录入口登记为 `/sign-in`。GitHub 回调使用 WorkOS 提供的地址。完整品牌与提供方设置见[账号服务说明](../../apps/auth/README.md)。下游服务未部署时保留三个功能开关为 `false`。

## 2. 构建、检查和启动

以下命令从仓库根运行。`AUTH_ENV_FILE` 指向真实配置，`AUTH_IMAGE` 使用本次发布的独立标签；生产留存镜像摘要，回滚时选定旧摘要。示例标签须替换为自己的发布编号。

```sh
export AUTH_ENV_FILE=/etc/tavro/auth.env
export AUTH_IMAGE=tavro-auth:release-1
docker compose -f cloud/deploy/auth/compose.yaml build auth
docker compose -f cloud/deploy/auth/compose.yaml run --rm --no-deps auth node src/check-deployment.mjs
docker compose -f cloud/deploy/auth/compose.yaml up -d --no-build --wait --wait-timeout 60
docker compose -f cloud/deploy/auth/compose.yaml exec -T auth node src/healthcheck.mjs
```

配置检查会验证 HTTPS origin、持久化路径、密钥长度与隔离、监听地址、云能力组合及签名密钥，同时检查数据目录权限。它不写数据库，也不证明 WorkOS 凭据有效。首次服务启动执行现有 SQLite 迁移；容器重新创建后继续使用原卷。

默认宿主端口是 `127.0.0.1:8080`。已有服务占用时，在命令环境设置 `AUTH_HTTP_PORT`。不要使用 `docker compose config` 输出完整配置到日志；只检查结构时使用 `config --quiet`，因为配置展开可能包含环境密钥。

## 3. HTTPS 入口

已有反向代理时将该认证域名转发到宿主回环端口。若使用 Caddy，将 [Caddyfile](Caddyfile) 配置到宿主 Caddy 服务，并为其设置 `AUTH_DOMAIN` 与相同的 `AUTH_HTTP_PORT`。域名应与 `AUTH_ORIGIN` 一致，DNS 指向部署主机，证书签发所需端口须可达。

可以先用以下命令检查配置。正式运行使用主机已有的服务管理方式，保持 Caddy 和认证服务随主机重启自动恢复。

```sh
export AUTH_DOMAIN=login.your-domain.example
export AUTH_HTTP_PORT=8080
caddy validate --config cloud/deploy/auth/Caddyfile --adapter caddyfile
caddy run --config cloud/deploy/auth/Caddyfile --adapter caddyfile
```

模板未启用请求访问日志，以免回调码、短码及票据查询参数进入日志。其他代理也应省略这些查询参数和 Authorization/Cookie 内容。对外验证 `/healthz`、`/readyz` 及两个客户端登记接口后，再进行真实 GitHub 登录验收。

## 4. 健康、停止与恢复

`/healthz` 表示进程可响应，`/readyz` 额外读取实际 SQLite 用户表，失败返回 503。两者都不验证上游身份服务、邮件、Relay 或手机推送。容器使用 `/readyz` 判断健康。

SIGTERM 停止接收连接并关闭 SQLite；最多等待 10 秒，超时明确失败，Compose 允许 15 秒退出。数据库目录不存在、不可写、数据版本不支持或关键配置不完整时，服务不会伪装成可用状态。

升级前先停止账号服务并备份完整持久卷目录，包含可能存在的 SQLite WAL/SHM 文件，同时保留对应的会话密钥和签名密钥。备份写到仓库外的受保护目录。恢复时仍保持服务停止，恢复完整目录与匹配密钥，并确保容器 UID/GID 1000 能读写该目录，然后再启动并验证旧会话。不要在服务运行时只复制主 `.sqlite` 文件。

停止和重启可复用下列命令。常规停止不要加 `--volumes`；该参数会删除保存登录会话的数据卷。

```sh
docker compose -f cloud/deploy/auth/compose.yaml stop auth
docker compose -f cloud/deploy/auth/compose.yaml up -d --no-build --wait --wait-timeout 60
```

## 5. 不使用真实凭据的本地验收

源码验证需要 Node 24、pnpm 12.18.0 和已安装的 cloud 依赖。HTTP 验证在临时回环端口启动真实服务，并在结束时清理临时数据库；不联系真实身份提供方。

```sh
pnpm --dir cloud install --frozen-lockfile --filter @tavro-cloud/auth...
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm --dir cloud --filter @tavro-cloud/auth test
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm --dir cloud --filter @tavro-cloud/auth smoke
docker build -f cloud/apps/auth/Dockerfile -t tavro-auth:local .
timeout 120 bash cloud/apps/auth/scripts/container-smoke.sh tavro-auth:local
```

容器脚本在 macOS/Linux 的 Bash 或 Windows WSL 中运行，使用独立 Compose 项目、自动分配的回环端口、临时生成的配置和卷。它检查非 root、只读根目录、健康状态、短码持久化、容器替换和 SIGTERM，退出时只删除本次测试资源。通过这些检查不等于完成真实 GitHub 授权。

发布前仍需真实账号完成桌面登录、重启、刷新、退出，以及远程主机批准/拒绝。确认服务可用后填写产品清单的认证 origin，再构建安装版，不能把示例域名填入发行版。
