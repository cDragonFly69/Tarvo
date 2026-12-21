# 新增 Token 消耗明细视图（时间 × 计费来源 × 提供商）

日期：2026-12-21

范围：在当前隔离工作区为现有用量/限制面板新增「消耗明细」标签页，复用现有 `UsageLogEntry` 用量日志与 CC-Switch / Antigravity 本地账号配置，按时间、计费来源（账号订阅 / API）与提供商筛选并聚合。未推送、未打包、未覆盖安装 `/Applications/Tavro.app`。

## 结论

用量弹窗现在有「消耗明细」入口，默认展示本月数据，可按今天 / 近 7 天 / 本月 / 自定义日期、全部来源 / 账号订阅会员 / API 渠道、具体提供商组合筛选。视图按草图提供三张 KPI 卡、订阅与 API 两组提供商明细表、按日堆叠趋势图和最近消耗记录，亮暗主题自适应；无记录、加载中和读取失败均有独立提示与操作。截图见 [亮色](assets/2026-12-21-token-usage-billing-breakdown/light.png) 与 [暗色](assets/2026-12-21-token-usage-billing-breakdown/dark.png)。

## 改动摘要

**计费分类与聚合（共享 / 主进程层）**

- `src/shared/agent-usage/analytics/usage-billing-classification.ts` 负责判定每条记录属于 `subscription` 或 `api`：显式 `billing` 优先；其次匹配上下文中的 source / account 映射（由 CC-Switch 当前提供商与订阅账号、Antigravity 当前 Google 账号生成）；再按来源文本中的 API/中转/密钥信号与官方/订阅信号判断；最后使用当前提供商模式和 provider 默认值（Claude、Codex、Antigravity、Muse 默认订阅，OpenCode 默认 API）。无法判定来源的记录不会丢弃，会按上述规则安全归类。
- `src/shared/agent-usage/analytics/usage-billing-breakdown.ts`、`usage-billing-time-window.ts` 与相关类型文件实现本地日历时间窗口（今天、含今天近 7 天、本月、自定义起止日期含首尾并自动纠正起止倒置）、来源/提供商组合过滤、输入 / 输出 / 缓存拆分、占比、估算费用、分组明细、按日 Subscription/API 堆叠桶与最近记录排序。未上报 token 的记录保留为 0 token 行与最近记录，不静默丢掉。
- `src/shared/agent-usage/analytics/usage-log-types.ts` 增加可选 `billing` 字段；`src/main/usage/reporting/usage-event-log.ts` 将事件中的显式 `billing` 投影到日志，并保留 source/account 字段。

**UI（渲染层）**

- `src/renderer/src/components/stats/t3-code/T3UsageModal.tsx` 新增 `breakdown` 标签与 `消耗明细` 入口；该标签隐藏全局周期切换与刷新按钮，使用更宽的页面容器；将弹窗的环境问题与刷新逻辑抽到无 JSX 的 `usage-environment-issues.ts`、`usage-modal-refresh.ts`，保持行数上限。
- `src/renderer/src/components/stats/token-usage-breakdown/` 下新增筛选栏、3 张 KPI 摘要卡、提供商分组表、每日堆叠趋势图、最近消耗记录与空/加载/失败状态。筛选栏日期输入仅在自定义时出现，提供商下拉列出所有已识别提供商/账号行。
- `use-token-usage-breakdown-data.ts` 通过 `getUsageLog` 轮询各提供商日志并读取 CC-Switch 激活配置；Zustand 只订阅 `statsHost` / `statsHostEpoch` 两个原始值，所有过滤、聚合和行建模都在组件 `useMemo` 或纯函数内完成，不返回新建数组/对象选择器，规避 React #185。未引入任何步进或降帧动画，仅复用现有控件的颜色过渡。
- 新增中英文文案（`en.json`、`zh.json`）与运行时英文目录键；`usage-modal-options.ts` 改为导出标签类型守卫；`config/localization-coverage-allowlist.json` 登记动态标签键。

**已知数据边界**

当前宿主机用量日志沿用既有 48 小时原始事件保留策略；本月/近 7 天/自定义筛选会严格按时间过滤当前可用事件，不会伪造历史事件，也不改动后端保留策略。费用使用记录中的 `costUsd` 估算并以 USD 展示；未上报费用时显示「费用未上报」而非估算为 0。

## 验证记录

- 共享层与组件测试：`src/shared/agent-usage/analytics/usage-billing-breakdown.test.ts`（分类、上下文、时间窗口、组合筛选、聚合与未定价记录）、`src/renderer/src/components/stats/token-usage-breakdown/TokenUsageBreakdownPane.test.tsx`（渲染、订阅/API 切换、自定义日期、重置、提供商下拉与空状态）、`src/main/usage/reporting/usage-event-log.test.ts` 等共 5 个文件 17 项通过，日志见 [vitest.txt](assets/2026-12-21-token-usage-billing-breakdown/vitest.txt)。
- `src/renderer/src/app-shell/workbench-render-smoke.test.tsx` 4/4 通过，见 [smoke.txt](assets/2026-12-21-token-usage-billing-breakdown/smoke.txt)。
- `tc:node` 与 `tc:web` 均退出 0，见 [tc-node.txt](assets/2026-12-21-token-usage-billing-breakdown/tc-node.txt) 与 [tc-web.txt](assets/2026-12-21-token-usage-billing-breakdown/tc-web.txt)。
- 全部改动文件 `oxlint --deny-warnings` 退出 0，`oxfmt --check` 通过，见 [oxlint.txt](assets/2026-12-21-token-usage-billing-breakdown/oxlint.txt) 与 [oxfmt-check.txt](assets/2026-12-21-token-usage-billing-breakdown/oxfmt-check.txt)。
- 增量代码质量门禁（`check-changed-code-quality.mjs HEAD`）在本次 24 个改动文件上 0 新增问题，见 [changed-code-quality.txt](assets/2026-12-21-token-usage-billing-breakdown/changed-code-quality.txt)。
- 组件夹具截图：`stats/token-usage-breakdown/TokenUsageBreakdownPane:breakdown` 亮/暗各 1 张，无渲染与控制台错误。
- 已单独校验新增 52 条 `tokenBreakdown.*` 与 1 条 `t3Usage.source.tokenBreakdown` 中英文键和占位符一致；`check:changed` 的单元测试 162.3s 通过，增量代码质量与 flaky-test 规则在本次文件上通过。全量门禁仍报告基线分支既有的本地化 `updates.startupChangelog.*` / `updates.center.viewChangelog` / `updates.postUpdate.*` 缺口及 `daemon-blocking-call`、`main-sync-spawn` 基线问题（均非本次改动引入，未修改无关文件）。

## 边界

宿主机 `pnpm` shim 报 `ENOEXEC`，本次通过底层 `node` 脚本与 `./node_modules/.bin/` 执行门禁。未执行 `git push`，未打包，未覆盖安装 `/Applications/Tavro.app`；待独立只读审查通过后再统一合入与四视图冒烟。
