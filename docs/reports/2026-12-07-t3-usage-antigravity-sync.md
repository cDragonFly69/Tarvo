# T3 用量与 Antigravity 数据源对齐、限制配置跳转与日志来源补全

本次从 GitHub 拉取了最新上游 `pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7`，将 Antigravity（`agy`）的本地会话用量读取器、配额采集逻辑与最新小时明细格式化移植到 Tavro，并修复了“限制”页点击“配置”无响应以及“使用日志”缺少来源与账号列的问题。

## 改动内容

以下四项改动消除了 Tavro 与 T3 在 Antigravity 用量与配额上的数据割裂，并补齐了设置跳转与日志可追溯性。

- Antigravity 本地数据库用量读取器：按 T3 `antigravityUsageReader.ts` 与 `AntigravityUsage.ts` 在 `src/main/antigravity-usage/` 完整移植了 protobuf 解码、模型 ID 表、跨目录并查集去重与 `usage-antigravity-cache-v1.json` 缓存。`AntigravityUsageStore` 在 `all` 范围下改为直接扫描 `~/.gemini/antigravity`、`antigravity-cli`、`antigravity-ide`、`antigravity-backup` 与 `~/.config/antigravity` 下的 `conversations/*.db`（支持 `ANTIGRAVITY_DATA_DIR`），并接入模型费率估算，与 T3 共用同一数据源；`tavro` 范围保留原有 journal 扫描。
- Antigravity 配额采集对齐：更新 `src/main/rate-limits/providers/antigravity/antigravity-usage-fetcher.ts` 与 `antigravity-usage-response.ts`，在 `agy >= 1.5.22` 时改用 `agy usage --json` 子命令（低版本回退原 `-p /usage` 参数），并过滤未启动窗口上报的 Unix 纪元 `0` 重置时间。
- 修复“限制”页点击“配置”无效果：`UsageLimitsPanel.tsx` 点击各提供方的“配置”按钮时透传对应 `group.id`；`T3UsageModal.tsx` 将其作为 `sectionId` 传给 `openSettingsTarget`（`muse` 跳转至 `agents` 面板）；`T3AgentProvidersPanel.tsx` 监听 `settingsNavigationTarget.sectionId` 自动选中目标提供方并在其折叠时展开。
- “使用日志”新增“来源 / 账号”列：在 `UsageLogEntry` 补充可选 `source` 与 `account` 字段，Antigravity 记录附带实际来源目录或 `Tavro`，`UsageLogPane.tsx` 结合 `ccSwitch` 当前激活来源/账号与 `rateLimits` 套餐信息在“提供方”右侧展示“来源 / 账号”列；同步移除了 `AntigravityUsageNotice.tsx` 中过时的“仅统计 Tavro 管理会话”提示，并将 T3 最新 `breakdownHourLabel` 同步至 `usage-breakdown.ts` 与 `UsageOverviewView.tsx`。

## 验证结果

所有静态检查、单元测试与双端类型检查均通过。

![使用日志新增来源与账号列](assets/2026-12-07-t3-usage-antigravity-sync/stats__UsageLogPane--mixed.dark.png)

- 格式化与代码检查：`oxfmt --write` 与 `oxlint` 覆盖全部 25 个相关文件，0 warnings、0 errors。
- 单元测试：`vitest run -c config/vitest.config.ts` 运行 6 个测试文件（含新增 `antigravity-usage-reader.test.ts` 的 protobuf 解码、跨目录去重与缓存往返测试），18 项测试全部通过。
- 类型检查：`tsc -p config/tsconfig.node.json --noEmit` 与 `tsc -p config/tsconfig.tc.web.json --noEmit` 均返回退出码 0。
