# RUST-03 第五批统一合入与集成验收报告（域 10.1–10.4a）

日期：2026-12-14
集成分支：`cDragonFly69/rust-batch5-all-domains`（基于 `cDragonFly69/rust-batch4-domains234` `2ec739e58`）
状态：域 1–9 与域 10.1–10.4a 全部 Rust 迁移成果已无损集成；域 10.4b 待验收，域 10 整域未完成

## 1. 合入范围与冲突处理

本次在隔离工作区中从 `cDragonFly69/rust-batch4-domains234` 切出新分支 `cDragonFly69/rust-batch5-all-domains`，原分支指针保持不动，按顺序以 `git merge --no-ff` 合入两条域 10 分支。全程未向远端推送，未触碰 `/Users/dragonfly/codeproject/Tavro` 主工作区。

- `cDragonFly69/rust-103-browser-code`（合并提交 `2ba5594a2`）：零冲突合入域 10.1 窗口状态与更新策略、域 10.2 系统集成规则及域 10.3 浏览器/密码保险库/Code Workbench 安全边界，新增 `tavro-desktop` crate。
- `cDragonFly69/rust-104a-updater-verify`（合并提交 `f3be85f05`）：仅在 `native/tavro-rust/crates/tavro-cli/src/main.rs` 出现三处注册入口冲突，分别位于子命令枚举、`capabilities` 列表与 `serve` 分发分支。解决时完整保留域 10.3 的 `DesktopBrowserPolicy`、`DesktopPasswordVault`、`DesktopCodeWorkbench` 与域 10.4a 的 `DesktopUpdaterVerify`，`native/tavro-rust/crates/tavro-desktop/src/lib.rs` 自动合并结果已同时包含 `browser_policy`、`password_vault`、`code_workbench` 与 `updater_verify` 模块及重导出。

合并后 release 二进制 `tavro-rust capabilities` 报告 103 项唯一能力，其中 `desktop.*` 13 项（10.1 3 项、10.2 5 项、10.3 4 项、10.4a 1 项），域 1–9 既有 90 项能力全部保留，无重复、无丢失。

## 2. 防回归核对与 RUST-03 更新

对照 [bug-checklist.md](../bug-checklist.md) 逐项核对 `BUG-001`–`BUG-022` 核心约束，集成态下保持有效。

- `BUG-001`：`tavro-desktop` 新增的菜单、通知冷却、Cookie 域名、密码条目、更新复验账本与请求行均设置显式上限，不引入无界增长；TS 侧复验账本上限 32 条。
- `BUG-004` / `BUG-017`：`notification_policy.rs` 对 `needs_you`、`permission-required`、`access` 返回 `urgentNeedsYou`、`bypassCooldown`、`bypassQuietHours`、`bypassReadInterval`、`flushImmediately`，真实二进制测试断言保留高优直通语义。
- `BUG-010` / `BUG-022`：文件授权与 SQLite 宽容解码代码未被本批改动，合并后全量 Rust 测试与域 4 抽样回归通过。
- `BUG-021`：域 10 全部新桥接客户端在 `tavro-rust` 缺失时显式抛出 `*RustUnavailableError`，四个域 10 专项测试均覆盖缺失二进制 fail-closed，无静默回退。
- 其余模型选择器、侧边栏、Bot 调度与 Codex 握手相关条目未触及对应代码，既有测试与约束保持原状。

[RUST-03.md](../milestones/RUST-03.md) 已补充「第十项的拆分」小节，勾选 10.1、10.2、10.3、10.4a 并如实保留 10.4b 为未勾选待验收项，包括 macOS/Windows/Linux 三平台安装包构建与签名、真实安装包升级流程以及 Electron 整应用进程树（含 Chromium 渲染/GPU）基线验收。总表第 10 行已更新为部分完成状态，明确整域未完成。

## 3. 6 道门禁实测结果

所有门禁均在合并与文档更新完成后的最终代码状态下执行。运行环境为本机 macOS arm64，工具链为 `cargo 1.100.1`、`rustc 1.100.1`、Node `v26.12.1`（当前主机未安装独立 Node 24 二进制，与既有批次报告口径一致），release 二进制路径为 `native/tavro-rust/.build/darwin-arm64/tavro-rust`。

| 门禁项 | 执行命令 | 实测结果 |
| :--- | :--- | :--- |
| Rust Clippy | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` | 0 warnings / 0 errors |
| Rust 全工作区测试 | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` | 44 个测试目标 359/359 通过，0 失败；其中 `tavro-desktop` 36 项（10.1 9 项、10.2 11 项、10.3 8 项、10.4a 8 项） |
| Release 构建与能力声明 | `node config/scripts/native-build/build-rust-runtime.mjs` + `tavro-rust capabilities` | 构建通过；SHA-256 `fa1fd229f1055611f0721afa141a4bcf25de6ce344e823b4658637c2db75b9d6`；103 项唯一能力（含 13 项 `desktop.*`） |
| Node TS 类型检查 | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` | 0 errors |
| TS 格式与 Lint 检查 | `oxfmt --check` + `oxlint`（本批合并涉及的 54 个变化 TS 文件） | 0 warnings / 0 errors |
| 真实二进制 Vitest 回归 | `TAVRO_BACKGROUND_LAUNCH=1 TAVRO_RUST_RUNTIME_PATH=... vitest run --config config/vitest.config.ts --maxWorkers=2` | 域 10 专项 4/4 文件 23/23 用例通过；域 10 目录回归 41 文件中 39 通过、1 个 Windows 专属文件跳过、未改动的 `code-server-process.test.ts` 3 项因隔离沙箱进程信号观察限制失败（改动前既有基线）；跨域 2/3/4/8/9 抽样 16/16 文件 62/62 用例通过 |

完整命令结果与能力清单留存在 [verification.json](assets/2026-12-14-rust-batch5-all-domains-integration/verification.json)。

## 4. 遗留与环境边界

域 10.4b 仍未执行，包括 macOS/Windows/Linux 三平台安装包构建与签名、真实安装包升级流程以及 Electron 整应用进程树基线验收；Windows/Linux 实机文件系统、真实远程主机与移动端设备同样未在本机实机覆盖。本轮仅在本地提交，未推送至远端。
