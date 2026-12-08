# 更新中心下载百分比进度与 Antigravity CLI 更新失败修复

本次改动解决了更新中心的两类体验问题：在更新应用本体和外部 Agent CLI 时缺少可视化百分比进度，以及 Antigravity CLI（`agy`）在后台子进程更新时容易失败。改动完成后，更新过程会实时展示阶段与百分比进度条，结束时明确给出成功或失败提示，Antigravity CLI 改由主进程代理感知通道直接下载校验并原子替换。

## 根因分析

此前在更新中心点击更新 `Antigravity CLI` 时，界面仅显示无进度的“正在更新...”文案和旋转图标，并在较长时间后失败。排查本机环境和主进程更新链路后，定位到两个直接原因。

- **外部自更新子进程脱离主进程代理且无 TTY 进度**：旧逻辑直接以非 TTY 子进程执行 `agy update`。在 macOS 上，`agy` 二进制约 262 MB、压缩包约 110 MB，Go 运行时未走 Electron 主进程代理栈，且非 TTY 下不输出下载进度，容易因网络超时或 3 分钟静默看门狗中止而失败。
- **缺少端到端进度事件通道**：`agentCliUpdate.subscribe` 原本只在更新结束时广播完成事件，渲染层状态模型未保存百分比和阶段信息，也没有在更新结束时弹出明确的结果通知。

## 改动摘要

本次改动覆盖主进程更新服务、RPC 订阅流和更新中心 UI 三个层面。

- **Antigravity CLI 直连下载与原子替换**：新增 `src/main/agent-cli-update/agent-cli-antigravity-update.ts`，复用 `AGY_MANAGED_CLI` 的官方签名 manifest，通过主进程代理感知的 `getMainHttpClient().fetch` 流式下载压缩包，实时回传 8% 至 86% 的字节级下载进度，校验 SHA-512 摘要后解压到同目录临时位置并原子 `rename` 覆盖目标二进制，确保旧进程仍在运行时也能安全替换；Windows 或不匹配的归档格式自动回退到原有子进程更新流程。
- **通用 CLI 进度流与阶段上报**：新增 `src/main/agent-cli-update/agent-cli-update-progress.ts`，在 `agent-cli-updater-process.ts` 和 `agent-cli-update-service.ts` 中解析子进程输出的百分比并维持单调递增进度；同时拆分版本探测缓存到 `agent-cli-version-cache.ts` 以保持单文件行数规范。
- **RPC 与渲染层状态同步**：在 `src/main/runtime/rpc/methods/host-management/agent-cli-update.ts` 的订阅流中新增 `progress` 事件，在 `src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.ts` 维护 `percent` 与 `stage`，并在更新成功或失败时通过 toast 明确告知结果；同时拆分数组相等判断到 `agent-cli-update-equality.ts`。
- **更新中心百分比与进度条呈现**：在 `AgentCliUpdateList.tsx` 中展示“检查中 / 下载中 / 校验中 / 安装中”阶段文案、实时百分比与底部线性进度条，在 `AgentCliUpdateCenterBody.tsx` 中为 `Tavro` 应用本体下载同步补充同款底部进度条，并在 `AgentCliUpdateCenter.fixture.tsx` 中新增 `downloadingProgress` 预览场景。

## 验证结果

所有改动均已通过格式化、静态检查、类型检查、单元测试与无头浏览器渲染截图验证。

- **格式化与静态检查**：`pnpm exec oxfmt --write` 与 `pnpm exec oxlint` 检查全部 12 个新增及修改文件，结果为 0 警告、0 错误。
- **类型检查**：`pnpm tc:web` 与 `pnpm tc:node` 均通过。
- **单元测试**：`pnpm test src/main/agent-cli-update/agent-cli-update-run.test.ts src/main/agent-cli-update/agent-cli-update-agents.test.ts src/main/agent-cli-update/agent-cli-update-timeout.test.ts src/main/agent-cli-update/agent-cli-update-progress.test.ts --maxWorkers=2` 全部通过（4 个测试文件，11 条用例）。
- **渲染截图证据**：使用 `pnpm fixtures:shot status-bar/updates/AgentCliUpdateCenter:downloadingProgress --theme=both` 在无头 Chromium 下生成深浅双主题截图，应用本体（64%）与 Antigravity CLI（下载中 48%）的百分比标签和底部线性进度条均显示清晰。

### 深色主题预览

![更新中心深色主题下载进度](assets/2026-12-09-update-center-progress-and-antigravity-fix/status-bar__updates__AgentCliUpdateCenter--downloadingProgress.dark.png)

### 浅色主题预览

![更新中心浅色主题下载进度](assets/2026-12-09-update-center-progress-and-antigravity-fix/status-bar__updates__AgentCliUpdateCenter--downloadingProgress.light.png)
