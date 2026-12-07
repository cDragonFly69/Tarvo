# 部署 Tavro 账号后端

这里提供单台主机的 Docker Compose 部署。服务以普通用户运行，根文件系统只读，SQLite 位于独立持久卷，HTTP 仅发布到宿主的回环地址。现有 HTTPS 代理或附带的 Caddy 配置负责公网入口。

## 一条命令部署

从仓库根运行下面的脚本。它会询问部署位置、HTTPS 方式、认证域名、WorkOS Client ID 和 API Key；API Key 隐藏输入，会话密钥自动生成。GitHub Client ID/Secret 填在 WorkOS，不能用来代替这里的 WorkOS 凭据。

```sh
bash deploy.sh
```

目标机需要 Python 3.9+、Docker、Buildx 和 Compose 2.30+，当前账号需有 Docker 权限。脚本支持 Linux、macOS 和 Windows WSL；在 Mac 上也可选择 `user@host` 通过 SSH 部署到 Linux。SSH 沿用 OpenSSH 的主机校验、密钥、配置和密码提示，不保存 SSH 密码。服务器需要能下载镜像和构建依赖。

选择 `caddy` 时，脚本一并启动 HTTPS 代理并持久保存证书。认证域名应已指向该主机，80/443 端口空闲且公网可达。已有 Nginx/Caddy 占用端口时选择 `external`，将域名转发到脚本显示的宿主回环端口；脚本不会改写已有代理。首次等待证书后会核验公网 HTTPS 和两个客户端登记接口。

也可以明确指定目标，避免每次选择。下面的地址仅是占位示例。

```sh
# 在当前服务器部署
bash deploy.sh --target local

# 从本机通过 SSH 部署，源码从当前仓库的固定白名单上传
bash deploy.sh --target user@your-server --ssh-port 22

# 已有 HTTPS 代理
bash deploy.sh --target local --proxy external --http-port 8080
```

NAS 等主机没有可写用户主目录时，显式把配置和源码快照放到数据盘。两个目录由部署用户持有，权限为 0700；后续 SSH 更新沿用相同参数，自动清理也使用指定的源码目录。脚本不修改服务器用户的主目录。

```sh
bash deploy.sh --target user@your-server --proxy external \
  --state-dir /data/tavro/auth-deploy --source-dir /data/tavro/auth-sources
```

默认配置保存在目标机当前用户的 `~/.config/tavro/auth-deploy/`，目录权限为 0700、配置为 0600。再次运行同一条命令会沿用原密钥、项目名、代理方式和数据卷。更新先构建并调用现有服务端预检，再短暂停止账号写入、备份完整 SQLite 卷及原配置，最后启动新服务；失败返回非零退出码，不会自动删除数据或回退数据库。预检失败不会替换有效配置或停止原服务。

部署结果保存为该目录下的 `last-result.json`，不含凭据。`backups/` 中的备份包含私有数据和配置，不能提交到仓库。SSH 源码快照保存在目标机的 `~/.local/share/tavro/auth-sources/`，不含本机环境文件、数据库或用户数据；不要移除当前部署所引用的源码目录。

每次部署通过本机健康检查及本次启用的公网检查后，自动清理旧产物：默认保留当前版和上一成功版的受管镜像、SSH 源码快照，以及最近 3 套完整数据库备份（含匹配密钥与配置）。运行中或已停止容器仍引用的产物会保留并在后续重试。失败部署不淘汰原来的成功版本，其遗留产物在下次成功部署时清理。

构建使用本次专属的 Buildx 构建器，正常完成或构建报错都会删除该构建器及其缓存卷；这会增加下一次构建时间，但不会累积本项目缓存。中断后残留的受管构建器在下次成功部署时回收。脚本不执行全局 `docker system prune` / `builder prune`，不删除账号数据卷、证书、当前配置、外部 `--image`、其他项目资源或旧脚本留下的无归属镜像与全局缓存。

保留数量可配置并保存，后续运行沿用。至少保留 2 个成功版本和 1 份备份。清理结果写在 `last-result.json` 的 `cleanup` 中；清理出错会明确返回非零退出码并保留服务就绪状态，下次部署重试，不伪装成清理成功。

```sh
bash deploy.sh --keep-releases 2 --keep-backups 3
```

脚本默认验证公网，只有明确添加 `--skip-public-check` 才跳过，并将结果标为 `local-ready`。即使结果为 `https-ready`，真实 GitHub 登录仍需通过已配置认证地址的客户端验收。完成后脚本会打印 WorkOS 回调、登录入口和客户端 `authOrigin` 的填写值。

已有配置或后续自动更新可用下面的参数。`--env-file` 是目标机的路径，值按原始 `KEY=value` 读取，不加 shell 引号、不执行变量替换；同一项不能重复。非交互模式的首次部署也可从目标进程环境读取四个必需配置。使用独立 `--state-dir` 和 `--project` 可部署隔离实例，脚本拒绝接管其他配置目录或手工 Compose 创建的同名服务。

```sh
bash deploy.sh --target local --env-file /etc/tavro/auth.env --non-interactive
bash deploy.sh --target local --configure
bash deploy.sh --help
```

`--configure` 重新询问域名和 WorkOS 凭据，保留会话密钥；外部 `--env-file` 需直接编辑。首次部署时保存的外部文件路径会沿用。脚本不自动安装 Docker、注册 WorkOS/GitHub 应用、更改 DNS 或构建桌面客户端；它只部署现有 Auth 和可选 Caddy，Relay、Push 继续按各自文档部署。

## 1. 准备环境

下文保留手工 Compose 操作。目标主机需要 Docker Engine 与支持 `up --wait` 的 Compose 插件、可访问的 HTTPS 域名，以及 Tavro 名下的 WorkOS/GitHub 应用。单实例运行同一个数据卷，不横向扩容共享 SQLite。部署脚本的原样密钥读取由独立 Compose 覆盖文件提供，不改变手工部署的环境文件语法。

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

部署入口另有真实容器验收，覆盖首次生成配置、原样密钥、重复运行、停写备份、批准记录保留，以及非法配置被拒绝且旧服务保持健康。省略镜像参数会实际构建，提供参数则使用已有镜像；临时容器、卷和配置在结束时删除，不触碰正式部署。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 python3 -B cloud/deploy/auth/deploy-test.py
TAVRO_BACKGROUND_LAUNCH=1 timeout 240 python3 -B cloud/deploy/auth/deploy-smoke.py tavro-auth:local
TAVRO_BACKGROUND_LAUNCH=1 timeout 240 python3 -B cloud/deploy/auth/deploy-artifacts-smoke.py
```

产物验收使用隔离构建器和微型镜像，验证过期与失败发布的清理、当前及上一成功版保留、停止容器引用保护、被改动标签拒绝，以及构建成功和失败后的缓存卷删除。完整部署验收另验证备份轮换后密钥和账号数据不变。

发布前仍需真实账号完成桌面登录、重启、刷新、退出，以及远程主机批准/拒绝。确认服务可用后填写产品清单的认证 origin，再构建安装版，不能把示例域名填入发行版。
