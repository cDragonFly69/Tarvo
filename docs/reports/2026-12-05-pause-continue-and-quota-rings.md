# 暂停后继续按钮修复、双层圆环额度指示器与使用量入口调整

## 1. 一句话结论

已完成。手动停止（包括回合尚未启动时即停止）后现已正确显示“继续”按钮；账号额度已改为参考 Pulse 的供应商图标加双层圆环样式，放置在设置图标上方并支持悬浮弹出剩余额度详情卡片，不再占据底部状态栏；“使用量”入口已移至看板按钮左侧；新版本已重新签名打包、安装至系统应用程序并启动运行。

## 2. 做完了什么

本次改动同时修复了原生聊天暂停续跑边界问题，并重构了主界面的账号额度与使用量布局。

### 2.1 修复手动暂停后缺少“继续”按钮

此前在用户发送消息后、智能体尚未建立回合即点击停止（出现“已手动停止”）时，续跑检测会直接返回空，导致输入框主按钮停留在灰色的发送图标，无法一键继续。

- 扩展暂停回合检测：在 `src/shared/native-chat/transcript/continuation/native-chat-paused-turn.ts` 中调整判定顺序，先检查过滤后的尾部是否存在线程级手动停止记录（`latestTrailingStoppedBeforeStartNote`），再检查已结束回合的停止标记，最后兜底识别无独立停止提示但被手动撤回的未送达消息（`latestTrailingStoppedBeforeStartSend`）；修复已有历史成功回合后新发消息被提前暂停时误命中旧回合、导致“继续”按钮不出现的缺陷。
- 补充单测回归：在 `src/shared/native-chat/transcript/continuation/native-chat-paused-turn.test.ts` 中新增历史成功回合后未开回合手动停止（含/不含线程停止记录两种形态）回归用例，同时保持既有失败回合不误触续跑的约束。
- 隐藏自动续跑系统气泡：新增 `src/shared/native-chat/transcript/continuation/native-chat-auto-continue-message.ts`，覆盖暂停继续、额度恢复继续与重启后自动继续（含标准与子任务恢复文案）四类系统自动发送的英文提示；在 `native-chat-transcript-slots.ts`、`NativeChatMessageRow.tsx` 与 `native-chat-sent-prompt-history.ts` 中将其从聊天流与方向键历史回溯中隐藏，同时保留底层发给模型的续跑指令不变。

### 2.2 双层圆环供应商额度指示器与悬浮详情卡片

参考本机 `~/codeproject/api-use/Sources/Pulse/Panel/UsageRingView.swift`（Apache-2.0），以双层同心圆环呈现每个已配置供应商的剩余额度，并集中到设置图标上方。

