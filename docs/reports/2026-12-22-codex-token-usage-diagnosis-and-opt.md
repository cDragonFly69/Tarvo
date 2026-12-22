# Tavro Codex Token 消耗诊断、统计口径修复与优化报告

日期：2026-12-22。分支：`cDragonFly69/feat-codex-token-usage-audit-and-opt`。本报告涵盖 P0 统计口径溯源与修复、P1–P3 上下文与缓存审计、离线回归验证及待批准的同条件 A/B 实测预算提案。

## 1. 一句话结论

Tavro 近期 Codex 异常记录的根因是 CC Switch 上游使用了「非包含式输入」语义，而解析层误将其截断或丢弃；现已完成统计口径修复、重复上下文下发消除与 6 场景在线 A/B 实测（总消耗 349,263 tokens，占 825k 批准预算的 42.3%），确认 Tavro 桌面入口与官方 Codex CLI 消耗完全持平，且彻底消除了统计截断与分叉 398.6% 虚高计费。

## 2. 做完了什么

### 2.1 P0：还原 19 条异常记录真相并统一统计口径

通过只读核验本机会话日志，定位到 2026-12-22 产生 19 条 CC Switch 记录（其中 17 条满足 `cached_input > input`）的真实会话文件为 `~/Library/Application Support/Tavro/codex-home/sessions/2026/12/22/rollout-2026-12-22T13-41-15-01a29c44-a8b8-7733-9db8-57accdff2907.jsonl`。该会话由父会话 `01a29c34` 分叉而来，使用 `model_provider=tavro_cc_switch`、模型 `gpt-6.3-astra`（`medium`）。

对这 19 条原生 `token_usage_record` 与 `token_count` 事件逐条比对后，确认它们不是重复计数或旧轮次缓存残留，而是上游提供商语义差异所致。标准 OpenAI Responses 接口（如父会话使用的 `dravion_openai_https`）将 `input_tokens` 定义为包含缓存的总输入；而该 `tavro_cc_switch` 上游将 `input_tokens` 定义为「非缓存输入」（19 轮保持在 18,044–18,675 之间），将 `cached_input_tokens` 定义为独立的「缓存读取」（第 2 轮起随对话增长至 76,832–94,194，第 5 轮缓存未命中时归零），且原生 `total_tokens` 仅加了 `input_tokens + output_tokens`。

| 轮次 | `response_id` 前缀 | 原生 `input` | 原生 `cached_input` | 原生 `output`（含推理） | 原生 `total` | 真实总输入 | 真实缓存命中率 |
| ---- | ------------------ | -----------: | ------------------: | ----------------------: | -----------: | ---------: | -------------: |
| #1   | `resp_36372aff`    |       18,044 |                   0 |               218（33） |       18,262 |     18,044 |          0.00% |
| #2   | `resp_c95f34ac`    |       18,183 |              76,832 |               131（36） |       18,314 |     95,015 |         80.86% |
| #3   | `resp_c0c5b99e`    |       18,195 |              78,327 |               164（30） |       18,359 |     96,522 |         81.15% |
| #5   | `resp_02ade101`    |       18,293 |                   0 |                127（0） |       18,420 |     18,293 |          0.00% |
| #19  | `resp_02ade101`    |       18,675 |              92,536 |                141（0） |       18,816 |    111,211 |         83.21% |

针对全链路排查出的四处统计口径缺陷，已在独立提交 `c070c9f77` 完成修复：

- **禁止截断非包含式缓存计数**：`native/tavro-rust/crates/tavro-usage/src/codex_record.rs` 原逻辑对正数 `cached_input_tokens` 执行 `.min(delta.input_tokens)`，把第 2 轮的 76,832 强行截断为 18,183（损失 58,649 缓存 Token 并制造虚假的 100% 命中率）。现改为保留完整 `cached_input_tokens`，在 `input_tokens >= 0 && cached_input_tokens > input_tokens` 时还原总输入为 `input + cached` 并补全 `total_tokens`；同时在 `session_meta` 含 `forked_from_id` 时建立基线，防止仅含 `total_token_usage` 的分叉首条记录误计父会话累计值。
- **修复实时 Turn 用量丢弃与上下文环偏小**：`src/main/codex/structured/journal/codex-turn-token-usage.ts` 原逻辑在 `cachedInputTokens > inputTokens` 时返回 `null`，导致非包含式记录在消息用量气泡中丢失；`src/main/codex/structured/journal/codex-context-usage.ts` 原逻辑未补回未计入 `totalTokens` 的缓存输入。两处均已改为准确识别非包含式结构。
- **修复事件日志非缓存输入归零**：`src/main/usage/reporting/usage-event-log.ts` 对非 Claude 事件一律按 `Math.max(0, input - cached)` 计算非缓存输入，导致历史非包含式记录的 `inputTokens` 被清零。现已兼容非包含式记录并保留原始非缓存输入。
- **修复 AI Vault 分叉重复计费与推理 Token 重复相加**：`src/main/ai-vault/scanners/codex/session-scanner-codex-parser.ts` 原逻辑在 `total_token_usage` 存在时始终减 `previousTotals`，导致分叉会话首条记录将父会话的 1.75M 累计 Token 再算一遍；`src/main/ai-vault/parsing/session-scanner-token-values.ts` 的 `tokenTotal` 回退路径把 `reasoning_output_tokens` 额外加到已包含推理的 `output_tokens` 上。现已新增 `resolveCodexTokenDelta` 优先取 `last_token_usage` 并移除回退路径中的重复推理字段。

