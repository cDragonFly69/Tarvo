# RUST-03 域 7（模型与账号）拆分设计与 7.1 落地报告

本报告给出 RUST-03 域 7（模型与账号）的 `7.1`–`7.5` 拆分方案，并记录 `7.1 额度响应解析与模型目录规范化` 向 Rust（`tavro-usage` + `tavro-cli`）迁移与 TS 宿主接入的验证结果。整个域 7 严格遵循「不复制凭据权威」原则：OS 钥匙串、SafeStorage、OAuth Token 与账号持久化继续由桌面宿主掌握，Rust 仅承担纯计算、协议解析、目录规范化与状态分类。

## 1. 防回归核对（对照 `docs/bug-checklist.md`）

在进入设计与编码前，逐项核对了 `docs/bug-checklist.md` 中与模型目录、账号同步及 Rust 迁移边界相关的历史问题。本次 `7.1` 迁移通过以下约束防止同类问题复发。

- **BUG-001（有界容量上限）**：`quota_response` 对单次响应体设定 `2 MiB` 上限（OpenCode Go 状态页设定 `1_000_000` 字符上限），`model_catalog` 对目录条数设定 `4,096` 上限，超出时安全截断或拒绝，不发生无界内存增长。
- **BUG-002 / BUG-003（模型选择器与账号实时同步）**：`7.1` 仅替换异步探测与额度抓取内的纯解析/规范化步骤，不改动 `AgentModelCatalogService`、`use-antigravity-provider-sources` 的订阅通知或 `sessionId` 失效刷新链路，也不引入孤立前端缓存。
- **BUG-006（Rust 与 JS 语义等价性）**：在 `tavro-usage/src/quota_response.rs` 中实现与 `String.prototype.trim()` 一致的 `is_js_whitespace`（保留 `U+0085` NEL 不裁剪），并保持百分比 `[0, 100]` 钳位、空值语义与整数时间戳序列化一致；`tavro-rust` 二进制缺失时显式报错，不静默回退到 TS 解析器。
- **BUG-009（提供商存在性互斥去重）**：`7.1` 不修改渲染层「客户端当前配置」与具名订阅/官方账号的互斥展示逻辑；后续 `7.3` 若将提供商分组投影迁入 Rust，必须保留存在性互斥判断。

## 2. 域 7（`7.1`–`7.5`）拆分设计

域 7 覆盖「模型目录、额度计算、凭据/账号切换、provider 协议与流式终态」，按纯度、依赖边界与验收粒度拆分为五个独立子阶段。各子阶段均通过 `@tavro/process-host` 调用 `tavro-rust`，不直接持有或写入外部网络请求与系统凭据库。

### 7.1 额度响应解析与模型目录规范化（本次已落地）

- **职责范围**：将高频、无副作用的提供商额度响应解析（Antigravity CLI JSON、Muse CLI JSON、OpenCode Go usage/billing JSON、Kimi usage JSON、Cursor usage summary / current period / legacy quota）以及模型目录规范化、去重与合并（`normalize_and_dedupe_models`、`merged_agent_model_catalog_models`、`configured_catalog_choice`）迁入 `tavro-usage`。
- **接口与边界**：在 `tavro-cli` 新增持久 NDJSON 子命令 `quota-and-catalog`，宿主通过 `src/main/rate-limits/rust-quota-catalog-client.ts` 调用；时间格式本地化描述（`resetDescription`）留在宿主按系统 locale 生成，Rust 保持零 locale 依赖与零网络/凭据访问。
- **可验证标准**：Rust 单元测试、TS/Rust 真实二进制逐字段等价测试，以及缺失二进制时的显式失败断言全部通过。

### 7.2 额度窗口聚合、跨源合并与缓存失效

- **职责范围**：迁移 Claude 多来源额度窗口去重与陈旧快照判定（`isStaleClaudeUsageWindow`、`isSameClaudeUsageWindow`）、Codex RPC/backend 窗口分类与余额映射、MiniMax 模型剩余额度筛选与脱敏，以及 `rate-limits/service` 的多账号刷新冷却与 `retry-after` 调度计算。
- **接口与边界**：复用 `quota-and-catalog` NDJSON 通道或拆出独立状态机入口，输入为内存窗口快照与当前时间戳，输出为合并决策与下次可刷新时间戳；不持有定时器或网络客户端。
- **可验证标准**：覆盖跨窗口容差（60s）、单调递增防回退、MiniMax 1004 状态码识别及多账号并发防抖的单测与 E2E 等价用例。

### 7.3 凭据发现、账号指纹与切换协调（不复制凭据权威）

