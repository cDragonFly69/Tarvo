# RUST-03 域 10.2（系统集成规则、通知/托盘状态与 Windows/DPAPI 元数据）验收报告

日期：2026-12-14  
分支：`cDragonFly69/rust-102-desktop-system`（基于 `cDragonFly69/rust-101-desktop-split` 切出）  
范围：将桌面系统集成中的菜单/托盘状态归约、通知去重与 `needs_you` 高优直通判定、Windows 进程/命令行健康检查及 DPAPI 密文信封元数据核心迁入 `tavro-desktop`，保持 Electron/OS 原生壳层零交互回退。

## 1. 宿主边界与迁移范围

本阶段严格保持 Electron `Menu`、`Tray`、`Notification`、macOS AppKit 死键守护、ConPTY / Job Object 与 PowerShell `ProtectedData::Unprotect` 系统调用位于既有 TS/原生壳层，仅将纯确定性规则、状态归约、解析与错误分类迁入 `native/tavro-rust/crates/tavro-desktop`。所有新增结构均设置显式有界容量上限，避免无界增长触发 `BUG-001` 类故障。

| 业务域 | Rust 核心模块 | CLI 子命令与 Capabilities | TS 宿主桥接与接入点 |
| --- | --- | --- | --- |
| 菜单规则与快捷键冲突 | `tavro-desktop::menu_tray` | `desktop-menu-tray`（`desktop.menu-rules`） | `src/main/menu/rust-menu-tray-client.ts`、`src/main/menu/register-app-menu.ts` |
| 托盘徽章与注意力归约 | `tavro-desktop::menu_tray` | `desktop-menu-tray`（`desktop.tray-state`） | `src/main/menu/rust-menu-tray-client.ts`、`src/main/tray/system-tray.ts` |
| 通知去重、静默与 `needs_you` 直通 | `tavro-desktop::notification_policy` | `desktop-notification-policy`（`desktop.notification-policy`） | `src/main/notifications/rust-notification-policy-client.ts`、`notification-delivery-service.ts`、`macos-focus-state.ts`、`windows-focus-state.ts`、`desktop-away-state.ts` |
| Windows 进程与路径元数据 | `tavro-desktop::windows_metadata` | `desktop-windows-metadata`（`desktop.windows-metadata`） | `src/main/windows/rust-windows-metadata-client.ts`、`windows-process-table-cim-scan.ts`、`windows-process-identity-rows.ts`、`windows-command-line-recovery-health.ts`、`windows-command-paths.ts` |
| Windows DPAPI 信封与错误分类 | `tavro-desktop::windows_metadata` | `desktop-windows-metadata`（`desktop.dpapi-metadata`） | `src/main/windows/rust-windows-metadata-client.ts`、`src/main/windows-dpapi/chromium-local-state-key.ts`、`current-user-unprotect.ts` |

## 2. Rust 核心实现与防回归要点

本次未引入任何额外第三方重型依赖，仅复用 `tavro-desktop` 既有依赖（`serde`、`serde_json` 与 10.1 既有 base64 编解码能力），所有 NDJSON 请求均采用 `rename_all = "snake_case"` 与 `rename_all_fields = "camelCase"` 与 TS 宿主协议严格对齐。

- **菜单与托盘状态归约（`menu_tray.rs`）**：实现跨平台菜单可见性矩阵、退出快捷键与非 macOS Undo/Redo/Minimize 避让规则、`Check for Updates` 修饰键通道路由、外观开关默认开反转，以及上限 256 条的快捷键归一化冲突检测（覆盖重复绑定、macOS 保留的 `Option+Cmd+Q` 与非 macOS 终端冲突键 `Ctrl+M`/`Ctrl+Z`/`Ctrl+Y`）。托盘归约按 `needs_you` > `waiting_input` > `bell` > `unread` > `idle` 排序，徽章计数钳位至 9,999（`99+`），统一生成开发实例与注意力提示文本。
- **通知策略与 `BUG-004`/`BUG-017` 高优直通（`notification_policy.rs`）**：实现通知源开关门禁、焦点抑制、跨午夜静默时段（`quietHours`）、macOS `Assertions.json` 与 Windows Focus Assist 判定、桌面离开状态计算，以及上限 50 键的桌面/移动端防抖冷却表。对 `needs_you`、`permission-required`、`access` 等人工介入事件一律返回 `urgentNeedsYou: true`、`bypassCooldown: true`、`bypassQuietHours: true`、`bypassReadInterval: true` 与 `flushImmediately: true`，绕过冷却与静默抑制立即投递。
- **Windows 与 DPAPI 元数据核心（`windows_metadata.rs`）**：实现上限 32,768 行的 Windows CIM `Win32_Process` JSON 解析与身份行投影、命令行恢复健康度评估（`healthy`/`refused`/`self_missing`）、`System32` 路径标准化（兼容 `%SystemRoot%`/`%windir%` 与 `C:\Windows` 兜底），以及 Chromium `Local State` 的 `DPAPI`/`APPB` 密钥提取、Windows DPAPI `DATA_BLOB` 头部与标准 Provider GUID/主密钥版本解析、`CryptUnprotectData` 退出结果与错误分类。
- **零静默降级保障**：三个 TS 桥接客户端均通过 `@tavro/process-host` 的 `runProcessSync` 调用 `tavro-rust`；遇到二进制缺失、启动失败、超时、非零退出或非法 JSON 时，显式抛出 `MenuTrayRustUnavailableError`、`NotificationPolicyRustUnavailableError` 或 `WindowsMetadataRustUnavailableError`，禁止静默回退到旧 TS 实现。

## 3. 门禁验证结果

所有 6 道门禁均已在最终代码状态下全量通过：

1. `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过（零告警）。
2. `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全量通过（其中 `tavro-desktop` 共 20 项单元测试全部通过，含 10.1 的 9 项与 10.2 新增 11 项）。
3. `node config/scripts/native-build/build-rust-runtime.mjs`：成功构建 release `tavro-rust`（`native/tavro-rust/.build/darwin-arm64/tavro-rust`），`capabilities` 已同时注册 10.1 全部 3 项与 10.2 新增 5 项 `desktop.*` 能力。
4. `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过（零报错）。
5. `oxfmt --check` 与 `oxlint`：本批修改/新增全部 16 个 TS 文件零警告零报错。
6. Vitest 回归（`src/main/notifications/desktop-domain10-2-rust.test.ts`、`src/main/windows/`、`src/main/window/`、`src/main/updater/`）：17 个测试文件、66 项测试全量通过（另 1 个 Windows 专属 addon 测试文件在 macOS 下按 `describe.runIf(win32)` 跳过），覆盖全部新增能力、有界容量边界、BUG-004/017 `needs_you` 直通与缺失二进制显式报错。
