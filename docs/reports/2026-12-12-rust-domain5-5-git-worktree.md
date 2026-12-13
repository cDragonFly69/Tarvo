# RUST-03 域 5.5 迁移报告：Git 状态流、输入戳与工作树生命周期

本轮在隔离工作区 `rust-55-git-worktree`（分支 `cDragonFly69/rust-55-git-worktree`）完成 `RUST-03` 域 5.5 的端到端 Rust 迁移与宿主接线。核心解析、工作树目录表解析、文件输入戳采样与索引锁等待内核已迁入 `tavro-workspace` 并通过 `tavro-rust workspace-git` 暴露给宿主进程；宿主侧保留 `GIT_OPTIONAL_LOCKS=0`、WSL/SSH 执行主机路由、并发准入分层与写操作串行化边界。未触碰域 5.1–5.4、域 4、域 6 及 `docs/milestones/RUST-03.md`。

## 迁入 Rust 的模块与 CLI 入口

我们在 `native/tavro-rust/crates/tavro-workspace` 新增以下独立 `git_*` 模块，并在 `tavro-cli` 注册 `workspace-git` 子命令与能力声明。

- `git_cquoted.rs`：实现 Git C-quoted 路径与锁原因解码，支持控制符转义及连续八进制 UTF-8 字节序列解码。
- `git_status.rs`：实现 `porcelain=v2 --branch` 增量/有界解析、未跟踪目录原位展开与截断判定，以及 `porcelain=v1` NUL 分隔记录解析。
- `git_worktree.rs`：实现 `git worktree list --porcelain` 与 `--porcelain -z` 块解析，保留 `isMainWorktree`、`locked`/`prunable` 原因与稀疏标记。
- `git_stamp.rs`：实现 `.git` 指针解析（`gitdir:` 与 `commondir`）、`HEAD` 符号引用安全校验、松散/打包引用戳、工作树 `mtime:ctime:size:ino` 输入戳以及 2 秒 `DIFF_STAMP_RACY_WRITE_MARGIN_MS` 边界。
- `git_index_lock.rs`：实现 `index.lock` 轮询等待（默认 50 ms 间隔、1000 ms 上限）与基于 `mtimeMs:ino` 的过期锁跳过缓存。
- `git_runner.rs` 与 `tavro-cli`：`serve_workspace_git` 以行分隔 JSON 协议服务上述操作，支持单次调用与持久长连接复用，并在 `capabilities` 输出中声明 `workspace.git-status-porcelain`、`workspace.git-diff-stamp`、`workspace.git-index-lock-wait`、`workspace.git-worktree-list`。

## TypeScript 宿主接线与保留边界

宿主侧新增 `src/main/git/rust-git-runtime.ts` 与 `src/main/git/rust-git-protocol.ts`，通过 `@tavro/process-host` 的 `spawnProcess` 管理 `tavro-rust workspace-git` 子进程，不留静默 JS fallback。

- `src/main/git/source-control/status/status-porcelain-stream.ts`：保留 `gitStreamStdout` 的 `GIT_OPTIONAL_LOCKS=0`、`admissionTier`、WSL/SSH 路由与行数上限早停，将流式输出与未跟踪目录展开交由 `parsePorcelainV2ViaRust` 解析。
- `src/main/git/source-control/status/status-index-lock-wait.ts`：通过 `resolveWorktreeHostPath` 转换宿主路径后交由 `waitForIndexLockReleaseViaRust` 执行等待。
- `src/main/git/source-control/input-stamps/worktree-diff-stamp.ts`：将 `readWorktreeDiffStamp`、`readWorktreePathsDiffStamp`、`readHostFilesStamp` 切至 Rust 采样，保留 2 秒 racy-write 与时钟偏移判定函数；`readFileStampComponent` 保留供 `commit-pair-cache.ts` 复用。
- `src/main/git/worktrees/catalog/worktree-list-reader.ts`：保留 `gitExecFileAsync` 与能力探测回退，将 `--porcelain -z` 与 `--porcelain` 输出解析切至 `parseWorktreeListViaRust`。

## 验证结果

所有 Rust、Release 构建、TypeScript 类型检查、代码风格检查与真实二进制 E2E/一致性测试均已通过。

- `cargo clippy --workspace --all-targets -- -D warnings`：通过，0 警告。
- `cargo test --workspace`：全工作区测试通过（含 `tavro-workspace` 13 项，其中新增 6 项 `git_*` 单元测试）。
- `node config/scripts/native-build/build-rust-runtime.mjs --force`：macOS `darwin-arm64` release 二进制构建通过，SHA-256 为 `04451ccf5353cc0dde20f189b88003a743c7914c649cb8281a6287d72bf19a95`。
- `pnpm tc:node`：通过，0 类型错误。
- `oxfmt` 与 `oxlint`：8 个变更 TypeScript 文件 0 警告、0 错误。
- 真实二进制 Vitest E2E 与一致性测试（`src/main/git/rust-git-runtime.test.ts`、`src/main/git/source-control/input-stamps/worktree-diff-stamp.test.ts`、`src/shared/git/status/git-status-porcelain-parser.test.ts`）：3 个测试文件、8 项测试全部通过，覆盖真实临时 Git 仓库状态流、链接工作树列表、2 秒 racy-write 边界与 `index.lock` 释放等待。

## 剩余待办

- 本轮未修改 `docs/milestones/RUST-03.md`，待多路合并时统一勾选 `5.5`。
- Windows/WSL UNC 宿主路径与 Linux/Windows 平台 release 二进制需在对应平台 CI 上复验。
