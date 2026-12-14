# RUST-03 域 8.2（MCP 与插件清单及声明式内容校验）迁移与验证报告

日期：2026-12-14  
分支：`cDragonFly69/rust-82-manifest-mcp`  
状态：域 8.2 已完成 Rust 核心迁移、TS 宿主桥接与真机二进制验证

## 1. 迁移范围与隔离边界

本次工作在隔离工作区完成 RUST-03 域 8.2 的迁移，将插件清单边界解析、宿主机 API 静态扫描以及 MCP 宿主列表归一化与插件服务同步规划迁入 `tavro-tools` crate。所有修改严格限定在 `tavro-tools`、`tavro-cli`、域 8.2 对应的 TS 宿主模块与测试文件内，未触碰域 5、域 6、域 7、域 9 及 `docs/milestones/RUST-03.md`。

- **Rust 核心新增模块（`native/tavro-rust/crates/tavro-tools/`）**：
  - `src/manifest.rs`：实现 `read_plugin_manifest_bytes`、`read_plugin_manifest_text`、`validate_manifest_json_boundaries`、`satisfies_tavro_engine_range`、`strip_script_comments` 与 `validate_plugin_host_calls`。清单读取使用 `symlink_metadata` 拒绝符号链接与非普通文件，严格执行 1 MiB 字节上限，并在同时存在 `tavro-plugin.json` 与 `orca-plugin.json` 时校验字节完全一致。宿主机 API 静态扫描完整迁移注释剥离、HTML `<script>` 单趟解析、相对导入追踪与 `host.call`/`host.has` 检测。
  - `src/mcp_registry.rs`：实现 `normalize_mcp_host_list`、`find_plugin_mcp_servers_needing_sort`、`plan_plugin_mcp_sync` 与 `free_bot_tool_name`。在 Rust 侧完成宿主条目的 ID 合法性校验与去重、UUID v4 分配、`agentFiles` 标志提取以及插件 MCP 服务的差分规划（保留用户开关、处理重名冲突、遵守 `held` 插件冻结与无变更零写入语义）。
  - `src/policy_ops.rs` 与 `native/tavro-rust/crates/tavro-cli/src/main.rs`：向后兼容扩展 `tools-policy-ops` NDJSON 协议，新增 7 个 8.2 操作码，并在 `capabilities` 声明 `tools.policy-ops`、`tools.manifest-validation` 与 `tools.mcp-registry`。
- **TS 宿主桥接**：
  - 新增 `src/main/plugins/artifacts/rust-manifest-mcp-client.ts`，基于 `RustNdjsonWorker` 封装全部 8.2 协议调用；缺失 `tavro-rust` 二进制时直接抛出错误，无静默回退。
  - 接入 `src/main/plugins/artifacts/plugin-manifest-file.ts`、`src/main/plugins/artifacts/plugin-host-call-validation.ts`、`src/main/mcp-servers/mcp-host-list.ts` 与 `src/main/mcp-servers/mcp-plugin-server-sync.ts`。
  - 在 `mcp-host-list.ts` 中保持 `snapshot.version` 惰性读取（`getVersion`），避免列表读取提前解密所有保存的凭证，守住凭证打开次数性能契约。

## 2. 防回归核对（对照 `docs/bug-checklist.md`）

本次迁移逐项核对了既有的防回归基线，将容量预算、编码语义和错误暴露规则固化到 Rust 实现与测试中。

- **有界容量与扫描预算（BUG-001）**：单清单上限 `PLUGIN_MANIFEST_MAX_BYTES = 1 MiB`、顶层键上限 `128`；宿主机 API 静态扫描强制执行 `MAX_SCANNED_FILES = 64`、`MAX_FILE_BYTES = 8 MiB`、`MAX_TOTAL_BYTES = 32 MiB`、`MAX_READ_ATTEMPTS = 512`、`MAX_REFERENCES_PER_FILE = 256` 与 `MAX_QUEUED = 512`；MCP 宿主条目上限 `MAX_MCP_HOST_ENTRIES = 2048`；单行 NDJSON 请求上限 `8 MiB`。
- **语义等价与显式失败（BUG-006）**：Rust 侧实现与 JS 对齐的 `is_js_whitespace`（避免裁剪 `U+0085`）和 UTF-16 码元累计，并对缺失 `tavro-rust` 二进制的 8.2 调用补充了显式抛错断言。
- **不新增第二套调度权威**：Rust 侧仅执行纯规则判定、受限文件读取与差分规划，文件锁事务、网络 OAuth 探测和写入提交仍由既有 TS 宿主控制。

## 3. 验证结果

全部 Rust 与 TypeScript 验证项均在隔离工作区 `cDragonFly69/rust-82-manifest-mcp` 实测通过，零告警零报错。

- **`cargo clippy --workspace --all-targets -- -D warnings`**：通过，0 warnings / 0 errors。
- **`cargo test --workspace`**：全部通过，其中 `tavro-tools` 共 18/18 单元测试通过（含 `manifest` 6 项与 `mcp_registry` 3 项新增单测）。
- **Release 构建（`node config/scripts/native-build/build-rust-runtime.mjs`）**：通过，产物路径 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `b6714c6270bac58bd2b0e2238d46c3fb1a1cc2ccece82144893504de57c1324f`。
- **`oxfmt` 与 `oxlint`**：对全部修改及新增的 10 个 TS 文件执行格式化与检查，0 warnings / 0 errors。
- **`./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`**：通过，exit code 0。
- **Vitest 真实二进制 E2E 与插件/MCP 回归测试**：7 个测试文件共 24/24 用例全部通过：
  - `src/main/plugins/artifacts/rust-tools-policy-client.test.ts`（2/2，覆盖缺失二进制显式抛错与 8.1/8.2 真机 E2E）
  - `src/main/plugins/artifacts/plugin-manifest-file.test.ts`（3/3）
  - `src/main/plugins/artifacts/plugin-content-safety.test.ts`（3/3）
  - `src/main/plugins/plugin-service-integrity.test.ts`（4/4）
  - `src/main/mcp-servers/mcp-host-list.test.ts`（4/4）
  - `src/main/mcp-servers/mcp-plugin-server-sync.test.ts`（1/1）
  - `src/main/mcp-servers/mcp-host-list.performance.test.ts`（7/7）
