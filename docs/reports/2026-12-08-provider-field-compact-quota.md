# 提供商额度栏精简为英文 `5h` / `7d` 与 Antigravity 仅展示 Gemini

本次改动将模型路由底部的提供商额度提示栏统一为紧凑英文时间单位，并让 Antigravity 账号在进度条下方仅展示 Gemini 的 5 小时与 7 天剩余额度，其余模型池保留在悬浮 tooltip 中，避免窄栏文字截断。

## 改动摘要

核心计算逻辑位于 `provider-field-quota-summary.ts`，同步更新了对应单元测试与组件 fixture。

- **英文紧凑单位**：`compactDurationLabel` 将窗口时长统一输出为 `5h`、`7d`、`5d`、`5min` 等英文缩写，不再在窄栏内输出占宽的中文 `5小时`、`每周`。倒计时 `formatQuotaResetCountdown` 的分钟单位同步调整为 `min`（如 `5min`、`1h40min`）。
- **Antigravity 仅展示 Gemini**：`buildProviderFieldQuotaSummary` 在处理 `antigravity` 读数时固定优先取 `Gemini` 分组的 `5h` 和 `7d` 窗口，底部左右分别显示 `5h XX%` 与 `7d XX%`，不再拼接 `Gemini` 前缀或 `Claude 100%`。
- **其余模型进 tooltip**：`tooltipLines` 继续保留完整的 `formatProviderRateLimitsQuotaLines` 结果（包含 Gemini 与 Claude/GPT 等全部模型池）及重置倒计时，悬浮进度条或底部文字即可查看。
- **Codex / Claude 同步精简**：非 Antigravity 订阅账号的底部左右栏同样显示 `5h XX%` 与 `7d XX%`，重置倒计时保留在 tooltip（仅在没有周窗口时回退显示在右侧）。

修改文件：

- `src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.ts`
- `src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.test.ts`
- `src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderField.fixture.tsx`

## 验证证据

单元测试、静态检查、Web 类型检查与组件截图渲染全部通过。

- `pnpm test src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.test.ts --maxWorkers=2`：1 file / 3 tests passed
- `pnpm exec oxlint`：0 warnings, 0 errors
- `pnpm tc:web`：passed
- `pnpm fixtures:shot native-chat/session/options/controls/NativeChatProviderField:antigravityDualPool native-chat/session/options/controls/NativeChatProviderField:lowQuotaWarning`：2 screenshots rendered

![Antigravity 正常状态 5h 与 7d 紧凑显示](./assets/2026-12-08-provider-field-compact-quota/antigravity-compact-5h-7d.png)

![低额度告警状态 5h 与 7d 紧凑显示](./assets/2026-12-08-provider-field-compact-quota/low-quota-5h-7d.png)
