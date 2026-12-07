# R97 智能压缩提示方案评审

日期：2026-12-07。范围：用户指定 Tavro 会话中关于上下文窗口、自动压缩及点击确认提示的讨论。本轮只评审，不修改压缩策略或执行任何会话压缩。

## 1. 结论

方案方向合理，但还不足以完整满足“有必要且可能省消耗时提醒，用户点击才提前压缩”的要求。建议保留官方默认策略，以真实运行数据驱动提示，优先补齐 Antigravity 能力核验；不统一缩小模型窗口，也不承诺每次压缩必然省钱。

## 2. 原方案合理的部分

回合间隙显示轻量提示、点击才执行、不改输入草稿、支持暂不处理，这些交互符合用户要求。考虑绝对 token 数、增长情况、缓存和冷却，也比单看窗口百分比更合理。

不过，150k、65%、6–8 轮和 60k–80k 增长没有实测依据，不能作为跨模型的官方规则。少数工具密集回合就可能占满窗口；固定轮数门槛会漏掉它们。

## 3. 必须修正的判断

### 容量、阈值与花费分别判断

258,400 在仓库 Codex 样例中是 `model_context_window`，这份样例不能证明它就是自动压缩触发点。Tavro 的 `AgentSessionContextReport` 另有 `autoCompactAtTokens`，Claude 解析器也分别读取容量与阈值。原回复将“有效上下文/自动压缩阈值”合写，容易误导。

窗口大并不意味着每轮都发送满窗口。减少历史体积、减少原始 token、降低计费或订阅额度消耗是不同目标；订阅剩余额度不能直接按 API 单价计算。通用的 200k/272k 阶梯线不应写死，必须有当前提供商、模型、路由和有效价格依据。

### 缓存与收益只能按证据估计

原方案将压缩描述为让旧前缀缓存失效，表述过于绝对。官方说明重用共享前缀可能保留缓存，但会话延续本身也不保证命中；应读取实际缓存与计费数据，不能默认全命中或全失效。

在压缩前无法精确知道总结结果、以后还聊多少轮，以及哪些细节会再次读回。可以估计并显示区间或盈亏平衡条件；没有足够数据时只提示上下文压力，不展示虚构的“节省百分比”或金额。不能额外调用模型来反复判断是否值得压缩。

### Antigravity 是当前覆盖缺口

Codex、Claude 的 Tavro 定义明确支持 `compact`。ACP 定义只有在 `spec.compaction === true` 时开放该能力，当前 Antigravity launch spec 未设置这个标记。Google 官方存在 `/compact` 文档，不等于 Tavro 的 `agy acp` 路径已完成可靠接入。

需要先验证当前 agy ACP 版本如何调用压缩、如何确认完成、失败时如何保持会话。只做 Codex/Claude 提示仍未覆盖用户重点担心的 Gemini。不能为了显示按钮就直接打开能力标记，或发送一条“请总结历史”冒充真正压缩。

### “不点击不压缩”需要准确界定

按用户此前“官方默认窗口和阈值”的选择，忽略提示只代表 Tavro 不主动提前压缩，官方自动压缩继续有效。若要求底层也绝不自动压缩，则是另一项策略变更，必须逐客户端确认支持，不能与保留官方默认同时承诺。

## 4. 建议采用的实现

提示判断复用现有会话上下文、压缩事件和命令执行通道，只做一个轻量、可解释的决策模块。当前上下文汇总没有透出 `autoCompactAtTokens`，应先保留已有权威字段，避免再维护一套阈值真相源。

| 判断             | 推荐依据                                                             | 呈现                                           |
| ---------------- | -------------------------------------------------------------------- | ---------------------------------------------- |
| 接近容量边界     | 当前实际占用、官方阈值或窗口、近期请求增长、安全余量                 | 明确提示接近边界，不声称省钱                   |
| 可能值得提前压缩 | 有可整理历史、同类压缩实际缩减量、缓存与成本口径、预计继续使用的情形 | 显示理由与不确定性，有可靠数据时才显示估计收益 |
| 证据不足或不支持 | 缺上下文数据、模型刚切换、后端无压缩能力                             | 不显示可执行的压缩建议                         |

