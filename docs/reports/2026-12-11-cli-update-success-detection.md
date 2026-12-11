# CLI 更新判定与重启提示改进报告

## 问题背景

用户执行 Codex CLI 更新后，命令以退出码 `0` 完成并输出 `changed 2 packages in 3s` 与 `Update ran successfully! Please restart Codex.`，但应用仍弹出更新失败对话框。此外，原更新成功提示只显示笼统的“更新成功”，当 CLI 输出要求重启时也没有直接提供重启按钮。

排查发现，旧实现只以 `compareAppVersions(after, latest) >= 0` 作为成功条件。当 `npm` 源或镜像滞后于 GitHub 最新 Release Tag 时，即使更新已完成，只要本地版本仍低于 GitHub 最新版本号就会误判失败；同时 `AgentCliUpdateRunResult` 成功时未携带实际版本、源滞后状态与是否需要重启，导致前端无法给出准确提示和重启入口。

## 改动内容

本次改动把后端更新结果判定与前端多处提示入口打通，确保源滞后场景不再误报失败，并在需要重启时直接给出“立即重启”按钮。

- **协议与结果判定**：在 [agent-cli-update.ts](file:///Users/dragonfly/codeproject/Tavro/src/shared/agent-launch/installation/agent-cli-update.ts#L73-L82) 中为 `AgentCliUpdateRunResult` 成功分支增加向后兼容的可选字段（`installedVersion`、`latestVersion`、`registryBehindLatest`、`restartRequired`）；在 [agent-cli-update-outcome.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/agent-cli-update/agent-cli-update-outcome.ts) 与 [agent-cli-update-service.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/agent-cli-update/agent-cli-update-service.ts#L258-L272) 中，干净退出且版本前进、或输出明确确认成功/已是最新时均判定成功，并识别 `Please restart ...` 等重启提示；对 Homebrew 等空操作或非零退出仍判定失败。
- **全局 Toast 提示与立即重启按钮**：在 [agent-cli-update-toast-feedback.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/store/slices/runtime-host-updates/agent-cli-update-toast-feedback.ts) 与 [agent-cli-updates.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.ts#L130-L150) 中，成功时展示具体产品名与更新后的版本号；若当前安装源滞后于 GitHub 最新版，会明确说明“当前安装源尚未同步 vX.Y.Z”；若本地更新返回 `restartRequired: true`，Toast 停留 12 秒并附带“立即重启”按钮（调用 `window.api.app.relaunch()`）。
- **更新卡片与更新中心重启入口**：在 [AgentCliUpdateToast.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/agent-cli-update/AgentCliUpdateToast.tsx#L130-L157) 与 [AgentCliUpdateCard.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/agent-cli-update/AgentCliUpdateCard.tsx#L135-L155) 中，若本次更新需要重启，完成态卡片不再 3 秒自动关闭，而是直接展示“立即重启”按钮与关闭按钮；在 [use-agent-cli-update-center-state.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.ts#L31-L135)、[AgentCliUpdateCenterBody.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.tsx#L196-L215)、[AgentCliUpdateStatusSegment.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/status-bar/updates/AgentCliUpdateStatusSegment.tsx#L69-L85) 与 [AppRailUpdateCenterButton.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/app-rail/AppRailUpdateCenterButton.tsx#L71-L87) 中同步提供“需要重启以应用 CLI 更新”提示条与“立即重启”按钮。
- **左侧边栏更新/重启按钮优化**：将额度环上方的 [AppRailUpdateCenterButton.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/app-rail/AppRailUpdateCenterButton.tsx#L12-L67) 按钮尺寸从 `icon-navigation`（44px）缩小为 `icon-xs`（32px），角标也收紧为 `h-3 min-w-3`；图标从 `Download`（20px）更换为更克制的 `CircleArrowUp`（16px），当应用或 CLI 更新后需要重启时切换为 `RotateCw`（16px）并保持按钮可见。
- **额度保护提示条排版优化**：新增 [QuotaReserveNoticeContent.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/usage/QuotaReserveNoticeContent.tsx) 并更新 [quota-reserve-composer-notice.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/usage/quota-reserve-composer-notice.ts#L43-L134) 与 [NativeChatComposerNotices.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/composer/controls/NativeChatComposerNotices.tsx#L145-L150)，将原本单句折断的长提示改为“主状态 + 完整不折行的倒计时胶囊（去掉重复的英文 `Resets`）+ 次行浅色说明”，右侧操作按钮垂直居中对齐。
- **回归测试**：在 [agent-cli-update-run.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/agent-cli-update/agent-cli-update-run.test.ts#L100-L140) 覆盖版本前进、源滞后成功确认、`restartRequired` 识别与 Homebrew 空操作失败拦截。

## 验证结果

所有格式化、静态检查、前后端类型检查与单元测试均已通过。

- `pnpm exec oxfmt --write`（12 files）：通过。
- `pnpm exec oxlint`（12 files）：通过（0 warnings, 0 errors）。
- `pnpm tc:node`：通过（0 errors）。
- `pnpm tc:web`：通过（0 errors）。
- `pnpm test --maxWorkers=2 src/main/agent-cli-update/ src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.test.ts`：通过（5 test files, 21 tests passed）。
