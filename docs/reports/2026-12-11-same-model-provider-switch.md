# 切换供应商保留 Antigravity 会话和模型

在 Antigravity 聊天里，若 AgentRoute 的 Gemini 路线也提供 `gemini-4-neon`，点击供应商即可更新当前会话的 API 来源。配置没有列出 Neon 时，Tavro 会查该供应商的模型目录；没有找到时保留已选路线和模型，等用户明确选一个目标支持的模型。

同一条已支持的 Gemini 路线即使出现在 Codex 或 Claude 分组里，也按当前 Antigravity 会话处理。只支持另一 CLI 的供应商不能替换原会话的 API；选同名模型时会提示，不启动额外会话。工作仍在执行时保留既有切换保护。

现有后端会话切换和模型列表测试共 22 项通过。组件夹具模拟 AgentRoute 未在本地配置声明 Neon、但通过 API 返回 Neon：点一次 AgentRoute 后只写入一次原会话路线，CLI 仍是 Antigravity，模型仍是 Neon，没有调用新建会话。[验收截图](assets/2026-12-11-same-model-provider-switch/agentroute-neon.png)。

可用 `pnpm fixtures:shot 'native-chat/session/options/controls/NativeChatOfficialModelCatalog:antigravitySourceSwitch'` 复现。完整增量门禁的类型检查与单测通过，但共享工作区中既有 Rust 文档格式、ACP lint／质量检查以及 GitHub 登录焦点限制仍报错。本次未访问真实 Any、AgentRoute 或修改其配置。

12 月 12 日生成独立的 macOS Apple Silicon 试用包 `1.4.217-local.1797006517.c0050b534cfc`，重建了桌面界面，复用本机已有主进程、preload 和原生运行时构建。应用签名通过 `codesign --verify --deep --strict`，包内修复资源与构建输出逐字节一致，且在隔离配置下以隐藏窗口成功启动。现有安装未替换；真实供应商切换待用户验收。[打包验证记录](assets/2026-12-11-same-model-provider-switch/package-verification.json)。
