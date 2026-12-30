# Kettu 风格更新日志弹窗与轻提示改造

本次在分支 `cDragonFly69/feat-kettu-release-notes`（基于 `722bf92a6`）将原有启动时弹出的左下角大卡片改造为 Kettu 风格的两段式更新日志体验：更新后仅在右下角展示单行非阻塞轻提示胶囊，点击「查看更新」或从设置与菜单入口打开时呈现居中宽幅编辑风更新日志弹窗。所有代码与样式均为 Tavro 独立实现，仅只读参考 Kettu（AGPL-3.0）的界面与交互设计，未拷入上游源码或资源。

## 改动摘要

去掉了原本覆盖左侧边栏与底栏的 `380px` 固定大卡片，改为「轻提示 + 居中宽幅弹窗」的分层结构，同时保留全部手动入口与启动提示策略设置。

- **右下角轻提示胶囊**：新增 `PostUpdateNoticePill.tsx`，版本更新后在右下角展示 `38px` 高单行圆角胶囊（「已更新至 vX.Y.Z · 查看更新 · 关闭」），不遮挡左侧栏与主编辑区；关闭即写入已读版本。
- **居中宽幅编辑风更新日志弹窗**：新增 `ReleaseNotesDialog.tsx`、`ReleaseNotesSectionList.tsx` 与作用域样式 `kettu-release-notes.css`，提供 `640px` 宽幅居中弹窗、顶部版本分段切换条（支持浏览最近 8 个版本）、浅色「本次重点」摘要卡片、带上下渐隐遮罩的平滑滚动区、三色圆点分类标题（新增 / 优化 / 修复 + 计数）、左侧模块图标与右侧双栏分组列表，以及简洁页脚。
- **结构化归类与模块分组引擎**：新增 `release-notes-structured.ts`，自动把本地及远端发布说明按「新增 / 优化 / 修复」归类，识别所属功能模块（用量、侧栏、网络、代理、会话、智能体、翻译、更新、设置、终端、外观、工作区）并合并同模块条目，同时支持行内代码胶囊与安全链接渲染。
- **多语言与来源登记**：在 `en.json` 与 `zh.json` 补齐 `updates.startupChangelog.*` 双语键并清理不再使用的旧键，在 `docs/source-provenance.md` 登记只读设计参考声明。

## 自动化验证与实机截图

静态门禁、单测与真实 Electron 隐藏窗口渲染全部通过，视觉核验无裁切、错位或遮挡问题。

- **代码质量与单测**：`oxfmt --check`、`oxlint --deny-warnings`、`pnpm tc:web`、`pnpm verify:localization-coverage` 以及 `pnpm check:changed --base=HEAD` 的全部改动项检查（`changed-code quality` 0 项问题、`react-compiler-compat-ratchet`、`dead design-system classes` 等）均通过；5 个 Vitest 套件共 26 项用例全部通过（含新增 `release-notes-structured.test.ts` 与更新后的 `StartupChangelogCard.test.tsx`）。
- **Electron 实机验证**：以 `TAVRO_BACKGROUND_LAUNCH=1` 和隔离 `build-scratch` 数据目录启动桌面端（`1440 × 960`），确认更新后右下角胶囊尺寸 `290 × 38px`、点击后居中弹窗宽 `608px` 且居中对齐、版本分段切换正常、运行期间 `pageerror` 与 `ErrorBoundary` 均为 0；临时构建目录已通过 `build-scratch.mjs clean --apply` 自动回收。

| 场景                                       | 证据截图                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| 深色主题：更新后右下角单行轻提示胶囊       | [01-dark-post-update-pill.png](assets/2026-12-30-kettu-release-notes/01-dark-post-update-pill.png)           |
| 深色主题：居中宽幅更新日志弹窗与双栏分组   | [02-dark-release-notes-dialog.png](assets/2026-12-30-kettu-release-notes/02-dark-release-notes-dialog.png)   |
| 浅色主题：居中宽幅更新日志弹窗与版本切换条 | [03-light-release-notes-dialog.png](assets/2026-12-30-kettu-release-notes/03-light-release-notes-dialog.png) |

