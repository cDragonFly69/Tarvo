# Tavro 测试认证与服务器部署

日期：2026-12-07。范围：TA 账号服务、WorkOS 测试环境与首次服务器部署。

## 1. 当前结论

WorkOS 测试应用已启用 GitHub 与 Google 选项，Tavro 个人登录不要求加入团队。服务器环境检查通过，但服务尚未上线，真实登录尚未验收：部署写入遇到自动审批超时，认证域名还需接入现有 Cloudflare Tunnel。

## 2. 已完成的准备

认证方案按用户确认继续使用 WorkOS。新注册环境的默认应用已改名为 Tavro，登录页显示名称已保存为 Tavro。GitHub 与 Google 均使用 Staging 环境内已启用的 Demo credentials；生产环境尚未配置 Tavro 自有的提供方应用。

Google 与 GitHub 共用现有 `provider: 'authkit'` 登录入口和会话回调，接入 Google 无需另建认证后端。正式上线需创建 Tavro 的 Google OAuth Web 应用与同意屏幕，将 WorkOS 控制台给出的提供方回调地址填入 Google，再把 Client ID 与 Client Secret 保存在 WorkOS；该提供方回调与 Tavro 的 `/auth/callback` 分属两段授权流程。[WorkOS 官方说明](https://workos.com/docs/integrations/google-oauth)。

WorkOS 应用已保存回调 `https://auth.pipimoew.asia/auth/callback` 和登录入口 `https://auth.pipimoew.asia/sign-in`，重新加载页面后读取到一致结果。测试凭据与独立生成的会话密钥仅保存在仓库外的私有临时目录，未进入报告或源码。

已连接用户指定的 `chlos@192.168.0.103`。主机具备 Python 3.11.2、Docker 28.5.2、Compose 2.40.3 与 Buildx 0.29.1，Docker 数据目录位于 `/vol2/docker`。本轮检查时数据盘可用约 376 GiB。

主机声明的用户目录 `/home/fnos` 不存在，80/443 被 NAS 自带服务占用。部署计划使用 `/vol2/tavro/auth-deploy` 保存配置、`/vol2/tavro/auth-sources` 保存源码快照，Auth 绑定 `127.0.0.1:18082`，HTTPS 由现有 Cloudflare Tunnel 转发。

部署入口新增 `--source-dir`，使没有可写主目录的 NAS 也能明确使用数据盘。上传与产物清理使用同一目录；已有部署保留该目录设置，拒绝切换后误清理。接收端拒绝非私有目录和目录符号链接。

## 3. 尚未完成

服务器部署尚未执行。两次写入与构建请求在自动审批阶段超时，工具明确表示动作未执行；已请求用户明确允许再次尝试。此前 SSH 操作均为只读检查。

认证域名未生效。服务器已运行 Cloudflare Tunnel，但 `auth.pipimoew.asia` 当前解析失败；Cloudflare 控制台尚未登录，已交给用户完成登录。需要添加该域名到 `http://127.0.0.1:18082` 的隧道路由。

真实 GitHub、Google 登录、客户端会话恢复与退出尚未验收，需要服务和 HTTPS 入口就绪后执行。发行清单的 `authOrigin` 尚未改为未验收地址。

## 4. 验证证据

本轮针对部署目录和清理归属的检查通过，不代表服务已经上线。脱敏结果保存在[验证记录](assets/2026-12-07-auth-server-deployment/verification.json)。

`timeout 60 python3 -B cloud/deploy/auth/deploy-test.py` 的 8 项验证通过，新增用例覆盖自定义数据盘快照登记及非私有目录、符号链接拒绝。`bash -n deploy.sh`、部署帮助命令和 `git diff --check` 通过。

共享工作区增量门禁最终运行 46 项，19 项通过、27 项失败，耗时 44.6 秒。首次检查发现的本报告验证 JSON 格式已修正；最终失败涉及其他桌面代码、翻译、旧路径基线，没有指向部署脚本或本报告的诊断。逐项结果见[门禁证据](assets/2026-12-07-auth-server-deployment/repository-gate.json)，完整临时日志位于 `/private/tmp/tavro-auth-server-gate-final.log`。仓库门禁不能替代服务器或 OAuth 验收。

## 5. 复核方式

配置和网络完成后，在本仓库运行下列命令进行部署。首次或更新使用相同目录参数；密钥在服务器上读取，不写进命令参数。

```sh
bash deploy.sh --target chlos@192.168.0.103 --proxy external \
  --state-dir /vol2/tavro/auth-deploy \
  --source-dir /vol2/tavro/auth-sources --http-port 18082
```

部署完成后需读取该私有配置目录中的 `last-result.json`，确认服务状态与清理结果，再通过客户端分别完成 GitHub 和 Google 登录。`local-ready` 只证明本机服务就绪，不能视为公网或 OAuth 验收通过。

## 6. 参考

本轮对应[自有认证需求](../requirements.md#tavro-owned-sign-in-20261201)和 [TA 完成记录](../milestones/TA-tavro-auth.md#完成记录)。入口说明见[部署文档](../../cloud/deploy/auth/README.md)。改动保留在现有 `tavro-main` 工作区，未提交、推送；其他聊天的修改保留。