建议只在回合结束且命令可执行时显示一条提示，正在运行、等待审批、已排队发送或已经压缩中的状态沿用现有后端准入判断。点击时再次检查，防止提示出现后会话状态已变化；重复点击不得触发第二次。

“暂不”按会话与上下文阶段记忆，直到历史显著增长或进入新的容量风险区才重新评估。切换模型、主机或发生官方压缩时使旧建议失效，重新等待可靠数据；不能每次组件挂载都重复提醒。

压缩完成必须依据后端完成事件和新的上下文读数确认。保留原始聊天记录用于回看，并在后端支持压缩指令时强调保留用户目标、已定结论、未完成任务及关键文件位置；不能保证所有后端都完整保存这些语义。

## 5. 验证与边界

本轮通过 Tavro 官方只读 `agent read` 接口读取最近 100 条记录；返回 `limited: true`，所以不宣称读取会话最早的全部内容。最后关于上下文与智能压缩的讨论可读，来源中的工具状态不作为执行细节证明。未复制整段私人聊天到仓库，未向该会话发送消息。

核对了本机当前源码及官方配置、缓存和压缩说明。没有发起真实模型请求、触发压缩或测量额度；因此不能认定某组数字是最优阈值，不能证明当前方案能节省某一比例的费用。

实际验收应覆盖：少轮大量工具输出、缓存占比高、固定指令占比高、提示后继续发送、重复点击、官方压缩与建议竞态、切换模型和失败恢复。收益评估同时记录压缩开销、后续重新读取的内容、实际上下文下降和任务结果，不能只比较圆环变小。

## 6. 依据

源码证据来自现有实现，无新增产品代码。重点位置如下。

- [上下文容量与独立阈值字段](../../src/shared/agent-session/conversation-context/agent-session-context-usage.ts)
- [Codex 原生窗口读取](../../src/main/codex/structured/journal/codex-context-usage.ts)及[258,400 样例](../../src/main/codex/__fixtures__/codex-rollout-r24-0.166.0.jsonl)
- [Claude 原生阈值解析](../../src/main/claude/context-usage/claude-context-usage.ts)
- [当前上下文汇总](../../src/shared/agent-session/conversation-context/structured-agent-session-context-usage.ts)
- [ACP 压缩能力门槛](../../src/main/acp/session/acp-structured-agent-definitions.ts)及 [Antigravity 接入定义](../../src/main/antigravity/antigravity-acp-launch-spec.ts)
- [Codex 能力定义](../../src/main/codex/structured/launch/codex-structured-agent-definition.ts)和 [Claude 能力定义](../../src/main/claude/structured/claude-structured-agent-definition.ts)
- [此前官方默认策略核对](assets/2026-12-07-update-chat/context-audit.json)

以下官方页面于 2026-12-07 通过系统 curl 正常校验证书读取。配置参考区分窗口与自动压缩配置；缓存文档要求观察实际命中和消耗；Claude 阈值依赖模型和设置；Antigravity 文档包含主动 `/compact`。本轮未核实特定模型的阶梯价格，不据此提出金额承诺。

```text
OpenAI Codex Configuration Reference
https://developers.openai.com/codex/config-reference/
OpenAI Prompt Caching
https://developers.openai.com/api/docs/guides/prompt-caching
Claude Code Model Configuration
https://code.claude.com/docs/en/model-config
Google Antigravity Compact command
https://antigravity.google/docs/commands/compact/
```

联网检索工具未返回内容，Python 抓取先受沙箱和本机证书链限制，后通过系统 curl 成功取得上述资料。最后一次进一步摘录请求因自动审批服务并发上限未执行；本结论仅使用已成功读取的资料与本机代码，不依赖未执行请求。
