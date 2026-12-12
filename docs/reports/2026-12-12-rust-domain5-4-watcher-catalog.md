# RUST-03 域 5.4 文件监听与目录工作区编目 Rust 迁移报告

日期：2026-12-12。分支：`cDragonFly69/rust-parallel-agy`。范围：RUST-03 域 5 子项 `5.4`（文件监听辅助与目录工作区编目热路径迁入 Rust），不触碰 `5.2`、`5.3`、`5.5` 及非域 5 模块。

## 1. 一句话结论

文件监听辅助与目录工作区编目的文件探测、指纹计算、路径重写与事件元数据批处理已迁入 `tavro-workspace` 持久化 NDJSON 子进程并接入宿主生产入口。Rust 全工作区测试、Clippy、macOS arm64 release 构建、TypeScript 类型检查、Lint 与 8 文件 22 项 Vitest（含真实 `tavro-rust` E2E）均已通过。

## 2. 做完了什么

### 2.1 Rust 侧模块（`tavro-workspace` 与 `tavro-cli`）

在 `native/tavro-rust/crates/tavro-workspace/src/` 新增两个无外部新增依赖的纯 Rust 模块，并在 `tavro-cli` 注册对应子命令：

- `catalog_ops.rs`（子命令 `workspace-catalog-ops`）：实现 `read_repo_worktree_admin_fingerprint`（解析 `.git`/`commondir`、`HEAD` 与安全 ref 遍历、`packed-refs`、`reftable` 及多线程工作树目录状态）、`probe_worktree_paths`（有界并发与超时探测）、`read_git_marker_signature`、`find_project_same_realpath` 与 `collapse_worktree_rows`。
- `watcher_ops.rs`（子命令 `workspace-watcher-ops`）：实现 `RootPathRewriter`（NFC 归一化与 darwin/win32 大小写折叠重写）、`macos_protected_watch_exclusions`、`build_parcel_watcher_ignore_options`、`prepare_events_batch`（批量上限溢出判定与 8 线程并发目录 `stat`）与 `watcher_directory_identity`。

### 2.2 TypeScript 宿主接线与边界保留

宿主侧通过 `@tavro/process-host` 封装持久化 NDJSON 客户端 `RustNdjsonWorker`（`src/main/rust-runtime/rust-ndjson-worker.ts`），分别接入目录工作区编目与文件监听子进程：

- 目录工作区与 Git 升级：`rust-workspace-catalog-client.ts` 接入 `repo-worktree-admin-fingerprint.ts`、`local-worktree-path-presence.ts`、`project-realpath-identity.ts` 与 `folder-repo-git-upgrade.ts`（`readGitMarkerSignature`）；`Store` 读写与目录工作区一等公民模型保留在 TypeScript。
- 文件监听子进程：`rust-watcher-ops-client.ts` 接入 `parcel-watcher-event-delivery.ts`（`prepareWatcherProcessEvents`），并在 `parcel-watcher-child-launch.ts` 向子进程注入 `TAVRO_RUST_RUNTIME_PATH`；`@parcel/watcher` 子进程生命周期、金丝雀健康探测与网络卷浅监听回退原样保留。

## 3. 没做完什么

- `5.2`、`5.3`、`5.5` 未在本分支实施，分别由并行工作流负责。
- 本次实机验证在 macOS arm64 完成；Windows UNC/盘符与 Linux 路径逻辑仅通过单元测试覆盖，尚未在对应实机运行。
- 未运行全仓 `pnpm check:changed` 与桌面 UI 基准测试；仅验证了域 5.4 相关单测、真实二进制 E2E、`tc:node` 与 `oxfmt`/`oxlint`。

## 4. 证据

| 检查项                   | 结果                 | 命令与摘要                                                                                                                                                                                               |
| ------------------------ | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust Clippy              | 通过（0 警告）       | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --offline --locked --workspace --all-targets -j 2 -- -D warnings`                                                                             |
| Rust 全工作区单测        | 通过（0 失败）       | `cargo test --manifest-path native/tavro-rust/Cargo.toml --offline --locked --workspace -j 2 -- --test-threads=2`                                                                                        |
| macOS arm64 release 构建 | 通过                 | `node config/scripts/native-build/build-rust-runtime.mjs --force`；产物 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（SHA-256 `affbe62e6f69a2c36ce396fc5de49d73b0e7e70aa58eea54430d0909960a2d00`） |
| Node 类型检查            | 通过                 | `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json`                                                                             |
| 格式与 Lint              | 通过（0 警告/错误）  | `oxfmt` 与 `oxlint` 覆盖全部 11 个变更/新增 TS 文件                                                                                                                                                      |
| Vitest 专项与 E2E        | 8 文件 / 22 项全通过 | 含 `rust-workspace-catalog-client.test.ts`、`rust-watcher-ops-client.test.ts`（真实 `tavro-rust` E2E）及 `filesystem-search-file-paths.test.ts`（5.1 回归）                                              |

## 5. 参考

- 阶段清单：`docs/milestones/RUST-03.md`
- Rust 实现：`native/tavro-rust/crates/tavro-workspace/src/catalog_ops.rs`、`native/tavro-rust/crates/tavro-workspace/src/watcher_ops.rs`
- 宿主桥接：`src/main/rust-runtime/rust-ndjson-worker.ts`、`src/main/workspaces/catalog/rust-workspace-catalog-client.ts`、`src/main/ipc/filesystem/watcher-process/rust-watcher-ops-client.ts`
