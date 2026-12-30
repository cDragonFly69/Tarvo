# Kettu 式会话/工作树解耦删除、左下角去噪与 Claude 遥测拦截区分

日期：2026-12-30。基于最新集成基线 `681a8c9fc`（`cDragonFly69/rust-all-fixes-and-perf-integration`）新建分支 `cDragonFly69/feat-kettu-session-delete-and-network-polish`，并已顺手合入此前尚未合并的两条本地分支提交（`cDragonFly69/feat-claude-stability-p2` 与 `cDragonFly69/feat-claude-jump-hard-cut`）。

## 交付内容

1. **普通本地会话与独立工作树彻底解耦（对齐 Kettu 模型）**：
   - 项目默认本地目录（主工作树 / 默认分支）里的普通会话，在左侧扁平列表点击关闭/归档时直接关闭该对话标签，不再触发工作树与分支删除弹窗。
   - 独立非主工作树（如 Bot 派发或手动新建的隔离工作树）关闭最后一个会话时，弹窗明确说明该会话位于独立工作树中，并提供四个清晰选项：**取消**、**仅关闭会话**（保留磁盘目录与分支）、**只删工作树**（通过新增的 `deleteBranch: false` IPC 参数显式保留 Git 分支）、**删除**（仅在分支已合入时清理分支，未合并提交继续由后端保护）。
   - 普通单工作树删除确认框也同步提供「只删工作树」按钮，不再强制捆绑删分支。
2. **移除左下角设置旁的代理地球图标**：
   - 从 `SidebarTavroAccountMenu.tsx` 移除 `SidebarProxyStatus`，左下角底栏只保留账号、额度环与设置按钮；需要查看网络与代理状态时直接在右侧网络监测栏展开。
3. **区分 Claude 后台遥测过滤与真实业务拦截（零 IP/出口泄露降级）**：
   - 抽离共享常量 `src/shared/network/claude-telemetry-hosts.ts`，覆盖 6 个后台遥测/崩溃上报域名（`statsig.anthropic.com`、`event-logging.anthropic.com`、`o1158394.ingest.sentry.io`、`o1158394.ingest.us.sentry.io`、`datadoghq.com`、`datadoghq.eu`）。
   - 代理健康时，静默过滤这些遥测上报不再把整个 `Claude` 主行标成「已拦截」或把延迟置空，也不会把顶部连接态误降级为「部分受限」；展开子域名后以安静的「已过滤遥测」标示。
   - 代理断开、卡死、出口跳变或未配置代理时的硬拦截机制完整保留，不放行任何直连流量，确保真实 IP 与出口零泄露。

## 验证结果

- 类型检查：`pnpm tc:node && pnpm tc:web` 通过（0 错误）。
- 代码与格式：`oxlint --deny-warnings`（22 个文件，0 警告 0 错误）、`oxfmt --check` 通过。
- 国际化目录：`pnpm sync:localization-runtime-catalog` 与 `pnpm verify:localization-coverage` 通过。
- 单元测试：Vitest 5 个测试文件共 32 项全部通过（含新增 `DeleteWorktreeDialog.kettu-decoupling.test.tsx`、`network-monitor-state.test.ts`、`claude-anti-ban-p0.test.ts`、`SidebarTavroAccountMenu.test.tsx`、`workbench-render-smoke.test.tsx` 4/4）。
- 真实 Electron 实机检查：隔离 `--user-data-dir` 后台启动（1440×900），断言 `proxyIconCount === 0`、Esc 正常关闭弹窗、0 `pageerror`、0 `ErrorBoundary`、0 `React #185`。

## 实机截图证据

- 浅色底栏去噪与右侧网络栏：[01-light-footer-and-network.png](assets/2026-12-30-kettu-session-delete-network-polish/01-light-footer-and-network.png)
- Kettu 式会话/工作树解耦弹窗（浅色）：[02-kettu-delete-dialog-light.png](assets/2026-12-30-kettu-session-delete-network-polish/02-kettu-delete-dialog-light.png)
- Kettu 式会话/工作树解耦弹窗（深色）：[03-kettu-delete-dialog-dark.png](assets/2026-12-30-kettu-session-delete-network-polish/03-kettu-delete-dialog-dark.png)
