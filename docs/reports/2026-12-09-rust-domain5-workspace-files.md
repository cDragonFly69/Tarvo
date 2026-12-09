# RUST-03 域 5（文件与工作区）拆分设计与 5.1 路径检索内核迁移报告

日期：2026-12-09。范围：RUST-03 第五项拆分（`5.1`–`5.5`）及 `5.1`（Quick-Open 路径检索与有界路径过滤/排序内核迁入 Rust）。基线提交：`98700fab8`。

## 1. 一句话结论

文件与工作区域已完成五项拆分，其中首批子项 Quick-Open 路径检索与有界过滤排序内核已迁入 Rust 并接入生产入口，旧 TypeScript 扫描排序循环已删除。Rust 全工作区测试、Clippy、macOS arm64 release 构建、Node 真实子进程专项与 64 样本旧新对照基准均已通过；其余文件列表、全文搜索、文件访问、监听与 Git 子项保持待办。

## 2. 做完了什么

本轮完成了域 5 的分阶段拆分定义，并将边界清晰、可直接端到端对照的 Quick-Open 路径检索与排序热路径迁入 Rust。

### 2.1 域 5 拆分清单

在 `docs/milestones/RUST-03.md` 新增「第五项的首批拆分」，按职责与风险边界将文件与工作区域拆为五个可独立验证的子项：

- `5.1`：Quick-Open 路径检索与有界路径过滤/排序内核（本轮已完成并验收）。
- `5.2`：有界文件列表与全文内容搜索（`listQuickOpenFiles`、`fs:search`、`markdown-documents`）。
- `5.3`：本地文件访问、目录分类与路径安全内核（`local-file-io`、`filesystem-auth`、读写处理程序）。
- `5.4`：文件监听与目录工作区编目（`@parcel/watcher` 子进程生命周期、目录工作区与升级监听）。
- `5.5`：Git 状态流、输入戳与工作树生命周期（`status-porcelain-stream`、`worktree-diff-stamp`、命令路由与工作树管理）。

### 2.2 `tavro-workspace` Rust 路径检索与排序内核

新增 `native/tavro-rust/crates/tavro-workspace` 并在 `tavro-cli` 注册 `workspace-search-paths` 子命令，取代旧生产路径中的 JavaScript 扫描、解码与排序循环：

- 路径安全与规范化模块 `native/tavro-rust/crates/tavro-workspace/src/path_policy.rs` 实现与旧版一致的 `rg` 行规范化、目录黑名单（`.git`、`node_modules`、`.local/share` 等）、嵌套工作树排除前缀、WSL 路径转换与反斜杠拒绝，并拒绝 `..` 路径穿越段与空/越界路径。
- 排序内核 `native/tavro-rust/crates/tavro-workspace/src/quick_open_ranker.rs` 完整复现 `QuickOpenPathRanker` v3 打分（ASCII 零转换快路径与 Unicode UTF-16 偏移一致路径、NFC 规范化、camelCase 边界识别、分隔符等价动态规划、文件名命中加权、Top-K 最大堆及 `en` 数字自然排序加 UTF-16 码元决胜）。
- 有界运行器 `native/tavro-rust/crates/tavro-workspace/src/search_runner.rs` 支持本地直接拉起内置 `rg` 流式过滤排序（64 KiB 分块与单路径 64 KiB 上限、严格 UTF-8 校验、10 秒超时与 `stdin` 关闭即时取消回收内部 `rg` 子进程），同时提供 `stdin` 流模式承接 Windows WSL 管道路由。

### 2.3 宿主生产入口切换与死代码清理

生产入口 `src/main/ipc/filesystem/search/filesystem-search-file-paths.ts` 已切换至 `@tavro/process-host` 启动的 `tavro-rust workspace-search-paths`，通过 `src/main/ipc/filesystem/search/rust-workspace-path-search.ts`、`src/main/ipc/filesystem/search/rust-workspace-path-search-protocol.ts` 与 `src/main/ipc/filesystem/search/rust-workspace-path-search-wsl.ts` 管理本地与 WSL 路径、错误分级、瞬时拉起重试及 `AbortSignal` 双进程回收。旧版 180 行 JavaScript `scanRipgrepPaths` 流式解码/累积/排序循环已删除，且缺失 Rust 运行时二进制时直接显式报错，不回退到旧实现。宿主 `resolveAuthorizedPath` 允许根目录授权与 `RuntimeFileSearch` 的远程 SSH 边界原样保留。

## 3. 没做完什么

以下范围按计划留待后续子项，当前不勾选：

- `5.2`–`5.5` 未实施：文件列表、全文内容搜索、本地文件读写/权限内核、文件监听与 Git/工作树仍由既有宿主模块承载，需按顺序逐项迁移与对照。
- 跨平台实机未覆盖：本次实机验证仅在 macOS arm64 完成；Windows NTFS/WSL 与 Linux 路径规则已通过协议与单测覆盖，但未在 Windows/Linux 实机文件系统运行。
- 全应用内存未测量：本次基准仅记录 Node 父进程 RSS，未测量 Rust 子进程峰值 RSS 与完整 Electron 应用内存，不能据此宣称整机内存下降。

## 4. 证据