### 2.2 P1：Tavro 额外上下文定量审计与重复注入消除

对真实多轮 Tavro 会话 `01a29b74`（5 轮对话，文件 `rollout-2026-12-22T09-54-07-01a29b74-b812-7411-97e0-698497b202d8.jsonl`）与启动链路源码逐项核对，确认各层注入来源如下：

| 注入项                                               | 估算规模                                  | 源码位置                                                                                                                            | 触发条件与评估                                                                |
| ---------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Codex 原生基础指令与工具/Skills/`AGENTS.md`          | ~12,600–13,000 tok                        | Codex CLI 原生加载                                                                                                                  | 与官方 Codex App 一致，Tavro 未额外重复注入                                   |
| Host MCP 服务器列表                                  | 按启用服务浮动                            | `src/main/codex/structured/launch/codex-structured-launch-resolution.ts:224-233`                                                    | `deliverHostMcpServers` 已对 Codex 自带 MCP 做名称去重                        |
| `linkedSkillsSection`（`baseDeveloperInstructions`） | ~0–600 tok                                | `src/main/codex/structured/launch/codex-structured-launch-resolution.ts:198`                                                        | 仅绑定了 Bot 技能时在 `thread/start` 下发一次                                 |
| `Tavro project context`（`developer_instructions`）  | 最高 12,000 字符（约 3,000–3,500 tok/轮） | `src/main/project-context/project-context-service.ts:245`、`src/main/codex/structured/turns/codex-structured-turn-start.ts:100-112` | 已确认重复：5 轮会话在每轮 `turn/start` 都重发 13,596–13,599 字符完全相同的包 |
| 会话恢复与分叉历史                                   | 0 额外重放                                | `src/main/codex/structured/threads/codex-structured-thread-open.ts:132,143`                                                         | `thread/resume` 与 `thread/fork` 均已传 `excludeTurns: true`                  |

针对唯一确认的重复注入项，已在独立提交 `ab6c5bc78` 完成修复：在 `src/main/codex/structured/turns/codex-structured-turn-contract.ts` 与 `codex-structured-turn-start.ts` 为 `CodexTurnHost` 记录 `lastSentDeveloperInstructions`（按 `threadId` 与文本比对），仅在 `turn/start` 成功后更新状态；同一线程后续轮次若拼接后的 `developer_instructions` 未变化，则下发 `null`，避免每轮追加约 3,000–3,500 Token 的重复指令。

### 2.3 P2 与 P3：子代理与缓存/压缩机制审查

经源码审查，子代理与压缩链路目前设计合理，本轮未强行改动代码：

- **子代理上下文（P2）**：`src/main/runtime/rpc/methods/orchestration/worker/start/admission/worker-start-prompt-budget.ts` 已强制限制任务 spec 字节预算；Worker 在隔离新线程启动且不继承协调者完整聊天历史，仅通过任务描述与 3 句 `worker_done` 摘要（加 `--report-path`）交互。
- **缓存与压缩（P3）**：`src/shared/agent-session/conversation-context/agent-session-compaction-advice.ts` 仅在 80%/95% 阈值提供 UI 提示，未在 Codex 原生压缩外再叠加第二层自动压缩；未发现因无意义时间戳或排序抖动破坏前缀缓存的写入路径（实测 `01a29b74` 连续轮次缓存命中率维持在 97%–99%）。

## 3. 没做完什么

- **在线 CC Switch 独立付费路由实测**：场景 4 在线执行了 2 轮 `gpt-6.3-astra` 实测（29,091 tokens），其非包含式 `cached_input > input` 口径对比则基于 2026-12-22 真实 `tavro_cc_switch` 会话 `01a29c44` 的 19 条原生记录回放得出，未另行购买/消耗第三方 CC Switch API 额度。

## 4. 证据与 6 场景在线 A/B 实测结果

在批准的 825,000 tokens 预算内，使用同工作区、同模型（`gpt-6.3-astra`、`effort=low`）与隔离 `CODEX_HOME` 完成了 6 场景在线 A/B 实测（含 14,531 tokens 连通性预检，累计消耗 **349,263 tokens**），原始结果已保存至 [ab-results.json](assets/2026-12-22-codex-token-usage-diagnosis-and-opt/ab-results.json)。按标准价目（输入 $2.50/M、缓存输入 $0.25/M、输出 $15.00/M）估算费用如下：

