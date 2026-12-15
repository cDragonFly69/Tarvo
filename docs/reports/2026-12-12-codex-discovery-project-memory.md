# Codex 模型刷新和项目记忆

本机账号通过 Tavro 的模型查询返回了 GPT-6.3-Astra。已将包含本次修改的本地 arm64 构建安装至 `/Applications/Tavro.app`，保留原桌面快捷方式。

## 安装结果

本机默认 Swift 工具链缺少 Intel 兼容库，改用完整 Xcode 完成原生构建。新版本为 `1.4.217-local.1797050421172.c0050b534cfc`，沿用旧版开发签名。已核对[构建内容](assets/2026-12-12-codex-discovery-project-memory/package-result.json)与[隔离启动结果](assets/2026-12-12-codex-discovery-project-memory/packaged-smoke.json)，主界面加载成功，无页面错误，测试进程已退出。

旧进程正常退出耗时超过首次等待上限，确认退出后重试成功。替换后通过深度签名、版本和 app.asar 哈希校验，详见[安装回执](assets/2026-12-12-codex-discovery-project-memory/installation.json)。旧版保留在仓库的 `.dravion/Tavro-before-models-20261212.app`。未自动重开用户窗口。

## 模型刷新与显示

沿用当前会话的 Codex 账号查询。打开聊天模型菜单、切换账号或手动刷新会请求重新列出模型。主机在其他入口读取超过 15 分钟的目录时也会重查，可见聊天回到前台会触发读取。没有常驻轮询。

不完整响应保留上一次完整目录，30 秒后允许下一次读取再试。显式刷新可提前重试。后续完整清单会替换旧清单，已下架的模型不会永久累积。新模型的推理档位和快速模式从返回的能力信息读取。

模型名在菜单和当前选择按钮等入口按可用宽度换行。移动端聊天选项和当前模型也取消了单行截断。显示以供应商返回的名称为准。

## 项目记忆

当前会话沿用已有的原生压缩机制，完整历史保留在会话记录中。共享项目记忆使用现有后台队列提取需求、约束、决策和验证证据。发送时按当前文本中的中文词组、英文标识符和路径片段匹配，合并相同摘要，优先选取相关内容，限制无关历史。

人工确认记录和明确的用户偏好作为项目内长期记忆。容量达到 4,000 条时优先清理重复的普通摘要，再淘汰较旧的普通摘要。排除记录、已有长期记忆和等待回执的引用受保护。每次最多选取 32 个候选，最终仍受 12,000 字符预算限制。

记忆整理不调用外部模型。不同项目、运行主机和 WSL 环境不共享。可以在“项目上下文”里确认、排除或关闭共享。发送不再主动重试整个项目的失败队列。会话定位与等待后台队列最多 500 毫秒，文件读写另计。若记忆不可用则跳过本轮共享内容并提示，主机必需的上下文失败仍阻止发送。

## 范围和证据

[只读探测脚本](assets/2026-12-12-codex-discovery-project-memory/check-catalog.cjs)走真实 Codex App Server 和 Tavro 目录存储逻辑。本次返回 9 个可见模型，包含 gpt-6.3-astra。没有发起推理、重发历史消息或改写已有项目记忆。模型上线时间和账号授权仍由官方控制。

[标准菜单](assets/2026-12-12-codex-discovery-project-memory/native-chat__session__options__controls__NativeChatOfficialModelCatalog--codexAccount.dark.png)和[超长名称](assets/2026-12-12-codex-discovery-project-memory/native-chat__session__options__controls__NativeChatOfficialModelCatalog--codexAccountLong.dark.png)是宽度分别为 620 和 420 像素的组件夹具，使用固定数据验证换行。移动端没有真机截图。

[目录状态测试](../../src/main/native-chat/agent-model-catalog/agent-model-catalog-degraded-listing.test.ts)覆盖完整目录、残缺响应、再次发现和账号失效。[项目存储测试](../../src/main/project-context/project-context.test.ts)和[投递测试](../../src/main/project-context/project-context-delivery.test.ts)覆盖匹配、去重、审核、故障隔离和回执。针对性测试共 8 个文件、46 项通过。

桌面端类型检查、受影响的单元测试及移动端本地化检查通过。工作区增量检查通过 34 项，共 44 项。其余 10 项涉及已有的格式、静态分析、代码质量、焦点读取、主进程阻塞、三项本地化检查、导入边界和 React 编译器兼容问题。

移动端依赖已按原锁文件恢复。此次新增的项目记忆提示已覆盖移动端 11 种语言。移动端单独类型检查仍在自动化、机器人、配对钥匙串和推送通知四个未修改文件中报告 7 个错误。

## 复核

在依赖已安装的仓库根目录，使用 Node 24、pnpm 12.18.0 和已登录的 Codex 运行。首条查询的末尾参数是待核对的模型 ID，其他账号可省略该参数以列出全部结果。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 45 node --import tsx docs/reports/assets/2026-12-12-codex-discovery-project-memory/check-catalog.cjs gpt-6.3-astra
timeout 60 pnpm test src/main/project-context/project-context{.test,-delivery.test}.ts src/main/native-chat/agent-model-catalog/agent-model-catalog-{degraded-listing,persistence}.test.ts src/renderer/src/components/native-chat/session/options/controls/native-chat-model-{settings,choices}.test.ts src/main/cc-switch/cc-switch-subscription.test.ts src/renderer/src/hooks/official-model-catalog-store.test.ts --maxWorkers=2
pnpm fixtures:shot 'native-chat/session/options/controls/NativeChatOfficialModelCatalog:codexAccount*'
pnpm fixtures:shot --stop
timeout 900 pnpm check:changed --base=HEAD
timeout 900 node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=mobile/tsconfig.json
```

## 参考

本次沿用 [OT 阶段](../milestones/OT-desktop.md) 的主机目录、会话记录、项目存储与 AI Vault 标识符拆分逻辑。参考 [Codex 模型查询](https://developers.openai.com/codex/app-server/)与[官方记忆整理设计](https://github.com/openai/codex/blob/main/codex-rs/memories/README.md)。Tavro 采用本地规则检索，没有复制外部源码或启用跨项目用户画像。
