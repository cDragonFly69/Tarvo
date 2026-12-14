# RUST-03 域 10.3（浏览器与 Code Workbench 安全边界、导航与密码存储策略）验收报告

日期：2026-12-14  
分支：`cDragonFly69/rust-103-browser-code`（基于 `cDragonFly69/rust-102-desktop-system` 切出）  
范围：将浏览器安全边界与导航/快照策略、密码保险库确定性核心及 Code Workbench 安全与清单校验核心迁入 `tavro-desktop`，保持 Chromium `WebContentsView`/CDP 传输、Electron `safeStorage` 及 `code-server` 子进程管理位于既有 TS/Electron 原生壳层。

## 1. 宿主边界与迁移范围

本阶段严格遵守 Electron 原生壳层与 Rust 确定性核心分离原则，仅迁入无 UI 与系统句柄耦合的纯策略、解析、规范化、去重与安全边界判定，所有集合与文本处理均设置显式有界上限以防止 `BUG-001` 类无界增长故障。

| 业务域 | Rust 核心模块 | CLI 子命令与 Capabilities | TS 宿主桥接与接入点 |
| --- | --- | --- | --- |
| 浏览器导航、协议白名单、权限与 Cookie 路由 | `tavro-desktop::browser_policy` | `desktop-browser-policy`（`desktop.browser-navigation`） | `src/main/browser/rust-browser-policy-client.ts`、`browser-session-permission-policy.ts`、`browser-popup-new-tab-intent.ts`、`browser-external-app-launch.ts` |
| `agent-browser` 快照文本预算与裁剪规则 | `tavro-desktop::browser_policy` | `desktop-browser-policy`（`desktop.browser-snapshot`） | `src/main/browser/rust-browser-policy-client.ts`、`agent-browser-snapshot-delta.ts`、`agent-browser-snapshot-arguments.ts` |
| 密码保险库 Origin 匹配、CSV 导入与保存决策 | `tavro-desktop::password_vault` | `desktop-password-vault`（`desktop.password-vault`） | `src/main/browser-passwords/rust-password-vault-client.ts`、`browser-password-origin.ts`、`browser-password-csv-import.ts`、`browser-password-import-merge.ts`、`browser-password-save-decision.ts`、`browser-password-vault-file.ts` |
| Code Workbench 安全边界与扩展清单验证 | `tavro-desktop::code_workbench` | `desktop-code-workbench`（`desktop.code-workbench`） | `src/main/code-workbench/rust-code-workbench-client.ts`、`code-server-origin.ts`、`code-server-auth.ts`、`code-server-validation.ts`、`code-server-extension-bridge.ts` |

## 2. Rust 核心实现与安全边界要点

本次未引入任何额外第三方重型依赖，仅复用 `tavro-desktop` 既有依赖（`serde`、`serde_json`），同时完整保留 10.1 全部 3 项与 10.2 全部 5 项 `desktop.*` 能力。

- **浏览器导航与快照核心（`browser_policy.rs`）**：实现最大 8 KB URL 长度与控制字符校验、`http(s)` 规范化、`file:` 与跨 `chrome-extension:` 拦截、`NEVER_EXTERNAL_APP_PROTOCOLS` 外部协议黑名单、OAuth/空白弹窗意图判定、会话自动授权与 `camera` 优先于 `microphone` 的站点权限映射、最大 4,096 域名的导入 Cookie 作用域匹配，以及 `agent-browser` 单行 200 字符截断（保留 `[ref=eN]`）、整页 6,000 字符预算（上限 8,192 行）与 8 KB 文本参数预算检查。
- **密码保险库确定性核心（`password_vault.rs`）**：实现 `http(s)` Origin 提取与 eTLD+1（含 `github.io` 等私有/多段后缀与 IPv4/IPv6）同站匹配及按最近使用排序、RFC 4180 CSV 解析（支持 UTF-8 BOM、引号转义、嵌入换行、1 MB / 3,000 行 / 字段长度上限与表头别名优先级）、导入合并去重与冲突规划、Chrome 保存/更新决策表，以及上限 10,000 条目的保险库信封与索引格式校验；Electron `safeStorage` 加解密仍由 TS 宿主执行且不输出明文日志。
- **Code Workbench 安全与清单核心（`code_workbench.rs`）**：实现 `http://127.0.0.1:<port>` 环回 Origin 与 `workbench-port.json`（`1..=65535`）校验、`HttpOnly` 认证 Cookie 解析、WebSocket Bridge 升级常时间令牌比对与 `Origin` 拒绝、会话 ID / 打开请求 / 命令相对路径防遍历校验、精确工作区导航校验、扩展脏文件状态消息校验（拦截控制/双向格式字符）与扩展 `package.json` 清单验证（`activationEvents` 上限 512 项）。
- **零静默降级保障**：三个 TS 宿主桥接均通过 `@tavro/process-host` 的 `runProcessSync` 调用 `tavro-rust`；二进制缺失、启动失败、超时、非零退出或非法 JSON 时显式抛出 `BrowserPolicyRustUnavailableError`、`PasswordVaultRustUnavailableError` 或 `CodeWorkbenchRustUnavailableError`，严禁静默回退到旧 TS 实现。

## 3. 门禁验证结果

所有 6 道门禁均在最终代码状态下通过验证：

1. `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过（零告警）。
2. `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全量通过（`tavro-desktop` 新增 8 项单元测试连同 10.1/10.2 全部通过）。
3. `node config/scripts/native-build/build-rust-runtime.mjs`：成功构建 release `tavro-rust`（`native/tavro-rust/.build/darwin-arm64/tavro-rust`），`capabilities` 已同时注册 10.1（3 项）、10.2（5 项）与 10.3（4 项，共 12 项）`desktop.*` 能力。
4. `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过（零报错）。
5. `oxfmt --write` 与 `oxlint`：本批修改/新增全部 18 个 TS 文件零警告零报错。
6. Vitest 回归：
   - 域 10.3 真实二进制回归 `src/main/browser/desktop-domain10-3-rust.test.ts`（5/5 通过，覆盖全部新增 `desktop.*` 能力、安全边界用例与缺失二进制显式报错）；
   - 域 10.1/10.2 与 `browser`（`guest-lifecycle`/`agent-browser`/`site-settings`）、`browser-passwords`、`code-workbench` 既有测试共 25 个测试文件、109 项测试全量通过，外加 10.1/10.2 `window`/`updater`/`windows` 14 个测试文件（61 项通过，1 个 Windows 专属测试在 macOS 按条件跳过）。
   - 注：未改动的 `src/main/code-workbench/code-server-process.test.ts`（3 项真实进程树退出验证）因当前隔离沙箱环境进程信号观察限制在改动前基线即失败，不属于本次 10.3 回归。
