# 提供商账号列表分模型圆环、套餐徽标与 5h 额度优先排序落地报告

已按确认草图完成「选择提供商」弹窗中订阅账号列表的 UI 与排序升级，保留原有账号头像与官方提供商图标，并补充自动化单元测试完成验证。

## 实现内容

本次改造拆分为独立的展示数据计算、失败原因映射与列表渲染三层，保持组件轻量且易于回归测试。

- **模型独立微型圆环**：在 [provider-source-account-presentation.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-account-presentation.ts) 与 [NativeChatModelSourceList.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx) 中将 Antigravity 账号的 `Gemini` 与 `Claude` 5h 额度拆分为独立微型圆环展示，Codex 与 Claude 账号展示 `5h` 与 `周` 双圆环，统一复用 4 档配色规则（`1–15%` 红色实弧 + 红色虚线余环、`0%` 禁用灰）。
- **套餐尊贵徽标与头像保留**：在 [cc-switch-types.ts](file:///Users/dragonfly/codeproject/Tavro/src/shared/cc-switch/cc-switch-types.ts) 与 [use-antigravity-provider-sources.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-antigravity-provider-sources.ts) 透传 `planType`，在账号名后紧贴渲染 `ULTRA` / `MAX 20×`（黑金皇冠）、`PRO`（紫蓝星标）、`PLUS`、`TEAM`、`FREE` 徽标；完整保留 `TavroProfileAvatar` 用户头像与 `NativeChatBrandIcon` 官方图标，仅在当前账号头像右下角叠加绿色勾标。
- **5h 额度优先排序与异常账号沉底**：正常账号按「当前使用中置顶 -> 主模型 5h 剩余额度降序 -> 次模型/周额度降序」排列；刷新失败与需认证账号统一归入最下方虚线分隔的「需处理 / 异常账号」分组。
- **明确失败原因与快捷操作**：新增 [provider-source-failure-reason.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-failure-reason.ts) 将 `failureKind` 与原始错误映射为清晰的中文原因（如「登录凭证已失效，需重新认证」「配额接口超时，请检查代理后重试」），并在 [NativeChatModelSources.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.tsx) 接入 `去认证` 与 `重试` 快捷操作。

## 验证结果

- `oxfmt` 与 `oxlint`：全部 7 个涉及文件 0 warnings / 0 errors。
- `pnpm run typecheck`：全项目 TypeScript 检查通过。
- Vitest：3 个测试文件共 12 个用例全部通过，包含新增的 [provider-source-account-presentation.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/provider-source-account-presentation.test.ts)。
