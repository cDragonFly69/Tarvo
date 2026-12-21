# 更新日志大白话分组与仅更新显示一次报告

日期：2026-12-21

范围：把启动更新日志卡片改为按「新增功能」「问题修复」两大组展示的大白话文案，并把默认展示策略从「每次显示」改为「仅更新时」（`on-update`）。

## 结论

新版本第一次打开时会自动展示一次更新日志卡片，关闭后同一版本不再重复弹出，仍可在更新中心随时手动打开。卡片顶部只保留 T 图标、更新日志标题、版本号胶囊和更新日期，不再显示本地构建哈希或 WAVE 等研发代号。正文已重写为「简短粗体小标题 — 一句大白话说明」，并按浅蓝「新增功能」和浅绿「问题修复」两组渲染，中间以极细分隔线隔开。

## 实现摘要

**默认策略。** `startup-changelog-policy.ts` 的默认值改为 `on-update`，未在 `localStorage` 显式选择过策略的旧用户也按此默认；首次没有上次版本记录时视为新版本展示一次，关闭时记录当前版本。底部仍保留三态开关，顺序调整为「仅更新时（默认）/ 每次显示 / 关闭自动」，右侧保留「关闭」按钮。

**分组文案。** `local-changelog.ts` 改为单个发布批次的 `features` / `fixes` 两组结构，共 14 条新增功能与 12 条问题修复，全部去除 WAVE 编号、BUG 编号、commit 哈希、Lightbox、Worker 句柄等内部术语。

**卡片渲染。** `StartupChangelogCard.tsx` 移除顶部构建哈希与批次代号，改为显示版本与日期；分组标题使用浅蓝星标和浅绿扳手标签，条目以粗体小标题加一步解释呈现，亮暗主题沿用现有设计 token。远端发布说明与更新器离线缓存的展示逻辑保持不变。

## 验证记录

- 关联 Vitest 3 个文件 20 项全部通过：`startup-changelog-policy.test.ts`、`startup-changelog-model.test.ts`、`StartupChangelogCard.test.tsx`。
- `workbench-render-smoke.test.tsx` 4/4 通过。
- `config/tsconfig.tc.web.json` 类型检查退出 0。
- 改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 均通过。

## 未做项

未执行 `git push`，未在本分支打包或覆盖 `/Applications/Tavro.app`；合入与真实窗口冒烟留到只读审查通过后执行。
