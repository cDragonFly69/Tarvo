# 原生「Skill 使用统计与吃灰排查」面板交付报告

## 概述

在 Tavro 现有用量统计弹窗（`T3UsageModal`）中新增「Skill 统计 / Skills」Tab，基于本地异步扫描与纯函数聚合实现 Skill 调用统计、每日引擎堆叠趋势、排行榜与关联会话追溯、吃灰 Skill 分组排查及 CSV/JSON 脱敏导出，无需任何外部 CDP 注入。

## 实现内容

1. **共享模型与纯聚合层（`src/shared/skill-stats/`）**
   - [skill-stats-types.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/shared/skill-stats/skill-stats-types.ts)：定义 `SkillInventoryEntry`、`SkillInvocationEvent`、`SkillStatsFilter`、`SkillStatsSnapshot` 及聚合结果类型。
   - [skill-stats-series.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/shared/skill-stats/skill-stats-series.ts) 与 [skill-stats-aggregator.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/shared/skill-stats/skill-stats-aggregator.ts)：实现本地日历时间窗（`7d` / `30d` / `all`）、除零防护、未知引擎归入 `other`、每日按引擎分色堆叠序列、排行榜（含最近关联会话）及按 `personal` / `plugin` / `builtin` 分组的吃灰清单。
   - [skill-stats-export.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/shared/skill-stats/skill-stats-export.ts)：实现 CSV（含公式注入防护）与 JSON 导出序列化，自动将用户主目录脱敏为 `~` 并过滤潜在凭据模式。

2. **主进程异步扫描、缓存与 IPC（`src/main/skill-stats/` + preload / web stub）**
   - [skill-inventory-scanner.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/main/skill-stats/skill-inventory-scanner.ts)：全程使用 `fs.promises` 异步扫描内置、插件、个人（`~/.claude/skills`、`~/.agents/skills`、`~/.codex/skills`、`~/.gemini/`、`~/.config/opencode/skills`）及 Bot Skill 目录，安全跳过不存在的目录并解析 `SKILL.md` frontmatter。
   - [skill-invocation-extractor.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/main/skill-stats/skill-invocation-extractor.ts) 与 [skill-invocation-record-parser.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/main/skill-stats/skill-invocation-record-parser.ts)：异步读取本地会话日志，将显式 `/skill`、`$skill` 归为 `manual`，将工具读取 `.../skills/<name>/SKILL.md` 归为 `auto`。
   - [skill-stats-service.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/main/skill-stats/skill-stats-service.ts)：提供 30 秒 TTL 缓存与并发合并；通过 [skills.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/main/ipc/skills/skills.ts) 暴露只读 `skills:getUsageStats`，并同步补齐 [agent-skill-api.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/preload/api/skills/agent-skill-api.ts)、[skills-bridge.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/preload/api/skills/skills-bridge.ts) 与 [web-host-capability-api.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/renderer/src/web/preload-api/host-capabilities/web-host-capability-api.ts)。

3. **渲染进程 UI 与国际化（`src/renderer/src/components/stats/skill-stats/` + `T3UsageModal`）**
   - 在 [T3UsageModal.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/renderer/src/components/stats/t3-code/T3UsageModal.tsx) 顶部新增 `Skills` / `Skill 统计` Tab（拆出 [T3UsageModalHeader.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/renderer/src/components/stats/t3-code/T3UsageModalHeader.tsx) 保持模块精简）。
   - [SkillUsageStatsPane.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-skill-usage-stats-and-unused-audit/src/renderer/src/components/stats/skill-stats/SkillUsageStatsPane.tsx) 及其子组件提供筛选条（`/` 聚焦、`Esc` 清空）、4 张 KPI 卡、按引擎分色每日柱状图、可展开排行榜（支持复制 `$skill`）、可折叠吃灰分组（仅提供 `revealInFileManager` 定位目录，无任何删除操作）以及 CSV/JSON 导出，并补全 `en.json` 与 `zh.json` 词条。

## 验证结果

- 定向 Vitest（4 个测试文件共 14 条用例全部通过）：
  - `src/shared/skill-stats/skill-stats.test.ts`（6/6）
  - `src/main/skill-stats/skill-stats.test.ts`（3/3）
  - `src/renderer/src/components/stats/skill-stats/SkillUsageStatsPane.test.tsx`（1/1）
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4）
- 类型检查：`tc:node`（`config/tsconfig.node.json`）与 `tc:web`（`config/tsconfig.tc.web.json`）均退出 0。
- 代码质量与格式：`oxlint --deny-warnings`（0 warnings, 0 errors）与 `oxfmt --check` 均通过。
