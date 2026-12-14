# RUST-03 域 3.3 多客户端实机 MCP 接入验收与域 3 收口报告

日期：2026-12-14。范围：RUST-03 域 3.3（知识与文本记忆多客户端实机 MCP 接入验收、协议边界与并发事务验证，以及域 3 整体收口）。运行环境：`darwin-arm64`，Node `v26.12.1`，release `tavro-rust` SHA-256 `3ad680fd9daf9a825fd88733aaf9618e971929f9d0783aabe1dadeacedd0eeb2`。

## 1. 结论

本次在隔离工作区完成域 3.3 的三家真实客户端 MCP 接入验收、官方 MCP SDK 互操作验证及全量自动化回归套件建设。`tavro-knowledge` 与 `tavro-cli` 的知识库 MCP 服务、并发读事务快照隔离、有界分页拒绝与显式失败边界均通过验证，未发现新的协议或并发缺陷，无需放宽任何安全约束。

结合已完成的域 3.1（读事务快照一致性与旧库双向读写）和域 3.2（YAML 集合标签、复杂键、JS 数值精度与跨平台路径语义），域 3 在本机 `darwin-arm64` 范围内的代码实现、真实二进制回归与三家 CLI 客户端实机 MCP 接入均已收口。本次严格遵守隔离边界，未修改域 2、域 4、域 10 代码与 `docs/milestones/RUST-03.md`，未推送远端，也未触碰 `/Users/dragonfly/codeproject/Tavro`。

## 2. 多客户端实机 MCP 验收矩阵

所有实机客户端测试均在一次性临时 `HOME`、临时项目目录与合成 SQLite 知识库中运行，不读取真实用户配置，模型轮次均为 0，并通过 macOS `sandbox-exec` 禁止外部联网。

| 客户端 | 本机版本 | 实测方式与网络隔离 | 实测深度 | 结果 |
| --- | --- | --- | --- | --- |
| Codex | `codex-cli 0.177.4` | `codex app-server --listen stdio://`，`sandbox-exec` 全禁网，0 模型轮次 | 完成 `initialize`、`thread/start` 与全部 5 个 MCP 工具实机调用（`tavro_knowledge_search`、`tavro_knowledge_read` Unicode 分页、`tavro_memory_sources`、`tavro_memory_search` 跨三家 Agent 命中、`tavro_memory_read` SHA-256 锁定），验证分页越界拒绝与并发外部写入后旧修订拒绝 | 通过 |
| Claude Code | `2.1.346 (Claude Code)` | `claude mcp add/get/list`，`sandbox-exec` 全禁网，0 模型轮次 | 真实拉起 `tavro-rust mcp`，完成 MCP `2026-07-28` 的 `server/discover` 与 `tools/list` 握手并发现全部 5 个工具，`claude mcp get` 与 `list` 均报告 `Connected`；指向缺失数据库时明确报告 `Failed to connect` | 通过 |
| Antigravity | `agy 1.5.30` | `agy mcp add/list` + `agy acp --disable-telemetry`，`sandbox-exec` 仅放行本地回环且禁止外网，0 模型轮次 | `agy mcp add` 正确写入 `.gemini/config/mcp_config.json` 并启用；`agy acp` 真实拉起 `tavro-rust mcp`，完成 `server/discover`、`notifications/roots/list_changed` 与 `tools/list` 全部 5 工具发现（隔离空账号在无登录态下止步于 `Authentication required`，未消耗外部额度） | 通过 |
| 官方 MCP SDK | `@modelcontextprotocol/sdk 1.32.1` | Vitest `Client` + `StdioClientTransport` 直连 release `tavro-rust` | 完成标准协议协商、5 工具模式校验与知识/记忆读写调用 | 通过 |