全部测试、基准与门禁结果汇总在 `docs/reports/assets/2026-12-09-rust-domain5-workspace-files/verification.json`，冻结的旧生产基线保存在 `docs/reports/assets/2026-12-09-rust-domain5-workspace-files/baseline-sources/filesystem-search-file-paths.ts`，64 样本原始基准数据保存在 `docs/reports/assets/2026-12-09-rust-domain5-workspace-files/benchmark.json`。

### 4.1 正确性与安全边界验证

Rust 全工作区单测证明 `tavro-workspace` 协议、路径策略与排序不变量成立；Node 专项证明真实 `tavro-rust` 子进程与宿主授权、取消回收和失败语义一致，但单元测试不替代跨平台实机测试。

| 检查项                      | 结果                          | 范围与产物                                                                                                                                                                                                                                                           |
| --------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust 全工作区单测           | 64 项通过，0 失败             | 含 `tavro-workspace` 7 项、`tavro-knowledge` 28 项、`tavro-usage` 19 项、`tavro-history` 5 项、`tavro-cli` 5 项                                                                                                                                                      |
| Rust Clippy                 | 0 警告，0 错误                | `cargo clippy --workspace --all-targets -- -D warnings`                                                                                                                                                                                                              |
| macOS arm64 release 构建    | 通过                          | `native/tavro-rust/target/release/tavro-rust`，SHA-256 `86a51759250f7c901764c65ad5f92273bfb1b8c8d172f7a47f1bbdfe0d07a4dc`                                                                                                                                            |
| Node 真实子进程与边界专项   | 2 文件 / 9 项通过             | `filesystem-search-file-paths.test.ts` 与 `quick-open-filter.test.ts`，覆盖允许根目录、软链逃逸、路径穿越、非法 UTF-8、WSL 反斜杠、超限路径、缺失二进制拒绝与 `AbortSignal` 取消回收                                                                                 |
| 类型、格式、Lint 与改动门禁 | 37/39 通过（本轮文件 0 诊断） | `pnpm tc:node`、四套 TS 工程、`oxfmt`、`oxlint`、`changed-code quality`、`unit tests` 与 `import boundaries` 均通过；`filesystem-search-file-paths.ts` 阻塞基线从 2 降至 1；其余 2 项失败均指向未触碰的既有文件 `src/main/cc-switch/cc-switch-cliproxy-auth-sync.ts` |

### 4.2 旧新对照基准（4 场景 × 8 轮 = 64 样本）

四组场景交替运行 8 轮，全部 64 份输出哈希完全一致。在中大型仓库与 5 万路径排序中，Rust 将全部非命中路径留在进程内过滤排序，显著缩短耗时；在仅 2000 文件的小目录上，单次拉起 `tavro-rust` 子进程的约 11 ms 固定开销占主导，表现慢于旧实现。

| 场景                                       | 旧实现中位 / p95        | Rust 中位 / p95         | 变化    | 输出哈希前缀   |
| ------------------------------------------ | ----------------------- | ----------------------- | ------- | -------------- |
| `repo-real-rg-camel`（真实仓库）           | 134.500 ms / 276.816 ms | 104.225 ms / 165.347 ms | -22.51% | `bd73515f7170` |
| `repo-real-rg-multi-term`（真实仓库）      | 99.177 ms / 116.490 ms  | 84.739 ms / 101.057 ms  | -14.56% | `5be2ccc8ceb2` |
| `synthetic-50k-ranker-stream`（5 万路径）  | 78.607 ms / 112.129 ms  | 26.596 ms / 31.293 ms   | -66.17% | `5ecde6965fea` |
| `temp-2k-files-real-rg`（2000 文件小目录） | 13.552 ms / 29.946 ms   | 25.258 ms / 37.403 ms   | +86.39% | `a1165d298726` |

## 5. 用户怎么自己复核

在仓库根目录执行以下命令（需可用 Cargo 1.100 工具链与已安装的 `node_modules`）：

```sh
cargo test --manifest-path native/tavro-rust/Cargo.toml --offline --locked --workspace -j 2 -- --test-threads=2
cargo clippy --manifest-path native/tavro-rust/Cargo.toml --offline --locked --workspace --all-targets -j 2 -- -D warnings
cargo build --manifest-path native/tavro-rust/Cargo.toml --offline --locked --release -p tavro-rust -j 2
TAVRO_BACKGROUND_LAUNCH=1 TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/target/release/tavro-rust" pnpm test src/main/ipc/filesystem/search/filesystem-search-file-paths.test.ts src/shared/quick-open/quick-open-filter.test.ts --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 ./node_modules/.bin/tsx config/scripts/performance/rust-runtime/workspace-path-search-benchmark.mjs "$PWD/native/tavro-rust/target/release/tavro-rust" "$PWD/docs/reports/assets/2026-12-09-rust-domain5-workspace-files" 8
pnpm check:changed --base=HEAD
```

## 6. 参考

- 阶段清单与完成记录：`docs/milestones/RUST-03.md`
- Rust 工作区新 crate：`native/tavro-rust/crates/tavro-workspace/`
- 宿主生产入口与桥接：`src/main/ipc/filesystem/search/filesystem-search-file-paths.ts`、`src/main/ipc/filesystem/search/rust-workspace-path-search.ts`
- 验证清单与原始基准：`docs/reports/assets/2026-12-09-rust-domain5-workspace-files/verification.json`、`docs/reports/assets/2026-12-09-rust-domain5-workspace-files/benchmark.json`