- **职责范围**：将非敏感账号元数据解析（邮箱、套餐类型、auth 来源标签）、账号指纹归一化、以及提供商列表去重（落实 BUG-009 的原生配置与具名账号互斥）迁入 Rust，统一为账号切换器与模型选择器提供只读投影。
- **接口与边界**：系统钥匙串（Keychain）、Windows DPAPI / SafeStorage、OAuth Token 刷新与文件系统读写仍完全归属桌面宿主；Rust 仅接收脱敏后的元数据或路径列表，严禁在 Rust 侧持久化或缓存明文密钥。
- **可验证标准**：账号指纹碰撞、BUG-009 互斥去重矩阵以及脱敏审计测试（确认请求/响应日志零密钥泄露）。

### 7.4 Provider 协议适配与请求/响应编解码

- **职责范围**：迁移各 provider（Antigravity、Claude、Codex、DeepSeek、OpenCode）的模型 ID 映射（在现有 `antigravity_models.rs` 基础上扩展）、请求参数规范化（Fast 模式、`serviceTiers`、思考等级校验）与结构化响应帧解码。
- **接口与边界**：纯内存字节/JSON 编解码，不发起 HTTP 请求或派生 provider 子进程。
- **可验证标准**：覆盖各 provider 参数矩阵的 golden fixture 编解码往返测试。

### 7.5 流式终态机与错误分类

- **职责范围**：迁移 SSE / JSONL 流式响应的终态判定（正常结束、截断、工具调用挂起）、HTTP/RPC 错误分类（`usage-request-failure-kind`、`claude-usage-error-classification`、`codex-rpc-failure-kind`）与有界错误摘要脱敏。
- **接口与边界**：通过有界流式状态机接口消费宿主喂入的分片字节流，产出结构化终态与可重试分类；不接管网络 socket。
- **可验证标准**：异常断流、HTML 重定向登录页误判防护、401/403/429 分类与错误脱敏测试。

## 3. 7.1 实现摘要

本次在严格隔离边界内完成了 `7.1` 的 Rust 迁移与宿主接入，未触碰域 5、域 6 及 `docs/milestones/RUST-03.md`。

- **Rust 核心库（`native/tavro-rust/crates/tavro-usage/`）**：新增 `quota_response.rs` 与 `model_catalog.rs`，并在 `lib.rs` 导出公共 API；内置 `is_js_whitespace`、`MAX_QUOTA_PAYLOAD_BYTES`（2 MiB）与 `MAX_MODEL_CATALOG_ITEMS`（4,096）有界约束。
- **Rust CLI（`native/tavro-rust/crates/tavro-cli/`）**：新增 `quota_and_catalog.rs` 持久 NDJSON stdio 服务（单行上限 8 MiB），在 `main.rs` 注册 `quota-and-catalog` 子命令及 `Capabilities` 声明（`usage.parse.quota-responses`、`models.normalize-catalog`）。
- **TS 宿主接入（`src/main/rate-limits/` 与 `src/main/native-chat/agent-model-catalog/`）**：新增 `rust-quota-catalog-client.ts`（通过 `@tavro/process-host` 的 `spawnProcess` 启动 `tavro-rust quota-and-catalog`，缺失二进制直接抛错）；已接入 `antigravity-usage-fetcher.ts`、`muse-usage-fetcher.ts`、`opencode-go-usage-api.ts`、`kimi-fetcher.ts`、`cursor-fetcher.ts` 与 `agent-model-catalog-lister.ts`。

## 4. 验证结果

全部检查均在最终修改后于本工作区实际运行并通过，未触碰域 5、域 6 及 `docs/milestones/RUST-03.md`。

- **Rust Clippy**：`cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings` 退出码 `0`（0 warnings）。
- **Rust 全工作区测试**：`cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace` 全部通过（含 `tavro-usage` 新增 `quota_response` 5 项、`model_catalog` 3 项单元测试，以及全工作区现有集成与单元测试）。
- **Release 编译与产物指纹**：`node config/scripts/native-build/build-rust-runtime.mjs` 编译生成 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `d2e68096d4a286d6c6c609e01fce49b43e4654bc88d39381e26e929751296ded`；`tavro-rust capabilities` 已列出 `usage.parse.quota-responses` 与 `models.normalize-catalog`。
- **Node 类型检查与静态检查**：`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json`、`oxfmt --write` 与 `oxlint`（9 个改动文件，172 条规则，0 warnings / 0 errors）全部通过。
- **Vitest 真实二进制 E2E 与等价测试**：运行 6 个测试文件共 41 项用例全部通过（943 ms），覆盖真实 `tavro-rust` 二进制对 Antigravity（含 `U+0085` 空白边界）、Muse、OpenCode Go、Kimi、Cursor 额度解析与模型目录规范化/合并/别名解析的逐字段等价性，以及缺失二进制时的显式失败断言。
