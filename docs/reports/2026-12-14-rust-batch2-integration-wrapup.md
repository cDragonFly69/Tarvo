# 第二批 Rust 迁移统一合入与收口验收报告（2026-12-14）

本报告记录在隔离工作区分支 `cDragonFly69/rust-batch2-wrapup`（基于 `cDragonFly69/rust-main-integration` `abf245991`）上完成的第二批 Rust 迁移统一合入、冲突无损整合、文档收口与全量真机回归验收结果。所有操作均未触碰主工作区 `/Users/dragonfly/codeproject/Tavro`，也未向远端推送。

## 合入分支清单

本批按顺序采用 `--no-ff` 策略合入 6 条独立领域分支，完整收口域 5、域 6、域 7，推进域 8（8.1–8.4）与域 9（9.1–9.3），并合入 Codex 启动与 HTTP 403 两项生产修复。

| 序号 | 源分支 | 源分支 HEAD | 合并提交 | 覆盖范围 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `cDragonFly69/rust-52-files-search-v2` | `909316ec9` | `20c017a0a` | 域 5.2、域 5.3 与 worktree 符号链接逃逸修复（域 5 收口） |
| 2 | `cDragonFly69/rust-65-closure` | `af39c6ad4` | `743b04837` | 域 6.3、域 6.4、域 6.5（域 6 收口） |
| 3 | `cDragonFly69/rust-75-stream-errors` | `de4aabefd` | `ded2eacb6` | 域 7.1–7.5 模型、额度、账号、协议与流式错误（域 7 收口） |
| 4 | `cDragonFly69/rust-84-automation-rules` | `6f04d9bd1` | `f623a8b6b` | 域 8.1–8.4 工具策略、清单/MCP、Bot 投影与自动化规则（`tavro-tools`） |
| 5 | `cDragonFly69/rust-93-reconnect-mux` | `6397053a3` | `5112c8a27` | 域 9.1–9.3 远程路由、SSH 协议与重连多路复用调度（`tavro-remote`） |
| 6 | `cDragonFly69/rust-fix-codex-403`（含 `rust-fix-codex-startup` `ca11fed0e`） | `3b8577823` | `28d5cc7dc` | Codex 冷启动 `config/read` 超时 Rust 重构与 HTTP 403 `codex_cli_rs` 修复 |

## 冲突解决与一致性核对

合入过程中共有 5 处结构性冲突及 1 处 TS 自动合并文件，均已逐行核对并无损保留全部变更。

- `native/tavro-rust/Cargo.toml` 与 `Cargo.lock`：保留全部 8 个工作区成员 crate（`tavro-usage`、`tavro-knowledge`、`tavro-history`、`tavro-workspace`、`tavro-runtime`、`tavro-tools`、`tavro-remote`、`tavro-cli`），工作区编译与依赖锁文件一致。
- `native/tavro-rust/crates/tavro-cli/Cargo.toml` 与 `src/main.rs`：保留全部子命令（含 `runtime-daemon-lifecycle`、`runtime-admission`、`runtime-process-host`、`runtime-codex-startup`、`tools-policy-ops`、`remote-routing`、`remote-ssh-config`、`remote-ssh-protocol`、`remote-ssh-scheduler`、`remote-wsl-path` 等）及 80 项无重复 `implemented` 能力字符串。
- `native/tavro-rust/crates/tavro-runtime/src/lib.rs`：合并保留域 6.3–6.5 与 `codex_startup`、`codex_startup_protocol` 全部模块及公开导出。
- `docs/bug-checklist.md`：无损保留 3 条新增缺陷记录，并顺延整理编号为 `BUG-010`（worktree 二次校验符号链接逃逸）、`BUG-011`（Codex 冷启动 `config/read` 3 秒超时）、`BUG-012`（Codex HTTP 403 `clientInfo.name`），全文编号唯一且连续。
- `src/main/rate-limits/providers/codex/codex-rpc-rate-limit-probe.ts`：复核自动合并结果，同时保留域 7.2 的 Rust 额度聚合映射与 `BUG-012` 的 `CODEX_OFFICIAL_CLIENT_INFO` 握手标识。

