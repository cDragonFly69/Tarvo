# 设置页信息架构大瘦身与重新归类报告

日期：2026-12-17
范围：设置页导航从零散 Tab 收敛为 5 个分组、15 个核心入口，清理「通用」页重复与非设置杂项，并完成审查提出的 2 项 P1 与 2 项 P2 加固
结论：设置页新架构、旧入口兼容与 Cmd+J 跳转加固均已完成并通过定向测试、Web 类型检查与 lint，可在独立分支上审阅。

## 1. 一句话结论

设置页侧边栏现在按 4 个功能分组加底部项目列表展示 15 个核心入口，旧的 26 个零散入口和深链全部自动重定向到新页面与对应子区锚点，不会白屏。新的「网络与代理」一级入口已接入现有代理组件，「通用」页移除了重复的账号登录卡片、工作区看板和定位当前工作区操作，并把入门清单收成页面底部链接。改动已本地提交在当前分支，未推送、未打包、未改动系统应用。

## 2. 做完了什么

**侧边栏收敛为 5 个分组和 15 个核心入口。** 常规分组包含通用、外观与通知、聊天与输入、快捷键；智能体与 AI 分组包含智能体、AI 提供商账户、MCP 与插件、Bots 与自动化；开发与连接分组包含网络与代理、Git 与工作区、终端、远程主机、集成与任务源；账号与系统分组包含 Tavro 账号与用量、隐私与高级；底部保留项目设置。每个合并页把原页面作为子区块或可折叠分区呈现，原有能力没有删减。布局定义在 `src/renderer/src/components/settings/navigation/settings-ia-layout.ts`，导航聚合在 `src/renderer/src/components/settings/navigation/settings-navigation-ia-sections.ts`，页面组合在 `src/renderer/src/components/settings/page/settings-merged-pane.tsx` 与 `src/renderer/src/components/settings/page/settings-ia-*-section-renderers.tsx`。

**旧 sectionId 与深链全部自动重定向。** `notifications`、`floating-workspace`、`input`、`orchestration`、`computer-use`、`voice`、`session-history`、`plugins`、`automations`、`workspace-cleanup`、`quick-commands`、`servers`、`tasks`、`linear`、`stats`、`artifacts`、`share-skills`、`shared-links`、`developer-permissions`、`privacy`、`experimental`、`mobile`、`browser`、`mobile-emulator`、`dev` 以及 `setup-guide` 都有统一映射，跳转时定位到合并页里的对应子区锚点。`setup-guide` 重定向到「通用」页的入门清单子页，入口改为「通用」页底部的「入门清单」链接，侧边栏最顶部的常驻行已移除。实现位于 `src/renderer/src/components/settings/navigation/settings-navigation-foundations.ts` 和 `src/renderer/src/components/settings/page/use-settings-page-effects.ts`。

**「通用」页去掉了重复与不属于设置的入口。** 页面顶部不再显示重复的 Tavro 账号登录卡片，快捷入口只保留插件与扩展、下载与更新中心、隐私与本地诊断，移除了工作区看板与定位当前工作区两行主界面操作。改动位于 `src/renderer/src/components/settings/general/SettingsHomeTop.tsx` 与 `src/renderer/src/components/settings/general/GeneralPane.tsx`。

**「网络与代理」成为一级入口。** 原藏在「高级」里的网络代理与托管网络设置，以及「应用内通过代理直下 CLI」组合到新页面，复用了 `AdvancedNetworkSettingsSection`、`ManagedNetworkSettingsSection` 和 `ProxyCliInstallSection`，没有重写代理底层逻辑，方便后续结构化代理表格分支合入。页面渲染在 `src/renderer/src/components/settings/page/settings-ia-connection-section-renderers.tsx`。

**搜索与文案同步完成。** 顶部 `/` 设置搜索保留对「语音」「快捷命令」「SSH」「工作区清理」「网络代理」「统计」「macOS 权限」「实验性」等旧关键词的命中，点击结果直达新页面或对应子区。11 个 locale 文件都补充了 `settings.ia` 与 `settings.quickEntries` 共 54 个新键；`zh.json` 把「代理」改为「智能体」，把旧「初始设置」改为「常规」，会话搜索标题改为「会话搜索」。`en-runtime-required.json` 已补齐新键并保留原有分支条目。

**审查提出的 P1 与 P2 已一次性修复。** Cmd+J 打开 `plugins` 时不再把 `plugins` 当成 MCP Server ID 打开空白子页，打开 `automations` 时也不再生成不存在的 `bot-automations`，两者分别定位到「MCP 与插件」的插件区和「Bots 与自动化」的自动化区；只有真实的 bot 页面才继续走 `bot-<id>`。Cmd+J 现在把旧子区别名（`dictation`、`phone`、`telemetry`、`usage` 等）挂到对应子区结果上，同时主项自身不再重复产出带 `targetSectionId` 的结果。合并入口的安装状态改为按 `needs-attention` 高于 `update-available` 高于 `installed` 高于 `checking` 高于 `install` 聚合，并删除了重复的架构边界注释。

## 3. 没做完什么

**没有在打包后的 Electron 窗口里逐项点击验收。** 当前验证覆盖了 22 个设置测试文件、真实组件离屏截图、类型检查与静态检查，没有启动打包应用做端到端点击，也没有连接真实代理服务器测试下载。需要你在审阅后自行重启应用并按常用路径点一遍。

