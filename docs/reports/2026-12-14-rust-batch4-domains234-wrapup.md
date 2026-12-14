# RUST-03 第四批统一合入与收口报告（域 2 + 域 3 + 域 4）

日期：2026-12-14
集成分支：`cDragonFly69/rust-batch4-domains234`（基于 `cDragonFly69/rust-batch3-wrapup` `65447911c`）
状态：域 2（2.1–2.6）、域 3（3.1–3.3）、域 4（4.1–4.3）已在本机 macOS arm64 收口，并完成 6 道门禁验收

## 1. 合入范围与防回归核对

本次在隔离工作区 `cDragonFly69/rust-batch4-domains234` 中，以 `cDragonFly69/rust-batch3-wrapup` 的 `65447911c` 为基线，按顺序将三条已完成本机收口的分支以 `git merge --no-ff` 无损合入。三次合并均零冲突，三条分支触及的文件互不重叠，各自的功能实现、测试与实验报告均完整保留；全程未向远端推送，未触碰 `/Users/dragonfly/codeproject/Tavro` 主工作区，也未修改域 10（`tavro-desktop`）代码。

- `cDragonFly69/rust-26-usage-e2e`（合并提交 `d90b4faca`）：域 2.5c.1 Antigravity 外部库性能收口与域 2.6 五家整链端到端验收，并修复 Muse 扫描器缺失二进制静默降级缺陷。
- `cDragonFly69/rust-33-knowledge-clients`（合并提交 `f94cee19f`）：域 3.2 YAML 集合标签/复杂对象键/JS 数值精度与跨平台路径语义补齐，域 3.3 三家真实客户端 MCP 接入与多客户端回归套件。
- `cDragonFly69/rust-43-history-closure`（合并提交 `78b713870`）：域 4.3 全 8 个 provider 损坏输入恢复、Journal 断电游标恢复与跨平台/远程/移动端分页契约，并修复 OpenCode SQLite 损坏行整表崩溃缺陷。

对照 [bug-checklist.md](../bug-checklist.md) 复核后，既有防回归约束在集成态下保持有效：五家用量提供方在 `tavro-rust` 二进制缺失时均 fail-closed 显式报错，不会静默降级或返回空结果（`BUG-006`、`BUG-021`）；Rust 侧解析 SQLite 与 JSONL 外部数据时保留 lossy UTF-8 与宽容时间戳处理，单行损坏不阻断同库其余记录（`BUG-006`、`BUG-022`）；知识库 YAML 标签、复杂键与路径边界继续显式拒绝非 JSON YAML 1.1 扩展标签与符号链接越界，且所有路径授权仍严格区分可信根与待审计目标（`BUG-010`）。

## 2. Bug 清单登记与 RUST-03 状态更新

本轮在 [bug-checklist.md](../bug-checklist.md) 第五节「Rust 迁移边界与兼容性」顺延登记两项真实缺陷，均包含现象、根因、修复方案、回归测试与重构注意事项。

- `BUG-021`：`src/main/muse-usage/scanner.ts` 的 `catch` 分支仅凭 `error.code` 判断日志文件是否消失，把缺失 `tavro-rust` 二进制触发的 `spawn ENOENT` 一并吞掉，导致 Muse 用量刷新静默返回空结果。修复后同时校验 `syscall`（排除 `spawn*`）与 `path`（必须为空或等于当前日志文件路径），其余错误一律显式抛出，并由 `src/main/usage/usage-full-chain-e2e.test.ts` 覆盖五家二进制缺失 fail-closed。
- `BUG-022`：`native/tavro-rust/crates/tavro-history/src/opencode_history.rs` 直接对 SQLite 行执行 `row.get::<_, String/i64>`，遇到非法 UTF-8 的 `TEXT`/`BLOB` 或 `NULL`/浮点时间戳时整表查询失败。修复后新增 `opt_lossy_string`、`lossy_string_or_empty` 与 `opt_i64_or_zero` 统一做 lossy 解码与数值兜底，并由 `native/tavro-rust/crates/tavro-history/tests/domain4_3_corrupt_recovery.rs` 与 `src/main/native-chat/transcript-decoding/rust-domain4-3-closure.test.ts` 覆盖损坏恢复。

[RUST-03.md](../milestones/RUST-03.md) 已按实测事实更新域 2、3、4 的表格状态并勾选 `2.5c.1`、`2.6`、`3.2`、`3.3`、`4.3`。更新中明确标注了环境边界：Windows/Linux 实机文件系统、远程 SSH 主机、移动端设备以及 Electron 整应用进程树（含 Chromium 渲染/GPU 进程）未在实机覆盖，相关跨平台语义目前由 Rust 单测与 Vitest 契约用例覆盖，完整桌面与三平台验收归域 10 后续执行。

## 3. 6 道门禁实测结果

所有门禁均在合并与文档更新完成后的最终代码状态下执行。运行环境为本机 macOS arm64，工具链为 `cargo 1.100.1`、Node `v26.12.1`（当前主机未安装独立 Node 24 二进制，与三条分支收口报告口径一致），release 二进制路径为 `native/tavro-rust/.build/darwin-arm64/tavro-rust`。

| 门禁项 | 执行命令 | 实测结果 |
| :--- | :--- | :--- |
| Rust Clippy | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` | 0 warnings / 0 errors |
| Rust 全工作区测试 | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` | 42 个测试套件 323/323 通过，0 失败 |
| Release 构建与能力声明 | `node config/scripts/native-build/build-rust-runtime.mjs` + `tavro-rust capabilities` | 构建通过；SHA-256 `e7b940beb1bd07bbc275bdaccf98aac1f088cc4e835cf7f49c13119b56407138`；90 项唯一能力（含 `usage.*` 17、`history.*` 10、`knowledge.*` 6、`memory.*` 1、`tools.*` 6、`remote.*` 19） |
| Node TS 类型检查 | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` | 0 errors |
| TS 格式与 Lint 检查 | `oxfmt --check` + `oxlint`（7 个合并 TS 文件及 2 个新增 `.mjs` 基准脚本） | 0 warnings / 0 errors |
| 域 2 + 域 3 + 域 4 真实二进制 Vitest 回归 | `TAVRO_BACKGROUND_LAUNCH=1 TAVRO_RUST_RUNTIME_PATH=... vitest run --config config/vitest.config.ts --maxWorkers=2` | 域 2：16/16 文件、52/52 用例；域 3：2/2 文件、8/8 用例；域 4：12/12 文件、48/48 用例；合计 30/30 文件、108/108 用例全部通过 |

完整命令输出与逐项结果留存在 [verification.json](assets/2026-12-14-rust-batch4-domains234-wrapup/verification.json)。

## 4. 环境边界与遗留范围

本轮收口覆盖 macOS arm64 本机上的 Node 宿主、worker、真实 release `tavro-rust` 二进制与渲染层视图模型/协议契约，以下边界未被本轮实机覆盖，不能据此宣称完成：Windows/Linux 实机文件系统与安装包、真实远程 SSH 主机、移动端设备实机运行、Electron 打包应用的整进程树 RSS（含 Chromium 渲染与 GPU 进程）以及完整桌面 UI 端到端流程。这些剩余验收归属域 10；本轮未推送任何提交到远端。
