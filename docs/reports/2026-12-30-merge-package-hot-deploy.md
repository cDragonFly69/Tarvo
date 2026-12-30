# 全分支合并、签名打包热部署与旧构建产物清理报告

2026-12-30 完成本地分支合并与对齐、macOS `arm64` 签名打包、`/Applications/Tavro.app` 原子热部署，以及本地旧构建产物清理。

## 分支盘点与合并

盘点全部本地分支与工作树后，确认近期 12 月 28 日至 30 日的功能与修复分支（含 `bot-ui-v2`、`feat-network-sidebar-redesign`、`profile-route-env`、`feat-minimal-left-sidebar`、`simplify-chrome`、`remove-shield`、`fix-strict-proxy-leaks`、`feat-async-main-fs`、`feat-claude-stability-p2`、`feat-claude-jump-hard-cut`、`feat-ui-declutter-footer`、`feat-kettu-session-delete-and-network-polish` 等）均已进入当前主线，此前唯一未合入的近期文档归档分支已一并合入。

- 已合入未并分支：`cDragonFly69/port-main-leftovers`（`3157f0927`，纯文档与历史报告归档，无冲突合并为 `fccc4a53b`）。
- 集成分支对齐：`cDragonFly69/rust-all-fixes-and-perf-integration` 已从 `681a8c9fc` 快进至统一提交，工作树保持干净。
- 未改动项：`cDragonFly69/fix-account-popover-single-scroll-header`（12 月 17 日）已被现有 `collapsedProviders` 方案取代；`dsh-purge` 相关改动已在当前主线中；12 月 12 日至 20 日的历史 Rust 重构快照分支与存在未提交改动的 `/Users/dragonfly/codeproject/Tavro`（`tavro-main`）保持不动，未覆盖任何未提交文件。

## 打包、签名与热部署验收

在集成分支工作树基于统一提交 `fccc4a53b` 完成全量桌面资产、CLI、Web/Mobile、Rust 运行时与本机 `arm64` Swift 辅助程序编译，通过 `electron-builder --mac --dir` 使用固定开发证书签名，并以 `ditto` 加原子重命名热部署至 `/Applications/Tavro.app`（替换前先验证临时包签名，不强杀当前运行中的 Tavro 会话）。

- 安装版本：`1.4.265-local.1798632481853.d3705de00496`（含右侧边栏恢复常显「网络」`f0d972336`、左下角齿轮直达设置与工具项归入账号菜单 `e70fda01e`、两阶段重启提示（先仅弹白黑「重启 / 稍后」卡片，点「稍后」后再切换底部黄色提醒条，点黄条「重启」重新唤起卡片）及外部设置齿轮黄点与设置页内部「通用」导航、首屏顶部「下载与更新」行/重启条、「关于」标题和头像菜单黄点一一对应 `d3705de00`）。
- 签名校验：`codesign --verify --deep --strict /Applications/Tavro.app` 通过，`Identifier=com.stablyai.tavro`，`TeamIdentifier=GLW4LC32UW`，证书 `Apple Development: 8615085084938 (AMS33SRKPH)`，内置 CLI `tavro --version` 返回 `1.4.265-local.1798632481853.d3705de00496`。
- 界面回归验收：右侧边栏「网络」常显（4 套 19 项单测）、左下角齿轮直达、账号菜单收口、两阶段重启卡片转黄条及设置页内外黄点对应（4 套 38 项单测：`SidebarTavroAccountMenu.test.tsx`、`SidebarAccountSwitcher.test.tsx`、`SettingsHomeTop.test.tsx`、`workbench-render-smoke.test.tsx`）连同 `tc:web`、`oxlint --deny-warnings`、`oxfmt --check`、变更质量门禁（0 项新增告警）与 `verify:localization-coverage` 全部通过。
- 图标与主程序校验：包内 `icon.icns` SHA-256 为 `79cb16f702e6fef9ef6499d896c877a3269d5b560fe9c87c39fe84441ebcea90`，菜单栏模板图 SHA-256 为 `1e7365c8f1a88f6554380b806c250ba735dbc692370bab99d32dedc4fd`，与 `assets/brand/` 源文件逐字节一致；主程序 `Contents/MacOS/Tavro` SHA-256 为 `0f75d586a4d14c98e0f1d597cf6e548f7831f7034f6de18e0fada63fd98b7c51`。
- 实机隐藏冒烟：使用 `TAVRO_BACKGROUND_LAUNCH=1` 与 `build-scratch.mjs` 隔离数据目录启动已安装的 `/Applications/Tavro.app/Contents/MacOS/Tavro`，存活 6 秒后正常退出，包内 CLI `tavro --version` 返回 `1.4.265-local.1798629385193.fccc4a53b11b`。

## 旧构建产物清理

本次共释放约 10.3 GB 本地构建产物空间，未触碰用户数据、`.dravion/legacy-local-state/` 或其他会话工作树。

- 清理 `rust-all-fixes-and-perf-integration/dist/` 中 12 月 27 日至 29 日遗留的 10 组本地 `.zip`、`.dmg`、`.blockmap` 旧包（约 7.9 GB）以及本次热部署完成后的临时打包目录（约 1.6 GB）。
- 清理 `feat-ui-declutter-footer/out/`（241 MB）及集成分支 `out/` 下的中间编译目录（`main`、`renderer`、`web`、`mobile-web`、`preload`、`cli`、`relay`、`shared`、`tavrod-prebuild-work`，约 600 MB），保留可复用的离线下载缓存（`node-runtime-cache`、`tavrod-template`、`ripgrep`）。
- 本次冒烟测试使用的 `build-scratch` 临时目录已通过 `build-scratch.mjs clean --apply` 自动回收。

重启正在运行的 Tavro（`Cmd+Q` 后重新打开）即可立即生效全部新图标、Tbots 方案 D 徽章与最新合入改动。
