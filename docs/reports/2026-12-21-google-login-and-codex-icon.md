# Google 授权连接与 Codex 额度图标

额度卡使用设置页的 OpenAI 图标，保留邮箱头像。Playwright 在 1000 × 1150 窗口下测得两种主题的图标均为 16 × 16 CSS 像素，截图使用示例账号。

![浅色](assets/2026-12-21-google-login-and-codex-icon/icon-light.png)
![深色](assets/2026-12-21-google-login-and-codex-icon/icon-dark.png)

Antigravity 在粘贴授权码后曾报告连接失败。通过本机系统代理和 Tavro 代理访问 Google 令牌端点，HEAD 均得到 HTTP 404，隔离运行 agy 1.6.1 提交无效测试码均收到 invalid_grant。测试时能够连接，未复现当时的断连。

有 HTTPS 代理时，Tavro 在提交前用相同代理向令牌端点发送不含授权码的 HEAD 请求。每次最多 5 秒，失败再试一次。两次均失败则保留当前输入，允许在授权有效期内重新提交。授权码交给 agy 后不会自动重发。网络错误使用现有本地化提示。

登录、回调校验、代理请求和侧栏布局共 39 项测试通过。实际 Google 授权与新增账号保存仍需用户验证。