- 双环 SVG 指示器：新增 `src/renderer/src/components/status-bar/usage/ProviderQuotaRing.tsx`，外环表示主限额（如 5 小时窗口或 Gemini 组）剩余比例，内环表示次限额（如每周窗口或 Claude/GPT 组）剩余比例，中心嵌入按尺寸等比缩放的供应商图标；在左侧栏中采用 `44px` 尺寸，贴近 `52px` 侧栏边缘；颜色按剩余健康度分绿/黄/红三级，耗尽（剩余 0%）时以完整红环醒目提示。
- 悬浮卡片与多账号实时/轮询展示：新增 `src/renderer/src/components/status-bar/usage/provider-quota-ring-accounts.ts` 与 `ProviderQuotaRingRail.tsx`；同时覆盖 Codex、Claude 与 Antigravity 多账号；点击双层圆环直接触发全量强制刷新（刷新期间圆环旋转提示）；鼠标悬浮时弹出卡片并展示该供应商下全部已绑定账号的剩余额度（当前账号标“当前使用”，非当前 Antigravity 账号支持卡片内一键“切换”并刷新额度），同时在挂载与悬浮时自动拉取账号列表及非当前账号数据；圆环默认实时显示当前使用账号额度，当多个账号在本窗口均有消耗时每 5 秒自动轮询切换并显示圆点指示。
- 修复 Antigravity 刷新清空与多账号缓存：在 `src/main/providers/accounts/provider-account-services.ts` 中解析当前激活的 Antigravity 账号 ID 回传为 `accountId`，并在 `service-antigravity-usage.ts`、`service-state.ts` 与 `rate-limit-service.ts` 中保留各 Antigravity 账号最近一次有效读数至 `inactiveAntigravityAccounts`，避免刷新期间退回“尚未更新”空状态并在切换账号后仍保留原账号额度展示。
- 缩短后台实时轮询周期：在 `src/main/rate-limits/service/service-types.ts` 中，将 `DEFAULT_POLL_MS` 从 15 分钟缩短为 `60` 秒、`MIN_REFETCH_MS` 从 5 分钟缩短为 `30` 秒，并同步更新 `src/main/rate-limits/service/service-activation-refresh.test.ts` 的节流窗口断言；窗口激活时每分钟自动刷新、切回窗口满 30 秒即刻刷新，且仍遵守服务端 429 `Retry-After` 退避。
- 挂载位置与右下角红框齐平对齐：在 `src/renderer/src/components/app-rail/AppRail.tsx`（左侧栏开启时，44px 按钮与双环）与 `src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx`（经典侧边栏模式，36px 紧凑按钮）的设置图标正上方挂载双环指示器；在 `src/renderer/src/components/status-bar/StatusBarSurface.tsx` 中移除 `StatusBarUsageArea`、将底栏高度固定为 `45px` 并支持右侧栏收起时的轻浮胶囊形态（`floating`）；在 `src/renderer/src/components/right-sidebar/RightSidebar.tsx` 与 `src/renderer/src/app-shell/AppWorkspaceShell.tsx` 中将状态栏直接停靠在右侧边栏底部（与左下“使用量 / 看板”齐平），不再在对话输入框下方拉出一条空横栏，让输入区自然贴底（同时微调 `main.css` 暗色输入框卡片 `--chat-composer-mix: 7%`、`--chat-composer-border-mix: 11%` 增强层次）。
- 暗色主题全窗纯黑统一与 DSH Purge 弹窗收紧：在 `src/renderer/src/assets/main.css` 中将暗色模式 `--worktree-sidebar`、`--sidebar` 统一为 `#0a0a0a`，并将 `--chat-canvas-mix` 设为 `0%`、`--worktree-sidebar-accent` 收敛至 `#1a1a1a`，使左侧栏、顶栏、中间对话画布、右侧边栏与底部状态栏完全统一为深黑底色；在 `src/renderer/src/components/status-bar/dsh-purge/DshPurgeStatusSegment.tsx` 中将弹窗宽度改为自适应（无输出时 `w-auto` 紧贴三枚按钮，有输出时限制在 `18rem`–`42rem` 之间）。
- 统一替换为四色 Gemini 星形图标：在 `NativeChatModelIcon.tsx`、`AgentIcon.tsx`、`agent-favicon-assets.ts` 与 `usage-provider-brand-icons.tsx` 中，将原 Antigravity 图标统一替换为 `src/renderer/src/assets/connector-brands/gemini.svg`（四色 Gemini 星标），模型选择器、左侧双层圆环与使用量统计页同步生效。
- 模型选择弹窗精简、固定尺寸、直接切换与图标升级：在 `NativeChatModelRoutePicker.tsx`、`NativeChatSessionOptionPopover.tsx`、`NativeChatReasoningCard.tsx` 与 `use-native-chat-model-effort.ts` 中删除冗余提示横幅（顶部来源条、新建会话提示、思考禁用提示）与“在新会话中使用”二次确认按钮，锁定弹窗固定尺寸 `w-[min(32rem,calc(100vw-1.5rem))] h-[28rem]` 防止切换抖动，点击模型直接切换并始终开放思考强度滑动器（透传所选 `effort` 至 `open-model-route-chat.ts`）；同时在 `NativeChatModelIcon.tsx` 与 `agent-favicon-assets.ts` 中将 DeepSeek 图标统一替换为官方蓝色鲸鱼 SVG（`src/renderer/src/assets/connector-brands/deepseek-color.svg`），并在 `use-native-chat-model-browser.ts`、`NativeChatModelCombobox.tsx` 与 `NativeChatModelRoutePicker.tsx` 中统一所有品牌的提供商匹配与空状态逻辑，点击 Zhipu 等任意品牌时自动匹配对应提供商并移除多余的来源选择按钮与目录错误提示。

