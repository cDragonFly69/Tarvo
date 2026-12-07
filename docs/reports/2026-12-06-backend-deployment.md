# Tavro 后端运行与部署准备

日期：2026-12-06。范围：TA 自有认证阶段的部署补齐，以及现有云服务构建入口核查。

## 1. 一句话结论

账号后端已具备可复现的容器启动、配置检查、持久化和退出流程。三个云服务镜像均可在本机构建，真实公网登录尚未上线；部署资源和账号配置仍需提供，全仓门禁也尚未通过。

## 2. 做完了什么

现在可以按[部署操作说明](../../cloud/deploy/auth/README.md)构建和启动账号后端。它使用普通用户、只读根目录、独立 SQLite 数据卷与回环 HTTP 端口，附有 HTTPS 代理模板。构建上下文采用白名单，真实环境文件从仓库外注入。

配置校验和实际启动共用同一入口，提前拒绝非 HTTPS 地址、旧 Orca 域名、内存或相对数据库路径、短密钥、重复凭据和不完整的云能力配置。新增数据库就绪探测；停止时关闭监听和 SQLite，超时明确失败。

已把账号镜像加入现有 CI 容器构建和扫描，并加入可重复执行的 HTTP、容器替换与持久卷验收。实际验证使用临时数据；临时容器、网络和卷已清理。

现有 Relay、Push 镜像均构建并通过无网络模块加载检查。修正了 Relay 文档中“只需一个配置项”的过时说明，汇总[执行主机和云服务的部署条件](../../cloud/deploy/README.md)。本轮按确认范围继续使用已有客户端。

## 3. 没做完什么

真实公网部署和 GitHub 授权没有执行：当前未提供 Tavro 的部署主机、HTTPS 域名、WorkOS 环境和 GitHub OAuth 应用。继续上线需要在部署平台配置这些资源及密钥，之后验收安装版登录、刷新、退出和主机批准；不要在聊天或仓库中粘贴密钥。

Relay 的生产服务身份、跨设备连接和 Push 的真实 APNs/FCM 投递没有验收。它们依赖 Tavro 自己的服务地址、运行身份和推送配置；构建成功不证明这些外部能力可用。Connector、分享和独立控制台的消费服务不在本仓库，相关开关保持未启用。

全仓发布门禁未通过。共享工作区在本任务开始前已有大量改动；本次门禁检查 1297 个变更文件，49 项检查中 22 项通过、27 项失败，涉及既有格式、翻译、导入边界、旧 Dravion 路径与受沙箱进程身份限制的环境测试。没有扩大本轮范围修改这些路径。

## 4. 证据

证据保存在仓库中，均为脱敏验证摘要，没有真实账号、密钥、数据库或完整运行日志。

| 验证         | 实际结果                                  | 证据与范围                                                                                                                                |
| ------------ | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 账号测试     | 23 项通过                                 | [测试名称、命令和结果](assets/2026-12-06-backend-deployment/source-checks.json)，包含 OAuth/PKCE、权限、持久化及新增部署安全约束          |
| HTTP 启停    | 通过                                      | 同一份证据记录真实回环服务、SDK 授权 URL、401 拒绝、短码跨重启及关闭；没有请求真实身份提供方                                              |
| 专项静态检查 | 通过                                      | 同一份证据记录 11 个 MJS 文件的 lint、格式及 shell 语法检查；根配置默认排除 cloud，因此使用相同规则的定向检查                             |
| 镜像与持久卷 | 三个镜像构建与加载通过；Auth 生命周期通过 | [镜像摘要、Linux arm64、普通用户及清理记录](assets/2026-12-06-backend-deployment/container-checks.json)，包含容器替换后继续处理原短码请求 |
| HTTPS 模板   | Caddy 配置验证通过                        | 同一份容器证据；验证容器禁止联网，没有签发真实证书                                                                                        |
| 全仓门禁     | 22 项通过、27 项失败                      | [完整检查名及失败摘要](assets/2026-12-06-backend-deployment/repository-gate.json)，类型检查通过，退出码为 1                               |

镜像本地验证平台为 Linux arm64。CI 的 Linux amd64 构建与扫描已配置，本轮没有推送或执行远端 CI，不宣称已经通过。Docker 对 `AUTH_BIND_HOST`、`AUTH_DATABASE_PATH` 的变量名给出敏感值提示；两者实际为公开监听地址和数据路径，镜像不包含认证密钥。

## 5. 怎么自己复核

准备 Node 24、pnpm 12.18.0、Docker/Compose；从仓库根执行。HTTP 冒烟需要允许回环监听，容器脚本使用临时配置并在结束时自动清理测试数据。

```sh
pnpm --dir cloud install --frozen-lockfile --filter @tavro-cloud/auth...
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm --dir cloud --filter @tavro-cloud/auth test
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm --dir cloud --filter @tavro-cloud/auth smoke
docker build -f cloud/apps/auth/Dockerfile -t tavro-auth:local .
timeout 120 bash cloud/apps/auth/scripts/container-smoke.sh tavro-auth:local
```

生产配置、HTTPS 和备份恢复步骤见[部署操作说明](../../cloud/deploy/auth/README.md)。真实数据库和环境文件均应放在仓库外。临时全仓输出位于 `/private/tmp/tavro-backend-deployment-gate.txt`，可随临时目录清理，检查结论已保存在上表证据中。

## 6. 参考

需求来自[自有登录体系的 12 月 6 日补充](../requirements.md#tavro-owned-sign-in-20261201)。阶段记录见 [TA 完成记录](../milestones/TA-tavro-auth.md#完成记录)，实现边界见[账号架构](../architecture.md#tavro-account-architecture)，复用来源见[源码登记](../source-provenance.md#2026-12-06-后端部署入口复用)。

改动保留在既有 `tavro-main` 工作区，没有新建分支、提交、推送或修改已安装的客户端。已有用户改动保持原状。
