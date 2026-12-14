# Google 额度刷新与同模型供应商切换

本次将 Antigravity 实时额度的成功响应校验、额度窗口识别、百分比转换和分组排序迁到 Rust。官方 `agy` 仍负责登录与额度查询；Rust 只收到额度响应，不接收账号凭据。宿主继续管理查询取消、账号归属和缓存。当前账号独立刷新，其他保存账号最多同时查两个，每个结果就绪后单独发布，列表保持原有账号顺序。连续手动刷新会复用正在进行的请求。

模型菜单共用同一条规则：供应商在当前 CLI 已有路由且目录支持同一模型时，只更新原会话的供应商。已配置的同名模型可直接切换；缺少目录证据时查当前 CLI 的供应商目录。若供应商缺少当前模型，保留原会话设置，等待明确选模型。本规则覆盖现有 CC Switch 路由的 Codex、Claude、Antigravity。原生 DeepSeek Harness 没有同类会话级路由能力，不能把另一个 CLI 的供应商当作其原生供应商。没有接入新供应商或改写第三方 CLI 协议。

延迟改善来自减少后台排队，Rust 迁移本身不代表官方额度接口提速。未使用真实账号发送额度请求。

macOS Rust 二进制通过锁定依赖构建，额度协议、同账号缓存与切号隔离等专项测试通过（5 个文件，28 项）。界面夹具使用模拟供应商目录，分别确认 [Codex](assets/2026-12-12-quota-and-model-source-switch/codex.png)、[Claude](assets/2026-12-12-quota-and-model-source-switch/claude.png) 和 [Antigravity](assets/2026-12-12-quota-and-model-source-switch/antigravity.png) 均只更新一次原路线，模型与 CLI 不变，没有请求新建会话。用 `pnpm fixtures:shot 'native-chat/session/options/controls/NativeChatOfficialModelCatalog:codexSourceSwitch'` 可复现 Codex，另两组后缀用 `claudeSourceSwitch` 和 `antigravitySourceSwitch`。

在 macOS 检出交付提交，按仓库工具链安装锁定依赖后，执行 `pnpm build:mac --arm64 --dir --publish never` 可重新构建本机 App。该命令重编桌面与 Rust 运行时；`--dir` 产出可直接试用的 App，`--publish never` 避免上传构建产物。
