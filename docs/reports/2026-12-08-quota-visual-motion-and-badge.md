# 额度分级配色、六态动态交互、纯数字可用账号角标与原地展开优化

本次改动统一了侧栏额度圆环（`ProviderQuotaRing`）与对话模型路由提供商额度栏（`NativeChatProviderField`）的配色分级、虚线几何算法和六态过渡动画，同时将多账号角标精简为无背景遮挡的纯色「当前可用账号数」，并修复了点击其他账号展开详情时的弹窗上跳问题。

## 改动摘要

本次新增了共享视觉与动画模块 `quota-visual-spec.ts` 及账号可用性统计模块 `provider-quota-account-availability.ts`，并同步更新了圆环、提供商额度栏和额度弹窗卡片。

- **额度分级配色与无反向红虚线弧**：按剩余额度划分为 `61%–100%` 翠绿实线、`31%–60%` 琥珀橙实线（`16%–30%` 珊瑚橙红过渡）、`1%–15%` 仅剩余红色弧段/进度条自身切分为警示红虚线（底轨保持中性浅灰）、`0%` 禁用灰实线、数据获取失败为整圈灰虚线并在中心显示 `--`。圆环红虚线通过 `buildBoundedArcDashArray` 直接生成以整周长收尾的偶数段 `stroke-dasharray`，从 12 点钟方向顺时针绘制，彻底消除了 SVG `<mask>` 局部坐标系叠加旋转导致的方向反转问题。
- **六态动态交互**：`useAnimatedQuotaRemaining` 在桌面端首次加载时以 `600ms` 从 `0%` 顺时针平滑增长至当前值并驱动百分比数字滚动；消耗时弧尾逆时针平滑回退（`460ms`）；跨过 `60%` 时描边颜色平滑过渡为琥珀橙；进入 `1%–15%` 触发 `quota-near-depletion-breathe` 微弱红光呼吸 2 次后自动静止（不持续闪烁）；额度恢复上升时顺时针重填（`680ms`）并播放单次高光扫过与 `quota-recovery-pulse` 轻光效。
- **提供商额度栏紧凑英文与 Gemini 专属显示**：`provider-field-quota-summary.ts` 统一采用 `5h`、`7d`、`5min` 等英文缩写；Antigravity 账号在进度条下方仅展示 Gemini 的 `5h` 与 `7d` 剩余百分比，Claude/GPT 等其他模型池及重置倒计时保留在悬浮 tooltip 中。
- **纯数字可用账号角标**：`countAvailableQuotaAccounts` 仅统计已有读数且主额度窗口均大于 `0%` 的当前可用账号（剔除 `0%` 耗尽与请求失败账号）；`ProviderQuotaRingItem` 去掉角标圆底、描边和光环遮挡，仅在右下角渲染纯色数字。
- **账号详情原地向下展开**：`ProviderQuotaRingItem` 改为顶部锚定（`align="start"`）并在打开时锁定当前可用 `maxHeight`，同时 `ProviderQuotaPopoverCard` 在展开其他账号时保留行头摘要行高度不变、通过 `grid-rows-[0fr] -> grid-rows-[1fr]` 在当前行正下方原地展开指标网格，消除弹窗整体上跳与行头高度塌缩。

涉及文件：

- `src/renderer/src/components/status-bar/usage/quota-visual-spec.ts`
- `src/renderer/src/components/status-bar/usage/quota-visual-spec.test.ts`
- `src/renderer/src/components/status-bar/usage/ProviderQuotaRing.tsx`
- `src/renderer/src/components/status-bar/usage/ProviderQuotaRing.fixture.tsx`
- `src/renderer/src/components/status-bar/usage/ProviderQuotaRingItem.tsx`
- `src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.tsx`
- `src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx`
- `src/renderer/src/components/status-bar/usage/provider-quota-account-availability.ts`
- `src/renderer/src/components/status-bar/usage/provider-quota-account-availability.test.ts`
- `src/renderer/src/components/status-bar/usage/ProviderQuotaAvailableBadge.fixture.tsx`
- `src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.ts`
- `src/renderer/src/components/native-chat/session/options/controls/provider-field-quota-summary.test.ts`
- `src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderField.tsx`
- `src/renderer/src/components/native-chat/session/options/controls/NativeChatProviderField.fixture.tsx`
- `src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.ts`
- `src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.test.ts`
- `src/renderer/src/assets/main.css`

## 验证证据

全部静态检查、全工程 TypeScript 类型检查、单元测试与组件截图均一次性通过。

- `pnpm exec oxlint`（19 个相关文件）：0 warnings, 0 errors
- `pnpm run typecheck`（Web / Node / CLI 全工程）：passed
- `pnpm test`（4 个测试文件 / 16 项断言）：16/16 passed
- `pnpm fixtures:shot`（亮/暗双主题共 10 张渲染图）：全部生成

![圆环五态分级（充足绿、琥珀橙、12点顺时针剩余红虚线、0%禁用灰、失败--）](./assets/2026-12-08-quota-visual-motion-and-badge/ring-five-tiers-light.png)

![多账号纯数字可用角标（无背景遮挡圆环）](./assets/2026-12-08-quota-visual-motion-and-badge/available-badge-rail-light.png)

![提供商额度栏紧凑英文 5h / 7d（充足态）](./assets/2026-12-08-quota-visual-motion-and-badge/provider-field-healthy-light.png)

![提供商额度栏 1%–15% 仅剩余红色部分为虚线](./assets/2026-12-08-quota-visual-motion-and-badge/provider-field-critical-dashed-light.png)

![提供商额度栏获取失败灰虚线 + --](./assets/2026-12-08-quota-visual-motion-and-badge/provider-field-failed-light.png)
