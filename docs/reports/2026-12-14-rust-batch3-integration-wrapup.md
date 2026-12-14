# RUST-03 第三批统一合入与收口报告（域 8.5 + 域 9.4–9.5）

日期：2026-12-14
集成分支：`cDragonFly69/rust-batch3-wrapup`（基于 `cDragonFly69/rust-95-remote-closure` `792ad55c4`，无损合入 `cDragonFly69/rust-85-tools-closure`）
状态：域 8（8.1–8.5）与域 9（9.1–9.5）已全部迁入 Rust 并通过 6 道门禁与真机回归验收

## 1. 合入范围与防回归核对

本次在隔离工作区将域 8.5（自动化调度执行与跨重启恢复收口）与域 9.4–9.5（远程文件/终端/daemon 恢复及移动端/Web E2EE 协议）以 `git merge --no-ff` 无损合并，合并过程零冲突。双方在 `native/tavro-rust/crates/tavro-cli/src/main.rs`、`tavro-tools`、`tavro-remote`、TS 宿主桥接与测试文件上的全部改动均完整保留，未触碰 `/Users/dragonfly/codeproject/Tavro` 主工作区，也未向远端推送。

对照 [bug-checklist.md](../bug-checklist.md) 完成合入后防回归核对，以下核心约束在集成态下保持有效：

- **单一调度权威与有界容量（BUG-001）**：`tavro-tools::automation_execution` 保持无状态纯函数规划，不新增后台定时器或第二套调度权威；恢复、终端保留与会话复用候选均受 `4096` 硬上限保护。`tavro-remote` 的目录浏览（16 MiB / 100,000 条目）、传输预算（32 MiB / 100,000 条目）、帧解码（16 MiB / 4,096 帧）、出站预算（32 MiB / 16,384 帧）与持久 NDJSON 会话表（256 上限）均严格受限。
- **JS 语义等价与显式失败契约（BUG-006）**：域 8.5 保留 `AUTOMATION_RUN_FAILURE_COPY` 字节级拒绝文案及 Windows/WSL/macOS 路径规范化；域 9.4 保留 `Intl.Collator('en', { numeric: true })` 目录优先排序与 UTF-16 码元截断；域 9.5 的纯 Rust X25519 / XSalsa20-Poly1305 / HKDF-SHA256 与 `tweetnacl` 双向互通且防重放。缺失 `tavro-rust` 二进制时两端桥接均显式抛出错误，禁止静默降级回 TS 旧实现。

## 2. 全量 6 道门禁实测结果

合入并更新 [RUST-03.md](../milestones/RUST-03.md) 后，在最终代码状态下于本机（macOS arm64）完成全量 6 道门禁验收，全部零报错零告警通过。

| 门禁项 | 执行命令 | 实测结果 |
| :--- | :--- | :--- |
| Rust Clippy | `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` | 0 warnings / 0 errors |
| Rust 全工作区测试 | `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` | 318/318 passed, 0 failed |
| Release 构建与能力声明 | `node config/scripts/native-build/build-rust-runtime.mjs` + `tavro-rust capabilities` | SHA-256 `c21314abab370ec0e5419fe9ea02973f79f8849262c04b6ba7aca938693152ce`；90 项唯一能力（含 `tools.*` 6 项、`remote.*` 19 项） |
| Node TS 类型检查 | `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json` | 0 errors |
| TS 格式与 Lint 检查 | `oxfmt --check` + `oxlint`（全部 37 个合并新增/修改 TS 文件） | 0 warnings / 0 errors |
| 域 8 + 域 9 真机 Vitest 回归 | `TAVRO_BACKGROUND_LAUNCH=1 TAVRO_RUST_RUNTIME_PATH=... vitest run --config config/vitest.config.ts --maxWorkers=2` | 域 8：16/16 文件、37/37 用例通过；域 9：21/21 文件、87/87 用例通过；合计 37/37 文件、124/124 用例通过 |

能力明细核对确认 `tavro-rust capabilities` 共输出 90 项唯一能力：`tools.*` 包含 `tools.policy-ops`、`tools.manifest-validation`、`tools.mcp-registry`、`tools.bot-projection`、`tools.automation-rules`、`tools.automation-execution`；`remote.*` 包含 9.1–9.3 既有 11 项、9.4 新增 4 项（`remote.ssh-remote-files`、`remote.ssh-terminal-args`、`remote.ssh-frame-protocol`、`remote.ssh-daemon-recovery`）以及 9.5 新增 4 项（`remote.mobile-e2ee-v2`、`remote.mobile-e2ee-auth`、`remote.mobile-pairing`、`remote.mobile-relay-protocol`）。

