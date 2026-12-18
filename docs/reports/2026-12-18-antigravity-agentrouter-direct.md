# Antigravity 官方账号与 AgentRouter 渠道并存

Google 官方账号继续走原 OAuth 登录和官方客户端目录。只有会话显式选择 CC Switch 的 Gemini API 渠道时，才使用该渠道的 API Key；不会改全局默认项，不会把网关失败悄悄切到 Google 官方账号计费。

## 修改与边界

此前 Tavro 的本地 Gemini 桥接会重建上游请求。无自定义头的 AgentRouter Neon 路由在 Tavro 报 `unauthorized client detected`，而官方 `agy` 使用同一 Key、地址与模型成功。没有证据认定某一个请求头是拒绝的唯一原因。

这次只让明确支持官方客户端的 AgentRouter HTTPS 根地址、且没有额外请求头或 Bearer 配置的会话直接使用官方 `agy`。官方客户端自行生成请求。其他网关、路径和原有请求头配置继续走原桥接；没为任何客户端构造或覆盖身份请求头。选过原来带 Codex 标识的路由不自动改写，请选择无自定义头的 Neon 副本。

## 验证

- 两个本地 Vitest 文件共 5 项通过，覆盖直连地址边界、保留自定义头的桥接条件、未绑定 CCS 时保留官方 Google 登录以及现有 Key 启动。
- 隔离目录用官方 `agy 1.5.24` 走 Tavro 同款 ACP 参数，会话初始化、新建、选择 `gemini-4-neon` 成功；发送单个无项目数据的短 prompt，返回 `OK` 且自然结束该轮。测试未修改正式账号配置、工作区或安装包。
- 这是实际上游 ACP 冒烟与启动回归，不是新 Electron 安装包验收。合并后建议分别新建 Google 官方登录会话与无自定义头的 CCS Neon 会话，确认两条路径独立工作。

## 合并门禁

最终改动文件的格式、lint 与 changed-code quality 检查通过；同一基线的仓库级检查运行了类型检查并通过，但发现未修改文件的既有阻塞调用、布局写入及导入边界问题（如 `rust-mobile-remote-bridge.ts`、`startup-time-to-type-readiness.ts`、`cc-switch-bridge-network.ts`）。完整门禁不标绿，合并 Bot 请按目标分支的门禁验收，不要跳过检查。
