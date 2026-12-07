# Tavro 后端运行与部署入口

Tavro 复用现有运行时和云服务。首个部署单元是账号服务；运行任务的执行主机、手机中继和推送按用途接入。用户操作继续由桌面、网页及手机客户端承担，启动后端不依赖另建管理后台。

账号服务可直接在仓库根执行 `bash deploy.sh`，交互选择本机或 SSH 目标，填写域名与 WorkOS 凭据，自动启动 Auth 和可选 HTTPS 代理。准备条件、重复部署、备份和失败结果见[一条命令部署](auth/README.md#一条命令部署)。

## 服务与前置条件

各服务拥有自己的数据和凭据。账号服务可独立上线；缺少下游服务时保持对应能力关闭，不能把健康检查通过当成云功能已可用。

| 服务                        | 现有入口                                                                        | 运行条件                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 执行主机                    | `tavro serve`，Linux 安装版为 `tavro-ide serve`                                 | 已安装 Tavro、实际项目目录、Agent CLI 与该主机自己的模型凭据；客户端通过私有网络配对                                   |
| Auth                        | [账号部署说明](auth/README.md)                                                  | 单实例、SQLite 持久卷、HTTPS、Tavro 的 WorkOS 环境和 GitHub OAuth App                                                  |
| Relay                       | [Dockerfile](../apps/relay/Dockerfile)、[配置校验](../apps/relay/src/config.ts) | 认证 issuer/JWKS、公开服务与 cell 地址、assignment 签名密钥、管理受众、部署服务身份；分角色部署还需 director/cell 配置 |
| Push                        | [Dockerfile](../apps/push/Dockerfile)、[配置校验](../apps/push/src/config.ts)   | HTTPS 地址、持久化数据目录或 PostgreSQL、FCM 项目与运行身份；iOS 推送需完整 APNs 凭据                                  |
| Connector、分享、独立控制台 | 当前仓库只有协议或认证接入端                                                    | 相应消费服务不在本仓库，部署前不能启用相关账号能力                                                                     |

执行主机的配置和客户端接入沿用[远程服务器说明](../../docs/site/content/docs/remote-servers.mdx)。不要把执行主机的配对端口直接暴露到公网。云账号服务与模型供应商账号各自授权，不会把本机模型登录复制到远端。

## 构建入口

从仓库根执行。Auth 使用仓库根作为构建上下文，Dockerfile 专用白名单只允许必需源码、产品标识和冻结依赖清单进入构建；Relay 和 Push 沿用 cloud 上下文。

```sh
docker build -f cloud/apps/auth/Dockerfile -t tavro-auth:local .
docker build -f cloud/apps/relay/Dockerfile -t tavro-relay:local cloud
docker build -f cloud/apps/push/Dockerfile -t tavro-push:local cloud
```

Relay 与 Push 的生产拓扑、Terraform 和运维流程原本由上游私有部署仓库维护，本仓库不包含一套已经配置好的 Tavro 云环境。镜像构建通过只证明打包入口；跨设备连接、服务身份验证和真实通知需要在 Tavro 自己的环境另行验收。

## 验证与发布顺序

先构建并验证 Auth，部署 HTTPS 与真实 OAuth 后完成客户端登录、刷新、退出和主机批准。再逐个部署 Relay、Push 及需要的其他服务，最后修改 `src/shared/product/tavro-cloud.json` 并重建客户端。

Auth 的本地 HTTP 与容器持久化验证不依赖真实 OAuth 凭据，命令见[账号部署说明](auth/README.md)。CI 已包含账号测试、HTTP 冒烟、容器生命周期验证和镜像扫描。真实凭据只在目标部署平台注入。
