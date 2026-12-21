# Antigravity 添加 Google 账号

本机 agy 1.6.1 已启用 Google 统一会话。12 月 21 日 09:25 和 09:36 的 ACP 登录日志均提示 `unified Google session is active`，旧命令在生成授权链接前退出。

Tavro 仅在收到这一错误且尚未发出授权链接时，改用 `agy login --no-browser` 一次。两次调用共用原有超时和取消机制，继续校验 Google 域名、回调地址和授权状态。已发出链接的流程不会重新发起。

运行 `pnpm test src/main/antigravity/antigravity-{chat-sign-in,sign-in-url}.test.ts --maxWorkers=2`，23 项通过。本机真实 CLI 验证经过 Tavro 登录流程进入等待 Google 授权状态，取消成功。未提交授权码或验证新账号落盘。
