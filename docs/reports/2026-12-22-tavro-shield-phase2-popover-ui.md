# Tavro Shield 二期前端弹窗 UI 交付报告

本次交付在独立分支 `cDragonFly69/feat-tavro-shield-phase2-popover-ui` 完成了全 4 路引擎（Claude / Codex / Antigravity / DeepSeek）通用的 Tavro Shield 输入框盾牌芯片、弹窗面板、多节点管理与前端数据适配层，并与后端安全分支保持零文件冲突边界。

## 实现内容

本次改动聚焦渲染层与轻量数据适配层，未修改 `src/main/security/shield/`、`src/main/ipc/` 与 `src/preload/`。

- **通用盾牌入口与状态芯片**（[TavroShieldChip.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-phase2-popover-ui/src/renderer/src/components/native-chat/composer/shield/TavroShieldChip.tsx)）：在 [NativeChatComposerActions.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-phase2-popover-ui/src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.tsx) 替换原仅限 Claude 的 `ClaudeLeakProtectionChip`，为 Claude、Codex、Antigravity 与 DeepSeek（含 `claude-code`、`dsh`、`agy` 等运行时别名）提供紧凑的四种状态视觉：防护中（绿色）、体检过期（>30 分钟柔和琥珀提示点）、异常/出口漂移熔断（红色）以及未开启（中性灰）。
- **弹窗面板与实时体检卡**（[TavroShieldPopover.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-phase2-popover-ui/src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.tsx)、[TavroShieldHealthCard.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-phase2-popover-ui/src/renderer/src/components/native-chat/composer/shield/TavroShieldHealthCard.tsx)）：顶部提供引擎/账号标签、状态徽标、刷新体检与一键复制脱敏诊断按钮；实时出口卡展示出口 IP、地区/ASN/运营商、`机房 IP` / `住宅 ISP` 标签及 4 枚检查指示灯（`Seatbelt 双锁`、`Kill-Switch (<100ms)`、`DNS 防泄漏`、`IPv6 防泄漏`），支持 30 分钟过期柔和置灰重测与出口漂移「锁定信任新出口」操作。
- **防护档位、隐私开关与多节点管理**（[TavroShieldNodeManager.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-phase2-popover-ui/src/renderer/src/components/native-chat/composer/shield/TavroShieldNodeManager.tsx)）：提供三段式档位切换（关闭 / 标准双锁（推荐）/ 极限隔离（三期，含 macOS 原生轻量虚拟环境三期提示））、三项开关（断网熔断、出口漂移硬拦截、隐私目录与环境指纹净化）、当前账号节点绑定与已绑定信任出口展示，以及可展开的 SOCKS5/HTTP/HTTPS 节点 CRUD 与测速连通子视图。
- **前端数据适配器与纯视图模型**（[use-tavro-shield-panel.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-phase2-popover-ui/src/renderer/src/components/native-chat/composer/shield/use-tavro-shield-panel.ts)、[shield-panel-view-model.ts](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-phase2-popover-ui/src/renderer/src/components/native-chat/composer/shield/shield-panel-view-model.ts)）：优先对接 `window.api?.shield` 全套契约，当 IPC 未注入时优雅降级至 `window.api?.settings?.managedNetwork` 或安全本地状态，保证 Web/测试环境零崩溃。
- **中英文文案**：同步补充 [en.json](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-phase2-popover-ui/src/renderer/src/i18n/locales/en.json) 与 [zh.json](file:///Users/dragonfly/tavro/workspaces/Tavro/feat-tavro-shield-phase2-popover-ui/src/renderer/src/i18n/locales/zh.json) 下的 `components.native-chat.composer.shield` 词条。

## 验证结果

由于宿主机 `pnpm` 触发 `ENOEXEC`，门禁均直接通过本地 `./node_modules/.bin/` 与 `node` 执行并在最后一次代码修改后全部通过。

- **定向 Vitest**：`TavroShieldPopover.test.tsx`（10/10）、`NativeChatComposerActions.test.tsx`（3/3）与 `workbench-render-smoke.test.tsx`（4/4）合计 3 个测试文件 17 个用例全部通过。
- **Web 类型检查**：`./node_modules/.bin/tsc --noEmit -p config/tsconfig.tc.web.json --composite false` 退出码 0。
- **Lint 与格式化**：`./node_modules/.bin/oxlint --deny-warnings` 0 warnings / 0 errors；`./node_modules/.bin/oxfmt --check` 全部通过。
