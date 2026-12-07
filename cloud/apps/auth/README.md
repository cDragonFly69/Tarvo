# 部署 Tavro 账号服务

Tavro 运营方部署这份服务，安装桌面或手机客户端的用户只需用自己的 GitHub 账号登录。服务使用 WorkOS AuthKit 核验身份，向桌面或远程主机签发 Tavro 会话。GitHub 仓库集成使用独立的授权。

单主机容器部署、HTTPS 模板、配置检查、持久卷恢复与自动化验收见[部署操作说明](../../deploy/auth/README.md)。Dockerfile 从仓库根构建，使用现有 cloud 锁文件；真实环境文件保存在仓库外。

## 注册 GitHub 登录

先在 Tavro 控制的 WorkOS 项目选择对应的环境和应用。生产和测试分别登记回调及凭据。在 Branding 中将显示名称设为 Tavro，上传 Tavro 图标，并在生产环境配置托管登录页的自有域名。认证 API 的域名由下面的 `AUTH_ORIGIN` 指定，两项可以使用不同的子域名。[品牌设置](https://workos.com/docs/authkit/branding) · [AuthKit 自定义域名](https://workos.com/docs/custom-domains/authkit)

1. 在 WorkOS 的 Authentication、OAuth providers 中打开 GitHub 的 Manage，复制该环境显示的 **Redirect URI**。
2. 在 Tavro 维护者或组织的 GitHub Developer settings 中新建名为 **Tavro** 的 OAuth App。Homepage URL 填 Tavro 的真实主页，Authorization callback URL 原样填上一步的地址。在 GitHub 上设置产品图标。
3. 把 GitHub 签发的 Client ID 和 Client Secret 填进 WorkOS 的 **Your app's credentials**，保存并启用 GitHub 登录。身份识别使用默认身份和邮箱权限，保持额外仓库权限与返回 GitHub OAuth token 的选项关闭。[WorkOS 的 GitHub 配置](https://workos.com/docs/integrations/github-oauth) · [GitHub 注册说明](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)
4. 在 WorkOS 的 Applications 中选择 Tavro 应用，在 Redirects 登记完整的 `${AUTH_ORIGIN}/auth/callback`，将 Initiate login URI 设为 `${AUTH_ORIGIN}/sign-in`。后者接收邀请邮件和直接访问托管登录页的用户。桌面临时的 `127.0.0.1` 回调由 Tavro 服务核对并转交客户端。[WorkOS 接入说明](https://workos.com/docs/authkit/vanilla/nodejs)

如使用团队，WorkOS 中的组织、启用的成员关系和角色是权限来源。服务识别 `owner`、`admin`、`member` 角色标识。首次给运营或团队成员分配管理员角色需在自有 WorkOS 环境完成，普通登录用户不会自动成为组织管理员。

## 启动服务

准备一台可运行 Node 24 的主机、一个 Tavro 控制并提供 HTTPS 的地址，以及一个仅服务账号可访问的持久卷。当前按单个 Node 进程部署，SQLite 使用 WAL，组织权限写入在该进程内按组织排队。持久卷目录须提前创建并允许写入。重启时挂载同一卷并加载同一组密钥。

在部署平台的环境配置或密钥管理中设置这些值。

| 配置项 | 取值 |
| --- | --- |
| `AUTH_ORIGIN` | 浏览器与客户端均可访问的 Tavro 认证服务 HTTPS origin，只写协议、域名和必要的端口。 |
| `WORKOS_CLIENT_ID` | 该 WorkOS 环境中 Tavro 应用的 Client ID。 |
| `WORKOS_API_KEY` | 对应环境的 WorkOS 服务端密钥，用于授权码交换和用户、组织及邀请 API。 |
| `AUTH_SESSION_KEY` | 服务专用的随机密钥，至少 32 字节，保存在密钥管理中。已有会话的刷新重试及短码查询使用此值。 |
| `AUTH_DATABASE_PATH` | 持久卷上的 SQLite 文件绝对路径，例如 `/var/lib/tavro-auth/auth.sqlite`。 |
| `NODE_ENV`、`PORT`、`AUTH_BIND_HOST` | 生产设为 `production`。默认监听 `127.0.0.1:8080`，适合同机 HTTPS 反向代理。容器通过平台入口转发时，可设 `AUTH_BIND_HOST=0.0.0.0`。 |

从仓库根运行以下命令，使用 pnpm 12.18.0 和 cloud 锁文件。服务直接运行 JavaScript。部署源码须保留 `cloud/apps/auth/migrations/` 及与 `src/shared/product/` 的相对目录结构。数据库备份使用 SQLite 在线备份，或在服务完全停止后备份。反向代理的访问日志应省略回调和短码页的查询参数以及授权头。

```sh
pnpm --dir cloud install --frozen-lockfile --filter @tavro-cloud/auth...
pnpm --dir cloud --filter @tavro-cloud/auth start
```

从另一终端访问下列地址。`/healthz` 检查进程，客户端登记接口返回对应 ID。真实 GitHub 登录还须执行下节的端到端验收。

```sh
curl --fail --silent --show-error "$AUTH_ORIGIN/healthz"
curl --fail --silent --show-error "$AUTH_ORIGIN/readyz"
curl --fail --silent --show-error "$AUTH_ORIGIN/v1/desktop/auth/clients/tavro-desktop"
curl --fail --silent --show-error "$AUTH_ORIGIN/v1/desktop/auth/clients/tavro-server"
```

## 连接发行版和云功能

上线认证服务后，在产品清单的 `authOrigin` 写入与 `AUTH_ORIGIN` 完全相同的 HTTPS origin，保留 `tavro-desktop` 和 `tavro-server` 两个公开客户端 ID，再从这份清单构建桌面、CLI 和手机。清单只含公开地址和客户端标识。源码版桌面也可用 `TAVRO_CLOUD_API_URL` 做隔离测试。[共享清单](../../../src/shared/product/tavro-cloud.json)

Relay、Connector、Wake、控制台与分享各自有服务端。部署并验证哪一项，再启用该项。每项使用的配置如下。

| 用途 | 认证端与消费端的连接方式 |
| --- | --- |
| 手机远程中继 Relay | 清单填 `relayOrigin`，认证服务设 `AUTH_RELAY_ENABLED=true`。Relay 配置 `TAVRO_RELAY_AUTH_ISSUER=$AUTH_ORIGIN`、`TAVRO_RELAY_JWKS_URL=$AUTH_ORIGIN/.well-known/jwks.json` 和受众 `tavro-relay`。 |
| 连接器及唤醒 | 清单填 `connectorOrigin`，启用 `AUTH_CONNECTOR_ENABLED=true`。主服务验证同一 issuer、JWKS、受众 `tavro-connector` 和用途 `connector-host`。另外部署 Wake 后设 `AUTH_WAKE_ENABLED=true`，Wake 使用 `WAKE_AUTH_ISSUER`、`WAKE_JWKS_URL` 与独立受众 `tavro-connector-wake`。 |
| 团队控制台 | 将独立控制台的 HTTPS origin 和专用随机密钥配置为 `AUTH_CONSOLE_ORIGIN`、`AUTH_CONSOLE_SECRET`。控制台实现 `GET /console`、`GET /console/ticket?t=…`。其后端以该密钥作 Bearer，向认证服务的 `POST /v1/console/ticket/exchange` 发送 JSON `{"ticket":"…"}`，再按自己的权限开立 Web 会话。 |
| 文件、技能及 Bot 分享 | 将服务 origin 同时写入清单 `sharingOrigin` 和认证服务 `AUTH_SHARING_ORIGIN`。使用独立的 `AUTH_SHARING_SECRET` 作 Bearer，由分享后端向认证服务的 `POST /v1/sharing/introspect` 发送 JSON `{"accessToken":"…"}` 验证账号，分享后端负责内容和访问权限。 |

启用 Relay 或 Connector 时还需用密钥管理注入 PEM 格式的 P-256 私钥 `AUTH_SIGNING_PRIVATE_KEY`。消费端通过认证服务的公钥集验证签名。控制台和分享密钥各自至少 32 字节，并与其他密钥分别生成。云服务开关默认关闭。

发布验收使用实际安装包从「设置」中的 Tavro 账号入口开始，确认 GitHub 授权页显示 Tavro。返回客户端后核对账号、头像，重启并刷新会话，再退出。随后用 `tavro auth login` 或手机为远程主机发起登录，核对主机名与短码，再分别检查批准和拒绝。接受一封真实组织邀请后核对成员和权限，最后逐个连接本次上线的消费服务。[本轮本地验收](../../../docs/reports/2026-12-02-tavro-github-sign-in.md)
