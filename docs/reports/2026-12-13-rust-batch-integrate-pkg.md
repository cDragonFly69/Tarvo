# RUST-03 本期并行迁移批量合入与 macOS 体验版打包报告

2026-12-13，在集成工作区分支 `cDragonFly69/rust-batch-integrate-pkg`（基线 `tavro-main` `77d40e28f`）完成本期 6 个 Rust 迁移分支与 Item #19 UI/同步修复分支的统一合入、冲突解决、门禁收口、全量测试与 macOS `arm64` 体验版编译打包。

## 合入分支与范围

本次共按序 cherry-pick 合入 7 个分支提交，覆盖会话历史、会话搜索、工作区监听与编目、Git 状态与工作树、受控子进程执行运行时，以及 bot 调度会话模型/供应商初始同步与 `Needs you` 提示实时刷新。

| 顺序 | 源分支                                              | 源提交      | 合入后提交  | 覆盖范围                                                                                |
| ---- | --------------------------------------------------- | ----------- | ----------- | --------------------------------------------------------------------------------------- |
| 1    | `cDragonFly69/rust-parallel-agy`                    | `c995bc162` | `d009bc8d8` | 域 `5.4`：文件监听与目录工作区编目迁入 `tavro-workspace`                                |
| 2    | `cDragonFly69/rust-parallel-hydrogen`               | `af7dad09c` | `2bce8dd33` | 域 `4.2b.1`：Hermes SQLite 会话历史迁入 `tavro-history`                                 |
| 3    | `cDragonFly69/rust-42a-fix-and-42b`                 | `125f41b1e` | `332224ebd` | `4.2a` Codex 历史修复 + `4.2b.2` Claude/OpenCode 历史迁入 `tavro-history`               |
| 4    | `cDragonFly69/rust-55-git-worktree`                 | `9e23df904` | `801e04b62` | 域 `5.5`：Git 状态流、输入戳、索引锁等待与工作树列表迁入 `tavro-workspace`              |
| 5    | `cDragonFly69/rust-42c-journal-search`              | `88f967c1a` | `2e04c2b6d` | 域 `4.2c.1`：`ai-vault-search` FTS5 查询与游标内核迁入 `tavro-history`                  |
| 6    | `cDragonFly69/rust-6-exec-runtime`                  | `6fb5843ea` | `645352cd2` | 域 `6.1`：新增 `tavro-runtime` crate 与进程树探测/回收接入                              |
| 7    | 本分支收口提交                                      | —           | `e2e51e067` | 修复 `oxfmt`、`consistent-type-assertions`、flaky-test 与过期 `process-host` 基线       |
| 8    | `cDragonFly69/fix-model-sync-and-needs-you-latency` | `3afae9e03` | `87874149d` | Item #19：修复 bot 调度会话模型/供应商初始不同步与 `Needs you` 提示消息延迟慢（含单测） |

合入过程中仅在 `native/tavro-rust/crates/tavro-cli/src/main.rs`、`native/tavro-rust/crates/tavro-history/src/lib.rs`、`native/tavro-rust/crates/tavro-workspace/src/lib.rs` 与 `docs/milestones/RUST-03.md` 出现增量注册冲突，均已按全量并集无损合入。

## 验证结果

合入与收口后分别对 Rust 工作区、TypeScript 宿主测试、变更门禁与打包产物执行了实测验证。

- **Rust 工作区**：`cargo clippy --workspace --all-targets -- -D warnings` 零告警；`cargo test --workspace` 共 104 项测试全部通过（`tavro-history` 18、`tavro-knowledge` 28、`tavro-runtime` 12、`tavro-rust` 6、`tavro-usage` 19、`tavro-workspace` 21）。
- **Rust release 构建**：`node config/scripts/native-build/build-rust-runtime.mjs` 生成 `native/tavro-rust/.build/darwin-arm64/tavro-rust`（未签名前 SHA-256 `642eb0ff2f7704135fa6534732e51320d772a5fa673d7d77d1fe7da40a940ead`），`capabilities` 完整声明 35 项已实现能力。
- **TypeScript 单测与真实二进制 E2E**：覆盖全部 6 个 Rust 迁移域与 Item #19 修复的 14 个测试文件共 69 项通过、1 项跳过（含 `rust-runtime-exec.test.ts`、`rust-git-runtime.test.ts`、`rust-session-search.test.ts`、`rust-hermes-history.test.ts`、`rust-claude-history.test.ts`、`rust-opencode-history.test.ts`、`journal-codex-history.test.ts`、`rust-workspace-catalog-client.test.ts`、`rust-watcher-ops-client.test.ts`、`bot-change-notices.test.ts`、`bot-host-read-store.settled.test.ts`、`use-model-provider-sync.test.ts` 等）。
- **变更门禁**：`check:code-quality:changed`（基线 `77d40e28f`）对 52 个改动文件报告 0 新增问题（同步清理了 `use-model-provider-sync.test.ts` 两处 `consistent-type-assertions`）；`tc:node` 与改动文件 `oxfmt`/`oxlint` 全部通过；已清理 `config/process-host-direct-import-baseline.txt` 中 `pty-descendant-fresh-table.ts` 的过期条目。

## macOS 体验版打包与产物校验

本次在 Apple Silicon 本机完成桌面资源（`build:wsl-guest`、`build:cli`、`build:electron-vite`、`verify:built-skills-cli`、`build:web-from-renderer`、`build:mobile-web`）、macOS 原生辅助程序、Rust 运行时、`ensure:electron-runtime` 与 `electron-builder --mac --arm64` 本地开发证书签名打包。

- **版本标识**：`1.4.217-local.1797142768788.87874149dc56`
- **安装包路径（本地构建产物，位于 gitignore 的 `dist/`）**：
  - `dist/Tavro-macos-arm64.dmg`（503 MiB，SHA-256 `c310fa907390f402f2dc9c19c34db2d06b0ca9c7a31c61539843f8cc74593f1c`）
  - `dist/Tavro-1.4.217-local.1797142768788.87874149dc56-arm64-mac.zip`（511 MiB，SHA-256 `59865492c09a17534a3c1c366f8794b21cc9a654554413ea746008020ea77d62`）
  - `dist/mac-arm64/Tavro.app`
- **签名与内嵌 Rust 校验**：`codesign --verify --deep --strict dist/mac-arm64/Tavro.app` 通过；包内 `dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust`（签名后 SHA-256 `f70bdebe08ba7c02db3abf77a1d63227cfbe4a6f09d4be1545cfe7f784653736`）可直接执行并输出全部 35 项能力。

## 已知限制与环境说明

本轮在打包与全仓门禁检查中记录了以下与本次 Rust 迁移无关的环境或基线限制，均未做静默跳过或基线放宽。

- 本机 CommandLineTools 缺少 `x86_64` Swift 兼容静态库，5 个 Swift CLI 辅助程序以 `--single-arch` 构建本机 `arm64` 版本，安装包仅包含 `darwin-arm64` 架构（非 universal 包）。
- `check:changed --base=tavro-main` 中的既有基线失败项均来自未触碰的基线文件（`tsconfig.tc.web` 的 3 处 `LucideProps`、`cc-switch-cliproxy-auth-sync.ts`、`office-pdf-converter.ts`、`ai-vault-search` 既有 SQLite 写路径及多语言抽取条目），不在本次合入范围之内。
- `code-server` 运行时因 GitHub 下载超时，复用本机主仓库已校验的同版本缓存（`4.146.0`，SHA-256 `aaf5fc548965bf9d9142951083877ac7391e13d1b4df3d2dbcfd739231250ea3`）并通过 `verify:code-server-runtime` 校验。
