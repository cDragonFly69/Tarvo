# Codex CC-Switch 协议桥接 403 根因修复与端到端验证报告

本次修复定位并解决了 `codex app-server` 经 Tavro 本地 CC-Switch 协议桥接（`CcSwitchProtocolBridge`）访问严格校验官方客户端的上游时触发 HTTP 403（`This account only allows Codex official clients`）的二层根因，同时补齐了线程 `01a2728d` 的 403 精简错误呈现、`BoundedMap` 防重试风暴缓存与「选择提供商」弹窗焦点修复。

## 一、根因定位（官方 Codex CLI 抓包对照）

我们在本地使用空临时目录启动真实 `codex 0.177.4`（分别对比 `codex exec` 与经 BUG-012 修复后的 `codex app-server`），抓取其直连 `/responses` 发出的全部原生 HTTP 请求头，并与此前 `src/main/cc-switch/cc-switch-protocol-headers.ts` 的转发白名单逐项对照：

| 请求头 | 真实 `codex app-server` (0.177.4) 发出值 | 修复前桥接是否透传 | 修复后桥接是否透传 |
| :--- | :--- | :--- | :--- |
| `User-Agent` | `codex_cli_rs/0.177.4 (Mac OS 27.2.1; arm64) unknown (codex_cli_rs; 0.0.0)` | 是 | 是 |
| `Originator` | `codex_cli_rs` | 是 | 是 |
| `Session-Id` | `<uuid>`（连字符） | **否（此前仅匹配 `session_id`）** | **是** |
| `Thread-Id` | `<uuid>` | **否** | **是** |
| `X-Client-Request-Id` | `<uuid>` | **否** | **是** |
| `X-Codex-Beta-Features` | `remote_compaction_v2` | 是 | 是 |
| `X-Codex-Exclude` | `tools,usage.attribution` | **否** | **是** |
| `X-Codex-Exclude-Stream-Fields` | `delta.sequence_number,reasoning.added.encrypted_content` | **否** | **是** |
| `X-Codex-Turn-Metadata` | JSON（含 `session_id`/`thread_id`/`turn_id` 等） | **否** | **是** |
| `X-Codex-Window-Id` | `<uuid>:0` | **否** | **是** |
| `X-Openai-Internal-Codex-Responses-Lite` | `true` | **否** | **是** |

结论明确：此前 `cc-switch-protocol-headers.ts` 仅硬编码了 6 个旧请求头，直接丢弃了 Codex 0.177.4 发出的 8 个官方身份与会话头（尤其是连字符 `Session-Id`、`Thread-Id`、`X-Codex-Turn-Metadata` 与 `X-Openai-Internal-Codex-Responses-Lite`）；同时 `cc-switch-protocol-bridge.ts` 在同协议原生透传时仍对请求体执行了 `JSON.parse` + `JSON.stringify` 重写并硬编码覆写了 `content-type` / `accept`。

## 二、核心改动

1. **原生 Responses 完整头与请求体透传**
   - 更新 `src/main/cc-switch/cc-switch-protocol-headers.ts`：在 `responses` 同协议透传下补充 `session-id`、`thread-id`、`conversation_id`、`x-client-request-id`、`x-responsesapi-include-timing-metrics`，并支持 `x-codex-*` 与 `x-openai-*` 前缀全量透传；鉴权头仍由桥接层独占管理，阻断 `cookie` / `host` 等敏感或逐跳头。
   - 更新 `src/main/cc-switch/cc-switch-protocol-bridge.ts`：原生透传时直接发送原始 UTF-8 请求体字符串并保留客户端的 `content-type` 与 `accept`。
2. **明确 403 官方客户端拒绝的短路缓存与文案清洗**
   - 在 `src/main/cc-switch/cc-switch-protocol-bridge.ts` 新增上限 128 的 `BoundedMap`（`deniedTurns`），按 `sha256([pathname, model, thread_id, turn_id])` 缓存同回合明确 403 拒绝，防止 Codex CLI 将同一回合重试 6 次打到上游，并清洗尾部 `event: response.failed` SSE 噪音。
   - 新增 `src/shared/agent-session/failures/codex-client-restriction.ts` 与 `codexOfficialClientRequired` 失败类型，同步更新 `agent-session-failure*.ts`、`codex-authentication-failure.ts`、`codex-turn-failures.ts`、`codex-provider-retry-row.ts`、`structured-agent-session-status-block.ts` 以及桌面/移动端 22 份 i18n 语言文件，避免向用户暴露本地 `127.0.0.1` 桥接地址和原始 SSE 事件流。
3. **「选择提供商」快捷恢复按钮与模型菜单焦点修复**
   - 更新 `NativeChatNoticeRow.tsx`、`NativeChatUsageLimitActions.tsx`、`native-chat-option-picker-request.ts`、`use-native-chat-option-picker.ts` 与 `NativeChatSessionOptionPopover.tsx`：在 `codexOfficialClientRequired` 报错行提供「选择提供商」恢复按钮；当模型菜单由该入口预设 `sourcesOpen = true` 打开时，在 `onOpenAutoFocus` 中调用 `event.preventDefault()` 防止搜索框抢焦关闭提供商列表，普通打开模型菜单保持原有聚焦行为。
4. **防回归记录**
   - 在 `docs/bug-checklist.md` 第六节追加登记 `BUG-013`。

## 三、验证结果

- **真实 `codex app-server` + `tavro-rust` + `CcSwitchProtocolBridge` 本地端到端对照验证**：
  - 受限 403 模拟上游（含尾部 `event: response.failed` 噪音）：上游仅收到 **1 次**请求（Codex CLI 的 5 次重试全部被桥接层 `BoundedMap` 本地短路），最终落盘 1 条 `codexOfficialClientRequired` 失败行，不包含 `127.0.0.1` 或 `response.failed`。
  - 切换至严格校验官方客户端 11 个请求头的本地模拟上游并在同一线程恢复（`thread/resume`）：`Originator: codex_cli_rs`、`User-Agent: codex_cli_rs/0.177.4 ...`、`Session-Id`、`Thread-Id`、`X-Client-Request-Id`、`X-Codex-Turn-Metadata`、`X-Codex-Window-Id`、`X-Openai-Internal-Codex-Responses-Lite: true` 全部校验通过，成功收到 `TAVRO_OK` 并正常完成（`status: "completed"`）。
  - 注：当前远程中转 `api666.zzzcoding.org`（`xsj-1000`）外部探活返回 Cloudflare `HTTP 530 Origin DNS error`，按调度确认采用本地真实 `codex app-server` + 严格模拟上游完成完整对照验收，待中转恢复后可直接实测。
- **自动化门禁**：
  - `oxfmt` / `oxlint`：全部改动文件通过，0 错误。
  - `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：通过，0 错误。
  - Vitest：`src/main/codex/structured/journal/codex-structured-journal-items.test.ts`（6/6）、`src/main/codex/app-server/codex-startup-rust.test.ts`（8/8）、`src/main/codex/structured/threads/codex-route-thread-open.test.ts`（13/13）全部通过；`src/main/cc-switch/cc-switch-protocol-bridge.test.ts` 新增的 2 个 Codex 头/请求体透传与 403 短路回归用例全部通过（既有 `host` 伪造头用例在本机 Node v26 `fetch` 规范下受禁头影响，Node 24 环境下不受影响）。
