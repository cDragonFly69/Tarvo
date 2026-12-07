# TA：Tavro 自有认证

## 目标与当前状态

本阶段实现 [Tavro 自有登录体系](../requirements.md#tavro-owned-sign-in-20261201)。用户已确认暂时没有登录域名、认证后端仓库或部署项目；因此按新建服务准备，不假定存在可接管的 Orca 云服务。

2026-12-02 已在现有 cloud 工作区实现认证服务。桌面、CLI 与手机使用 Tavro 部署清单。隔离账号通过桌面浏览器回调、短码同意、刷新和退出。线上 GitHub 授权、组织邮件、消费服务与安装版仍待在 Tavro 的环境中验收。

## 用户体验

桌面点击登录后，进入 Tavro 自有 HTTPS 登录站，看到 Tavro 名称、图标、账号提供方及真实授权结果。手机和远程主机使用同一身份服务，继续由执行主机保存会话。

本轮按用户指定的 GitHub 实施。登录站使用 Tavro 在 WorkOS AuthKit 配置的名称、图标及身份提供方。GitHub 的授权提示来自 Tavro 名下的 OAuth App。用户经认证后，客户端使用 Tavro 会话访问账号能力。

Tavro 账号与模型供应商账号保持独立。用户不应为了本地聊天而被要求注册 Tavro 云账号；云账号仅控制真实部署的云能力。原 Orca 会话不自动认作 Tavro 会话，不按邮箱静默合并身份。

## 复用与影响位置

沿用现有客户端的 PKCE、loopback 回调、会话交换、刷新与密钥库封存。服务端复用 WorkOS 官方 Node SDK、Hono、jose 和 Node SQLite。Tavro 管理客户端身份、短码批准、会话轮换、组织权限及云服务签名。[来源登记](../source-provenance.md#tavro-auth-sources-20261202)

主要客户端位置为 `src/main/tavro-profiles/cloud-auth/`、`src/main/tavro-profiles/cloud-session/`、`src/shared/tavro-account-server-sign-in.ts`。发行地址和客户端 ID 在 `src/shared/product/tavro-cloud.json`。服务在 `cloud/apps/auth/`，批准页直接读取已发布的 Tavro 图标路径。

## 已核查的客户端接口

下表记录服务已实现的客户端接口。桌面客户端和远程主机分别使用 `tavro-desktop` 与 `tavro-server`。

| 接口                                              | 作用与约束                                                                                                              |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `/v1/desktop/auth/authorize`                      | 接收 client ID、S256 challenge、state、nonce、scope、loopback redirect 和 profile ID；客户端不持有服务端 OAuth secret。 |
| `/v1/desktop/auth/session`                        | 消费一次性 code，校验 verifier、redirect、nonce 与 state，返回真实会话。                                                |
| `/v1/desktop/auth/refresh`                        | 轮换 refresh token，检测重放并撤销对应会话族。                                                                          |
| `/v1/desktop/auth/capabilities`                   | 返回当前账号、组织与实际可用权限；未部署能力不能返回可用。                                                              |
| `/v1/desktop/auth/profile`                        | 用 access token 和 refresh token 共同证明长期登录后创建云 profile。                                                     |
| `/v1/desktop/auth/org`                            | 校验组织成员资格后切换组织。                                                                                            |
| `/v1/desktop/auth/logout`                         | 撤销 refresh 会话，不只清浏览器 Cookie。                                                                                |
| `/v1/desktop/auth/relay-token`、`connector-token` | 只为自有、已部署服务签发其受众对应的令牌。                                                                              |
| `/v1/server-sign-in/requests`                     | 创建手机或终端批准请求，返回短码与保密 claim token。                                                                    |
| `/v1/server-sign-in/requests/poll`、`close`       | 处理 pending、slow_down、approved、denied、expired 与取消；claim token 不出现在页面或日志。                             |

服务还提供组织成员及邀请管理、WorkOS 邮件邀请的登录入口、可选的控制台票据交换与分享身份验证。每项消费服务需有真实部署。[认证 HTTP 路由](../../cloud/apps/auth/src/app.mjs) · [浏览器路径](../../cloud/apps/auth/src/browser-sign-in.mjs)

## 部署顺序

运营方在 Tavro 的 WorkOS 和 GitHub 应用分别配置提供方回调和认证服务回调，将 Node 24 服务运行在单实例、持久卷与 HTTPS 入口之后。待服务可访问，填写发行清单并从同一份配置构建桌面、CLI 和手机。用真实 GitHub 账户验收登录、重启、退出与主机短码，再对接对应的消费服务。[配置和命令](../../cloud/apps/auth/README.md)

## 外部资源与验收

线上交付需要可管理的 HTTPS 地址、可部署的服务器或云项目、持久卷、Tavro 的 WorkOS 环境和 GitHub OAuth App。密钥在部署平台注入。Relay、Connector、Wake、控制台和分享依赖各自的服务与权限。

完成条件是授权链路全程使用 Tavro 控制的页面和服务，安装版可以真实登录、重启恢复、刷新及退出；手机与远程主机的来源校验通过，Orca 令牌不能获得 Tavro 权限。报告必须分别保留本地测试、线上授权、安装验收证据。

## 完成记录

2026-12-07 服务器部署准备：用户确认继续使用 WorkOS，个人账号支持 GitHub 与 Google，认证地址选定为 `auth.pipimoew.asia`。Staging 应用与品牌名称已设为 Tavro，两个回调地址保存后重新加载核验通过；提供方仍使用测试凭据。指定服务器通过 SSH 只读检查，Python/Docker/Compose/Buildx 可用；新增 `--source-dir` 适配该 NAS 缺少可写用户主目录的情况，8 项部署安全边界检查通过。实际部署请求两次因自动审批超时未执行，Cloudflare 路由等待用户登录；不计为上线或真实登录通过。[部署记录](../reports/2026-12-07-auth-server-deployment.md)与[脱敏证据](../reports/assets/2026-12-07-auth-server-deployment/verification.json)。

同日核对 Google 接入：现有服务统一调用 `provider: 'authkit'`，登录不要求组织成员资格；正式 Google OAuth 应用与真实登录仍待验收。服务器部署准备的最终增量门禁在共享工作区运行 46 项，19 项通过、27 项失败，用时 44.6 秒，退出码 1；本次验证记录的格式已修正，剩余诊断未指向部署脚本或本报告。[逐项门禁证据](../reports/assets/2026-12-07-auth-server-deployment/repository-gate.json)。

2026-12-01：在分支 `desktop/scheduler-visuals`、HEAD `c276d0b22a8afa28490083d9a300300216298abc` 核对现有 PKCE、会话接口与手机批准协议，完成本实施范围。未修改运行时代码，也未运行登录网络请求。当前等待可用部署环境信息；[核查报告](../reports/2026-12-01-tavro-owned-sign-in.md)记录这一边界。

2026-12-02 在同一工作区完成本地实现。本地 Chrome 的桌面回调显示实际的会话交换结果，手机表单验证同源后主机取得会话，退出后 access 和 refresh 都返回 401。HTTP 用例覆盖跨重启、拒绝、取消、单次授权、签名及角色约束。下游验签直接使用桌面、Relay 和 Wake 仓内代码。运行命令、结果和浏览器截图见[交付报告](../reports/2026-12-02-tavro-github-sign-in.md)及[验收记录](../reports/assets/2026-12-02-tavro-github-sign-in/session-and-cloud-verification.md)。

最终服务复跑通过 22 项，桌面签名与下游互通通过 1 项，客户端 10 个文件共 86 项通过。实际账号服务两次从同一临时数据库启动，两个已登记客户端均返回 200。已复现并修正桌面控制台备用地址沿用旧 Orca 环境配置的问题。真实 GitHub 授权、生产邮件与安装版待部署后复核。

全仓默认基线与当前分支没有共同祖先。改用本地 `main` 和单项 60 秒上限后，54 项中有 22 项通过、32 项失败。[服务和全仓记录](../reports/assets/2026-12-02-tavro-github-sign-in/session-and-cloud-verification.md) · [客户端检查](../reports/assets/2026-12-02-tavro-github-sign-in/client-checks.json)

2026-12-02 补充账号服务的语言、模块和部署图。按现有实现复核了源码入口、认证地址配置和架构图语法，服务端 22 项用例再次通过。[架构与代码入口](../architecture.md#tavro-account-architecture)

2026-12-06 按用户选择补齐后端运行与部署准备，没有新增账号/团队管理网页。Auth 增加根上下文白名单 Dockerfile、单实例 Compose、Caddy 模板、统一配置预检、SQLite 就绪检查及 10 秒有界停止；云令牌和会话密钥校验由运行入口与预检共用。CI 纳入 Auth 镜像、HTTP 冒烟和容器持久化验证。[本轮报告](../reports/2026-12-06-backend-deployment.md)

Node 24.22.3 / pnpm 12.18.0 下，`timeout 60 node --test --test-timeout=55000 cloud/apps/auth/test/*.test.mjs` 通过 23 项；`timeout 60 node cloud/apps/auth/scripts/smoke.mjs` 验证真实 HTTP、短码跨重启和关闭。11 个 MJS 文件的定向 lint、格式以及容器脚本语法检查通过。[逐项证据](../reports/assets/2026-12-06-backend-deployment/source-checks.json)

从冻结锁文件成功构建 Auth、Relay、Push 三个 Linux arm64 镜像，均以普通用户无网络加载运行模块。`timeout 120 bash cloud/apps/auth/scripts/container-smoke.sh tavro-auth:deployment-check-20261206` 验证只读根目录、SQLite 数据卷、客户端登记、容器替换后短码保留、SIGTERM 退出码 0；测试容器、卷和网络已删除。Caddy 2.10.2 固定摘要镜像在禁用网络下返回 `Valid configuration`。[镜像摘要与清理证据](../reports/assets/2026-12-06-backend-deployment/container-checks.json)

`TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1` 在既有共享工作区执行 49 项，22 项通过、27 项失败，用时 74.7 秒、退出码 1。类型检查通过；既有格式/翻译/导入边界、旧路径和环境测试等失败保留。[门禁检查清单](../reports/assets/2026-12-06-backend-deployment/repository-gate.json)。真实 GitHub、生产 HTTPS、消费服务与安装版仍需部署资源验收，本轮没有发布线上服务。

2026-12-07 按用户要求新增 `bash deploy.sh` 交互部署入口，支持当前服务器或 SSH 目标、WorkOS 配置、自动生成会话密钥、可选 Caddy HTTPS、预检、备份及健康验收。参考 pipinew 发布流程但未复制 AGPL 实现或其环境配置。现有手工 Compose 保留原语法，脚本单独使用原样密钥覆盖文件。[交付报告](../reports/2026-12-07-auth-deploy-script.md)

`timeout 60 python3 -B cloud/deploy/auth/deploy-test.py` 的 4 项安全边界验证通过。真实 Docker 入口验证首次部署、重复运行、容器替换后的原短码、密钥不变、完整数据卷备份和无效配置拒绝且旧服务健康；Caddy 禁用网络下配置解析通过。本轮没有 SSH 目标、真实 HTTPS 域名和 WorkOS 凭据，未进行公网与真实身份验收。逐项命令、结论、清理和最终门禁见[验证摘要](../reports/assets/2026-12-07-auth-deploy-script/verification.json)。

实际 SSH 源码白名单包在临时目录重建并成功构建镜像，普通用户禁用网络加载 Auth 成功，修正了接收源码权限导致的 EACCES。`TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1` 对本轮 16 个文件运行 2 项检查均通过；中途共享工作区触发的 38 项检查中 20 项桌面检查失败另行保留，不归本次 Auth 交付声明。所有临时容器、网络、卷和配置均清理。

同日按用户补充要求增加成功部署后的产物保留与清理：默认两版成功镜像/源码、三套完整数据库备份，独立临时 Buildx 构建器完成或失败后删除缓存。归属记录、镜像摘要、容器引用和源码标记决定删除范围，失败部署不淘汰成功版本，外部镜像及其他项目保留。7 项安全边界检查、真实微型镜像/源码清理验收和完整 Auth 构建部署验收均通过；旧版无归属缓存未全局清理。[清理报告](../reports/2026-12-07-auth-deploy-cleanup.md)与[证据](../reports/assets/2026-12-07-auth-deploy-cleanup/verification.json)。

清理增量的仓库门禁因共享工作区 99 个变更文件触发 42 项检查，16 项通过、26 项桌面检查失败，用时 61.3 秒、退出码 1；具体清单与案例保存在上述证据。独立容器验收后的测试镜像、构建器、缓存卷、容器和网络均为空，既有 pipimeow 构建器和 Tavro 镜像标签保留。