## 模型重置倒计时、遥测拦截加强与合并热部署验收

在提交 `479189469` 中同步合入了另一会话已完成的 `cDragonFly69/session-account-isolation`（`d5111aade`，保证各对话账号相互独立），并新增模型重置实时倒计时与加强版 Claude 遥测拦截管控，随后将 `cDragonFly69/rust-all-fixes-and-perf-integration` 快进对齐并完成 `arm64` 签名打包与原子热部署。另一会话仍在编辑中的未提交分支 `cDragonFly69/claude-guard-and-composer-footer`（位于 `.worktrees/chat-center-ui`）已保持原样未动。

- **模型重置实时倒计时（零额外请求、零封号风险）**：在 `usage-limits.ts` 补齐按模型分桶（如 Antigravity 各模型配额桶）的窗口投影，在 `KettuUsagePage.tsx` 接入既有 `useResetCountdownClock` 实现到点自动跳变；在 `UsageQuotaTabView.tsx` 与 `UsageQuotaHeroTile.tsx` 展示每个模型/窗口的「距重置还剩」实时倒计时胶囊与行内文案，不触发任何账单或个人资料探测。
- **Claude 遥测拦截与防泄漏管控加强**：在 `claude-telemetry-hosts.ts` 与 `claude-telemetry-blocklist.ts` 将遥测黑洞规则从 6 条扩展至 24 条（覆盖 Anthropic 日志、Statsig 打点、Sentry 报错、Datadog RUM 及 OTel / PostHog / Segment / Honeycomb 第三方埋点），其中 Anthropic 一方遥测对全部受管通道阻断，第三方遥测仅作用于 Claude 流量且严格放行业务域名；在 `claude-process-guard.ts` 追加 `CLAUDE_CODE_ENABLE_TELEMETRY=0`、`DISABLE_BUG_COMMAND=1`、`OTEL_SDK_DISABLED=true`、`SENTRY_DSN=""` 并剥离继承的 `OTEL_EXPORTER_OTLP_*` 与 `DATADOG_API_KEY`；在右侧网络面板设置与连接详情中可展开查看 24 项规则、实时命中域名与 403 策略分类。
- **自动化验证**：`oxfmt`、`oxlint --deny-warnings`、`pnpm tc:node`、`pnpm tc:web`、`pnpm verify:localization-coverage` 与 `changed-code quality`（0 告警）全部通过；6 套单测（含 `claude-anti-ban-p0.test.ts` 32/32 与 `kettu-usage-model.test.ts` 4/4）全部通过。
- **签名打包与原子热部署**：已热部署至 `/Applications/Tavro.app`，版本 `1.4.265-local.1798638914360.479189469805`（`arm64`），`codesign --verify --deep --strict` 通过，`TeamIdentifier=GLW4LC32UW`，证书 `Apple Development: 8615085084938 (AMS33SRKPH)`，内置 CLI 返回一致版本号；`app.asar` SHA-256 为 `5f17d6c7200fb8cee9237fcd2a5de58da96e4f4abb8f508ad6817c79b3e4ed24`，主程序 `Contents/MacOS/Tavro` SHA-256 为 `c293adf631975e0c28f11650f23103bc9601726a5c94fb2cddecbef988048212`。包内隐藏窗口实机冒烟验证了右下角轻提示、居中弹窗与套餐额度页无报错渲染；旧版 `1.4.265-local.1798636227024.d5111aade534` 保留于 `/Applications/.Tavro.app.old`，当前运行进程（`PID 36201`）未中断，临时构建与冒烟目录已全部回收。

重启 Tavro（`Cmd+Q` 后重新打开）即可立即生效全部更新。
