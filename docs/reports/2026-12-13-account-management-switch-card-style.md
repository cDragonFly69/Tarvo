# 账号管理 Switch Account 卡片风格升级报告

## 问题背景

用户希望将账号管理的视觉风格对齐参考的 `Switch Account` 卡片设计（深色高亮激活卡、圆形头像、绿色 `Active` 胶囊、右侧绿色对勾 `✓`、全宽圆角添加账号按钮），同时完整保留现有额度展示与账号切换逻辑，方便后续与 Rust 重构的统一账号/额度视图对齐。

## 改动内容

本次改动统一升级了 Antigravity、Codex 与 Claude 三类托管账号行的视觉样式，未修改任何额度计算、账号切换、重命名或鉴权逻辑。

- **Antigravity 账号卡片与全宽添加按钮**：更新 [AntigravityAgyAccountRows.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/settings/accounts/providers/AntigravityAgyAccountRows.tsx#L195-L320)，将账号行升级为 `rounded-xl` 卡片；激活账号采用柔和蓝灰高亮底色、绿色 `Active` 胶囊与右侧绿色对勾 `✓`；底部“添加账号”改为全宽圆角 `⊕ Add Google Account` 按钮。
- **Codex 账号卡片统一风格**：更新 [accounts-pane-codex-account-row.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/settings/accounts/codex/accounts-pane-codex-account-row.tsx#L70-L185)，增加圆形首字母头像、高亮激活卡片底色、绿色 `Active` 胶囊与右侧绿色对勾 `✓`，完整保留运行环境、套餐、失效告警及重命名/重新登录/移除操作。
- **Claude 账号卡片统一风格**：更新 [accounts-pane-claude-account-row.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/settings/accounts/claude/accounts-pane-claude-account-row.tsx#L79-L165)，同步为同款 `rounded-xl` 卡片、圆形首字母头像、高亮激活底色、绿色 `Active` 胶囊与右侧绿色对勾 `✓`，完整保留组织名、套餐、登录态提示及现有操作按钮。

## 验证结果

格式化、Lint、行数棘轮、Web 类型检查与组件浅/深色真实渲染截图均已通过。

- `./node_modules/.bin/oxfmt --write`（3 files）：通过。
- `./node_modules/.bin/oxlint`（3 files）：通过（0 warnings, 0 errors）。
- `node config/scripts/static-analysis/ratchets/source-budget/check-max-lines-ratchet.mjs`：通过（`max-lines ratchet OK`）。
- `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`：通过（0 errors）。
- 真实组件渲染截图已归档至：
  - [selectedAccountActive.dark.png](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-13-account-management-switch-card-style/settings__accounts__providers__AntigravityAgyAccountRows--selectedAccountActive.dark.png)
  - [selectedAccountActive.light.png](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-13-account-management-switch-card-style/settings__accounts__providers__AntigravityAgyAccountRows--selectedAccountActive.light.png)
