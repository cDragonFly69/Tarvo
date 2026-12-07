# R97 智能压缩建议

本轮续接用户指定线程 `01a25023-9666-71e2-8b77-420fb9d8716b` 最后未完成的“智能压缩开发”。执行位置为仓库根，分支 `tavro-main`，起始 HEAD `972794430564d141f0a714001d9f06db35613d0b`；保留同工作区其他会话的未提交改动。

## 行为与依据

原界面没有用户可确认的提前压缩建议；ACP 的静态能力也未覆盖 Antigravity 实时公布的命令。本轮沿用已有上下文事实、提示组件、会话命令和 ACP 方言，不建立独立压缩器。[需求](../requirements.md#r97-context-compaction-advice-20261207)与[前期评审](2026-12-07-context-compaction-review.md)记录了范围。

有有效官方上报阈值时以它为建议边界，否则使用真实模型窗口。占用达到边界的 80% 时建议；已达 50% 且近期一次请求的增长推算下一轮可能到边界时也建议。这些是 Tavro 的提醒规则，不是供应商官方最优值，也不修改官方自动压缩或窗口容量。

只有空闲、可执行且无其他阻塞提示时才显示普通建议。点击后沿用既有 `compact` 命令；支持附加指令的客户端会收到保留目标、约束、决策、未完成工作和关键文件位置的要求。没有估算节省 token、费用或收益，也没有调用模型判断是否应压缩。

“暂不”使用现有有界提示状态存储，按执行主机、会话、日志 epoch 和模型隔离；组件重挂载不会再次打扰。占用再增长边界的 10%、进入 95% 风险区或上下文阶段变化后才重评；应用重启不持久化该选择。官方压缩后的旧用量不会继续触发建议，需等待新的上下文读数。

提交期间按钮禁用，陈旧点击回调也重新检查当前准入，错误保留重试。Antigravity 只有实际公布 `compact` 命令时才开放，前端、主进程和 ACP 分发使用同一能力约束；只发送裸 `/compact`，未识别回复视为未确认，不能降低用量或写入成功行。

## 验证

使用仓库真实建议 hook 和提示组件，注入合成上下文与可控命令回执验证交互；没有借夹具声称真实供应商会话已压缩。页面出网被禁止，Chromium 无头运行；明暗主题使用明确的 390/720 × 500 视口。[可复现脚本](assets/2026-12-07-context-compaction-advice/verify-advice.mjs)和[交互结果](assets/2026-12-07-context-compaction-advice/interaction-results.json)保留在版本可访问目录。

核心覆盖“暂不”重挂载与增长、主机与模型隔离、未知用量和不可执行时隐藏、官方压缩后的旧读数、重复点击只提交一次、失败重试、不带附加指令以及迟到回执。第一次夹具验证在切回同一已暂不的夹具时等待可执行按钮超时；改为等待夹具驱动就绪后显式切换合成会话，保留[首次失败](assets/2026-12-07-context-compaction-advice/interaction-first-run.txt)，没有放宽产品断言。

建议状态机 3 项测试通过；ACP 子任务的 4 文件、18 项测试通过，覆盖命令撤回、拒绝附加指令、严格完成标记、取消和未知结果。真实组件 27 项检查全部通过，页面错误为零，浏览器与回环服务已关闭。定向 lint、diff 检查通过，源码快照和执行摘要见[验证汇总](assets/2026-12-07-context-compaction-advice/verification-summary.json)。

`pnpm build:desktop:assets` 成功，包含主进程、预加载、界面、Web 与移动 Web；沙箱预加载、1690 个 CLI 闭包文件和 5 项 CLI 命令校验通过。[构建输出](assets/2026-12-07-context-compaction-advice/build.txt)保留完整结果；构建时间晚于本轮主进程源码最后修改，未运行旧构建验证。共用提示组件的三处警告色改用已有设计令牌后，27 项交互再次通过，`pnpm build:electron-vite` [复编译通过](assets/2026-12-07-context-compaction-advice/build-final-renderer.txt)。

最终 `timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2` 覆盖当时 345 个改动文件，用时 56.2 秒；46 项检查中 19 项通过、27 项失败。关联测试共 197 过、2 败、1 跳过，失败均为其他更新策略测试。整仓另有 DravionTools 旧接口、侧栏类型、格式、翻译和棘轮错误；最终诊断没有本轮源码或脚本路径，不能标记整仓发布就绪。[最终门禁](assets/2026-12-07-context-compaction-advice/gate.txt)、[首次门禁](assets/2026-12-07-context-compaction-advice/gate-first.txt)与[警告色修正前门禁](assets/2026-12-07-context-compaction-advice/gate-second.txt)均保留。

![浅色建议](assets/2026-12-07-context-compaction-advice/advice-720-light.png)

![深色窄屏建议](assets/2026-12-07-context-compaction-advice/advice-390-dark.png)

## 边界与交付状态

没有发起真实模型请求、对用户会话执行压缩或测量成本；Antigravity 解析使用明确完成事件或已知命令标记，其他版本若回复不匹配会保守显示未确认。没有保证所有提供方都保留完整语义，也没有缩小窗口伪造压缩效果。

本轮未替换安装版、未重启 Tavro、未提交或推送。当前工作区包含其他会话改动，最终门禁的整仓结论与本功能验证分别记录，不能把夹具通过当成整仓发布就绪。
