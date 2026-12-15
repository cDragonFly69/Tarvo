# 侧边栏极简底栏、类 Codex 账号菜单与鉴权标签修复

本轮在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上完成六项界面与状态修复：左下角改为单行极简底栏（账号触发器 + 单环额度百分比 + 按需精细更新图标），账号弹窗改为类 Codex 的分组菜单与高度自适应的账号切换视图，设置页首屏置顶 Tavro 账号卡片并收拢原底栏操作入口，清理底部状态栏冗余面板图标与静态 `0` 角标，将左侧栏最小宽度硬下限提高到 256px，并修复账号登录态被误显示为 API 的回归问题。所有改动仅本地提交，未 push，也未重新打包 macOS 应用。

## 六项实现

1. **极简底栏与精细更新按钮**：`SidebarToolbar.tsx` 只保留账号条与按需出现的更新图标，移除了工作区看板按钮、旧 `SidebarUpdateBanner` 以及旧的看板迁移提示。`SidebarAccountSwitcher.tsx` 以头像、昵称、单个 `ProviderQuotaRing`（`showSecondary={false}`）与清晰的 `68%` 形式百分比展示当前主提供商额度。新增 `SidebarUpdateIconButton.tsx`：无更新时完全不渲染；有更新时显示无圆底、无边框的精细下载图标与微提示点；下载中显示旋转图标 + 百分比；待重启显示重启图标；点击展开 `AgentCliUpdateCenterBody` 更新详情卡片，卡片展开时按钮保持安静的收起图标态，不再重复显示进度或重启图标。
2. **类 Codex 账号菜单**：`SidebarAccountPopoverCard.tsx` 拆分为菜单内容（`SidebarAccountMenuContent.tsx`）、账号切换视图（`SidebarAccountSwitchView.tsx`）与共享展示部件（`SidebarAccountPopoverParts.tsx`）。顶部账号块展示头像、昵称、完整邮箱与紧凑额度，点击进入二级「账号切换与完整配额池」；列表 ≤4 个账号时自然展开且无滚动条，>4 个时按前 4 张卡片的实测高度（无布局测量时使用回退常量）锁定最大高度并内部滚动。菜单提供隐藏/显示 Tavro 宠物、环境检测、检查更新（有更新时右侧轻量提示）、关于 Tavro（含版本号弹窗）以及底部分割线后的设置项（右侧快捷键提示）。
3. **设置页首屏置顶与入口收拢**：默认设置页 `GeneralPane` 顶部新增 `SettingsHomeTop.tsx`，首屏即显示 Tavro 账号登录/状态卡片；其下「快捷入口」分组统一收拢工作区看板、插件与扩展中心、定位当前工作区、下载/更新中心（复用更新中心主体弹窗）与隐私/本地诊断工具，保证移除底栏按钮后功能不丢失。
4. **整窗底部减噪**：底部状态栏移除 `PluginsStatusSegment` 与浮动终端面板切换图标（面板开关保留在顶栏右上角），端口与 SSH 数量角标在数值为 0 时不再渲染静态 `0`，保留有真实数量时的展示。
5. **侧边栏最小宽度硬下限**：`MIN_LEFT_SIDEBAR_WIDTH` 由 220 提高为 256，并让持久化 UI 清洗逻辑复用同一常量；拖拽、恢复与持久化路径均不会再把侧边栏压到遮挡顶栏红绿灯/切换按钮/前进后退或底栏控件的宽度。
6. **账号登录误显示为 API 的回归修复**：新增 `provider-auth-mode.ts` 统一判定账号登录（订阅标记、official 鉴权、`account:*`、`antigravity-account:*` ID 均视为账号）与 API 直连，并在 Provider 字段额度摘要、来源列表、路由选择器、额度来源与设置页 CC Switch 来源一览复用；`selectSessionDisplayProviderId` 阻止原生账号会话被回退显示为 API 默认供应商。同时修复 Codex `resolveStoredAuthMode` 把空字符串 `OPENAI_API_KEY` 误判为 API Key 的问题。根因与修复已登记到 `docs/bug-checklist.md` 的 BUG-023。

## 验证结果

- `npm run tc:web`：通过，0 错误。
- `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 错误。
- `oxlint`（覆盖全部改动/新增 TS/TSX 文件）：通过，0 warning / 0 error；`node config/scripts/static-analysis/ratchets/source-budget/check-max-lines-ratchet.mjs` 通过。
- `oxfmt --write`：已格式化全部改动文件，`oxfmt --check` 见提交前复核。
- Vitest（13 个相关测试文件，47 项）：全部通过，覆盖更新按钮各状态与卡片互斥、账号列表 ≤4/>4 高度规则、侧边栏最小宽度钳制、类 Codex 菜单入口与宠物切换、账号登录不再误显 API、Codex 空 API Key 字段判定及既有提供商同步回归。

## 未涉及范围

未修改供应商/模型/思考等级选择器核心交互逻辑与顶栏 `</> Code` 模式按钮；未修改 Rust 后端能力与五项性能优化；未 push，未触碰 `/Applications/Tavro.app` 或其他工作区；本轮未打包 macOS 应用，等待独立只读代码审查通过后再统一打包。

## 复审加固（第二轮）

根据独立只读审查的 3 项 P1 与 3 项 P2 意见已全部修复：`resolveStoredAuthMode` 现在兼容字符串或含非空字符串字段对象的 Bedrock API Key / Access Keys 凭证；账号菜单「设置」入口改为打开 `pane: 'general'`，让首屏账号卡片与 5 项快捷入口同屏可见；`rosterProviders` 为空或状态栏不可用时仍渲染无额度环的通用 `Tavro / 账号菜单` 兜底触发器并保留完整类 Codex 菜单；侧栏展开态显式 `minWidth: 256px` 且 `setSidebarWidth` 钳制 256–500；更新图标仅在应用下载且有非空版本号与百分比时使用带版本号文案，否则使用通用下载中百分比；`model-source-selection.ts` 两处鉴权判断统一改用 `isProviderApiAuth`。新增对应单测，`npm run tc:web`、Node 类型检查、`oxfmt --check`、`oxlint`（0 warning/0 error）与 10 个相关 Vitest 测试文件 35 项全部通过。