说明：知识库契约（`src/shared/tavro-tools/knowledge-contract.ts` 与 `tavro-cli/src/rpc.rs`）采用追加修订模型，通过 `knowledge.save`（`expectedRevision: 0` 创建、`expectedRevision: N` CAS 更新）管理卡片，并无独立的归档或删除 RPC；MCP 服务端以 SQLite 只读连接（`open_read_only`）运行，5 个工具均声明 `readOnlyHint: true` 与 `additionalProperties: false`。

## 3. 自动化回归套件与跨平台契约覆盖

新增真实二进制自动化验收测试 [knowledge-mcp-clients.test.ts](../../src/main/tavro-tools/knowledge/knowledge-mcp-clients.test.ts)，与既有 [legacy-knowledge-import.test.ts](../../src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts) 共同构成域 3 的 8 项端到端真实二进制回归。

- **多客户端协议与工具模式**：分别以 `codex_cli_rs`、`claude-code`、`antigravity-client` 客户端身份完成 stdio MCP 握手、5 工具发现、单页 `tools/list` 游标拒绝（`-32602`）以及未知工具拒绝（`-32602`）。
- **完整读写周期与并发快照隔离**：经 `RustKnowledgeRuntime`（`tavro-rust serve`）执行创建、更新、CAS 冲突拒绝（`-32010`）与修订历史（`knowledge.read` / `knowledge.revision`）读取；在 `tavro-rust mcp` 保持只读打开期间并发写入新版本，验证 `tavro_knowledge_search` 通过 `PRAGMA data_version` 立即刷新快照、旧 `expectedRevision` 显式报错、新版本支持多路并发读取与 Unicode 字符分页。
- **跨 Agent 记忆与有界分页拒绝**：验证 `claude`、`codex`、`antigravity` 三类显式授权来源的列出、跨源搜索、SHA-256 锁定读取与外部修改失效；覆盖 `limit=0/11/8001`、`offset` 越界、`startLine=0/99`、`limitLines=201`、`type=memory`、未知字段、未授权工作区与路径的显式拒绝。
- **显式失败与跨平台路径契约**：验证缺失 `tavro-rust` 二进制、相对路径、缺失数据库、未成对的 `--memory-manifest`/`--workspace` 均显式失败而不静默降级；在清单路径契约中验证 `../`、反斜杠、`C:drive.md`、`NUL.txt`、`COM1.md`、非 `.md`/`.txt` 后缀及 Unix 符号链接逃逸均被拦截。

环境边界声明：本机为 `darwin-arm64`，无 Windows/Linux 远端实机或移动端设备。Windows 盘符、UNC、WSL UNC、保留设备名及 Linux 路径大小写敏感语义已由 `tavro-knowledge` 与 `tavro-cli` Rust 跨平台单测及上述 Vitest 契约套件覆盖，但尚未在 Windows/Linux 实机文件系统、远程 SSH 主机或移动端运行实机验收。

## 4. 六道门禁验证结果

所有门禁均在最终代码状态下执行并通过。

| 门禁项 | 命令 | 结果 |
| --- | --- | --- |
| 1. Rust Clippy | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` | 通过（0 警告 0 错误） |
| 2. Rust 全工作区测试 | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` | 通过（319 项通过，0 失败，41 个测试套件） |
| 3. Release 构建与能力校验 | `node config/scripts/native-build/build-rust-runtime.mjs` 与 `native/tavro-rust/.build/darwin-arm64/tavro-rust capabilities` | 通过（含 `knowledge.*`、`mcp.stdio`、`memory.explicit-text-read`、`workspace.local-read`） |
| 4. Node 类型检查 | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` | 通过（0 报错） |
| 5. TS 格式化与 Lint | `./node_modules/.bin/oxfmt --write` 与 `./node_modules/.bin/oxlint` | 通过（0 警告 0 错误） |
| 6. 域 3 真实二进制 Vitest | `TAVRO_BACKGROUND_LAUNCH=1 TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/.build/darwin-arm64/tavro-rust" ./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts src/main/tavro-tools/knowledge/knowledge-mcp-clients.test.ts --maxWorkers=2` | 通过（2 文件 8/8 用例） |