## 发布产物与能力统计

通过标准构建脚本 `node config/scripts/native-build/build-rust-runtime.mjs` 完成 macOS `arm64` release 二进制构建，实测能力输出无重复且与子命令一一对应。

- 发布二进制路径：`native/tavro-rust/.build/darwin-arm64/tavro-rust`
- 二进制 SHA-256：`47e884fbfefb21be62802feb27d0f049f376aa5b411e6aca42e9252f6c1f2cce`
- `tavro-rust capabilities` 总数：80 项（去重后 80 项，无重复或遗漏），覆盖 `usage.*`、`models.*`、`accounts.*`、`provider.*`、`stream.*`、`history.*`、`search.*`、`workspace.*`、`runtime.*`、`tools.*`、`remote.*`、`knowledge.*`、`mcp.stdio` 与 `memory.explicit-text-read`。

## 全量验证门禁结果

在合并与冲突收口完成后，依次执行 6 项全量验证门禁，全部一次通过且无跳过项。

| 门禁项 | 执行命令 | 实测结果 |
| :--- | :--- | :--- |
| Rust Clippy | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` | 通过，零告警（4.34s） |
| Rust 全工作区测试 | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` | 通过，284/284 全部通过，0 失败，0 忽略（35s） |
| Rust Release 构建与能力校验 | `node config/scripts/native-build/build-rust-runtime.mjs` + `tavro-rust capabilities` | 通过，SHA-256 `47e884fbfefb...c1f2cce`，80/80 唯一能力 |
| Node TypeScript 类型检查 | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` | 通过，零错误（41s） |
| 格式与 Lint 检查 | `./node_modules/.bin/oxfmt --check` + `./node_modules/.bin/oxlint`（`abf245991..HEAD` 全部 137 个 TS 文件） | 通过，0 格式问题、0 警告、0 错误 |
| Vitest 真实二进制回归测试 | `TAVRO_RUST_RUNTIME_PATH=... ./node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2`（27 个测试文件） | 通过，27/27 文件、132/132 用例全部通过（18.34s） |

Vitest 27 个测试文件完整覆盖：

- 域 5.2/5.3 与符号链接安全：`filesystem-files-search-52.test.ts`、`filesystem-search-file-paths.test.ts`、`filesystem-file-io-53.test.ts`
- 域 6.1–6.5：`rust-runtime-exec.test.ts`、`rust-pty-scrollback.test.ts`、`rust-daemon-lifecycle.test.ts`、`rust-daemon-admission.test.ts`、`rust-process-host.test.ts`
- 域 7.1–7.5：`rust-quota-catalog-client.test.ts`、`rust-quota-aggregation.test.ts`、`rust-account-projection.test.ts`、`rust-provider-protocol.test.ts`、`rust-stream-errors.test.ts`
- 域 8.1–8.4：`rust-tools-policy-client.test.ts`、`plugin-content-safety.test.ts`、`plugin-manifest-file.test.ts`、`plugin-service-integrity.test.ts`、`mcp-host-list.test.ts`、`mcp-plugin-server-sync.test.ts`、`rust-bot-projection-client.test.ts`、`rust-automation-rules-client.test.ts`、`automation-wake-settle.test.ts`
- 域 9.1–9.3：`rust-remote-domain9.test.ts`、`rust-remote-domain9-2.test.ts`、`rust-remote-domain9-3.test.ts`
- Codex 启动与 HTTP 403 回归：`codex-startup-rust.test.ts`、`codex-route-thread-open.test.ts`

## 下批剩余清单

本批合入后，域 5、域 6、域 7 已全部收口，剩余项明确收拢至下一批推进与打包阶段。

- 域 8.5：自动化调度执行与跨重启恢复收口。
- 域 9.4–9.5：远程文件/终端/daemon 桥接异常恢复验收，以及移动端/Web 协议接入与跨平台实机验收。
- 后续打包与发布计划（域 10）：基于集成后的最新 `tavro-rust`（80 项能力）执行本地签名打包、包内二进制校验、独立 `tavrod` 降级路径复核及三平台安装包验收。