### 2.3 “使用量”按钮移至看板按钮左侧

在 `src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx` 中，于看板按钮（`WorkspaceBoardIcon`）紧邻左侧新增“使用量”图标按钮（`BarChart3`），点击直接打开使用量概览弹窗。

### 2.4 源码来源登记与重新打包安装

已在 `docs/source-provenance.md` 登记 Pulse `UsageRingView.swift` 的复用来源与许可证，并完成桌面端、Web 客户端、移动端包构建与本地证书签名，覆盖安装至 `/Applications/Tavro.app` 并启动。

## 3. 没做完什么

- 悬浮弹窗卡片的真实鼠标悬停交互未在本机 Electron 窗口中录制自动化 E2E：当前已通过组件离屏渲染核验双环几何与深浅主题配色，悬停弹出与点击刷新可在已启动的 `/Applications/Tavro.app` 中直接体验。

## 4. 证据

以下单元测试、静态与类型检查、签名校验及深浅双主题组件截图验证了续跑判定、双环绘制与安装包完整性。单元测试证明未开回合手动停止会返回可续跑标记；离屏截图展示深浅双主题下 Codex（健康双绿环）、Claude（外环警戒黄 + 内环绿）与 Antigravity（外环红 + 内环耗尽满红环）的圆环层次。

- 单元测试：`src/shared/native-chat/transcript/continuation/native-chat-paused-turn.test.ts` 共 5 项测试全部通过；`src/main/rate-limits/service/` 4 个测试文件共 15 项测试全部通过。
- 静态与类型检查：`oxlint` 检查 8 个改动文件报 0 个警告、0 个错误；`pnpm tc:web` 与 `pnpm tc:node` 均以退出码 0 通过。
- 安装包签名校验：使用 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名并安装至 `/Applications/Tavro.app`，`codesign --verify --deep --strict /Applications/Tavro.app` 退出码 0，应用已正常启动。
- 深色主题双层圆环额度指示器截图：

![深色主题双层圆环额度](assets/2026-12-05-pause-continue-and-quota-rings/quota-rings-dark.png)

- 浅色主题双层圆环额度指示器截图：

![浅色主题双层圆环额度](assets/2026-12-05-pause-continue-and-quota-rings/quota-rings-light.png)

## 5. 用户怎么自己复核

在仓库根目录执行以下命令，可复现单元测试、类型检查与深浅主题双环截图。

```bash
npm_config_manage_package_manager_versions=false pnpm test src/shared/native-chat/transcript/continuation/native-chat-paused-turn.test.ts --maxWorkers=2
npm_config_manage_package_manager_versions=false pnpm tc:web
npm_config_manage_package_manager_versions=false pnpm tc:node
npm_config_manage_package_manager_versions=false pnpm fixtures:shot status-bar/usage/ProviderQuotaRingRail:railVertical
npm_config_manage_package_manager_versions=false pnpm fixtures:shot --theme light status-bar/usage/ProviderQuotaRingRail:railVertical
codesign --verify --deep --strict /Applications/Tavro.app
```

也可以直接打开已启动的 Tavro：在原生聊天中发送消息后立即点击暂停，确认右下角切换为“继续”播放按钮；在左侧设置图标上方查看贴边放大的 44px 供应商图标 + 双层圆环额度并鼠标悬浮查看剩余额度卡片；在侧边栏底部看板按钮左侧点击柱状图图标打开“使用量”，并确认右侧状态栏图标与“使用量 / 看板”图标处在同一水平线上。

