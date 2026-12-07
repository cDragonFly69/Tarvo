# Tavro Rust 后端切入与仓库结构合并报告

日期：2026-12-07。范围：将独立仓库 `tavro-rust` 完整合入 `Tavro` 主仓库 `native/tavro-rust/`，切换知识库 IPC 与用量扫描聚合热路径至 Rust 二进制运行时，接入构建与打包链路，并在验证通过后删除原独立 `tavro-rust` 目录。

## 1. 结论

迁移与切换已完成，独立的 `/Users/dragonfly/codeproject/tavro-rust` 目录已删除。删除后，在 `Tavro` 仓库内独立执行 Rust 构建、Rust 全量工作区测试（22/22）、Electron/Node TypeScript 集成测试（8/8）、`tc:node` 与 `build:electron-vite` 均全部通过。

## 2. 目录与代码结构变化

所有 Rust 源码按主仓库既有原生模块约定（与 `native/provider-exec`、`native/windows-cli-launcher`、`native/windows-agent-hook` 一致）归入 `native/tavro-rust/`，构建产物输出到 `native/tavro-rust/.build/<platform>-<arch>/tavro-rust[.exe]`。

- 新增 Rust 工作区：[native/tavro-rust/Cargo.toml](../../native/tavro-rust/Cargo.toml)（含 `tavro-usage`、`tavro-knowledge`、`tavro-cli` 三个 crate 与锁定的 `Cargo.lock`），并在 [main.rs](../../native/tavro-rust/crates/tavro-cli/src/main.rs) 为 `usage --input -` 增加了标准输入流式读取支持。
- 知识库后端全面切换为 Rust：新增 [rust-knowledge-runtime.ts](../../src/main/tavro-tools/knowledge/rust-knowledge-runtime.ts) 与 [rust-runtime-path.ts](../../src/main/rust-runtime/rust-runtime-path.ts)，改造 [tavro-tool-ipc.ts](../../src/main/tavro-tools/tavro-tool-ipc.ts) 和 [legacy-knowledge-discovery.ts](../../src/main/tavro-tools/knowledge/legacy-knowledge-discovery.ts) 全部通过私有 JSON-RPC 管道调用 `tavro-rust serve`，并在 `will-quit` 时关闭子进程；`image-studio` 所需的 `contentSHA256` 迁至 [tavro-tool-files.ts](../../src/main/tavro-tools/tavro-tool-files.ts)。
- 删除旧版 TypeScript 知识库实现：`src/main/tavro-tools/knowledge/` 下的 `knowledge-store.ts`、`knowledge-query.ts`、`knowledge-card.ts`、`legacy-knowledge-import.ts` 已移除，避免生产环境中并存两套知识存储逻辑。
- 用量扫描聚合切换为 Rust 流式计算：新增 [rust-usage-aggregation.ts](../../src/main/usage/rollups/rust-usage-aggregation.ts)，将 [codex-rollout-file-parse.ts](../../src/main/codex-usage/codex-rollout-file-parse.ts)、[opencode-usage/scanner.ts](../../src/main/opencode-usage/scanner.ts) 与 [muse-usage/scanner.ts](../../src/main/muse-usage/scanner.ts) 的日志/数据库聚合热路径切换至 `tavro-rust usage --input -`。
- 构建与打包接入：新增 [build-rust-runtime.mjs](../../config/scripts/native-build/build-rust-runtime.mjs) 与 [rust-runtime-resources.cjs](../../config/rust-runtime-resources.cjs)，已接入 [ensure-native-runtime.mjs](../../config/scripts/native-build/node-addons/ensure-native-runtime.mjs)、[build-native-for-platform.mjs](../../config/scripts/native-build/composition/build-native-for-platform.mjs)、[electron-builder.config.cjs](../../config/electron-builder.config.cjs)（macOS 打包进 `Contents/MacOS/tavro-rust` 并签名，Linux/Windows 打包进 `resources/bin/`）以及 [package.json](../../package.json)（`build:rust-runtime`、`build:mac`、`build:mac:release`）。
- 历史证据与文档归档：原 `tavro-rust` 的性能对比、用量优化、知识库与 MCP 报告及原始 JSON 证据已完整保留到 `docs/reports/`、`docs/reports/assets/`、`docs/milestones/RUST-01.md`、`docs/milestones/RUST-02.md` 和 [docs/knowledge-mcp.md](../knowledge-mcp.md)。

## 3. 验证记录

以下检查均在删除 `/Users/dragonfly/codeproject/tavro-rust` 后重新运行并通过：

- Rust 构建与全量测试：`node config/scripts/native-build/build-rust-runtime.mjs` 命中指纹缓存并生成 `native/tavro-rust/.build/darwin-arm64/tavro-rust`；`cargo test --workspace --locked` 22 项全部通过。
- 真实 Rust 运行时集成测试：
  - [legacy-knowledge-import.test.ts](../../src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts)（2/2）：实测 `tavro-rust serve` 的旧库原子导入、Unicode 文件名自动发现、中文搜索、来源与修订读取、CAS `-32010` 冲突保护以及重启持久化。
  - [rust-usage-aggregation.test.ts](../../src/main/usage/rollups/rust-usage-aggregation.test.ts)（1/1）：实测 `tavro-rust usage --input -` 对 `codex`、`opencode`、`muse` 三种 provider 及三种投影与原 JS 汇总完全一致。
  - [rolling-message-usage.test.ts](../../src/main/opencode-usage/rolling-message-usage.test.ts)（1/1）与 [image-studio-store.test.ts](../../src/main/tavro-tools/image-studio/image-studio-store.test.ts)（4/4）均通过。
- 静态检查与打包构建：改动文件 `oxfmt` / `oxlint` 零告警零错误，`pnpm tc:node` 零错误，`electron-builder` 配置加载确认 `mac.extraFiles` 包含 `MacOS/tavro-rust`，`pnpm run build:electron-vite` 构建成功。

## 4. 后续提示

当前尚未执行最终 macOS 安装包（`pnpm run build:mac`）和覆盖 `/Applications/Tavro.app` 重启。待确认准备就绪后，可直接执行打包安装，让 Rust 后端与前端状态联动改动一并在已安装应用中生效。