**全量本地化校验脚本仍有 4 组既有冲突。** 运行 `config/scripts/localization/catalog-validation/verify-localization-catalog.mjs` 会因 `appRail.updates.availableHint`、`sidebar.cardSlot.needsYou`、`bots.chats.unread`、`t3Usage.openOverview` 在多个既有调用点使用了不同英文 fallback 而退出 1；这 4 组在本次改动前就已存在，本分支未触碰。本次新增的 54 个键已在 11 个 locale 中 100% 存在，`en-runtime-required` 校验通过。如果你要求全量校验也退出 0，需要另开改动拆分这 4 个复用键。

## 4. 证据

### 测试

在最终代码上复跑设置目录下全部 Vitest，22 个文件 124 项测试全部通过，耗时约 7 秒。其中新增了导航布局、中文搜索命中、旧 sectionId 重定向、合并页渲染、「通用」页去冗余、Cmd+J 的 `plugins` 与 `automations` 跳转、旧别名命中、一级入口结果去重以及安装状态优先级聚合用例。

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:$PATH"
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-settings-ia-consolidation
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/settings --maxWorkers=2
```

完整输出在 `docs/reports/assets/2026-12-17-settings-ia-consolidation/tests.txt`。

### 类型、格式与静态检查

Web 类型检查退出 0，分支内 35 个改动代码文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`，`en-runtime-required` 校验退出 0，`focus-read` ratchet 通过（782 处读取，基线删除已消失的侧边栏 1 处读取）。新增 54 个键在 11 个 locale 中均为 54/54 存在，且通过了本地化术语表与通用词检查。

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:$PATH"
node node_modules/typescript/bin/tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
git status --short | awk '{print $2}' | grep -E '\.(ts|tsx)$' | xargs node_modules/.bin/oxfmt --check
git status --short | awk '{print $2}' | grep -E '\.(ts|tsx)$' | xargs node_modules/.bin/oxlint --deny-warnings
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
node config/scripts/static-analysis/ratchets/renderer-state/check-focus-read-ratchet.mjs
```

输出摘要见 `docs/reports/assets/2026-12-17-settings-ia-consolidation/gates.txt` 与 `docs/reports/assets/2026-12-17-settings-ia-consolidation/web-tsc.txt`。

### 截图

截图由组件 fixture 在无头 Chromium 中渲染真实组件得到：实际调用 `SettingsSidebar`、`GeneralPane` 与 `NetworkProxySettingsPanel`，使用中文界面与 1152px 宽视口，分别截取浅色与深色主题。它证明侧边栏分组与 15 个入口、干净的通用页首屏、以及网络与代理新一级入口的排版与文案；不证明真实 Electron 窗口、真实 IPC 数据或所有合并页的滚动行为。

![通用页浅色主题](assets/2026-12-17-settings-ia-consolidation/general-light.png)

![通用页深色主题](assets/2026-12-17-settings-ia-consolidation/general-dark.png)

![网络与代理浅色主题](assets/2026-12-17-settings-ia-consolidation/network-proxy-light.png)

![网络与代理深色主题](assets/2026-12-17-settings-ia-consolidation/network-proxy-dark.png)

截图采集输出在 `docs/reports/assets/2026-12-17-settings-ia-consolidation/fixtures-shot.txt`，fixture 源码在 `src/renderer/src/components/settings/settings-ia.fixture.tsx`。

## 5. 需要你决定的问题

**是否要把既有 4 组本地化 fallback 冲突一并修掉。** 全量本地化校验脚本目前因这 4 组旧键退出 1，不在本次设置页改动的范围内。选项是另开一次小改动为不同语义拆分新键，或者保持现状、只以 `en-runtime-required` 与覆盖率作为本类改动的校验口径；我倾向另开小改动处理，避免与本次设置页 diff 混在一起。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核新入口布局、旧 sectionId 兼容测试、中文搜索命中、类型与格式检查以及双主题截图。

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:$PATH"
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-settings-ia-consolidation
git log --oneline -3
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/settings/navigation/settings-ia-layout.test.ts \
  src/renderer/src/components/settings/navigation/settings-ia-navigation.test.ts \
  src/renderer/src/components/settings/page/settings-merged-pane.test.tsx \
  src/renderer/src/components/settings/general/SettingsHomeTop.test.tsx --maxWorkers=1
TAVRO_BACKGROUND_LAUNCH=1 node config/scripts/component-fixtures/fixtures-shot.mjs settings/settings-ia --theme both
```

## 7. 参考

- 组件 fixture 说明：`docs/agents-md-refs/component-fixtures.md`
- 呈现规范：`docs/reporting.md`
- 设置页实现目录：`src/renderer/src/components/settings/`
- 本次新增测试：`src/renderer/src/components/settings/navigation/settings-ia-layout.test.ts`、`src/renderer/src/components/settings/navigation/settings-ia-navigation.test.ts`、`src/renderer/src/components/settings/page/settings-merged-pane.test.tsx`

---

代码、测试、截图与报告已本地提交到分支 `cDragonFly69/feat-settings-ia-consolidation`，未推送、未打包，也未修改 `/Applications/Tavro.app`。
