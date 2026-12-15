# 模型列表平铺排版、隐藏 `你的 agy` 与 Fast + 顶档特效增强报告

## 问题背景

用户反馈三处交互与视觉问题：一是 Antigravity 会话底部展示的 `>_ 你的 agy` 标识可以隐藏；二是模型选择列表采用带边框的卡片按钮样式，每行重复展示厂商二级小字并用竖线和胶囊标签切分，视觉冗余且排版松散；三是思考等级拖动条在保留原有布局与基础动画的前提下，当开启 Fast（闪电）且拉到最高思考档位（`xhigh` / `ultra` / `max`）时，需要更强的联动特效。

## 改动内容

本次改动仅调整模型列表 UI 风格、隐藏 `你的 agy` 标识并在 Fast + 顶档时叠加超频特效，不改变思考等级拖动条的布局和常规动画。

- **隐藏 `>_ 你的 agy`**：在 [NativeChatAntigravityAuthChip.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/antigravity-auth/NativeChatAntigravityAuthChip.tsx#L38-L41) 中，当 `auth?.ownLogin` 为真时直接返回 `null`。
- **模型列表去卡片化与平铺单行**：更新 [command-list-variants.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/ui/command-list-variants.ts#L34-L39)、[model-picker.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/ui/model-picker.tsx#L152-L194)、[NativeChatModelCapabilities.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelCapabilities.tsx#L27-L84) 与 [NativeChatModelCombobox.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelCombobox.tsx#L189-L196)，去掉外层卡片边框、中间竖线、胶囊边框以及重复的厂商二级小字；并删除模型行内联灰色描述小字（如 `Our most capable...`），改为鼠标悬浮该行时通过 `<Tooltip>` 展示完整描述，保留左侧“品牌图标 + 模型名”与右侧“无边框能力文字（`Thinking / Fast / Tools`）+ 对齐对勾位”。
- **Fast + 顶档超频特效**：在 [NativeChatReasoningCard.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatReasoningCard.tsx#L189-L197) 中将当前 `fastActive` 状态传入 [effort-slider.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/ui/effort-slider.tsx#L97-L162)，当 `fastActive && lit`（Fast 开启且处于最高档位）时挂上 `data-overdrive`；在 [effort-slider.module.css](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/ui/effort-slider.module.css#L482-L535) 中叠加金紫流光文字、轨道脉冲辉光与旋钮双层光晕（遵循 `prefers-reduced-motion`）。
- **CLI 更新中浮层自动收起**：在 [AgentCliUpdateCard.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/agent-cli-update/AgentCliUpdateCard.tsx#L151-L154) 中，`view === 'updating'` 时直接隐藏右下角悬浮卡片，避免遮挡操作；更新进度仍在左侧栏更新按钮中可见，更新完成或失败时正常弹出提示。
- **思考等级 `Extra high` / `Max` / `Ultra` 满状态过渡与特效优化**：修复了 [effort-slider.module.css](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/ui/effort-slider.module.css#L257-L315) 中原先在顶档（`data-ultracode`）把实色轨道填充 `.track::before` 隐藏（`opacity: 0`）导致从 `High` 滑到 `Extra high / Max / Ultra` 突然断层发白的问题。现在 `xhigh` 顺接 `High` 的蓝紫渐变，`ultracode` 满状态保留饱和的蓝→靛→电光紫流动渐变，并叠加斜向高光扫过动画（`::after`）；同时在 [effort-slider-trail.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/ui/effort-slider-trail.ts#L158-L234) 中将点阵拖尾延伸至旋钮中心下方消除硬竖缝，并将像素星尘改为亮白/高光闪烁叠加在实色渐变上；另修复了 `data-ultracode` 文字因继承 `text-shadow` 产生的紫色方块重影，并为 `data-overdrive`（Fast + 满档）增加了金紫流动轨道渐变与加速扫光。

## 验证结果

格式化、Lint、行数棘轮、Web 类型检查、组件真实渲染截图与 macOS 本地打包均已通过。

- `./node_modules/.bin/oxfmt --write` 与 `./node_modules/.bin/oxlint`：通过（0 warnings, 0 errors）。
- `node config/scripts/static-analysis/ratchets/source-budget/check-max-lines-ratchet.mjs`：通过（`max-lines ratchet OK`）。
- `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`：通过（0 errors）。
- `node config/scripts/component-fixtures/fixtures-shot.mjs` 真实渲染截图：
  - 模型列表：[light-wide.png](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-12-model-list-flat-layout-and-overdrive-effect/light-wide.png)、[dark-wide.png](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-12-model-list-flat-layout-and-overdrive-effect/dark-wide.png)
  - 思考等级多档位过渡与满档效果：[effort-tiered-light.png](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-12-model-list-flat-layout-and-overdrive-effect/effort-tiered-light.png)、[effort-tiered-dark.png](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-12-model-list-flat-layout-and-overdrive-effect/effort-tiered-dark.png)、[effort-ultra-light.png](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-12-model-list-flat-layout-and-overdrive-effect/effort-ultra-light.png)、[effort-ultra-dark.png](file:///Users/dragonfly/codeproject/Tavro/docs/reports/assets/2026-12-12-model-list-flat-layout-and-overdrive-effect/effort-ultra-dark.png)
- macOS 本地打包（`build-mac-local.mjs`）：已重新打包并通过全部封装校验（耗时 2m4s），最新产物位于 `dist/mac-arm64/Tavro.app` 与 `dist/Tavro-macos-arm64.dmg`（501 MB）。