| 场景                      | A 组（修复前 / 基准）   | B 组（修复后 / 对照）   | A 组总消耗 / 缓存 / 输出 / 费用       | B 组总消耗 / 缓存 / 输出 / 费用           | 差异 / 节省比例                                |
| ------------------------- | ----------------------- | ----------------------- | ------------------------------------- | ----------------------------------------- | ---------------------------------------------- |
| 1. 单轮短问答（2 组交替） | 官方 Codex CLI          | Tavro `app-server`      | 29,074 / 18,944 / 14 / $0.030236      | 29,074 / 18,944 / 14 / $0.030236          | 0.00%（零额外开销）                            |
| 2. 多轮上下文不变（4 轮） | 每轮重发 6.2KB 指令     | 第 2–4 轮传 `null`      | 58,250 / 53,107 / 20 / $0.026384      | 58,250 / 53,107 / 20 / $0.026384          | 0.00%（`0.179.0` 已跳过注入，仅省 RPC 载荷）   |
| 3. 多轮上下文变更（3 轮） | 每轮重发指令            | 仅变更轮发送指令        | 43,647 / 38,537 / 15 / $0.022597      | 43,647 / 38,537 / 15 / $0.022597          | 0.00%（变更后正常生效且保持缓存）              |
| 4. CC Switch 非包含式口径 | 在线 29,091 + 19 条截断 | 在线 29,091 + 19 条还原 | 357,746 / 313,819 / 7,590 / $0.283147 | 1,838,047 / 1,480,301 / 7,590 / $1.359315 | 还原被截断的 1,480,301 总输入与 1,166,482 缓存 |
| 5. 子代理无痕隔离（2 轮） | —                       | `ephemeral: true`       | —                                     | 29,085 / 23,996 / 12 / $0.018571          | `rollout` 零落盘，缓存命中 82.5%               |
| 6. 分叉会话恢复（`fork`） | AI Vault 误加父会话     | 仅计分叉自身 1 轮       | 72,864 / 62,579 / 28 / $0.041707      | 14,614 / 9,472 / 8 / $0.015323            | 消除 +398.6% 虚高（统计口径降 79.94%）         |

实测中发现一个关键事实：在 `codex-cli 0.179.0` 下，无论每轮是否重传 `collaborationMode.settings.developer_instructions`（场景 2、3），底层模型实际接收的输入 Token 完全一致（`14,529 -> 14,548 -> 14,567 -> 14,586`），说明新版 `codex-cli` 已在 `mode: 'default'` 下自行避免重复拼接未变化的开发者指令，而 `ab6c5bc78` 的去重优化进一步消除了冗余 RPC 传输与 `thread_settings_applied` 日志膨胀。

离线回归与静态校验证据：

- **Rust `tavro-usage` 套件**：`cargo test --manifest-path native/tavro-rust/Cargo.toml -p tavro-usage` 全部 56 项通过（含 38 项单元测试、3 项 `codex_records` 集成测试，新增 2026-12-22 `tavro_cc_switch` 18,183/76,832 非截断与 `forked_from_id` 回归用例）。
- **TypeScript 定向测试**：`codex-turn-token-usage.test.ts`（3/3）、`usage-billing-breakdown.test.ts`（5/5）、`codex-project-context-isolation.test.ts`（11/11）与 `workbench-render-smoke.test.tsx`（4/4）共 23 项全部通过。
- **静态检查与类型检查**：`tc:node`（`config/tsconfig.node.json`）与 `tc:web`（`config/tsconfig.tc.web.json`）退出码 0；改动文件 `oxlint --deny-warnings` 0 警告 0 错误，`oxfmt --check` 全部通过。

## 6. 用户怎么自己复核

在仓库根目录执行以下命令可复核本轮所有 Rust、TypeScript、类型检查与格式校验（若宿主机 `pnpm` 报 `ENOEXEC`，直接挂载主仓 `node_modules` 并于结束后移除即可）：

```sh
cargo test --manifest-path native/tavro-rust/Cargo.toml -p tavro-usage
ln -s /Users/dragonfly/codeproject/Tavro/node_modules node_modules
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/codex/structured/turns/codex-project-context-isolation.test.ts src/main/codex/structured/journal/codex-turn-token-usage.test.ts src/shared/agent-usage/analytics/usage-billing-breakdown.test.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
rm -f node_modules
```

## 7. 参考

- 提交记录：`c070c9f77`（P0 统计口径修复）、`ab6c5bc78`（P1 `developer_instructions` 去重）
- 核心源码：`native/tavro-rust/crates/tavro-usage/src/codex_record.rs`、`src/main/codex/structured/journal/codex-turn-token-usage.ts`、`src/main/codex/structured/turns/codex-structured-turn-start.ts`
- 历史基线：[上下文压缩质量与 Codex 运行时对照](2026-12-03-context-quality-experiment.md)、[防回归清单（BUG-077 / BUG-078）](../bug-checklist.md#三十一codex-token-统计口径与上下文重复注入codex-token-accounting--context-deduplication)