## 3. 剩余未完成域与子阶段盘点

通读更新后的 [RUST-03.md](../milestones/RUST-03.md) 并抽查 `src/main/` 源码目录后，域 1、域 5、域 6、域 7、域 8、域 9 已全部收口，剩余待迁入或待整链验收的工作集中在域 2、域 3、域 4 与域 10。

### 域 2：用量全链路（性能收口与全应用验收）

核心解析与单文件/跨文件聚合已迁入 `tavro-usage`，剩余两项验收与性能收口任务，可并行推进但均需在真实工作流与标准 Node 24 环境下采样：

- **2.5c.1 Antigravity 外部库性能收口**：`compact-v1` 与完整缓存对照已完成，但两轮 20 库场景仍慢 11.9% 与 3.6%，需消除高负载与尾延迟回退并完成稳定性能验收（依赖 `tavro-usage` 现有 Antigravity 解析器，可独立并行）。
- **2.6 用量全链路端到端验收**：五家完整返回值与持久源缓存已通过真实 worker 验证，但旧新整链对照、扫描到 UI 的延迟以及全应用进程树 RSS 仍待测量（建议在 2.5c.1 收口后统一测量，或与 UI 采样同步进行）。

### 域 3：知识与文本记忆（边界语义与多客户端验收）

`tavro-knowledge` 的主体读写、事务快照与 MCP 基础能力已就位，剩余两项兼容性与客户端验收，可按客户端/平台拆分为并行子任务：

- **3.2 完整 YAML 标签、特殊数值与平台路径语义**：此前已修复超大整数舍入及部分显式标签，但集合标签（`!!set`/`!!omap`/`!!pairs`）、复杂对象键及 Windows/Linux 路径语义边界仍待最终补验并统一勾选。
- **3.3 多客户端与跨平台实机验收**：当前仅通过 Codex `app-server` 到 MCP 的合成库搜索与分页拒绝（模型轮次为 0），Claude、Antigravity 真实客户端接入以及远程、移动端、Windows/Linux 实机验收仍待完成（依赖各客户端本机或远程测试环境，可按客户端拆路并行）。

### 域 4：会话数据（跨平台与全恢复验收）

`tavro-history` 已完成 4.1、4.2a–4.2c 全部 provider 历史解码、FTS5 搜索索引与 `agent-session-journal` 持久化，以及 4.3a 损坏 UTF-8 物理字节偏移修复，仅剩整域综合验收：

- **4.3 全会话恢复、损坏输入与跨平台/远程/移动端验收**：当前仅覆盖 Pi 与 Codex 的部分本机合成边界，需补齐其余 provider（Claude、OpenCode、Hermes、OMP、Grok、Antigravity）的损坏输入恢复及远程/移动端/Windows/Linux 实机验收（可与 3.3 的远程/跨平台环境复用，也可独立拆路执行）。

### 域 10：桌面与发布（尚未拆分）

域 10 尚未开展 Rust 迁移或拆分，当前仍由 Electron 与 TypeScript 宿主承载，涵盖以下源码模块（对应 `src/main/` 下独立子目录）：

- **窗口、菜单、托盘与系统集成**：`src/main/window/`、`src/main/menu/`、`src/main/tray/`、`src/main/notifications/`、`src/main/windows/`、`src/main/windows-dpapi/`。
- **内置浏览器与 Code Workbench 嵌入**：`src/main/browser/`、`src/main/browser-passwords/`、`src/main/code-workbench/`。
- **自动更新、安装器与三平台分发打包**：`src/main/updater/`、macOS/Linux/Windows 安装包签名验证与全应用启动/内存/延迟基准。
- **拆分与前置建议**：域 10 必须先完成宿主技术选型隔离验证（保留浏览器、Code、PTY 与全部现有交互兼容），再按「更新/分发工具链」「系统集成（托盘/通知/窗口状态）」「浏览器与 Code 嵌入桥接」拆分为可独立验证的子项；其中更新清单校验、窗口状态持久化等无 UI 耦合子模块可提前并行，完整三平台安装包与全应用基准依赖其余所有域合入同一集成分支后执行。