## 6. 参考

- 暂停续跑修复与单测：`src/shared/native-chat/transcript/continuation/native-chat-paused-turn.ts`、`src/shared/native-chat/transcript/continuation/native-chat-paused-turn.test.ts`
- 双层圆环组件与样例：`src/renderer/src/components/status-bar/usage/ProviderQuotaRing.tsx`、`src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.tsx`、`src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.fixture.tsx`
- 布局挂载与底栏清理：`src/renderer/src/components/app-rail/AppRail.tsx`、`src/renderer/src/components/sidebar/chrome/SidebarToolbar.tsx`、`src/renderer/src/components/status-bar/StatusBarSurface.tsx`
- 右侧边栏源代码管理中文文案优化：`src/renderer/src/i18n/locales/zh.json` 将 Git 提交输入框占位符由“信息”调整为“提交信息”（`0d0a8359d3`）。
- 打包期 CLI 校验环境隔离：`config/scripts/runtime-verification/skills-cli/verify-skills-cli-runtime.cjs` 为 `runCli` 分配临时隔离 `HOME`，避免本机存在旧目录时阻断 `afterPack` 打包流程。
- 异步提问卡片与 Codex 额度容错修复：`NativeChatAsyncQuestionStrip.tsx` 改为默认完整展开、支持直接选中文本与一键复制；`NativeChatStructuredAsyncQuestion.tsx` 与 `NativeChatStructuredSession.tsx` 在异步提问条打开时自动以立即发送（`steer`）回复，避免误入排队；`codex-quota-protection.ts` 在 `wham/usage` 查询临时失败（`usageCheckFailed`）时放行发送，仅在确认达到保留阈值（`usageReserveReached`）时拦截。截图证据：`docs/reports/assets/2026-12-05-pause-continue-and-quota-rings/async-question-strip-copyable.png`。
- 右侧边栏最小宽度与自动收起：`right-sidebar-width.ts` 将最小宽度由 220px 提高至 300px 以保证底部状态栏图标完整显示，并新增 230px 拖拉折叠阈值与窗口过窄自动收起判定；`useSidebarResize.ts` 与 `RightSidebar.tsx` 支持拖拽超限或缩小窗口空间不足时自动关闭右侧边栏，避免挤压主视图。
- DeepSeek Harness 跨品牌模型切换、DSH Purge 紧凑状态卡片与手动停止续跑修复：`use-native-chat-model-browser.ts`、`NativeChatSessionOptionPopover.tsx` 与 `NativeChatModelRoutePicker.tsx` 为 `dsh` 会话开放跨品牌模型选择；`DshPurgeChip.tsx` 改为 `24rem` 紧凑状态卡片（展示宿主与插件计数摘要，详细路径默认折叠并去重公共前缀，配一键复制）；`native-chat-paused-turn.ts` 修复 `dispatchWasWithdrawn`（手动停止撤回的发送）未被识别为可续跑的问题，使“已手动停止”后正确显示继续播放按钮。
- Agent CLI 更新入口与定期检查：`AgentCliUpdateStatusSegment.tsx` 在底栏常驻下载图标入口，支持随时打开弹窗手动点击“检查更新”并一键更新（有新版本时自动高亮并显示数量角标）；`use-local-agent-cli-update-check.ts` 增加每小时定期后台轮询；`AgentCliUpdateButton.tsx` 在设置 > Agents 中同时支持 Homebrew / 手动安装型 CLI（如 `claude`、`codex`）的更新命令一键复制。
- 暂停与继续响应性能优化：`codex-quota-protection.ts` 将发送/继续前的同步额度校验等待上限收紧到 500ms（超时后转后台更新，不再阻塞发送）；`codex-quota-reserve.ts` 将额度缓存有效期提高至 60s、单次接口超时收紧至 3s；`codex-request-end-wait.ts` 与 `claude-request-end-wait.ts` 将停止宽限等待由 5s/3s 收紧至 1.5s，减少暂停转圈与继续等待时间。
- 未开回合手动停止后继续内容修复：`native-chat-paused-turn.ts` 新增 `nativeChatPausedContinueText`，并在 `use-native-chat-paused-continuation.ts` 接入：当用户消息在未送达模型前被手动停止（`stoppedBeforeStart` / `dispatchWasWithdrawn`）时，点击“继续”改为重新发送该条被撤回的用户消息原文，而不是发送通用的继续提示（避免模型去续跑更早之前的已完成任务）；若是在回合中途暂停，则仍发送通用续跑提示。
- 右下角底栏紧凑化防遮挡：`NativeChatResumeStatusSegment.tsx` 将宽文字条（如“1 个智能体恢复失败”）改为紧凑图标 + 数字徽章（完整说明移至悬浮提示），`CaffeinateStatusSegment.tsx` 改为咖啡图标 + 状态点，`StatusBarSurface.tsx` 将图标间距由 `gap-3` 收紧为 `gap-2`，确保 300px 最小宽度下全部图标完整显示、不再在右边缘被裁切。
- 手动“检查更新”即时响应修复：`agent-cli-updates.ts` 新增 `forceCheckAgentCliUpdates`（绕过打开弹窗的节流间隔），`AgentCliUpdateStatusSegment.tsx` 点击“检查更新 / 重新检查”时触发即时 RPC 检查并展示旋转加载反馈与上次检查时间。
- 纳入 Antigravity（`agy`）CLI 更新检查：`agent-cli-update.ts`、`agent-cli-latest-release.ts`、`agent-cli-update-agents.ts` 与 `agent-cli-product-name.ts` 将 `antigravity` 加入自动更新检查清单，复用 `AGY_MANAGED_CLI` 线上版本 manifest 查询并支持一键执行 `agy update`。
- 复刻 Codex 两段式自适应收缩/展开与右栏底栏专属显示：新增 `use-codex-responsive-sidebars.ts`，窗口缩窄时先自动收起右侧栏、继续缩窄再收起左侧栏，拉宽窗口时仅自动恢复被自适应收起的侧栏（带 24px 防抖迟滞，不覆盖用户手动关闭）；`Sidebar` 与 `RightSidebar` 均接入 200ms `ease-out` 宽度过渡动画及拖拉超限自动收起；`AppWorkspaceShell.tsx` 移除右侧栏关闭时的右下角悬浮底栏，底栏图标仅在右侧栏展开时随右侧栏底部一同显示。
- 窗口缩放与侧栏展开/收起帧率优化：`use-window-width.ts`、`right-sidebar-measured-width.ts` 与 `use-codex-responsive-sidebars.ts` 全部改为 `requestAnimationFrame` 合帧并去除强制同步布局（`contentRect.width`）；窗口实时缩放期间通过 `html[data-window-resizing]` 瞬时关闭侧栏宽度过渡动画，避免 CSS 动画与窗口拖拽打架；`RightSidebar.tsx` 保持面板常驻挂载（关闭时仅设 `inert` + `width: 0` 裁剪）且内部内容锁定 `minWidth` 与 `contain: layout style`，消除开关瞬间重挂载和逐帧回流卡顿。
- 左侧双环额度图标精修（方案 A）：`ProviderQuotaRing.tsx` 与 `ProviderQuotaRingRail.tsx` 将垂直侧栏双环设为 `36px` 整数容器并采用 `120×120` 超采样 `viewBox` + `shapeRendering="geometricPrecision"`（外环精确 `2.0px`、内环 `1.6px`），中心图标对齐整数 `16px` 像素栅格以消除发虚与锯齿感，已重新截取深浅双主题离屏验收图并替换上方证据图。
- 复用来源登记：`docs/source-provenance.md`
