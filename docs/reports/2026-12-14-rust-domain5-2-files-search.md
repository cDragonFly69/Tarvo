# RUST-03 域 5.2（有界文件列表与全文内容搜索）端到端验证与修复报告

本轮在隔离工作区 `rust-52-files-search-v2`（分支 `cDragonFly69/rust-52-files-search-v2`）对 RUST-03 域 5.2 的 Rust 迁移实现与宿主接入进行了核对、防回归修复与全量验证。在确认 5.2 自身功能完整的同时，定位并修复了基线提交 `d8541b495`（域 5.3）引入的 worktree 符号链接逃逸授权回归，并将其登记至 [bug-checklist.md](../bug-checklist.md#bug-010resolveauthorizedpath-在-worktree-二次校验中把待检查路径本身作为授权根传入导致符号链接逃逸被放行)。

## 核对与修复内容

域 5.2 的核心逻辑已固化在 `tavro-workspace` 与 `tavro-cli`，并在宿主侧通过 `rust-workspace-command-client.ts` 接入真实子进程管道：

- **有界文件列表（`workspace-list-files`）**：在 `list_files_runner.rs` 与 `rust-workspace-list-files.ts` 中保留 `FileInventoryBudget`（64 MiB）、`maxResults`、`maxSerializedBytes`（按实际 UTF-8 JSON 字节数裁剪）、主扫描/忽略扫描两阶段优先级、`nameFilterTokens` 过滤、WSL 反斜杠拒绝与 `AbortSignal` 取消回收，缺失 `tavro-rust` 二进制时显式失败而不静默回退。
- **全文内容搜索（`workspace-search-text`）**：在 `text_search_runner.rs` 与 `rust-workspace-text-search.ts` 中保留 ripgrep JSON 行解码、UTF-16 边界行内容截断（`displayColumn` / `displayMatchLength`）、错误诊断分级（无效正则 `Search failed (2)`、不可达 `cwd`、Windows 跳过错误码）与进程组取消回收。
- **Markdown 文档列表（`workspace-list-markdown`）**：在 `markdown_runner.rs` 与 `rust-workspace-markdown-listing.ts` 中保留排序、`.github` 例外与隐藏目录/`node_modules` 排除、`MarkdownDocumentListingCapacityError` 容量上限及路径安全检查。
- **符号链接逃逸授权修复（经协调器授权）**：`src/main/ipc/filesystem/access/filesystem-auth.ts` 在 worktree 二次校验时误将 `[resolvedTarget]` 作为 `registeredWorktreeRoots` 传入 `rustAuth.resolveAuthorizedPath`，导致工作区内指向外部目录的 `escape-link` 被当成可信根目录放行。现已在 `src/main/ipc/worktrees/removal/registered-worktree-roots-cache.ts` 新增 `getRegisteredWorktreeRoots(store)`，并在 `filesystem-auth.ts` 中改为传入真实登记的 worktree 根集合。

## 验证结果

所有 Rust 与 Node 侧检查、构建与真实进程测试均在修复后执行通过：

| 检查项                        | 命令                                                                                                                                                          | 结果                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Rust Clippy                   | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`                                                          | 通过（0 警告）                                                  |
| Rust 全工作区测试             | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`                                                                                         | 通过（`tavro-workspace` 21+6+7=34 项及全工作区通过）            |
| Release 编译                  | `node config/scripts/native-build/build-rust-runtime.mjs --force`                                                                                             | 通过（生成 `native/tavro-rust/.build/darwin-arm64/tavro-rust`） |
| Node 类型检查                 | `pnpm tc:node`                                                                                                                                                | 通过                                                            |
| Lint 与格式                   | `oxlint` + `oxfmt --check`（覆盖修改及 5.2 目录）                                                                                                             | 通过（0 警告 0 错误）                                           |
| 5.2 & 5.3 Vitest 真实进程测试 | `TAVRO_RUST_RUNTIME_PATH=... vitest run filesystem-files-search-52.test.ts filesystem-search-file-paths.test.ts filesystem-file-io-53.test.ts --maxWorkers=2` | 通过（3 文件 19/19 用例全过）                                   |
| 路径访问回归测试              | `TAVRO_RUST_RUNTIME_PATH=... vitest run src/main/ipc/filesystem/access/ --maxWorkers=2`                                                                       | 通过（2 文件 23/23 用例全过）                                   |
