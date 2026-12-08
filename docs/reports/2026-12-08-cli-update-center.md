# CLI 与应用更新中心落地与状态栏提示修复报告

## 一句话结论

已完成。状态栏下载弹窗的内边距贴边缺陷与右侧误报的黄色「更新失败」提示已修复，后端检查链路已扩展为返回全部已安装 Agent CLI 的当前版本、安装来源与可更新状态，并通过状态栏主入口与左侧栏菜单入口统一展示。

## 做完了什么

本次改动把原先只能提示「均为最新版本」的简单气泡升级为可勘察全部已安装 CLI 版本与更新状态的更新中心，并同步修复两处界面提示缺陷。

- 扩展主进程与共享契约返回完整已安装 CLI 清单：在 `src/shared/agent-launch/installation/agent-cli-update.ts` 新增 `AgentCliInventoryEntry` 与 `AgentCliInstallSource`，在 `src/main/agent-cli-update/agent-cli-update-service.ts` 新增 `checkAgentCliUpdateSnapshot` 并识别每个 CLI 的安装来源（原生、npm、Homebrew、WinGet），`src/main/runtime/rpc/methods/host-management/agent-cli-update.ts` 的 `agentCliUpdate.check` 在保留 `updates` 字段的同时附加 `installed` 清单，向后兼容旧客户端。
- 重构状态栏更新中心弹窗并修复贴边与误报：新增 `src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.tsx`，按「应用本体（Tavro）」「可更新的 CLI」「已安装 · 最新版本」三段分组展示版本号、安装来源标签、一键更新、全部更新与设置跳转，修复 `src/renderer/src/components/status-bar/updates/AgentCliUpdateStatusSegment.tsx` 因 `PopoverContent` 默认无内边距导致的标题贴边问题；在 `src/renderer/src/components/status-bar/updates/UpdateStatusSegment.tsx` 中，当左侧栏已启用且错误仅为普通检查异常（无安装阻塞或恢复动作）时不再在状态栏常驻黄色「更新失败」。
- 新增左侧栏菜单协同入口：在 `src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.ts` 增加 `agentCliUpdateCenterOpen` 共享开关，在 `src/renderer/src/components/app-rail/AppRailAccountMenu.tsx` 的「检查更新」下方新增「CLI 版本与更新」菜单项，点击即可直接展开同一份更新中心面板。

## 没做完什么

本轮仅完成了源码实现、静态检查、单元测试与离屏组件截图验证，尚未重新打包本机 `.app` 或推送至远端仓库。

- 未执行新一轮 `pnpm run build:mac` 与 `git push`：等待用户验收本次改动或确认是否需要立刻打包并推送新版本。

## 证据

全量三端类型检查、静态规范检查、7 项单元测试及 3 张组件渲染截图均已通过。单元测试证明旧版 CLI 检查与更新逻辑未回归，离屏组件截图证明更新中心弹窗在暗/亮色主题下内边距、版本清单与状态徽章排版正常，不替代完整打包后的实机点击。

- 静态与类型检查：9 个新增与修改文件通过 `oxfmt`、`oxlint`（0 warnings / 0 errors）与 `oxlint-react-doctor`（0 warnings / 0 errors），`pnpm run typecheck` 全量 3 个工程零错误通过。
- 单元测试：`src/main/agent-cli-update/agent-cli-update-agents.test.ts` 与 `src/main/agent-cli-update/agent-cli-update-run.test.ts` 共 2 个测试文件 7 项用例全部通过。
- 组件渲染截图：

![更新中心弹窗有可更新项暗色渲染](assets/2026-12-08-cli-update-center/status-bar__updates__AgentCliUpdateCenter--withUpdates.dark.png)

![更新中心弹窗有可更新项亮色渲染](assets/2026-12-08-cli-update-center/status-bar__updates__AgentCliUpdateCenter--withUpdates.light.png)

![更新中心弹窗全部最新暗色渲染](assets/2026-12-08-cli-update-center/status-bar__updates__AgentCliUpdateCenter--allCurrent.dark.png)

## 用户怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 运行以下命令即可复核类型检查与 Agent CLI 更新单元测试。

```bash
cd /Users/dragonfly/codeproject/Tavro
PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH" pnpm run typecheck
./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/agent-cli-update/agent-cli-update-agents.test.ts src/main/agent-cli-update/agent-cli-update-run.test.ts
```

## 参考

核心实现位于 `src/shared/agent-launch/installation/agent-cli-update.ts`、`src/main/agent-cli-update/agent-cli-update-service.ts`、`src/main/runtime/rpc/methods/host-management/agent-cli-update.ts`、`src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.ts`、`src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.tsx`、`src/renderer/src/components/status-bar/updates/AgentCliUpdateStatusSegment.tsx`、`src/renderer/src/components/status-bar/updates/UpdateStatusSegment.tsx` 与 `src/renderer/src/components/app-rail/AppRailAccountMenu.tsx`。
