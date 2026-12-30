# Tavro Bug 清单与重构防回归检查表

> **维护约定**：
>
> 1. 每次修复 Bug 必须按所属分类登记到本清单，写明**现象、根因、修复方案、提交/测试**。
> 2. 每条记录必须附带**「重构注意事项」**——后续进行 Rust 迁移、主进程/渲染进程重构或分支合入前，必须对照本清单做防回归核对，避免同一类问题在新架构中复发。

---

## 一、消息投递与项目上下文（Delivery & Project Context）

### BUG-135：深度网络体检一键开启严格代理时可能锁定已停用的历史代理端口导致复检全线断连

2026-12-30 修复。深度网络体检一键修复最初按配置优先级直接采用历史保存的 `proxyUrl`（如已关闭的 `127.0.0.1:7890`）写入 `strictProxy: true`，当用户已切换至新端口（如 `127.0.0.1:1082`）时，一键优化后会把流量锁死到失效端口导致所有端点报不可达。

现已在 `src/main/security/network-monitor/network-deep-audit-settings-hardener.ts` 中新增 `resolveVerifiedLocalProxyOrigin`，在写入 `strictProxy` 前按「本次实测可用出口代理 > 系统代理探测 > 历史配置」顺序逐项做真实 TCP 可达性校验（`probeTcpProxyEndpoint`）；失效旧端口自动跳过，所有候选均不可达时跳过启用严格代理并提示原因，绝不盲锁死端口。回归用例见 `src/main/security/network-monitor/__tests__/network-deep-audit.test.ts` 与[交付报告](reports/2026-12-30-network-deep-audit.md)。

**重构注意事项**。任何自动启用或改写 `strictProxy` / `claudeProxy.url` 的一键修复逻辑，在保存前必须对候选回环地址完成实时 TCP 探活，且优先采用当前正在生效的系统代理或已通过体检的出口地址，禁止无条件沿用未验证的历史配置。

### BUG-134：在一个会话里切换账号，其他正在执行的会话也被换到新账号

2026-12-30 修复。Antigravity 在任一会话选账号都会替换全机唯一的登录并重启其他空闲会话；Claude 与 Codex 的会话默认跟随全局选中项，切换 Claude 账号还会断开全部 Claude 连接。

现在会话开始后固定在 `launchedAccount` 上，只有用户主动移动它才更换。Antigravity 每个账号使用独立目录，历史仍共用。见[报告](reports/2026-12-30-chat-account-isolation.md)、[规则测试](../src/main/cc-switch/chat-own-account-home.test.ts)和[目录测试](../src/main/antigravity/antigravity-account-home.test.ts)。

**重构注意事项**。任何解析会话账号的地方先问会话自己的账号，再问选中项；额度读取、等待恢复和界面显示同样如此。账号绑定独立代理出口时，Claude 会话必须继续跟随选中项。账号目录里的共享条目是链接，清理时不能跟随链接删除。

### BUG-133：代理软件后台自动测速切节点与代理远端解析失败导致 Claude 出口漂移或回落明文查询

2026-12-29 加固。部分代理软件默认开启自动测速、故障转移或负载均衡策略组，会在后台静默切换出口节点导致 Claude 出口漂移；部分仅支持 IP 连接的上游代理在远端域名解析失败时也可能中断连接或诱发本机明文查询风险。

修复落地两项防漂移与防泄露能力：1）新增本地代理控制器检测模块 `src/main/network/managed/claude-controller.ts`（兼容 Clash / Mihomo / FlClash / Sing-box `/proxies` 与 Surge `/v1/policy_groups`），严格限制仅允许本机回环地址（`127.0.0.1` / `localhost` / `::1`）严防 SSRF，在「Claude 联网体检」新增第 8 项「代理自动切节点风险」检查，并支持用户手动锁定节点与点击「切回锁定节点」调用本地 `PUT /proxies/<group>`（绝不未经用户点击自动强改）；2）新增零 `electron` 依赖的 `src/main/network/managed/claude-doh-resolver.ts`，在开启「加密域名解析兜底」且上游代理无法远端解析 Claude 域名时，沿同一条代理链走加密通道解析仅 IPv4（`type=A`）记录，带 256 条容量上限与 60 秒 TTL 上限缓存，绝不走宿主机直连或返回 IPv6/内网地址。回归测试见 `src/main/network/managed/claude-stability-p2.test.ts` 与 `src/main/security/network-monitor/__tests__/proxy-controller-client.test.ts`。

重构注意事项。控制器地址校验必须保持严格本机回环白名单（拒绝非 HTTP、路径注入、公网/局域网 IP 与 `userinfo@host`），控制器密钥仅在设置页内存使用且密码框掩码展示，不得落盘或打入日志；加密域名解析必须始终经由当前代理链转发且保持 `daemon-entry` 零 `electron` 依赖。

### BUG-132：Claude 出口频繁切换后过早恢复，广播 IP 被误判为跨区

旧逻辑只检查代理响应，出口告警停止定时复测，信任操作直接采用旧样本。同一 IP 的不同国家标注也会触发地区提醒。

现在活跃期间复查出口，命中跳变阈值即切断隧道并记录新请求。自动恢复需要连续稳定 30 分钟，手动恢复也要重新验证出口与 DNS。见[测试与截图](reports/2026-12-29-claude-jump-hard-cut.md)。

**重构注意事项**。保留按 IP 去重和真实跨区告警，复测断网、休眠、再次换 IP 和受限地区。用 claude-proxy-stall-guard.test.ts 验证连接关闭与后续 503，不能只断言状态字段。

### BUG-130：Claude 切换账号后仍走共用代理，出口检查可能与实际连接不一致

2026-12-29 修复。原先网络服务仅按全局配置选择代理，出口检查还会把代理地址拆成主机和端口，丢失登录信息。切换账号后无法保证新请求和体检使用同一条连接路径。

现在按当前账号解析代理，切换时断开旧连接并清理缓存。出口和地区检查复用同一条代理链，校时使用已有加密响应的日期。检查结果只显示去掉凭据的地址。验证见[联网防护报告](reports/2026-12-29-claude-stability-p1.md)和 [Vitest 用例](../src/main/network/managed/claude-stability-p1.test.ts)。

重构注意事项。保留代理链的顺序和认证信息，探测失败时不得直连或套用上一账号的 IP。时间偏差要以响应时刻为准。网络抓取测试需让服务端关闭长连接后再验证隧道结束。

### BUG-127：聊天翻译包含代码块、行内代码或链接时频繁误报「译文改变了代码或链接保留标记」

2026-12-29 修复。用户在聊天气泡或输入框启用翻译时，若文本包含围栏代码块、行内代码、URL 或文件路径，频繁弹出报错「译文改变了代码或链接保留标记，未采用这份译文。请重试或发送原文」。

根因有四点：1）`src/shared/tavro-tools/chat-translation-text.ts` 使用生僻 Unicode 双括号 `⟦DV_KEEP_0⟧`，大模型极易改写为全角括号、单括号、空格或小写；2）多行围栏代码块连同自然语言整段发给模型，模型容易误译或破坏代码占位符；3）`restoreTranslation` 仅做严格逐字相等校验，轻微括号/空格/大小写变形即整段拒绝；4）`ChatTranslationService` 失败时无静默重试，直接抛错给用户。

修复落地三层防护：1）在 `chat-translation-text.ts` 新增 `splitTranslationBlocks`，将围栏代码块（` ```...``` ` / `~~~...~~~`）、`<pasted-text>` 块与独立附件行切分为保留块（永不发送给模型），仅翻译自然语言块并原样拼回；2）将行内占位符升级为模型友好的 `[[KEEP_N]]`（原文冲突时自动加盐为 `KEEP_1`/`KEEP_2`…，不再直接报错），并在 `restoreTranslation` / `restorePartialTranslation` 增加宽容规范化匹配（兼容 `[...]`、`【...】`、`【【...】】`、`⟦...⟧`、空格与大小写变化），同时严格拦截索引缺失、重复或越界；3）在 `ChatTranslationService` 对真正的占位符异常附带纠偏提示静默重试 1 次，两次均失败时返回通俗友好的回退提示并保留原文。回归测试覆盖 `src/shared/tavro-tools/chat-translation-text.test.ts` 与 `src/main/tavro-tools/translation/chat-translation-service.test.ts`。

重构注意事项。任何翻译文本预处理或流式还原逻辑都必须保持「围栏代码块不进模型提示词」「冲突自动加盐」「宽容匹配仅在索引 `0..N-1` 一一对应时放行」与「最多静默重试 1 次且失败不写缓存」，防止损坏译文落库或阻断用户重试/发送原文。

### BUG-126：设置 → 网络修改本机代理端口后 `shield-settings.json` 仍保留旧端口导致全量会话发送被 `SHIELD_PROXY_UNREACHABLE` 拦截

2026-12-29 修复。用户切换本机代理软件（如从 FlClash `127.0.0.1:7890` 切换为 Shadowrocket `127.0.0.1:1082`）并在「设置 → 网络」更新代理地址后，开启「透明观测」或「完全隔离」时全部 Agent（Antigravity、Codex、Claude）发送消息均失败并抛出 `TavroShieldBlockedError: SHIELD_PROXY_UNREACHABLE`。

根因是 Tavro 同时维护 `managed-network-settings.json`（`proxyUrl` / `claudeProxy.url`）与 `shield-settings.json`（`nodes` / `bindings`）两份独立的代理配置：保存网络设置时未同步更新 Shield 中的回环本地代理节点，且 `prepareShieldLaunch` 直接对旧端口 `7890` 做 TCP 探测失败即熔断，同时 `COMMON_LOCAL_PROXY_PORTS` 也缺少 Shadowrocket 默认端口 `1082`、自动识别也未优先采用受管网络已配置的回环代理。

修复在三个位置闭环解决：1）`saveManagedNetworkSettings` 保存有效回环代理（优先 `proxyUrl`，其次 `claudeProxy.mode === 'proxy'` 的 `claudeProxy.url`）时同步更新 `ShieldSettingsStore` 中匹配的回环本地节点（保留 `id` 与 `bindings`、绝不覆盖非回环自定义节点、清空过期健康与拦截缓存），并在 `network-settings-ipc.ts` 广播 `shield:snapshotChanged`；2）`prepareShieldLaunch` 探测回环节点不可达时若受管网络配置的回环代理可达，则自动自愈并同步 `ShieldSettingsStore`，均不可达时仍严格 fail-closed 报错并提示检查代理软件或点击「重新识别本机代理」；3）`shield-auto-detect.ts` 将 `{ port: 1082, protocol: 'http' }` 加入 `COMMON_LOCAL_PROXY_PORTS`，并优先探测受管网络配置的回环代理。回归测试覆盖 `src/main/security/shield/__tests__/shield-managed-network-sync.test.ts` 与 `src/main/security/shield/__tests__/shield-auto-detect.test.ts`。

重构注意事项。任何代理配置保存或迁移路径都必须保持 `ShieldProxyNode.id` 与 `bindings` 的引用稳定性，禁止静默覆盖非回环远程代理节点，且在双端均不可达时必须维持 `SHIELD_PROXY_UNREACHABLE` fail-closed 语义。

### BUG-131：Claude 对跨国广播 IP 误报 DNS 地区不一致或地区跳变

2026-12-29 同一出口被不同来源标注为美国或西班牙时，Claude 可能误停。探测和缓存丢失了注册国，地区锁也没有先确认 IP 是否变化。主国家缺失时，受限 DNS 还可能漏拦。

修复后，DNS 可匹配当前探测的非受限使用国或注册国，受限 DNS 独立拦截。只有两个非空 IP 完全相同才跳过地区跳变判断。回归见 [Claude 稳定性测试](../src/main/network/managed/claude-stability-p0.test.ts)和[验证报告](reports/2026-12-29-claude-broadcast-egress.md)。

重构注意事项。缓存必须保留本次探测的注册国，不能把历史基线当作 DNS 允许列表，也不能让同 IP 条件跳过受限地区检查。守卫继续使用进程内基线，保持 daemon 依赖链无 Electron。

### BUG-125：Claude 代理出口跳变、休眠唤醒瞬间、Datadog 遥测上报与旧端口失活缺少闭环防护

2026-12-29 加固修复。实际使用 Claude 时存在四类高风险缺口：（1）代理节点跨国跳变、IP 突变、DNS 出口国家与代理不一致或落入受限地区时未提前熔断并切断活跃隧道；（2）系统休眠/唤醒瞬间仅做固定超时等待而未在唤醒后主动做代理协议探活验证，导致代理未恢复前提前放行；（3）Claude Code 向 `http-intake.logs.us5.datadoghq.com` 等 Datadog 遥测域名上报日志未被黑洞拦截；（4）手动配置的旧代理端口关闭后，即使系统代理已切换至新可用端口，用户仍需手动翻设置修改。

修复落地四项核心加固：（1）在 `ManagedNetworkSettings` 新增 `claudeIpLockPolicy`（`strict-ip` / `region-only` / `off`，默认 `strict-ip`）与 `claudeDnsConsistencyGuard`（默认 `true`），并在 `src/main/network/managed/claude-egress-guard.ts` 实现带并发去重与短 TTL 缓存（正常 3 分钟 / 异常 60 秒）的放行前校验器，联动 `ClaudeProxyStallGuard` 触发 `country-jump` / `ip-change` / `dns-mismatch` / `restricted-region` 硬熔断、切断活跃隧道并通过「确认并信任新出口」恢复；（2）将 Electron `powerMonitor` 的 `suspend`/`resume` 接入 `ClaudeProxyStallGuard`，休眠立即锁死并切断活跃连接，唤醒清零缓存并执行主动协议探活，探活通过才解除休眠锁，失败则平滑转入代理断流拦截态；（3）在 `claude-telemetry-blocklist.ts` 补齐 `datadoghq.com` / `datadoghq.eu` 仅针对 `claude` 源的 403 黑洞拦截；（4）代理不可达时异步探测系统代理并做协议探活，可用时通过 `suggestedSystemProxyUrl` 在顶部提醒条与拦截明细浮层提供「一键切换到系统代理」。回归测试覆盖 `src/main/network/managed/claude-stability-p0.test.ts`、`src/main/network/managed/claude-anti-ban-p0.test.ts`、`src/renderer/src/components/notifications/ClaudeProxyBlockNoticeCard.test.tsx` 与 `src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.claude-guard.test.tsx`。

重构注意事项。后续向 Rust 迁移代理转发与防护状态机时，必须保留：（1）`claude-egress-guard` 的 `proxyUrl + scope` 缓存隔离与 in-flight 并发去重，避免高并发请求触发探针风暴；（2）休眠唤醒必须等协议探活通过后才清除休眠锁，禁止按固定时间盲目放行；（3）Datadog 遥测拦截仅作用于 `source === 'claude'`，避免误伤浏览器或其他业务；（4）面向用户的 UI 文案与浮层关闭入口（右上角 `×`、Esc、外部点击）严禁退化。

### BUG-121：DeepSeek Harness（`dsh`）使用 `agentrouter` 等 Anthropic 协议 CC Switch 提供商报 `401 UNAUTHENTICATED`

2026-12-28 修复。在 DeepSeek Harness 会话中选用 `agentrouter`（`api: "anthropic-messages"`、`baseURL: "https://agentrouter.org/v1"`）并发送消息后，约 2 秒失败并报错 `Internal error: turn failed: 401 UNAUTHENTICATED`。

根因是 `dsh`（`@deepseek-ai/dsh-llm-pi-ai`）对发往 Anthropic 协议端点的请求强制覆盖 `User-Agent: deepseek-harness/...` 且其 `llm-pi-ai` schema 忽略自定义 `headers`，导致 `agentrouter.org` 以 `unauthorized_client_error`（`message: "UNAUTHENTICATED"`）返回 HTTP 401；同时 `dshCcSwitchLaunchEnv` 未走 `CcSwitchProtocolBridge`，而是直接把上游地址与明文密钥透传给 `dsh`。

修复将 `dsh` 非内置 `anthropic` CC Switch 提供商接入 Tavro 本地 `CcSwitchProtocolBridge`（与 Claude/Codex/Antigravity 一致）：`nativeBridgeProtocol` 识别 `dsh` 的协议类型，`CcSwitchProtocolBridge` 对 `dsh` Anthropic 路由启用 `delegate` 模式，由 `buildBridgeUpstreamHeaders` 注入真实 `x-api-key`、保留显式 `customHeaders` 并将 `deepseek-harness/...` `User-Agent` 替换为兼容的 `claude-cli/2.1.74 (external, cli)`；同时 `acp-launch-invocation.ts` 为走本地桥接的 `dsh` 子进程补齐 `NO_PROXY=127.0.0.1,localhost`。回归测试覆盖 `src/main/cc-switch/cc-switch-dsh-api-key-env.test.ts`、`src/main/cc-switch/cc-switch-dsh-session-switch.test.ts` 与 `src/main/cc-switch/cc-switch-protocol-bridge.test.ts`。

重构注意事项。后续若将 `dsh` Anthropic 路由迁回 Rust `native` 转发，必须在 `tavro-models::ccswitch_bridge` 同步保持「显式 `custom_headers` 优先于透传头」以及「对 `app == "dsh"` 的 Anthropic 路由替换 `deepseek-harness/...` `User-Agent`」，且不得把真实上游 API Key 写回 `dsh` 子进程环境或 `~/.dsh`。

### BUG-120：Antigravity 执行 /compact 后误报「30s 后失败」

2026-12-28 修复。Bot 主会话的压缩轮次在 30.99 秒后记录了 `compactionUnconfirmed`。旧逻辑只认固定成功短句或配对的压缩事件，漏掉了正常结束且只有用量更新或摘要的回合。界面按失败结果显示经过的时间。

Antigravity 的普通会话与 Bot 共用修复。仅当本轮正常结束、无回复正文、无显式压缩状态且收到用量更新或非空摘要时才接受静默完成。回归覆盖无正文、摘要不外泄、失败、停止和过期事件，见[测试与截图](reports/2026-12-28-antigravity-compact.md)。

重构时保留各客户端的确认规则。不能凭经过的时间、上轮用量或单独一个空回复判定成功，也不能让用量更新覆盖压缩失败。

### BUG-119：Bot 主会话重开、长历史和事件空转导致输入量过高

2026-12-28 修复。排查窗口内主会话上下文最高达到 479,950 tokens，37 个静默轮次仍读入约 4,768 万 tokens。重开时重新追加动态记忆、按文案变化重发规则、提醒回执只驻留内存以及逐封唤醒都会增加重复输入。

Bot 启动时按连接状态选择说明，重开沿用原前缀。记忆按投递回执更新，主会话空闲时按水位压缩。事件按邮箱合并，纯关闭只写状态。后台整理隔离工具指令，失败退避并保留手动入口。

重构注意事项。新上下文必须重新取得记忆，事件不能催问主人。批量邮件必须逐封保留来源、内容区间和投递记录，不能合并不同外部回复目的地或丢失图片。压缩前必须复核待发消息及阻塞状态。见[测试与复核报告](reports/2026-12-28-bot-token-budget.md)。

### BUG-001：项目上下文达到 4,000 条上限后发送消息无响应（`ZodError: <=4000 items`）

- **状态**：已修复（`c3663bdf8`）
- **分类**：消息投递 / 持久化上限 / 容错降级
- **现象**：打开已有会话发送消息后一直无回应；日志 `agentSession.delivery-loop` 报错 `delivering a queued message failed` + `ZodError: Too big: expected array to have <=4000 items (path: ["entries"])`。
- **根因**：
  1. `ProjectContextStore` 写入新条目时未在超过 `PROJECT_CONTEXT_MAX_ENTRIES`（4,000）前执行淘汰，触发 schema 校验抛错。
  2. `ProjectContextService` 在存储读取/校验异常时直接向上抛错，导致主消息投递队列中断。
- **修复方案**：
  - 在 `src/main/project-context/project-context-file.ts` 与 `project-context-store.ts` 中加入 `retainedEntries()` 满额淘汰逻辑：优先去重、再按更新时间淘汰最旧的普通条目，同时保护已排除、已人工确认及待回执引用的条目。
  - 在 `src/main/project-context/project-context-service.ts` 与 `project-context-turn.ts` 中加入超时与异常降级，上下文不可用时跳过注入并附带 `project-memory-skipped` 状态提示，不再阻塞正常发消息。
- **回归测试**：`src/main/project-context/project-context.test.ts`、`src/main/project-context/project-context-delivery.test.ts`
- **重构注意事项**：
  - 后续若将 `project-context` 迁入 Rust 或调整本地 JSON/SQLite 持久层，**必须内置容量上限淘汰（bounded retention）**，禁止无界增长触发硬校验失败。
  - 任何**辅助增强链路**（项目上下文、检索、记忆注入等）发生异常或超时时，必须**降级跳过**，绝不能阻断核心消息发送与回复主链路。

### BUG-018：Codex 后台辅助会话写入 `~/.codex/sessions/` 且 `Tavro project context —` 污染官方 Codex App 侧边栏标题

- **状态**：已修复
- **分类**：消息投递 / 项目上下文注入通道 / Codex 无痕会话隔离
- **现象**：在官方 Codex App 侧边栏中出现大量以 `Tavro project context — reference data from this project on this execution host...` 为首句/标题的会话，同时 Bot 内部只读巡检与整理（`look-around` / `reply-only`）等后台辅助调用也会在 `~/.codex/sessions/` 中落盘形成噪音会话。
- **根因**：
  1. `withProjectMemory`（`src/main/project-context/project-context-turn.ts`）将 `projectContextPacket()` 生成的 `Tavro project context — ...` 文本直接拼入 `StructuredAgentSessionTurnContextPlan.text`，经 `structuredAgentSessionRideAlong` 注入用户消息 `blocks` 开头，再由 `startCodexTurn` 放入 `turn/start` 的可见 `input` 首段；Codex 将该首段 `user_message` 写入 rollout 并索引为 `thread.preview`（官方 Codex App 侧边栏标题）。
  2. `codex-structured-launch-resolution.ts` 与 `codex-structured-thread-open.ts` 对 Bot 后台只读会话（`basis.readOnly`: `look-around` / `reply-only`）未启用 Codex 原生无痕参数 `ephemeral: true`；`source-control-read-only-policy.ts` 也未对自定义 Codex 文本生成计划强制兜底 `--ephemeral`。
- **修复方案**：
  - **内部/后台 Codex 调用全隔离**：在 `CodexBotLaunchOptions` 与 `openCodexThread` 新增 `ephemeral?: boolean`，对 `basis.readOnly` 后台会话自动启用 `thread/start { ephemeral: true }`（省略 `threadSource: 'user'` 并在无 rollout 重启时安全重建无痕线程）；在 `prepareSourceControlReadOnlyPlan` 对 Codex 文本生成计划强制兜底 `--ephemeral`；新增 `src/main/codex/configuration/homes/codex-ephemeral-home.ts` 提供仅只读复用 `auth.json` 与 `config.toml` 的临时隔离 `CODEX_HOME` 辅助函数，确保内部调用零落盘到 `~/.codex/sessions/`。
  - **正常用户 Codex 会话保持互通且消除标题污染**：在 `StructuredAgentSessionTurnContextPlan` 新增 `developerContext`，由 `withProjectMemory` 写入项目上下文；在 `StructuredAgentSessionAdapter` 与 `StructuredAgentSessionAdapterRouter` 新增 `supportsTurnDeveloperInstructions`，`CodexStructuredSessionAdapter` 声明支持该能力；`structuredAgentSessionRideAlong` 对支持开发者指令通道的适配器不再将 `developerContext` 拼入可见 `user` 文本，而是经 `dispatch` 透传至 `startCodexTurn`，与 `baseDeveloperInstructions` 合并写入 `collaborationMode.settings.developer_instructions`。其他不支持该通道的适配器保持原有内联回退行为不变。
- **回归测试**：`src/main/codex/structured/turns/codex-project-context-isolation.test.ts`、`src/main/project-context/project-context-delivery.test.ts`、`src/main/codex/structured/threads/codex-route-thread-open.test.ts`（28/28 通过，并经真实 `codex-cli 0.177.4` `app-server` 实测 `ephemeral: true` 零落盘与正常会话 `thread/list.preview` 仅为真实用户提问）
- **重构注意事项**：
  - 凡是**非用户主动发起的 Codex 后台/辅助调用**（巡检、整理、标题生成、摘要、工具探活等），必须启用 `ephemeral: true` / `--ephemeral` 或使用 `createIsolatedCodexHome`，严禁写入用户的 `~/.codex/sessions/`。
  - 向 Codex 正常用户会话注入 `Tavro project context` 等宿主参考数据时，**严禁拼入 `turn/start.input` 的可见 `user` 文本块**，必须通过 `developerInstructions` / `collaborationMode.settings.developer_instructions` 通道传递，并保留 `baseDeveloperInstructions` 不被覆盖。

### BUG-109：Tavro 跑 Codex / Antigravity 每轮重复注入并篡改项目上下文包，导致 Prompt Cache 失效与输入 Token 暴涨

- **状态**：已修复
- **分类**：消息投递 / 项目上下文 / Prompt Caching 稳定性
- **现象**：用户实测在 Tavro 内运行 Codex 或 Antigravity 时 Token 消耗远高于原生客户端。
- **根因**：
  1. `ProjectContextStore` 默认对所有项目启用 `enabled: true`，且 `projectContextPacket()` 即使在 `entries: []` 或 `enabled: false` 时仍每轮生成 ~1,200 字符的说明与空 JSON，并通过 `ProjectContextService.plan()` 无去重地注入每一轮请求。
  2. `ProjectContextStore.received()` 在每轮回执写入时递增 `file.revision`，且 `projectContextPacket()` 将 `snapshot.revision` 写入 JSON 并按当前用户消息 `query` 动态检索重排条目，导致相邻轮次文本必然不同；对 Codex 而言，`startCodexTurn` 的 `lastSentDeveloperInstructions` 去重每轮失效并反复覆盖 `collaborationMode.settings.developer_instructions`，破坏 OpenAI Prompt Cache 前缀命中（全价重算 5x–10x）；对 Antigravity / Claude 等不支持开发者指令通道的适配器而言，`structuredAgentSessionRideAlong` 将 1.2 KB–12 KB 的 JSON 拼进每一条用户消息，造成多轮对话 O(N²) 历史膨胀。
  3. `projectContextPacket()` 未过滤本会话自身的未人工确认条目，单会话工作流中每轮产生的 diff/测试/消息会在下一轮回声注入自身，形成每轮自触发缓存失效。
  4. `withProjectMemory` 在错误降级时每轮重复拼接 `Project memory unavailable...`，且 `given: existing?.given ?? shared.given` 在 `existing` 存在时丢弃 `shared.given` 回调；`acpSessionStartMeta` 合并多层 `antigravity.systemPrompt.append` 时未去重。
- **修复方案**：
  - `src/main/project-context/project-context-store.ts`：`received()` 记录投递回执时不再递增 `file.revision`。
  - `src/main/project-context/project-context-packet.ts`：精简前缀与单条 JSON 字段并将默认注入上限从 12,000 字符压至 4,000 字符，移除易变 `revision` 字段，过滤当前会话自身的未确认条目以消除单会话回声循环，并输出确定性内容指纹 `fingerprint`。
  - `src/main/project-context/project-context-session-delivery.ts` 与 `project-context-service.ts`：改为基于会话已投递指纹与确定性无 `query` 快照的按变化投递——空集合/未变化轮次直接返回 `null`（0 字符注入、0 磁盘写），禁用/清空状态仅单次短通知。
  - `src/main/project-context/project-context-turn.ts`：同一会话连续降级时仅首轮提示不可用，并同时组合调用 `existing.given` 与 `shared.given`。
  - `src/main/codex/structured/turns/codex-structured-turn-start.ts` 与 `src/main/acp/launch/acp-session-meta.ts`：忽略空白 `developerInstructions` 且不重复发送已由 `thread/start` 下发的 `baseDeveloperInstructions`；对 `antigravity.systemPrompt.append` 做去重合并。
- **回归测试**：`src/main/project-context/project-context-delivery.test.ts`、`src/main/project-context/project-context.test.ts`、`src/main/codex/structured/turns/codex-project-context-isolation.test.ts`
- **重构注意事项**：
  - 任何注入到 Codex `developer_instructions` 或 ACP `systemPrompt.append` / `user` 消息的宿主上下文，**严禁包含每轮自增的回执版本号、秒级时间戳或随每轮用户输入变化的重排列表**，否则会直接击穿模型 Prompt Cache。
  - 单会话已有历史绝不能通过共享项目上下文回声注入回同一会话；无有效条目或内容未变化时必须返回 `null`（0 字节开销）。

---

## 二、模型选择器与账号同步（Model Picker & Account Sync）

### BUG-039：子工作者模型选择器把 API 路由显示成默认 CLI 或无关订阅

- **状态**：已修复（`aba69e028`）
- **分类**：模型选择器 / 子工作者路由 / Bot 提及复用
- **现象**：Bot 以 `claude --model sonnet --effort high` 派发工作者时，即使账号目录将 Sonnet 映射至 Kernex 的 DeepSeek Flash，底栏仍可能显示 Claude 和 sonnet。
- **根因**：启动参数保存了模型别名。没有显式 CC Switch 绑定时，展示逻辑依赖全局当前提供商，遗漏会话实际启动目录中的配置及模型映射。
- **修复方案**：保留显式绑定优先级。原生会话读取启动账号目录和 CLI 配置，只按唯一端点摘要识别 API 提供商，未匹配时使用安全的来源名称。暂停切换后重新解析当前会话。验证记录和截图见[交付报告](reports/2026-12-15-worker-display-and-mention-reuse.md)。
- **回归测试**：`native-cli-route.test.ts` 验证映射、脱敏及无关账号隔离，`bot-worker-mention.test.ts` 和 `use-bot-worker-mentions.test.ts` 验证复用与额度归属。
- **重构注意事项**：
  - 菜单与派发都要按会话读取路由，不能把当前全局账号当作启动账号。
  - 端点相同不证明凭据相同。
  - 复用前要校验 Bot 归属、绑定来源和本机执行条件。

### BUG-002：Bot 调度进入会话时模型与供应商初始显示与实际不符，需点击模型选择才刷新

- **状态**：已修复（`87874149d`）
- **分类**：状态初始化 / 会话切换同步
- **现象**：从 Bot 调度跳转进入子 Agent 会话时，底部模型/供应商显示停留在旧状态，必须手动点开模型选择器才刷新为实际账号和模型。
- **根因**：`useAntigravityProviderSources` 延迟到弹窗打开才拉取账号；`useCcSwitchProviders` 在同一 app 内切换 `sessionId` 时未重新拉取；`NativeChatSessionOptionPopover` 仅在弹窗打开时触发 `ccSwitch.refresh()`。
- **修复方案**：在会话进入和 `sessionId` 变化时即触发账号与 provider 同步，不再依赖弹窗打开。
- **回归测试**：`src/renderer/src/components/native-chat/session/options/controls/use-model-provider-sync.test.ts`
- **重构注意事项**：
  - 重构会话头部/底部状态栏或迁入统一 store 时，**展示态数据不能只在 Popover 打开时懒加载**；切换会话必须按 `sessionId` 立即失效并刷新绑定状态。

### BUG-003：模型选择器与左下角账号切换器不同步，官方账号目录未优先展示实时模型列表

- **状态**：已修复（`c3663bdf8`）
- **分类**：跨组件状态同步 / 模型目录
- **现象**：在左下角切换账号后，会话模型选择器仍显示旧缓存账号；部分会话打开模型选择器未优先拉取当前官方账号的实时模型目录。
- **根因**：`use-antigravity-provider-sources.ts` 使用模块级 `cachedAntigravityAccountState` 但缺少订阅通知；多分支合入时未同步最新模型路由与官方账号目录逻辑。
- **修复方案**：
  - 增加 `publishAntigravityAccountState` / `subscribeAntigravityAccountState`，打通 `SidebarAccountSwitcher` 与模型选择器的双向实时同步，并在切换账号时清理本地模型目录快照。
  - 同步 `NativeChatModelRoutePicker`、`use-native-chat-model-browser` 与 `agent-model-catalog` 实时目录拉取逻辑。
- **回归测试**：`src/main/native-chat/agent-model-catalog/agent-model-catalog-degraded-listing.test.ts`、`use-model-provider-sync.test.ts`
- **重构注意事项**：
  - 任何**跨入口共享的账号/额度/模型缓存**必须使用统一订阅机制或单一事实源，禁止各组件各自维护孤立 `useState` 缓存。
  - 多分支合入时，凡涉及模型选择器或账号切换的文件，必须核对未提交基线与既有修复是否同时保留。

### BUG-009：提供商列表中「客户端当前配置」与具名订阅/官方账号重复展示

- **状态**：已修复
- **分类**：模型选择器 / 提供商去重
- **现象**：在「选择提供商」弹窗中，Codex 同时展示「客户端当前配置」与同额度的邮箱订阅账号，Claude Code 同时展示失效的「客户端当前配置」与可用的「Claude Official」；邮箱账号行图标退化为通用图层图标。
- **根因**：`NativeChatModelSources.tsx` 仅对 Antigravity 按 `providers.length === 0` 控制 `showNative`，对 Codex 与 Claude 硬编码了 `showNative: true`；`NativeChatModelSourceList.tsx` 对邮箱命名的订阅账号未回退到所属客户端品牌图标。
- **修复方案**：当客户端分组已存在官方或订阅账号时自动隐藏 `showNative`（「客户端当前配置」）；对官方/订阅账号按所属客户端回退对应品牌图标；将顶部「订阅账号」分类图标升级为带柔和填充的皇冠图标。
- **重构注意事项**：
  - 渲染“系统默认/客户端当前配置”占位项时，必须与具名订阅/官方账号做存在性互斥判断，避免同一账号重复出现两行。

### BUG-016：Bot 调度会话进入时模型与供应商首帧仍显示占位，未由主进程权威解析并主动下发

- **状态**：已修复（Rust `tavro-usage::session_effective_route` + `ccSwitch:selection` 联动）
- **分类**：模型选择器 / 会话有效路由解析 / 首帧同步
- **现象**：从 Bot 调度打开子 Agent 会话时，在未点开模型选择弹窗（`open = false`）的情况下，底部仍显示默认占位或「客户端当前配置」，直到点开弹窗触发多路目录拉取后才刷新为真实模型和供应商。
- **根因**：
  1. `ccSwitch:selection` 仅返回 `record.ccSwitch?.route`（Bot 调度使用订阅/默认账号时往往为 `null`），且仅对 `codex` 附加 `nativeAccount`，未输出权威的会话有效模型与供应商归属。
  2. 渲染层 `NativeChatSessionOptionPopover` 与 `useNativeChatModelEffort` 在 `route` 为空或 `ccSwitch.providers` 尚未加载完成时直接回退到 `'Client configuration'`，未消费主进程权威路由。
- **修复方案**：
  - 在 Rust `native/tavro-rust/crates/tavro-usage/src/session_effective_route.rs` 实现纯逻辑 `resolve_session_effective_route`，并在 `tavro-cli` 的 `quota-and-catalog` 服务中暴露 `resolveSessionEffectiveRoute` 操作（含敏感字段拦截）。
  - 新增 `src/main/cc-switch/cc-switch-effective-route.ts`，在 `ccSwitch:selection`（包括只读与运行中会话）统一调用 Rust 算出 `{ modelId, effort, providerId, providerLabel, accountId, source }` 挂入 `selection.effectiveRoute`。
  - 在 `NativeChatSessionOptionPopover.tsx` 与 `use-native-chat-model-effort.ts` 优先消费 `selection.effectiveRoute`，确保 `open = false` 时首帧即展示真实模型与供应商。
- **回归测试**：`native/tavro-rust/crates/tavro-usage/src/session_effective_route.rs`、`src/main/rate-limits/session-effective-route-rust.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/use-model-provider-sync.test.ts`
- **重构注意事项**：
  - 会话当前有效模型与提供商的归属判定必须保持单一事实源（Rust `tavro-usage::resolve_session_effective_route`），禁止仅在 Popover 打开时靠渲染层拼装。
  - 运行中（`canChange === false`）的 Bot 子会话同样必须返回 `effectiveRoute`，避免任务执行期间底部状态栏回退为占位文案。

### BUG-023：提供商账号登录态被误显示为 API（侧边栏/模型选择器/鉴权标签）

- **状态**：已修复
- **分类**：供应商鉴权模式判定 / 账号登录态展示 / 缓存与默认路由回退
- **现象**：使用 Codex、Claude 或 Antigravity 账号登录（含 `account:*` 订阅账号、`antigravity-account:*` 网关账号或官方登录）时，模型选择器底部的 Provider 字段或侧边栏额度区域仍可能显示「API 直连 / API 密钥配置」，或把会话默认路由显示为 API 供应商。
- **根因**：
  1. 渲染层多处仅用 `provider.authentication === 'api'` / `'official'` 或 `provider.subscription` 判定鉴权模式，未把 `account:*`、`antigravity-account:*` 账号 ID 作为账号登录的权威标识；账号登录提供商携带过期/不完整的 API 元数据时会被误判为 API。
  2. `NativeChatSessionOptionPopover` 在会话无显式 route 时直接采信 Rust/缓存回退的 `effectiveRoute.providerId`；当原生账号目录尚未加载、该回退指向一个 CC Switch API 默认提供商时，界面会按 API 提供商显示而非当前登录账号。
  3. `resolveStoredAuthMode` 把 `OPENAI_API_KEY: ""` 等空字段视为存在 API Key，使带 ChatGPT OAuth tokens 的 Codex auth.json 被归为 `authKind: 'api-key'`，进而以「API 密钥」模式展示。
- **修复方案**：
  - 新增 `provider-auth-mode.ts` 统一 `isProviderAccountAuth` / `isProviderApiAuth`（订阅标记、official 鉴权、`account:*` 与 `antigravity-account:*` ID 均视为账号登录，账号提供商即使残留 API 元数据也不再判为 API），并在 `provider-field-quota-summary`、`provider-source-account-quota`、`provider-source-categories`、`NativeChatModelSources`、`NativeChatModelSourceList`、`NativeChatModelRoutePicker`、`NativeChatSessionOptionPopover`、`use-native-chat-model-effort`、`native-chat-route-model-choices`、`use-native-chat-model-browser` 与 `CcSwitchAccountsSection` 统一复用。
  - `selectSessionDisplayProviderId` 在原生账号登录态且回退提供商为 API 时，优先匹配当前账号提供商，避免把账号会话显示成 API 默认源；无账号提供商时不再借用 API 提供商元数据。
  - `resolveStoredAuthMode` 改为仅在 API Key / token 字段为非空字符串时判定为对应模式，空字符串继续按 ChatGPT 登录处理。
- **回归测试**：`src/renderer/src/components/native-chat/session/options/controls/provider-auth-mode.test.ts`、`provider-field-quota-summary.test.ts`、`src/main/codex-accounts/credentials/codex-account-identity-auth-mode.test.ts`
- **重构注意事项**：
  - 任何新增的供应商鉴权标签/图标/额度显示必须通过 `provider-auth-mode.ts` 的共享判定读取，禁止再散落 `authentication === 'api'` 之类的临时判断。
  - 账号登录提供商的身份必须优先读取路由 ID 前缀与订阅/official 标记；凭证字段判空必须使用非空字符串校验，避免 `""` / 空白值被误判为 API Key。

### BUG-026：Codex API 会话的模型副标题和侧栏误显示官方账号邮箱

当托管订阅和 CC Switch 都有当前项时，输入框与侧栏需要显示当前会话实际使用的来源。

- **状态**：已修复（`e0e42548d`）
- **分类**：会话显示 / 有效路由解析 / 账号与 API 提供商隔离
- **现象**：Codex 使用 `xsj-1000`，模型副标题却显示托管邮箱，侧栏还可能沿用该订阅的额度。见[排查报告](reports/2026-12-15-fix-api-provider-shows-account-email.md)。
- **根因**：没有显式路由时，Rust 优先选全局当前订阅，忽略原生 `api-key`。切换来源时渲染层可沿用旧路由的标签。侧栏对没有订阅 ID 的 API 路由仍选中全局账号。
- **修复方案**：显式绑定优先。原生会话根据运行目录的鉴权种类和账号 ID 匹配当前来源。输入框、来源列表和侧栏共用展示解析，标签须匹配提供商 ID，API 卡片不套用订阅读数。
- **回归测试**：`session-effective-route-rust.test.ts`、`provider-auth-mode.test.ts`、`use-model-provider-sync.test.ts` 和 `session-quota-accounts.test.ts` 覆盖双当前项、目录延迟、双向切换和额度隔离。BUG-023 的空密钥与过期鉴权标记用例继续通过。
- **重构注意事项**：保持 BUG-016 的主进程有效路由，禁止仅凭全局 `current` 或邮箱推断身份。合并或迁移时须同时验证有无显式路由、目录缺项和旧响应晚到，禁止把官方登录改判为 API。

### BUG-029：左下角切换账号后当前会话输入框（Composer）的账号提供商未同步更新

- **状态**：已修复
- **分类**：跨入口状态同步 / 会话级 `ccSwitch` 路由 / 账号切换
- **现象**：在会话输入框的模型/账号选择器里切换账号，左下角账号条会同步显示刚切的账号；反过来在左下角 `SidebarAccountSwitcher` 中切换 Antigravity、Codex 或 Claude 账号后，当前激活会话的输入框仍停留在旧的账号提供商选择上。
- **根因**：
  1. 左下角 `useSidebarAccountSwitcher.handleSwitchAccount` 只调用后端账号选择接口（Antigravity `Select`、`selectClaudeProviderAccount`、`selectCodexProviderAccount`）并发布 Antigravity 账号状态，从未同步当前激活会话记录中的显式 `ccSwitch.route.providerId`（Codex/Claude 的 `account:*` 订阅路由、Antigravity 直连会话的 `antigravity-account:*` 路由，以及 Claude/Codex 会话中的 Antigravity 网关路由），输入框继续按旧 route 渲染。
  2. `useNativeChatCcSwitch`、`useCcSwitchProviders` 与 `useActiveSessionQuotaAccounts` 只监听窗口 focus、启动状态或手动 refresh，没有监听其他入口的账号切换事件；无显式 route 的普通/草稿会话虽跟随全局 active account，但 `selection` 与 providers 缓存不会刷新。
  3. Antigravity 侧栏切换未经过 `trackAntigravityAccountSwitch` 发送门闩；运行中会话 `canChange: false` 与未发布草稿会话也没有“下轮生效”的待应用队列。
- **修复方案**：
  - 新增 `src/renderer/src/lib/provider-accounts/provider-account-sync.ts` 与 `active-session-provider-account-sync.ts`，统一管理账号切换事件、待生效队列、账号/提供商 ID 映射（含 `account:system` 与 `antigravity-account:*`）及当前会话路由同步。
  - 左下角 `handleSwitchAccount` 在账号切换成功后调用 `syncActiveSessionProviderAccountSwitch`：仅当当前激活会话（普通聊天、草稿 pending launch、Bot 会话）确实使用该供应商或其账号路由时，才改写会话 `route` 并保留模型与思考等级；Antigravity 直连会话清空显式路由并保留所选模型，订阅/网关路由仅替换 `providerId`；API-key 会话与无关供应商会话保持不动；Antigravity 切换接入 `trackAntigravityAccountSwitch`。
  - 运行中（`canChange: false`）或尚未发布的草稿会话将目标账号记入待应用队列并在 UI 中乐观显示新账号；等会话空闲或草稿发布后，由 `useNativeChatCcSwitch` 既有状态订阅经 `reconcilePendingProviderAccountSwitch` 按与输入框一致的 `ccSwitch.select` 动作应用，实现下轮生效且前后端显示一致；空闲态 `select` 失败时立即清除待应用状态并触发 selection 刷新回滚。
  - 清空显式路由切回客户端配置时，`ccSwitch:select` 新增 `nativeEffort` 透传并由 `applySessionCcSwitchRoute` 写入 `options.effort`，避免 Antigravity 直连显式路由清空时丢失思考等级。
  - `useCcSwitchProviders` 对同一轮账号切换的 providers IPC 做 burst 合并去重；非 `local` owner 或远端 host 会话显式跳过本地会话同步。
  - `useNativeChatCcSwitch`、`useCcSwitchProviders` 与 `useActiveSessionQuotaAccounts` 订阅账号同步事件，刷新 selection、providers 与当前会话额度账号；输入框自身 `ccSwitch.select` 成功后发布 `session-route-changed` 事件，使正向同步（输入框→左下角）实时生效且不形成双向循环。
- **回归测试**：`src/renderer/src/lib/provider-accounts/active-session-provider-account-sync.test.ts`、`src/main/cc-switch/cc-switch-session-change.test.ts`（覆盖左下角切换 Antigravity / Codex / Claude、Bot 会话、草稿 pending launch、Antigravity 网关路由、busy 下轮生效、空闲失败回滚、providers IPC 去重、远端 owner/远端会话跳过、无关供应商与 API-key 会话不误改、正向同步无循环）。
- **重构注意事项**：
  - 任何跨入口账号选择（左下角、状态栏、设置页、移动端）都必须复用统一的会话路由同步入口，禁止只更新全局 active account 而不同步或失效当前会话的 `ccSwitch.route`、selection 与 providers 缓存。
  - 会话级显式订阅路由与全局默认账号是两个事实源：同步时只允许修改确实使用该供应商账号路由的会话，必须保留模型/思考等级，严禁把 API-key 或其他供应商会话强行切走。
  - 运行中/草稿会话不得绕过 `canChange` 约束热切换底层进程来源，只能排队等待空闲或发布后应用；同步事件回调中禁止再次触发账号切换，防止双向死循环。
  - `ccSwitch.select` 清空路由时必须同时考虑 `nativeModel` 与 `nativeEffort` 的恢复；本地 CC Switch 路由 API 只服务本机 local 会话，远端 host / 多端会话需走对应 host RPC，不得向本地接口传入远端 sessionId。

---

### BUG-041：Bot 设置模型配置弹窗点击选择无响应、与主模型选择器不同步且浮层越界截断

- **状态**：已修复
- **分类**：Bot 设置 / 模型路由选择 / Home Chat 同步 / 浮层布局
- **现象**：Bot 右侧「设置 → 详情 → 智能体 → API 提供商与模型」中点击提供商、订阅账号或模型后无响应，顶部展示与主聊天底部模型选择器各说各话；浮层在窄右栏打开时过宽过高、底部溢出视口被裁切，中间列账号/提供商名称被完全截断只剩「可用 1 个模型」。
- **根因**：
  1. `NativeChatModelRoutePicker.chooseSource` 在 `currentValue` 为空（Bot 尚未选模型）时直接返回，切换提供商又沿用旧模型 id，点击来源不触发 `onSelect`。
  2. `BotApiModelPicker` 只读取 `catalog.providers` 与 `route.state`，不加载 Antigravity 账号源和模型目录；`BotAgentLaunchPicker.onPick` 在已有 `ccSwitch` 路由时强制保留旧 `launch`，并设置 `setupDisabled` 屏蔽 setup 编辑，导致模型/思考等级选择被丢弃。
  3. Bot 设置保存后只写 `bots.update`，没有调用 `ccSwitch.select` 同步该 Bot 的 Home Chat 会话；主聊天选模型后也没有回写 Bot 默认 `launch`；原生模型思考等级重置为默认时后端校验不接受 `nativeEffort: 'default'`。
  4. 浮层固定 `w-[min(34rem,...)]` 且内部固定 `h-[min(28rem,60vh)]`，没有可用高度约束；中间列 `w-1/3` 且名称 `truncate`，长账号名被状态与模型数徽标挤到 0 宽。
- **修复方案**：
  - `NativeChatModelRoutePicker.chooseSource` 无条件选中目标来源并选择该来源首个已配置/可用模型；`BotApiModelPicker` 合并 Antigravity 账号源与模型目录，统一用 `botLaunchForModel` 生成 launch；`BotAgentLaunchPicker` 在保留 ccSwitch 路由时仍采用新的模型与思考等级。
  - 新增 `botHomeModelSelection`、`bot-home-model-sync.ts`：Bot 设置保存后调用 `ccSwitch.select` 并发布 selection 事件刷新主聊天；`useNativeChatCcSwitch.select` 成功后将选择回写所属 Bot 的默认 launch；原生未路由路径（`route == null`）在 Home Chat 改模型或思考等级也会回写 Bot 默认 launch，`default` effort 统一归一为未设置；`ccSwitch:select` 与 `applySessionCcSwitchRoute` 支持带 `modelPicked` 的默认 effort 重置。
  - 浮层改为 `align="end"`、`collisionPadding={12}`、可用宽高限制（`--radix-popover-content-available-width/height`）与内部滚动；中间列 40%/`max-w-72`，窄视口改为纵向布局并恢复单行弹性源列表；紧凑源列表名称换行完整显示。
- **回归测试**：`src/shared/bots/bot-launch-route.test.ts`、`src/main/cc-switch/cc-switch-session-policy.test.ts`、`src/renderer/src/components/bots/bot-home-model-sync.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/native-chat-option-bot-launch-sync.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPickers.native-sync.test.tsx`；无头验证 `docs/reports/assets/2026-12-16-sse-jitter-and-bot-settings-model-sync/verify.mjs`（浅/深色与窄视口浮层 0 越界、名称宽度与换行、点击来源/模型后状态立即更新）；详见[交付报告](reports/2026-12-16-sse-jitter-and-bot-settings-model-sync.md)。
- **重构注意事项**：
  - Bot 默认模型与 Home Chat 会话路由必须通过同一 `botLaunchForModel`/`botHomeModelSelection` 映射双向同步，不能再由两个入口各自维护选择状态。
  - 模型弹窗在窄栏与窄视口必须同时满足可用宽高约束、内部滚动、来源名称可读；新增提供商来源时不得绕过 `NativeChatModelSourceList` 的紧凑可换行约束。
  - 给 `ccSwitch.select` 增加字段时必须同步更新主进程 IPC 校验与 `applySessionCcSwitchRoute` 的 effort 重置规则。

### BUG-056：切换供应商与模型后思考等级滑块停在最低档且等级名称为空

- **状态**：已修复
- **分类**：模型选择器 / 供应商与模型切换 / 思考等级归一化与展示
- **现象**：在模型/供应商选择弹窗中切换供应商（例如 Antigravity 的 `agentroute` 或其他 API 供应商）和模型后，底部「思考 / Thinking」区域的滑块停在最左侧最低档，标题栏「思考」后面的等级文字为空，连 `Low` / `Medium` / `High` 都没有显示。
- **根因**：
  1. `NativeChatSessionOptionPopover.routeFor` 仅在 `effort.valueSource === 'applied'` 时把当前思考等级传给 `nativeChatModelRoute`。原生/Antigravity ACP 会话的档位常是 `reported` / `default` / `dispatched`，切换供应商时被当作未设置丢弃；切回原生模型时 `selectNativeChatModelOption` 也没有透传 `nativeEffort`。
  2. `nativeChatModelRoute` 只在传入的 effort 合法时计算目标模型允许的档位集合，导致 effort 为 `undefined`、`''` 或非法值时直接把 `route.effort` 留空。
  3. `nativeChatModelSettings` 在路由缺少 effort 且没有默认档位时输出 `currentValue: undefined`；`NativeChatReasoningCard` 与 `EffortSlider` 未做防御性归一化，滑块索引变成 `-1` 并进入左侧扩展位，标题回退为 `—` 或空字符串。
- **修复方案**：
  - 在 `src/shared/agent-session/options/view/effort-level-order.ts` 新增 `effortCandidateValue`、`matchEffortChoice` 与 `resolveEffortChoice`：优先保留目标模型支持的档位，支持大小写匹配；已排名档位不受支持时按档位向下回退；仍无匹配时采用目标模型可用的默认档位，最后回退到最低正向有效档位，并丢弃空值及非法 unlisted 项。
  - `nativeChatModelRoute` 始终按目标模型的允许集合归一化 effort，模型无思考能力时不写 effort；新增 `buildNativeChatModelRoute` 统一处理 official 模型与默认档位回退；Popover 的 `routeFor` 传递当前显示档位（不再限定 `valueSource === 'applied'`），`selectNativeChatModelOption` 切回原生模型时携带当前 `nativeEffort`。
  - `nativeChatModelSettings` 的路由分支、原生官方分支与原生兜底分支统一归一化 `currentValue` 和 `choices`，保留 Codex 配置 `defaultEffort` 的既有展示；完全没有可调档位时清空档位并走不支持状态。`NativeChatReasoningCard` 归一化当前档位、保证标签非空，并在两种布局下对不可调模型显示说明而非空标签滑块。`EffortSlider` 抽取 `resolveEffortSliderSelection`，处理空白值回退、大小写匹配、空标签回退与索引对齐，未修改任何前台动效。
- **回归测试**：`src/renderer/src/components/native-chat/session/options/controls/native-chat-model-settings.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/native-chat-route-model-choices.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/native-chat-session-option-set.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/use-model-provider-sync.test.ts`、`src/renderer/src/components/ui/effort-slider.test.ts`；定向运行 21 个测试文件 92 项全部通过，Web 类型检查退出 0。证据见[测试输出](reports/assets/2026-12-19-provider-model-switch-thinking-effort/unit-tests.txt)与[类型检查](reports/assets/2026-12-19-provider-model-switch-thinking-effort/typecheck-web.txt)，报告见[本次修复记录](reports/2026-12-19-provider-model-switch-thinking-effort.md)。
- **重构注意事项**：
  - 任何切换供应商或模型的路由构建都必须从目标模型声明的档位集合计算 effort，不能只依赖 `valueSource === 'applied'`，也不能在 effort 缺失、为空或非法时直接省略；不支持的旧档位必须归一化到当前模型接受的有效档位。
  - 切回原生/客户端配置路由时必须携带当前思考等级作为 `nativeEffort`，避免 `applySessionCcSwitchRoute` 清除旧路由时一并丢失 `options.effort`。
  - 展示层仍需保留防御性归一化：滑块索引、等级文案与 `aria-valuetext` 不得出现负索引、空标签或错位；修改动效时不要破坏该回退路径。
  - 明确不支持思考等级的模型继续使用既有禁用说明或不支持提示，不得为其伪造可调滑块档位。

### BUG-073：运行中会话使用生效 API 提供商（如 Kernex）时模型列表全部置灰无法选到对应模型

- **状态**：已修复
- **分类**：模型选择器 / 生效路由与运行态边界 / 同供应商切换模型
- **现象**：运行中或存在排队消息的会话在使用自定义 API 提供商（如底部显示 `Kernex (API 直连)`）时，打开模型选择弹窗看到该提供商下的模型（如 `deepseek-v4-pro`、`deepseek-flash`、`gemini-4-neon`、`gemini-4-carbon`），但全部呈置灰禁用态无法点击选中，列表顶部提示 `当前工作和排队消息结束或停止后，可更换 API 供应商。`。
- **根因**：
  1. 会话未显式写入 `record.ccSwitch` 绑定、而是通过 `readNativeCliRoute` 解析出 `effectiveRoute`（如 `Kernex`）时，`resolveSessionProviderDisplay` 返回 `activeProviderId: undefined` 而 `effectiveProviderId` 有值。`NativeChatSessionOptionPopover` 将 `activeProviderId` 作为 `currentProvider` 传给 `NativeChatModelRoutePicker`，并将 `canChangeCurrentOptions` 限定为 `route && ...`。
  2. 因此 `NativeChatModelRoutePicker` 中 `sameCurrentProvider` 与 `canChangeCurrentRouteOptions` 同时为 `false`，把「在当前已生效的同一提供商内切换后续轮次模型」误判为「更换 API 供应商」，导致所有模型被 `canSelect = false` 锁死。
  3. `selectNativeChatModelOption` 在 `!route` 且 `ccSwitch.selection.canChange` 为 `false` 时，若仍走 `ccSwitch.select(routeFor(...))` 会被主进程 `sameCcSwitchRouteSource(undefined, binding)` 拒绝，未区分同生效提供商仅切模型走 `onPickModel`。
- **修复方案**：
  - `NativeChatSessionOptionPopover` 使用 `currentSessionProviderId = activeProviderId ?? effectiveProviderId` 作为当前会话提供商标识，当 `!route && currentSessionProviderId && model.settable` 时允许在当前提供商内切换模型（`canChangeCurrentOptions = true`），同时保留跨提供商切换在运行中的禁用边界。
  - `use-native-chat-model-browser` 在浏览品牌与选中提供商时同步回退到 `effectiveRoute?.providerId`。
  - `selectNativeChatModelOption` 在 `!route` 且目标供应商等于 `effectiveRoute.providerId` 且 `canChange` 为 `false` 时走 `onPickModel(value)` 更新后续轮次模型；空闲（`canChange` 为 `true`）时继续通过 `ccSwitch.select` 固化路由。
- **回归测试**：`src/renderer/src/components/native-chat/session/options/controls/native-chat-session-option-set.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.effective-route.test.tsx`
- **重构注意事项**：
  - 区分「更换 API 供应商（需重启 CLI 子进程，运行中必须禁用）」与「在当前已生效供应商下切换模型（仅更新后续轮次选项，允许运行中切换）」，判断当前提供商时必须同时考虑显式 `route.providerId` 与 `effectiveRoute.providerId`。
  - 无显式 `route` 的运行中会话切同提供商模型不得调用 `ccSwitch.select` 触发提供商变更校验，应走 `onPickModel` / `setOption`。

### BUG-074：思考等级滑动条拖动过程中上方等级文案不实时更新

- **状态**：已修复
- **分类**：思考等级滑块 / 交互预览状态
- **现象**：按住思考等级滑动条左右拖动时，滑块位置和轨道特效随指针移动，但上方显示的等级文字（如 `Medium`）始终停留在旧值，直到松手后才跳变。
- **根因**：`EffortSlider` 将拖动中的实时索引 `active`（来自 `preview ?? pendingCommit?.index ?? confirmed`）传给了 `EffortSliderLevelName` 的 `index`、`tier` 和 `ultracode`，但 `text` 与 `aria-valuetext` 仍传入基于已提交 `value` prop 计算的 `shownValue`，导致拖拽期间文案未跟随 `active` 更新。
- **修复方案**：
  - 在 `src/renderer/src/components/ui/effort-slider-selection.ts` 抽取 `formatEffortSliderLevelLabel` 统一格式化档位显示文本。
  - `EffortSlider` 根据当前激活项 `current = levels[active]` 计算 `activeLabel`，并传入 `EffortSliderLevelName` 的 `text` 与 `SliderPrimitive.Thumb` 的 `aria-valuetext`，保持拖拽全过程文案与滑块同步，松手后再通过 `commit` 触发 `onValueChange`。
- **回归测试**：`src/renderer/src/components/ui/effort-slider.drag.test.tsx`、`src/renderer/src/components/ui/effort-slider.test.ts`
- **重构注意事项**：
  - `EffortSlider` 的预览态 `active` 必须同时驱动滑块位置、视觉 tier 与展示文案（`text`、`aria-valuetext`），不得混用已提交 `value` 与预览索引 `active`。
  - 拖拽预览仅更新本地 `preview` 状态，持久化回调 `onValueChange` 必须在松手 `commit` 时触发，避免拖拽中高频写入。

### BUG-103：DeepSeek Harness（`dsh`）切换 `kernex` 等 CC Switch 提供商后 0s 调用失败、提供商残留旧值（`agentrouter`）且模型名裸露原始 JSON 元组 `["kernex","deepseek-flash"]`

- **状态**：已修复
- **分类**：DeepSeek Harness ACP / CC Switch 路由与模型展示
- **现象**：在 `dsh` 会话中切换到 `kernex` / `deepseek-flash` 后发消息 0s 立即失败；底部模型按钮显示 `["kernex","deepseek-flas... High`，聊天区切换分隔线显示 `后续消息使用 ["kernex","deepseek-flash"] · High · agentrouter`（既裸露原始 JSON 数组，又错配为旧提供商 `agentrouter`）。
- **根因**：
  1. **模型 ID 格式不匹配导致 0s 拒绝与提供商错配**：`cc-switch-dsh-settings.ts` 生成 `kernex/deepseek-flash`（斜杠格式），而 `dsh --profile acp` 的 `configOptions[id=model]` 要求 JSON 二元组字符串 `["kernex","deepseek-flash"]`。发送斜杠格式会被 `dsh` 以 `-32602 Invalid params: unknown model option` 立即拒绝；反之选中原生元组 `["kernex","deepseek-flash"]` 时，`dshModelPick` 用严格相等 `entry.id === model` 匹配不到 `kernex/deepseek-flash`，回退到旧的 `currentProvider`（`agentrouter`），导致路由与密钥仍指向 `agentrouter`。
  2. **`dsh` 优先读取 `~/.dsh/.credentials.yaml` 覆盖 `process.env`**：`dshCcSwitchLaunchEnv` 仅注入同名 `apiKeyEnv`（如 `CC_SWITCH_DSH_KERNEX`），但 `dsh` 在 `~/.dsh/.credentials.yaml` 存在同名 `refs` 时忽略 `process.env`，同时旧 `cordis.patch.yml` 中的 `baseURL`（如 `anthropic-messages` 末尾带 `/v1`）会触发 `POST /v1/v1/messages` 404。
  3. **展示层未解析 JSON 元组**：`useNativeChatModelEffort`、`nativeChatModelPillLabel`、`agentSessionModelSelectionText` 与 `NativeChatModelCombobox` 直接把 `route.model` / `choice.value` 原样展示，未解析 `["provider","model"]`。
- **修复方案**：
  - 新增共享纯工具 `src/shared/agent-session/options/dsh-model-id.ts`（`parseDshTupleModelId`、`toDshTupleModelId`、`sameDshModelId`、`formatHumanReadableModelId`）。
  - 在 `DSH_ACP_DIALECT.unlistedChatModel` 将 `provider/model` 自动映射为 `dsh` 列表中的 `["provider","model"]`；在 `dsh-cc-switch-launch-env.ts` + `dsh-acp-patches.ts` + `acp-structured-launch-resolution.ts` 为 `dsh` CC Switch 路由生成临时 `--patch`（注入规范化 `baseURL`、`api`、`models` 与 Tavro 独占环境变量 `TAVRO_DSH_CC_SWITCH_API_KEY`，不触碰 `~/.dsh`）。
  - 在 `dshModelPick`、`chooseListedModel`、`NativeChatModelCombobox` 用 `sameDshModelId` 匹配真实归属提供商并去重，原生元组（如 `deepseek-official`）不再回退到旧 CC Switch 提供商。
  - 在 `useNativeChatModelEffort`、`nativeChatModelPillLabel`、`agentSessionModelSelectionText` 与 `NativeChatModelCombobox` 统一格式化展示名称，彻底消除原始 JSON 元组裸露。
- **回归测试**：`src/shared/agent-session/options/dsh-model-id.test.ts`、`src/main/acp/acp-dialects/dsh-dialect.test.ts`、`src/main/cc-switch/cc-switch-dsh-api-key-env.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/dsh-cc-switch-model-choices.test.tsx`
- **重构注意事项**：
  - `dsh` 的 ACP `configOptions` 必须保持 `["provider","model"]` 协议值，CC Switch 路由层保留 `provider/model`，两者边界必须通过 `dsh-model-id.ts` 转换和比对，不得用原始字符串全等。
  - Cordis `llm-pi-ai` patch 对 `config.providers.<id>` 是浅覆盖，生成临时 `--patch` 时必须携带完整 `models` 数组，不得省略。
  - 严禁修改用户 `~/.dsh/.credentials.yaml` 或 `~/.dsh/profiles/*/cordis.patch.yml`，所有运行时覆盖必须走进程级临时 `--patch` 与 `TAVRO_DSH_CC_SWITCH_API_KEY`。

### BUG-104：DeepSeek Harness（`dsh`）在「选择提供商」切换 `kernex`/`NBapi`/`agentrouter` 时静默失败回弹至「客户端当前配置」、列表首项顶部裁切且品牌筛选不同步

- **状态**：已修复
- **分类**：模型选择器 / 提供商切换与回弹 / 浮层布局与品牌联动
- **现象**：在 `dsh` 会话中打开底部模型选择器与「选择提供商」浮层时：① 点击 `kernex` 等 CC Switch 提供商后，绿色对勾与底部提供商字段未持久更新（关闭重开或发消息即回弹为「客户端当前配置」，导致继续请求官方 `deepseek` 报 `Insufficient Balance`）；② 切回「客户端当前配置」时残留旧提供商模型名；③ 选中 `kernex` 时左侧模型列表仍混入原生 `deepseek-official` 选项；④ 「选择提供商」浮层首项「客户端当前配置」顶部被筛选栏边界裁切，且顶部筛选圆圈未随当前品牌/客户端联动高亮。
- **根因**：
  1. `switchCompatibleModelSource`（`model-source-selection.ts`）使用严格字符串相等 `entry.id === currentModel` 校验当前模型是否属于目标提供商。由于 `dsh` 原生模型格式为 `["deepseek-official","deepseek-flash"]`、各 CC Switch 提供商模型带自有前缀（如 `kernex/deepseek-flash`、`nb-ds/deepseek-flash`），跨提供商切换永远无法命中，函数直接返回 `false` 而未调用 `control.select`，仅留下临时 `browse` 态，关闭重开即回弹。
  2. `useModelSourceSelection` 在 `dsh` 切回「客户端当前配置」时仍将旧 CC Switch 模型名作为 `nativeModel` 传给 `control.select(null, currentModel)`，污染原生配置。
  3. `NativeChatModelRoutePicker.tsx` 在 `app === 'dsh'` 且已选中具体 CC Switch 提供商时，未屏蔽 `props.choices` 中的原生 `deepseek-official` 选项；主进程 `ccSwitchRunOptionsMatch`（`cc-switch-session-policy.ts`）对 `dsh` 模型使用严格 `===` 比对而非 `sameDshModelId`，当 ACP 回传元组格式时会误拒发送。
  4. `NativeChatModelSources.tsx` 滚动外层容器缺少 `flex-col`、滚动容器缺少 `min-h-0` / `pt-2.5` / `scroll-pt-2`、名称使用 `leading-tight` 导致首项顶部裁切；`defaultProviderSourceCategory` 忽略当前 `brand`/`currentApp`，始终默认高亮 `accounts`。
- **修复方案**：
  - `model-source-selection.ts`：`switchCompatibleModelSource` 对 `app === 'dsh'` 按 `sameDshModelId` → 同裸模型名 → `configured ?? models[0]` 自动对齐目标提供商可用模型并立即调用 `control.select` 持久化；切回「客户端当前配置」时若原模型属于 CC Switch 提供商则清空 `nativeModel`，避免残留旧提供商模型名。
  - `NativeChatModelRoutePicker.tsx`：选中具体 `dsh` CC Switch 提供商且其自有模型列表非空时，不再混入原生 `props.choices`。
  - `cc-switch-session-policy.ts`：`ccSwitchRunOptionsMatch` 对 `dsh` 使用 `sameDshModelId` 比对模型，确保切换提供商后 ACP 进程重启并加载新 `--patch` 与 `TAVRO_DSH_CC_SWITCH_API_KEY` 时选项校验一致。
  - `provider-source-categories.ts`、`NativeChatModelSources.tsx`、`NativeChatProviderField.tsx`、`NativeChatModelSourceList.tsx`：`defaultProviderSourceCategory` 支持按当前品牌/客户端默认高亮对应筛选圆圈并随品牌切换重置；修复列表滚动容器 `flex-col` + `min-h-0` + `pt-2.5` + `scroll-pt-2` + `wheelScroll` 与 `leading-snug`，消除首项顶部裁切。
- **回归测试**：`src/renderer/src/components/native-chat/session/options/controls/model-source-selection-auth.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/dsh-cc-switch-model-choices.test.tsx`、`src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.test.ts`、`src/main/cc-switch/cc-switch-dsh-session-switch.test.ts`。
- **重构注意事项**：
  - `dsh` 跨提供商切换（含「客户端当前配置」↔ `kernex` ↔ `NBapi`）必须通过 `control.select` 真实落盘并触发主进程停止旧闲置子进程，不得仅停留在前端 `browse` 预览态。
  - `NativeChatModelSources` 的筛选列表滚动容器必须保持 `flex-col` + `min-h-0` + 顶部安全留白，避免首个条目被上方筛选栏遮挡裁切。

### BUG-105：DeepSeek Harness（`dsh`）启动报 `Unrecognized keys: "dshSourceId", "dshBuiltinEndpoint", "dshProviderPatchModels"` 导致消息发不出去

- **状态**：已修复
- **分类**：DeepSeek Harness ACP / CC Switch Worker Zod Strict Schema 校验
- **现象**：在 `1.4.242` 中选中 `kernex / deepseek-flash` 发送消息时，界面立即弹出红色错误 `Tavro couldn't prepare DeepSeek Harness to start on the computer running this chat.`，详细错误为 Zod `unrecognized_keys`：`Unrecognized keys: "dshSourceId", "dshBuiltinEndpoint", "dshProviderPatchModels"`，消息无法发出。
- **根因**：
  1. `BUG-103` 为 `ResolvedCcSwitchProvider`（`src/main/cc-switch/cc-switch-provider-types.ts`）和 `resolveDshCcSwitchProvider`（`src/main/cc-switch/cc-switch-dsh-provider.ts`）新增了 `dshSourceId`、`dshBuiltinEndpoint`、`dshProviderPatchModels` 三个字段，供 `dshCcSwitchLaunchEnv` 生成进程级临时 `--patch`。
  2. 但主进程接收 SQLite reader worker 返回值的 Zod 严格校验 `ccSwitchResolvedProviderSchema`（`src/main/cc-switch/cc-switch-reader-result.ts`）仍使用 `z.strictObject({...})` 且未声明这三个字段，导致 `CcSwitchRouteWorkerClient.bound()` / `.provider()` 在解析 `dsh` 提供商时直接抛出 `unrecognized_keys`。
  3. 既有单测直接向 `dshCcSwitchLaunchEnv` 注入 mock `resolve` 回调，绕过了 `ccSwitchResolvedProviderSchema.parse(...)` 和真实 worker 往返校验，未能拦截 schema 漂移。
- **修复方案**：
  - 在 `src/main/cc-switch/cc-switch-reader-result.ts` 的 `ccSwitchResolvedProviderSchema`（`authentication: 'api'` 分支）中补齐 `dshSourceId`（复用 `DSH_SOURCE_ID` 正则）、`dshBuiltinEndpoint`（`z.boolean().optional()`）与 `dshProviderPatchModels`（严格子 schema `dshProviderPatchModelSchema`，校验 `id`、`name`、`contextWindow`、`maxTokens`、`input`、`reasoningEfforts` 且保持 `.strictObject()` 边界安全）。
  - 核查主进程 → worker → `dshCcSwitchLaunchEnv` → `readAcpLaunchInvocation` → `acpStructuredLaunchPart` → `writeDshCcSwitchProviderPatch` 全链路，确认三个字段不再被 `.strict()` 拦截或静默 strip。
- **回归测试**：`src/main/cc-switch/cc-switch-dsh-api-key-env.test.ts`（覆盖 `ccSwitchResolvedProviderSchema.parse` 正向与非法字段拒绝 + `prepareAcpStructuredLaunch` + 临时 `--patch` 生成）、`src/main/cc-switch/cc-switch-route-worker-client.test.ts`（真实 SQLite + 真实 worker 线程往返解析 `kernex` `dsh` 提供商）。
- **重构注意事项**：
  - 以后向 `ResolvedCcSwitchProvider`、`CcSwitchProvider` 或任何 ACP / CC Switch launch payload 新增字段时，必须同步更新 `src/main/cc-switch/cc-switch-reader-result.ts` 等所有 `z.strictObject(...)` / `.strict()` schema。
  - 启动链路的单测不得仅靠 mock `resolve` 绕过 worker 边界；至少要有一条覆盖真实 `ccSwitchResolvedProviderSchema.parse` 与 `CcSwitchRouteWorkerClient` 往返的回归测试。

---

## 三、Bot 调度与通知延迟（Bots & Notification Latency）

### BUG-004：Bot 需要用户确认（`Needs you`）提示消息前端出现延迟很慢

- **状态**：已修复（`87874149d`）
- **分类**：事件通知 / 节流与合并窗口
- **现象**：Bot 提出需要用户确认的问题后，前端界面长时间才弹出 `Needs you` 提示卡片。
- **根因**：主进程 `BotChangeNotices` 将紧急 `needs_you` 变更放进了 500ms 静默合并窗口，渲染进程 `BotHostRead` 又叠加了 500ms–1000ms 的 `minIntervalMs` 读取间隔。
- **修复方案**：对 `needs_you` / 紧急待确认事件绕过静默合并窗口与最小轮询间隔，立即推送并刷新前端。
- **回归测试**：`src/main/bots/bot-change-notices.test.ts`、`src/renderer/src/components/bots/bot-host-read-store.settled.test.ts`
- **重构注意事项**：
  - 后续重构事件总线或将通知调度迁入 Rust 时，**必须区分普通状态刷新与高优人工介入事件**（如 `needs_you`、权限审批、阻塞告警），高优事件一律走即时通道（fast-path），禁止进入批量防抖队列。

### BUG-017：Bot `needs_you` 提示全链路存在静默窗口、preload 丢字段、1000ms 聊天树节流与确认条缺失

- **状态**：已修复（Rust `tavro-tools::bot_projection` + 主进程/preload/渲染层全链路直通）
- **分类**：事件通知 / 端到端低延迟 / `Needs you` 呈现
- **现象**：Bot 调用 `tavro bot item set --status needs-you` 或触发人工确认后，前端提示仍存在明显延迟，部分情况下输入框上方确认条未展示纯 Item 类型的 `needs_you` 请求。
- **根因**：
  1. `BotChangeNotices.changed()` 对紧急通知仍经过 `setTimeout(0)`，且 `followAgentPhasesForBots` 遗漏了 `permission-required` 紧急判定。
  2. `tavro-tools::bot_projection` 的 `ReducedBotChangeNotice` 未显式输出 `bypassReadInterval`，`is_urgent_scope` 也未覆盖非零 `needsYou` 计数。
  3. `src/shared/bots/bot-change-scope.ts` 的 `readBotChangeScope` 在无 `botIds`/`kinds` 时直接返回 `undefined`，导致无作用域的紧急通知被 preload 静默丢弃。
  4. `use-bot-chat-tree.ts` 收到变更通知后通过 `requestSettled` 触发读请求，仍受 `CHAT_TREE_MIN_READ_GAP_MS = 1000ms` 节流；`BotComposerNeedsYouBar.tsx` 未渲染 `useBotItems` 中独立的 `needs_you` 条目。
- **修复方案**：
  - 在 `tavro-tools::bot_projection` 新增 `bypassReadInterval` 字段并强化 `is_urgent_scope` 与 `reduce_bot_change_notices`，对 `needs_you`/`access`/`permission-required` 统一返回 `flushImmediately: true`、`bypassReadInterval: true`。
  - 在 `BotChangeNotices` 对紧急通知改为同步立即 flush（0ms 等待）；在 `readBotChangeScope` 完整保留 `urgent`、`bypassReadInterval` 与 `needsYou`。
  - 在 `use-bot-host-read.ts` 与 `use-bot-chat-tree.ts` 识别 `bypassReadInterval` 绕过 `minIntervalMs`；在 `BotComposerNeedsYouBar.tsx` 同步渲染未关联 worker 的 `needs_you` Bot items。
- **回归测试**：`src/main/bots/bot-needs-you-latency-rust.test.ts`（实测真实二进制端到端 < 50ms）、`src/main/bots/bot-change-notices.test.ts`、`src/main/bots/rust-bot-projection-client.test.ts`、`src/renderer/src/components/bots/bot-host-read-store.settled.test.ts`
- **重构注意事项**：
  - `readBotChangeScope` 等 preload 边界解析器禁止以 `botIds || kinds` 作为唯一非空条件而丢弃 `urgent` / `bypassReadInterval` / `needsYou` 信号。
  - 所有使用 `createBotHostRead`（带 `minIntervalMs`）的 Bot 视图订阅器在收到 `urgent` 或 `bypassReadInterval` 通知时必须以 `immediate = true` 绕过节流。

### BUG-015：Bot 派发子会话展开时自动打开失败的「初始设置」终端并报 `bash: bash: command not found (127)`

- **状态**：已修复（Rust `tavro-runtime::workspace_setup_policy` + `runtime-workspace-setup-policy`）
- **分类**：Bot 工作区初始化 / POSIX Shell 路径解析 / 焦点抢占
- **现象**：点击展开 Bot 派发的子会话工作区时，顶部自动创建并聚焦到「初始设置」终端标签，执行 `bash -lc 'bash .../tavro/setup-runner.sh; ...'` 报错 `bash: bash: command not found (exit 127)`，用户看到的是黑屏报错终端而非 Agent 对话。
- **根因**：
  1. `worker-worktree-creation.ts` 直接调用 `resolveUnattendedSetupDecision`，在未显式传 `--setup` 时默认对 Bot worker 执行仓库 setup 并创建「初始设置」终端，且 `provisionWorktreeTerminals` 未对其传 `activate: false`，导致抢占焦点。
  2. `setup-completion-signal.ts`、`setup-runner-command.ts` 与 `setup-agent-sequencing.ts` 在 POSIX 环境下硬编码了裸命令 `bash` / `bash -lc`，当 GUI 进程或子 shell 的 `PATH` 缺失/被清空时直接触发 exit 127。
  3. `drillIntoBotDispatch` 仅切换 `activeWorktree`，对历史工作区中残留的「初始设置」标签未主动将焦点切回 `agent-session` 对话标签页。
- **修复方案**：
  - 在 Rust `native/tavro-rust/crates/tavro-runtime/src/workspace_setup_policy.rs` 新增工作区初始化策略与 POSIX 壳路径解析模块，在 `tavro-cli` 暴露 `runtime-workspace-setup-policy` 子命令及 `runtime.workspace-setup-policy` capability：Bot worker 默认跳过 setup（可通过 `TAVRO_BOT_WORKER_AUTO_SETUP=1` 开启且永不抢占焦点）；POSIX shell 始终解析为绝对路径 `/bin/bash` 并安全回退 `/bin/sh`。
  - 新增 `src/main/runtime/workspaces/rust-workspace-setup-policy-client.ts`（经 `@tavro/process-host` 调用，缺失二进制时显式抛 `WorkspaceSetupPolicyRustUnavailableError`），接入 `worker-worktree-creation.ts` 与 `runtime-worktree-terminal-provisioning.ts`，并同步规范化 `setup-completion-signal.ts`、`setup-runner-command.ts`、`setup-agent-sequencing.ts`。
  - 在 `bot-dispatches-model.ts` 的 `drillIntoBotDispatch` 中优先激活该工作区的 `agent-session` 标签页，屏蔽历史残留「初始设置」标签的焦点干扰。
- **回归测试**：`native/tavro-rust/crates/tavro-runtime/src/workspace_setup_policy.rs`、`src/main/runtime/workspaces/workspace-setup-policy-rust.test.ts`（含 `PATH=""` 空环境变量实测不触发 127）、`src/main/runtime/workspaces/startup/runtime-worktree-terminal-provisioning.test.ts`
- **重构注意事项**：
  - POSIX setup runner 与包装脚本**严禁使用裸 `bash`**，必须通过 Rust `resolve_posix_setup_shell` 解析为绝对路径（`/bin/bash` 或回退 `/bin/sh`）。
  - Bot 派发工作区在默认策略下禁止自动创建/激活「初始设置」终端；即使显式启用 setup，也必须保持后台运行（`activate: false`）并始终优先聚焦 Agent 对话标签页。

---

## 四、左侧栏与工作区 UI（Sidebar & Workspace UI）

### BUG-129：右侧边栏切换标签页时宽度来回跳变（主页 / 网络 / 其余标签各用一套独立宽度）

- **状态**：已修复
- **分类**：右侧边栏布局 / 宽度状态统一
- **现象**：用户在右侧边栏顶部切换不同标签页（如 Bot 主页 ↔ 连接器 ↔ 聊天 ↔ 文件 ↔ 网络）时，右侧边栏整体宽度会在 `368~420px`、`360px` 与 `300px` 之间来回跳变。
- **根因**：`useRightSidebarPanelSizing` 对 `bot-activity`（局部状态 `botPanelWidth`，默认 `368~420px`）、`network`（局部状态 `networkPanelWidth`，默认 `360px`）与其余标签（Store `rightSidebarWidth`，默认 `300px`）维护了三套互不共享的宽度与默认值。
- **修复方案**：
  - 移除 `use-right-sidebar-panel-sizing.ts` 中的 `botPanelWidth`、`networkPanelWidth` 及按 `botPanel` / `effectiveTab === 'network'` 分支逻辑，所有标签页与页面类型统一读写 Store 的 `rightSidebarWidth` / `setRightSidebarWidth`。
  - 将 `RIGHT_SIDEBAR_DEFAULT_WIDTH` 及 Store / 默认配置初始 `rightSidebarWidth` 统一设为 `360`（保持 `RIGHT_SIDEBAR_MIN_WIDTH = 300` 不变），移除无引用的 `getDefaultNetworkPanelWidth`，保留插件截图 `captureWidth` 临时覆盖与极窄窗口防溢出 clamp。
  - 仅用户手动拖拽边缘可调整宽度并持久化跨标签共享，双击边缘统一重置回 `360px`。
- **回归测试**：`src/renderer/src/components/right-sidebar/layout/right-sidebar-width.test.ts`、`src/renderer/src/components/right-sidebar/layout/use-right-sidebar-panel-sizing.test.tsx`、`src/renderer/src/hooks/useSidebarResize.test.tsx`、`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- **重构注意事项**：
  - 右侧边栏所有标签页必须共享唯一的 `rightSidebarWidth` 状态，禁止在 `useRightSidebarPanelSizing` 或各面板组件中按标签页或页面类型分支覆盖面板宽度。

### BUG-005：侧边栏账号弹窗与项目筛选器参数/字段不匹配导致运行期报错或类型隐患

- **状态**：已修复（`434d43c80`、`c3663bdf8`）
- **分类**：前端类型契约 / 渲染稳定性
- **现象**：点击左下角账号行触发侧边栏错误边界（`buildQuotaCardGroups(rateLimits)` 缺少翻译函数 `t`）；`ProviderQuotaRing` 传参名不匹配；`SidebarProjectFilterPopover` 读取了 `Repo` 上不存在的 `name` / `hidden` 字段。
- **根因**：新增/拆分侧边栏组件时未对全量 Web TS 配置执行类型检查。
- **修复方案**：补齐 `buildQuotaCardGroups(rateLimits, t)`、修正 `ProviderQuotaRing` 的 `outerUsedPercent`/`innerUsedPercent`/`hasReading`/`isFailed` 属性，使用 `repo.displayName` + 路径末段及 `repo.hiddenAt`。
- **重构注意事项**：
  - 每次 UI 重构或新增组件后，**必须同时运行 `tsc --noEmit -p config/tsconfig.tc.web.json` 与 `oxlint`**，不可仅依赖 Vite 打包成功（Vite/esbuild 默认不做 TS 类型检查）。

### BUG-007：侧边栏会话行悬停时右侧操作图标与长标题文字重叠

- **状态**：已修复
- **分类**：侧边栏布局 / 悬停操作槽位
- **现象**：鼠标悬停在较长标题的会话行上时，右侧 Pin / `+` 操作图标以透明绝对定位覆盖在标题末尾文字之上，导致文字与图标互相遮挡。
- **根因**：`CompactAgentRowHoverSlot` 使用 `absolute right-0` 悬浮操作按钮，且未预留宽度或遮罩，按钮宽度（~42px）大于静止态时间戳（~18px），直接压到 `flex-1` 标题文字上。
- **修复方案**：将 `CompactAgentRowHoverSlot` 改为常规 flex 流内切换（静止态显示时间戳、悬停/菜单打开/聚焦时隐藏时间戳并流内显示操作图标），让 `flex-1 truncate` 标题自动收缩截断让位，彻底避免文字与图标重叠。
- **重构注意事项**：
  - 侧边栏列表项右侧的悬停操作区**禁止使用无背景/无宽度的 `absolute right-0` 直接压在文字上**；优先采用 flex 流内切换让标题自动让位，或在明确不换行场景下配独立实色/渐变遮罩槽位。

### BUG-008：删除/隐藏项目后重新添加同一文件夹误报「项目已添加过了」

- **状态**：已修复
- **分类**：项目管理 / IPC 竞态与隐藏状态恢复
- **现象**：将已添加的项目移除或隐藏后，再次通过文件夹选择器重新添加该项目时，弹出「项目已添加过了」提示。
- **根因**：
  1. 主进程 `repos:add` 在返回 IPC 结果前就先广播了 `notifyReposChanged(mainWindow)`，渲染进程 `onReposChanged` 先把新项目写入 `get().repos`；随后 `repo-add-actions.ts` 在 IPC 返回后再用 `get().repos.some(...)` 判断是否已存在，造成竞态误判。
  2. 主进程 `repos:add` 未透传 `alreadyExisted`，且对处于 `hiddenAt` 隐藏状态的项目重加时未自动取消隐藏。
- **修复方案**：主进程 `repos:add` 在重加已隐藏项目时自动清除 `hiddenAt` 并明确返回 `alreadyExisted`；渲染进程在调用 IPC 前先快照 `reposBeforeAdd` 并优先使用主进程返回的 `alreadyExisted` 判定。
- **重构注意事项**：
  - 凡是**写操作 IPC 内部会主动广播变更事件**的场景，调用方绝对不能在 `await` 返回后再读取当前 store 来判断是否“原本就存在”，必须由后端返回显式状态或在调用前做快照。

### BUG-028：重加仓库内的文件夹只提示项目已添加，侧栏没有对应项目

- **状态**：已修复（`82c6e5ae6`）
- **分类**：项目管理 / 项目注册路径去重与隐藏归档恢复
- **现象**：已登记父仓库时，通过文件夹选择器添加指向仓库子目录的符号链接或子目录文件夹，只提示「项目已添加过了」，侧栏没有对应项目。再次选择已隐藏或主工作区归档的项目也不会恢复显示；远程 runtime 的 `repo.add` 同样会丢失子目录身份和恢复状态，同一文件夹与其符号链接别名并发添加时可能产生重复记录。
- **根因**：Git 对仓库内的任意目录都能返回仓库根，旧注册流程用根路径命中父项目后提前返回，导致子目录从未独立登记。另有已登记项目可能因主工作区归档或筛选不可见，仅清除 `hiddenAt` 无法恢复；远程 runtime 注册分支没有同步这套判断，且本地与远程注册在图标探测等待期间只按原路径字符串复检，没有串行保护或真实路径去重。
- **修复方案**：
  - 本地与远程 runtime 注册共用 `resolveProjectRegistrationTarget`：先区分真实子目录与根目录别名，已有父仓库时保留选中目录的路径和名称并按文件夹登记；按主机串行化添加，并在探测元数据后重新解析真实路径以拦截并发别名竞态。
  - 重加已有项目时共用 `restoreProjectOnReopen`：清除同主机项目的 `hiddenAt`，只解除该主机主工作区的元数据归档，保留其他归档项。
  - 渲染层在项目加回后把项目和主机纳入当前筛选并选中可用主工作区，加载为空时保留项目入口；删除重复提示后同步清理 11 个 locale 文件中未引用的 `auto.store.slices.repos.a8e4b3af5b` 键。
- **回归测试**：`src/main/ipc/repos/local-repo-registration.test.ts` 使用临时 Git 仓库复现旧版返回父项目的问题，并检查别名去重、归档隔离与并发别名添加；`src/main/runtime/repositories/runtime-repository-registration-controller.test.ts` 验证 runtime 添加保留子目录身份并在重加时恢复隐藏与归档；`src/renderer/src/components/sidebar/worktree-list/controls/project-filter-reveal.test.ts` 验证双重筛选下空项目可见且重复添加不改变其他选择。
- **重构注意事项**：
  - 保留 BUG-008 的主进程去重结果，不能依靠广播后的列表推断。
  - 仓库根别名和关联工作树仍复用原仓库，主机设置仍按 Git 根绑定；只有元数据归档可直接解除，已移除磁盘检出的分支仍需走专用恢复流程。
  - 新增远程 runtime 或后台导入项目入口时，必须复用同一注册目标解析、串行去重与重开恢复逻辑，避免不同入口对子目录、别名或隐藏归档产生分歧。

### BUG-014：侧边栏项目会话列表隐藏 worktree 标题后，相邻会话之间出现明显空白断层

- **状态**：已修复
- **分类**：侧边栏布局 / 虚拟列表投影与空壳占位
- **现象**：在按项目分组（`groupBy === 'repo'`）并隐藏 worktree/branch 标题行后，同一项目下相邻会话之间频繁出现大段空白断层，且不同 worktree 的会话间距不均匀。
- **根因**：
  1. 渲染层仍按 worktree 粒度逐条保留 `item` 虚拟行，空会话 worktree（`roots.length === 0`）虽然在 `WorktreeCardSurface` 内返回 `null`，但外层 `renderWorktreeVirtualRow` 仍为每个空 worktree 渲染了虚拟行容器并附带 `frame.after = 6px`（`paddingBottom`）以及测量前的默认估算高度 `116px`，多个空/被过滤 worktree 叠加直接形成大段空白断层。
  2. 非空 worktree 之间也因各自包裹在独立的 `WorktreeCard` 虚拟行中，叠加了外层 `frame.after = 6px` 与卡片 `py-px`，导致跨 worktree 相邻会话间距远大于同 worktree 内会话间距。
  3. 当 `hideBotCreatedWorkspaces` 未强制生效时，Bot 托管/派发的 worktree 与普通项目 worktree 混排在同一项目下，进一步放大了空壳与归属混乱。
- **修复方案**：
  - 新增纯视图投影模块 `src/renderer/src/components/sidebar/worktree-list/listing/project-sessions-projection.ts`：在 `groupBy === 'repo'` 且启用内联会话列表时，通过 `flattenProjectItemRows` 将每个项目下的全部 worktree 折叠为单一 `project-sessions` 虚拟行，并通过 `buildProjectFlatSessionsProjection` 过滤掉活跃 Bot 归属 worktree、将该项目下全部非 Bot 可见会话拍平为单一连续数组（统一按置顶与活跃时间排序，已删 Bot 孤儿会话安全兜底保留并标注 `Bot 历史`）。
  - 新增 `ProjectFlatSessionList.tsx`：每个项目仅渲染单一连续列表容器（零隐藏 worktree 外壳嵌套、零空分组占位、默认展示前 5 条 + 「展开显示」），在 `virtual-row-dispatch.tsx`、`use-virtualizer.ts` 与 `virtual-rows.ts` 中对 `project-sessions` 行采用真实 DOM 高度测量且不叠加额外 `frame.after` 间隙。
- **回归测试**：`src/renderer/src/components/sidebar/worktree-list/listing/project-sessions-projection.test.ts`（验证多 worktree 拍平为单一 `project-sessions` 行、空 worktree 零占位、活跃 Bot 隔离与已删 Bot 孤儿兜底、默认前 5 条分页展开）
- **重构注意事项**：
  - 虚拟列表（`@tanstack/react-virtual`）中**严禁在子组件 `return null` 来“隐藏”行**，否则外层虚拟行槽位、估算高度与 `frame.after` 间距仍会参与布局并累积成空白断层；必须先在行投影 ViewModel 层完成过滤或拍平后再交给虚拟列表渲染。
  - 项目会话列表后续若调整排序、分页或迁移投影逻辑，必须保持“每项目单一连续会话容器”不变量，禁止重新引入按 worktree 拆分的多层外壳与额外底边距。

### BUG-019：侧边栏拍平项目会话行后 `useWorktreeRowGeometry` 数组越界崩溃，以及顶栏「派发会话」将历史空闲工作者误计为进行中

- **状态**：已修复
- **分类**：侧边栏虚拟列表行投影一致性 / Bot 派发状态计数
- **现象**：
  1. 启动 `Tavro.app` 后左侧整个工作区列表立即落入 `sidebar.worktrees` ErrorBoundary，显示「工作区列表出现错误 — 活动工作区保持打开状态，重试列表或切换视图」（日志报错 `TypeError: Cannot read properties of undefined (reading 'parent')`）。
  2. 右侧 Bot 主舞台顶栏显示 `⚡ 派发会话 (29/43)` 与内联条 `正在执行任务… 29/43 进行中`，而当时没有任何工作者正在运行。
- **根因**：
  1. `VirtualizedWorktreeViewport.tsx` 引入 `renderRows = useFlattenedViewportRows(rows, groupBy)` 后，`useLineageRowProjection` 与 `useWorktreeListVirtualizer` 均基于拍平后的 `renderRows`（更短）构建 `projection.frames`，但紧随其后的 `useWorktreeRowGeometry` 与 `useWorktreeDragSession` 仍传入未拍平的原始 `rows`（更长）；当 `rows` 中 `item` 索引大于等于 `projection.frames.length` 时，`use-row-geometry.ts` 直接读取 `projection.frames[first].parent` 触发运行时 `TypeError`；同时 `worktree-drag-units.ts` 与 `drag/groups.ts` 也未兼容 `ProjectSessionsRow`（导致 `tc:web` 报错且传入 `renderRows` 时会落空访问 `row.worktree.hostId`）。
  2. `bot-dispatches-model.ts` 中的 `classifyDispatchBucket` 将 `WorktreeStatus === 'active'`（仅表示工作区存在已打开的终端或空闲会话，并非正在运行）归类为 `'running'`，且 `groupBotDispatches` 把 `needsYou` 一并计入 `activeCount`，导致历史空闲工作者全部被统计为「进行中」并展示虚假的「正在执行任务…」。
- **修复方案**：
  - `VirtualizedWorktreeViewport.tsx` 将 `renderRows` 统一传入 `useWorktreeRowGeometry` 与 `useWorktreeDragSession`，保持 `renderRows`、`projection.frames` 与虚拟化测量索引 1:1 对齐；
  - `worktree-drag-units.ts`、`drag/groups.ts` 与 `drag/use-session.ts` 完整支持 `RenderRow`（含 `type: 'project-sessions'` 跳过分支），并在 `use-row-geometry.ts` 补齐 `projection.frames` 边界保护，消除 `tc:web` 类型错误；
  - `bot-dispatches-model.ts` 移除 `classifyDispatchBucket` 对 `'active'` 的误判（仅 `'working' | 'monitoring'` 归入 `'running'`），`activeCount` 严格统计真正运行中的 `running.length`；`BotInlineDispatchesBar.tsx` 在无运行中任务时展示待确认数量或「N 个子任务」，不再展示虚假的「正在执行任务…」。
- **回归测试**：`src/renderer/src/components/sidebar/worktree-list/viewport/VirtualizedWorktreeViewport.mount.test.tsx`（在 `RecoverableRenderErrorBoundary` 内真实挂载多项目、多 worktree、置顶、空项目、活跃/孤儿 Bot 与 `SidebarBotsNavEntry`，切换 `groupBy` 与折叠状态断言零异常）、`src/renderer/src/components/bots/dispatches/bot-dispatches-interaction.test.tsx`（验证 29 个 `'active'` + 14 个 `'done'` 工作者显示 `(43)` 与 `43 个子任务` 且不含 `进行中` / `正在执行任务`）
- **重构注意事项**：
  - 凡是在 `VirtualizedWorktreeViewport` 中对 `rows` 做派生转换（如拍平为 `renderRows`）时，**所有依赖 `projection.frames` 或虚拟行下标的 Hook（布局几何、拖拽会话、测量同步）必须统一消费同一份 `renderRows`**，并保持 `tc:web` 零类型错误。
  - 统计 Bot 工作者「运行中」状态时，必须复用 `countLiveBotWorkspaces` 语义（仅 `'working' | 'monitoring'`），**禁止把 `'active'`（有打开终端/空闲会话）当作运行中**。

### BUG-020：侧边栏扁平项目会话列表同时高亮同一 worktree 下的全部会话

- **状态**：已修复
- **分类**：侧边栏会话选中态 / 活跃 Tab 同步
- **现象**：在项目分组（`groupBy === 'repo'`）扁平会话列表中，当同一项目/worktree 下打开多个会话 Tab（例如 `ai_test` 下 3 个会话）时，侧边栏会将这 3 个会话同时渲染为灰色选中高亮态，而实际主区仅激活了其中 1 个 Tab。
- **根因**：`ProjectFlatSessionItem`（`src/renderer/src/components/sidebar/worktree-list/rows/ProjectFlatSessionList.tsx`）将工作区级判断 `isActiveWorktree = s.activeWorktreeId === worktree.id` 透传进 `sessionMeta.isActiveWorktree`；而 `CompactAgentRow`（`src/renderer/src/components/sidebar/workspace-card/activity/worktree-card-compact-agent-row.tsx`）的高亮表达式为 `(view ? view.current && view.focused : isFocusedPane) || Boolean(sessionMeta?.isActiveWorktree)`。同一 worktree 下所有兄弟会话共享同一个 `worktree.id`，导致 `sessionMeta.isActiveWorktree` 全部为 `true`，覆盖了精确到 `paneKey` 的 `isFocusedPane` 判定。
- **修复方案**：
  - `ProjectFlatSessionItem` 移除工作区级 `isActiveWorktree` 订阅，向 `sessionMeta` 明确传入 `isActiveWorktree: false`，并将 `isFocusedPane` 绑定到 `paneKey === focusedPaneKey || (session.activationPaneKey ?? paneKey) === focusedPaneKey`（由 `useFocusedAgentPaneKey(worktree.id)` 精确解析当前活跃 worktree 下的当前活跃 `agent-session` / `terminal` 窗格）。
  - 保留 `worktree-card-surface.tsx` 仅在单会话合并行（`sessionsOnly`）使用 `isActiveWorktree` 的既有行为。
- **回归测试**：`src/renderer/src/components/sidebar/worktree-list/rows/ProjectFlatSessionList.selection.test.tsx`（验证同一 worktree 下 3 个会话仅高亮当前活跃的 1 个，切换活跃 Tab、切换项目及切换 Bot 时高亮唯一且精确同步）
- **重构注意事项**：
  - 凡是按**会话/Tab 粒度**渲染的侧边栏行组件，**严禁仅用 `activeWorktreeId === worktree.id` 决定选中高亮**，必须按 `activeWorktreeId + activeTabId/paneKey`（或 `useFocusedAgentPaneKey`）做唯一会话级匹配。
  - 仅在单会话工作区合并为单一卡片行且无外层工作区卡片（`sessionsOnly`）时，才允许回退到工作区级高亮。

### BUG-027：侧边栏项目平铺会话行右键点击无任何响应（工作区上下文菜单缺失）

- **状态**：已修复
- **分类**：侧边栏会话行交互 / 上下文菜单事件链 / 虚拟列表行渲染
- **现象**：在默认项目分组（`groupBy === 'repo'` 且启用内联会话列表）的左侧栏中，右键点击项目下的会话行（`ProjectFlatSessionList` 渲染的平铺会话行）没有任何响应，不会弹出工作区/会话上下文菜单，也没有“Delete Agent”等菜单项。
- **根因**：近期侧边栏扁平化优化新增的 `ProjectFlatSessionList`（`src/renderer/src/components/sidebar/worktree-list/rows/ProjectFlatSessionList.tsx`）在虚拟列表中直接渲染 `CompactAgentRow`，**没有复用外层 `WorktreeContextMenu` 包裹**；原 `WorktreeCardSurface` 的右键菜单依赖 `WorktreeContextMenu` 的 `onContextMenuCapture` 全局事件委托（通过 `[data-workspace-agent-row]` 识别会话行），而 `ProjectFlatSessionList` 脱离了卡片包裹链，导致右键事件一路冒泡到虚拟列表容器也无人处理（既没有触发菜单，也没有原生菜单 IPC 或报错）；另外 `WorktreeCardSurface` 的 `affiliateListMode` 分支同样未包裹菜单，但仅用于右侧面板。紧凑/展开态的卡片会话行由 `WorktreeCard` 外层的 `WorktreeContextMenu` 正常处理，现有用例已覆盖。
- **修复方案**：在 `ProjectFlatSessionList.tsx` 的 `ProjectFlatSessionItem` 中使用现有 `WorktreeContextMenu` 包裹整行（复用现有事件委托、`getWorkspaceAgentRowPaneKey` 识别 `[data-workspace-agent-row]`、`worktreeAgentChatDeleteTarget` 解析会话删除目标，无需新增第二套菜单逻辑）；同时保持 `CompactAgentRow` 的 `data-workspace-agent-row` 属性不变，使右键点击平铺会话行可弹出完整工作区上下文菜单并执行菜单项。
- **回归测试**：`src/renderer/src/components/sidebar/worktree-list/rows/ProjectFlatSessionList.context-menu.test.tsx`（在项目平铺会话列表中通过 `fireEvent.contextMenu` 右键会话行，断言弹出含 `Delete Agent` / `Edit Details…` / `Pin` 的工作区上下文菜单；并复用 `ProjectFlatSessionList.selection.test.tsx`、`worktree-card-agent-row-menu.test.tsx` 覆盖紧凑态/展开态会话行）
- **重构注意事项**：
  - 凡是新的侧边栏会话行渲染路径（虚拟列表拍平行、新的平铺/紧凑变体、Portal 浮层会话行），**必须与 `WorktreeContextMenu` 的事件委托链保持连接**：要么位于其包裹内，要么显式挂载 `WorktreeContextMenu`，并保留 `data-workspace-agent-row` 标识供 `getWorkspaceAgentRowPaneKey` 识别，禁止直接裸渲染 `CompactAgentRow`/`DashboardAgentRow`。
  - 侧边栏虚拟列表做行拍平或组件抽取时，除检查布局/选中态外，必须同步核对右键菜单、拖拽和键盘事件委托是否仍然命中；后续若新增右键菜单入口，应复用 `WorktreeContextMenu` 策略与已有菜单项实现，避免并行维护两套菜单。

---

## 五、Rust 迁移边界与兼容性（Rust Migration Parity）

### BUG-006：Codex 历史 Rust 解析在特殊空白与异常 JSON 记录上与 TS 行为存在偏差

- **状态**：已修复（`125f41b1e`）
- **分类**：Rust 迁移等价性 / 文本编码边界
- **现象**：Rust `str::trim()` 会裁剪尾部 `U+0085`（NEL），与 JS `String.prototype.trim()` 行为不一致；含 lone-surrogate 或 JS-only JSON 的记录在 `parse_record_meta` 返回 `None` 时被静默丢弃。
- **修复方案**：在 `tavro-history/src/codex_history.rs` 中实现与 JS 对齐的 `is_js_whitespace`，并避免对解析失败记录静默丢弃。
- **回归测试**：`tavro-history` Rust 单元测试 + Vitest 4/4 分页大文本对照摘要校验。
- **重构注意事项**：
  - 所有从 TS 迁入 Rust 的文本解析、路径解码、SQLite/JSONL 读取模块，**必须核对 JS 与 Rust 在空白字符、UTF-8/UTF-16 代理对、边界错误时的语义等价性**。
  - 严禁静默丢弃记录或静默回退到旧实现而不留诊断痕迹。

### BUG-010：`resolveAuthorizedPath` 在 worktree 二次校验中把待检查路径本身作为授权根传入，导致符号链接逃逸被放行

- **状态**：已修复
- **分类**：Rust 迁移 / 路径安全与符号链接逃逸（Domain 5.3 / 5.2）
- **现象**：调用 `listQuickOpenFiles` 或 `searchQuickOpenFilePaths` 访问工作区根目录下指向外部目录的符号链接 `escape-link` 时，未抛出 `PATH_ACCESS_DENIED_MESSAGE`，而是直接返回了外部目录中的文件列表。
- **根因**：`src/main/ipc/filesystem/access/filesystem-auth.ts` 在 `rustAuth.resolveAuthorizedPath`（空 `registeredWorktreeRoots`）拒绝后，通过 `isRegisteredWorktreePath(resolvedTarget, store)` 判断待检查路径词法上属于已登记仓库根目录，随后错误地将 `registeredWorktreeRoots: [resolvedTarget]`（待检查路径本身）传回 `rustAuth.resolveAuthorizedPath`，使 Rust 侧 `path_safety.rs` 把 `escape-link` 解析后的外部目标当成合法工作区根目录放行。
- **修复方案**：
  - 在 `src/main/ipc/worktrees/removal/registered-worktree-roots-cache.ts` 新增 `getRegisteredWorktreeRoots(store)`，返回缓存中真实登记的仓库/worktree 根目录列表。
  - 在 `src/main/ipc/filesystem/access/filesystem-auth.ts` 中改传 `registeredWorktreeRoots: getRegisteredWorktreeRoots(store)`，由 `path_safety.rs` 对解析后的真实路径执行祖先 containment 校验。
- **回归测试**：`src/main/ipc/filesystem/search/filesystem-files-search-52.test.ts`、`src/main/ipc/filesystem/search/filesystem-search-file-paths.test.ts`、`src/main/ipc/filesystem/reads/filesystem-file-io-53.test.ts`、`src/main/ipc/filesystem/access/`
- **重构注意事项**：
  - **严禁把待校验的 `targetPath` / `resolvedTarget` 直接塞进白名单或 `registeredWorktreeRoots` 列表**；权限校验输入必须严格区分“已登记可信根集合”与“待审计目标路径”。
  - 涉及跨目录符号链接的接口（文件列表、路径搜索、内容读取）在重构路径授权逻辑后，必须复测工作区内符号链接指向工作区外目标的拒绝用例。

### BUG-021：Muse 用量扫描器在缺失 `tavro-rust` 二进制时吞掉 `spawn ENOENT` 并静默返回空结果

- **状态**：已修复（`7cb04a72a`）
- **分类**：Rust 迁移 / fail-closed 错误传播 / 文件消失与子进程拉起错误区分
- **现象**：当 `TAVRO_RUST_RUNTIME_PATH` 指向不存在的 `tavro-rust` 二进制时，Claude、Codex、OpenCode、Antigravity 均显式报错，唯独 Muse 用量刷新静默返回空扫描结果（0 会话 / 0 token），用量页误显示为无用量记录。
- **根因**：`src/main/muse-usage/scanner.ts` 文件解析循环的 `catch` 块把任意带 `ENOENT` / `EACCES` / `EPERM` 的 Error 都按「日志文件在扫描中途被删除或无权限读取」跳过；但 `child_process.spawn` 拉起缺失二进制时抛出的同样是 `ENOENT`，区别在于它带 `syscall: 'spawn ...'` 且 `path` 为二进制路径，也被一并吞掉。
- **修复方案**：在 `scanner.ts` 的 catch 块读取 `code`、`syscall`、`path` 并收紧判定为 `isVanishedLogFile`：仅当错误码属于上述三类、`syscall` 不以 `spawn` 开头、且 `path` 为空或等于当前 Muse 日志文件 `log.path` 时才按消失文件跳过；其余错误（含缺失或不可执行的 `tavro-rust`）一律重新抛出。
- **回归测试**：`src/main/usage/usage-full-chain-e2e.test.ts`（`fails closed across all five Rust-backed providers when tavro-rust binary is missing`，验证五家提供方含 Muse 全部显式失败）。
- **重构注意事项**：
  - 凡是「容忍单个输入文件消失或不可读」的 `catch` 分支，必须同时校验 `syscall` 与 `path` 归属，**严禁仅凭 `error.code` 把子进程 `spawn` 失败、Rust 运行时缺失等基础设施错误当作可跳过项**。
  - 所有已迁入 `tavro-rust` 的用量 provider 在二进制缺失时必须 fail-closed 显式报错，不得静默降级或返回空结果。

### BUG-022：OpenCode 历史读取直接 `row.get::<_, String/i64>` 导致损坏 SQLite 行整表崩溃

- **状态**：已修复（`17fcedad7`）
- **分类**：Rust 迁移 / SQLite 损坏输入恢复 / 列类型容错
- **现象**：当 OpenCode/ZCode 会话历史 SQLite 的 `TEXT`/`BLOB` 列含非法 UTF-8 字节，或 `time_created`/`time_updated` 等时间列为 `NULL`/浮点值时，`tavro-rust opencode-history` 整表查询失败，单条损坏行阻断同库其余正常会话解码。
- **根因**：`native/tavro-rust/crates/tavro-history/src/opencode_history.rs` 的 `read_opencode_transcript_signal`、`read_v2_signal`、`read_opencode_transcript_page`、`map_v1_message_rows`、`read_v2_page` 与 `hydrate_v2_session_parts` 直接调用 `row.get::<_, String>` / `row.get::<_, i64>`；rusqlite 对非法 UTF-8 的 `TEXT`/`BLOB` 转 `String` 及对 `NULL`/`Real` 转 `i64` 会返回类型错误并终止整个查询。
- **修复方案**：在 `opencode_history.rs` 新增 `opt_lossy_string`（`Text`/`Blob` 经 `String::from_utf8_lossy` 还原，`Null`/其他类型安全兜底为 `None`）、`lossy_string_or_empty` 与 `opt_i64_or_zero`（`Integer` 直接取值、有限 `Real` 取整、`Null`/其他类型归零），统一替换上述位置的直接类型提取，与 `hermes_messages.rs` 语义对齐，并容忍截断 JSON `data` 与乱序时间戳。
- **回归测试**：`native/tavro-rust/crates/tavro-history/tests/domain4_3_corrupt_recovery.rs`（`opencode_and_hermes_sqlite_recover_from_corrupt_utf8_blobs_null_timestamps_and_cycles`）、`src/main/native-chat/transcript-decoding/rust-domain4-3-closure.test.ts`（`recovers OpenCode and Hermes SQLite transcripts from invalid UTF-8 BLOBs, NULL timestamps, truncated JSON, and cycles`）。
- **重构注意事项**：
  - 从 SQLite 读取外部 provider 数据的 Rust 代码，**禁止对可能为空或损坏的 `TEXT`/`BLOB`/时间列直接 `row.get::<_, String/i64>`**，必须复用统一的宽容提取辅助函数隔离单行损坏。
  - 单行损坏应按 lossy 解码或安全兜底后跳过，不能阻塞同库其余正常记录，同时保留页级行数/字节预算以及 JSONL 16 MiB 单行 fail-closed 上限不变。

---

## 六、Agent 启动与协议握手（Agent Startup & RPC Handshake）

### BUG-011：新建 GPT（Codex）会话首次发消息报错 `Codex took too long to start (no response to config/read after 3s).`

- **状态**：已修复（Rust 重构落地 `tavro-runtime::codex_startup` + `runtime-codex-startup`）
- **分类**：Agent 启动握手 / `config/read` 冷启动超时 / JSON-RPC 帧过滤与分层诊断
- **现象**：新建 GPT（Codex）会话并发送首条消息时，启动失败并报错 `Codex couldn't start. ... Codex took too long to start (no response to config/read after 3s).`。
- **根因**：
  1. `codexConfiguredThreadProvider`（`src/main/codex/structured/threads/codex-configured-thread-provider.ts`）直接复用了面向非关键模型列表的 `CODEX_CONFIG_READ_TIMEOUT_MS = 3_000`，并用 `Math.min(timeoutMs ?? 3_000, 3_000)` 强制将新建线程阻塞路径上的 `config/read` 截断为 3 秒，忽略了调用方传入的宿主启动预算（`null` 或更大超时）。
  2. 新建 Codex 会话默认开启 `preferHttp`（`httpProvider: 'dravion_openai_https'`）；此前 `writableRootsConfig` 的前置 `config/read` 仅有 2 秒预算，冷启动时一旦超时导致 `prepared.configuredDefaults` 为空，随后 `openCodexThread` 触发第二次 `config/read` 并在 3 秒硬上限处被误杀，中断整个会话启动。
  3. Codex app-server 启动握手与 `config/read` 此前完全由 TS 侧分散处理，缺乏统一的冷启动超时规划、3 秒慢启动告警（继续等待而非误杀）、非 JSON 启动噪音行与 BOM 帧过滤、敏感凭据脱敏以及「冷启动慢 / 进程异常退出 / 协议错误 / 真超时」的分层诊断。
- **修复方案**：
  - 在 Rust `native/tavro-rust/crates/tavro-runtime` 新增 `codex_startup` 与 `codex_startup_protocol` 模块，在 `tavro-cli` 暴露 `runtime-codex-startup` 子命令并注册 `runtime.codex-startup` capability：
    - 冷启动 `config/read` 默认预算提升至 `15_000ms`（热启动 `8_000ms`），尊重显式调用方超时而不再截断至 3 秒；3 秒仅作为非致命 `cold_start_slow` 慢启动告警阈值，继续等待完成。
    - 实现 `classify_stdout_line`（跳过 ANSI/日志/纯文本启动噪音行、剥离 UTF-8 BOM、对 `Bearer`/`sk-`/密钥字段脱敏）、`parse_config_read_response`、`diagnose_startup_failure`（精确区分 `cold_start_slow` / `process_exited` / `protocol_error` / `genuine_timeout` / `spawn_failed`）及独立进程组 `run_codex_startup_probe`。
  - 新增 `src/main/codex/app-server/rust-codex-startup-client.ts`，经 `@tavro/process-host` 调用 `tavro-rust runtime-codex-startup`，缺失 `tavro-rust` 二进制时显式抛出 `CodexRustStartupUnavailableError`（不静默回退）。
  - 将 `codex-app-server-handshake.ts`、`codex-configured-thread-provider.ts`、`codex-configured-launch-defaults.ts` 接入 Rust 启动规划/解析/诊断，并将 `codex-structured-skill-roots.ts` 的 `config/read` 预算放宽至 `8_000ms` 以减少冷启动重复读配置。
- **回归测试**：
  - Rust 单测：`native/tavro-rust/crates/tavro-runtime/src/codex_startup.rs`、`codex_startup_protocol.rs`（覆盖冷启动慢响应、噪音行混入与脱敏、进程异常退出、真超时）
  - Vitest 真实二进制 E2E 与回归测试：`src/main/codex/app-server/codex-startup-rust.test.ts`、`src/main/codex/structured/threads/codex-route-thread-open.test.ts`
- **重构注意事项**：
  - **严禁将非关键 UI 列表的短超时常量（如 2s–3s）直接复用到会话启动阻塞链路**，更不可用 `Math.min(..., 3_000)` 覆盖宿主启动预算。
  - 任何 Agent 启动阶段的 stdout 帧解析必须容忍非 JSON 启动噪音行与 UTF-8 BOM，且诊断日志与错误摘要必须先经过凭据脱敏，严禁将明文 token 写入 Rust 缓存或日志。
  - 所有迁入 `tavro-rust` 的运行时能力必须在二进制缺失时显式失败，禁止静默降级回旧 TS 实现。

### BUG-012：Codex 会话在仅允许官方客户端的账号/中转上返回 HTTP 403（`This account only allows Codex official clients`）

- **状态**：已修复
- **分类**：Agent 启动握手 / 客户端身份标识（`clientInfo.name` / `originator` / `User-Agent`）
- **现象**：在 Tavro 中启动 Codex 会话发送消息时，上游返回 `HTTP 403 Forbidden`，响应正文为 `{"error":{"message":"This account only allows Codex official clients","type":"forbidden_error"}}`；同账号下直接运行原生 `codex` CLI 正常。
- **根因**：
  1. `codex app-server` 在收到 JSON-RPC `initialize` 握手时，会将 `params.clientInfo.name` 直接作为内部的 `originator`，并拼接进所有上游请求的 `originator` 与 `User-Agent` 请求头（实测 `codex-cli 0.177.4` 传入 `tavro_desktop` 时返回 `userAgent: "tavro_desktop/0.177.4 (...) (tavro_desktop; 0.0.0)"`）。
  2. Tavro 在 Rust 启动握手 `native/tavro-rust/crates/tavro-runtime/src/codex_startup.rs`（`default_initialize_params()`）以及 TS 侧 `codex-app-server-session.ts`、`codex-model-list-discovery.ts`、`codex-rpc-rate-limit-probe.ts` 中均传入了非官方标识 `tavro_desktop` / `tavro`，导致无论直连官方/中转还是经 `CcSwitchProtocolBridge` 透传请求头，上游收到的都是 `originator: tavro_desktop` 与 `User-Agent: tavro_desktop/...`，被官方客户端校验拒绝。
  3. 仅设置 `CODEX_INTERNAL_ORIGINATOR_OVERRIDE=codex_cli_rs` 仍会在 `User-Agent` 尾部保留 `(tavro_desktop; 0.0.0)`，必须从 `initialize` 的 `clientInfo.name` 源头统一修正为官方标识 `codex_cli_rs`。
- **修复方案**：
  - 在 `native/tavro-rust/crates/tavro-runtime/src/codex_startup.rs` 定义并导出 `CODEX_OFFICIAL_CLIENT_NAME = "codex_cli_rs"`、`CODEX_OFFICIAL_CLIENT_TITLE = "Codex"`、`CODEX_OFFICIAL_CLIENT_VERSION = "0.0.0"`，并在 `default_initialize_params()` 中使用该官方客户端标识。
  - 在 `src/main/codex/app-server/codex-app-server-handshake.ts` 导出对齐的 `CODEX_OFFICIAL_CLIENT_INFO`，并同步更新 `codex-app-server-session.ts`、`codex-model-list-discovery.ts` 与 `codex-rpc-rate-limit-probe.ts` 的 `initialize` 握手参数。
- **回归测试**：
  - Rust 单测：`native/tavro-rust/crates/tavro-runtime/src/codex_startup.rs`（`initialize_params_use_official_codex_client_identity`、`probe_sends_official_codex_client_name_in_initialize_request`）
  - Vitest 回归测试：`src/main/codex/app-server/codex-startup-rust.test.ts`（校验 Rust 计划、TS `initializeCodexAppServerConnection` 握手及真实二进制探针均发出 `clientInfo.name = "codex_cli_rs"`）
- **重构注意事项**：
  - 任何新增或迁入 Rust 的 `codex app-server` JSON-RPC `initialize` 入口，**严禁将 `clientInfo.name` 设为 `tavro` / `tavro_desktop` 等自定义标识**，必须统一复用 `tavro-runtime::codex_startup::default_initialize_params()` 或 `CODEX_OFFICIAL_CLIENT_INFO`（`codex_cli_rs`）。
  - 协议桥接（如 `cc-switch-protocol-headers.ts`）透传 `originator` / `user-agent` 仅能保证不丢头，无法修复下游 `codex app-server` 在握手阶段已写入的非官方身份；源头握手与桥接透传必须同时受回归测试保护。

### BUG-013：CC-Switch 本地协议桥接在原生 Responses 透传时丢弃 Codex 0.177+ 官方客户端请求头并触发 403 重试风暴

- **状态**：已修复
- **分类**：协议桥接 / 原生头透传 / 403 防重试风暴与切源恢复体验
- **现象**：即使 `codex app-server` 在 `initialize` 阶段已发出官方标识 `codex_cli_rs`（BUG-012），经 Tavro 本地 CC-Switch 桥接（`http://127.0.0.1:<port>/bridge/<id>/v1/responses`）访问严格校验官方客户端的上游时仍可能返回 HTTP 403（`This account only allows Codex official clients`）；且当上游真实返回该 403 时，Codex CLI 会重复重试 6 次，并在会话气泡中暴露本地 `127.0.0.1` 桥接地址与尾部 `event: response.failed` 噪音。另外从报错行点击「选择提供商」打开模型菜单时，搜索框自动聚焦会立即把提供商列表顶掉关闭。
- **根因**：
  1. `src/main/cc-switch/cc-switch-protocol-headers.ts` 的 `NATIVE_PASSTHROUGH_HEADERS.responses` 仅硬编码了 6 个旧请求头（含下划线 `session_id`），在 `codex 0.177.4` 实际发出的 11 个官方客户端请求头中丢弃了 8 个：`session-id`（连字符）、`thread-id`、`x-client-request-id`、`x-codex-exclude`、`x-codex-exclude-stream-fields`、`x-codex-turn-metadata`、`x-codex-window-id`、`x-openai-internal-codex-responses-lite`。
  2. `src/main/cc-switch/cc-switch-protocol-bridge.ts` 在同协议原生透传（`native === true`）时仍对请求体执行 `JSON.parse` 后重新 `JSON.stringify`，且强制覆写 `content-type` / `accept`，未能按原始请求体与头原样透传。
  3. 桥接层未对同一 `(pathname, model, thread_id, turn_id)` 的明确 403 官方客户端拒绝做短路缓存，也未清洗上游附带的 `event: response.failed` 噪音；通知行与重试行将原始诊断与本地桥接 URL 直接暴露给用户。
  4. `NativeChatSessionOptionPopover.tsx` 在 `onOpenAutoFocus` 中无条件聚焦搜索框，导致通过 `switchModel('providers')` 预设 `sourcesOpen = true` 打开时，焦点转移触发提供商弹窗立刻关闭。
- **修复方案**：
  - 在 `src/main/cc-switch/cc-switch-protocol-headers.ts` 扩展 `responses` 原生透传白名单，新增 `session-id`、`thread-id`、`conversation_id`、`x-client-request-id`、`x-responsesapi-include-timing-metrics` 并对 `x-codex-*` / `x-openai-*` 前缀全量透传，同时严格保持鉴权头由桥接层独占、阻断 `cookie`/`host` 等敏感/逐跳头。
  - 在 `src/main/cc-switch/cc-switch-protocol-bridge.ts` 中对原生透传保留原始 UTF-8 请求体与 `content-type`/`accept`；新增 `BoundedMap`（上限 128）按 `sha256([pathname, model, thread_id, turn_id])` 缓存明确 403 官方客户端拒绝，将同一回合的 CLI 重试短路为单次上游请求并清洗尾部 SSE 噪音。
  - 新增 `src/shared/agent-session/failures/codex-client-restriction.ts` 与 `codexOfficialClientRequired` 失败类型，更新 `codex-authentication-failure.ts`、`codex-turn-failures.ts`、`codex-provider-retry-row.ts`、`structured-agent-session-status-block.ts` 及桌面/移动端文案与 22 份 i18n 语言文件，屏蔽本地桥接 URL 与原始 SSE 帧。
  - 在 `NativeChatNoticeRow.tsx`、`NativeChatUsageLimitActions.tsx`、`native-chat-option-picker-request.ts`、`use-native-chat-option-picker.ts` 与 `NativeChatSessionOptionPopover.tsx` 补齐「选择提供商」快捷恢复按钮，并在 `sourcesOpen` 为真时在 `onOpenAutoFocus` 中调用 `event.preventDefault()`，普通打开模型菜单保持原有聚焦行为。
- **回归测试**：
  - `src/main/cc-switch/cc-switch-protocol-bridge.test.ts`（验证 11 个 Codex 0.177.4 官方头与原始请求体完整透传、敏感头隔离、以及同回合 403 拒绝短路仅命中上游 1 次且新回合可穿透）
  - `src/main/codex/structured/journal/codex-structured-journal-items.test.ts`（验证 403 失败行去重、不泄露 `127.0.0.1` / `response.failed` 及旧错误行读时升级）
  - 真实 `codex app-server` + `tavro-rust` + `CcSwitchProtocolBridge` 本地端到端对照验证（受限源 6 次重试仅 1 次到上游；切源到严格校验官方头的模拟上游后同线程恢复并返回 `TAVRO_OK`）
- **重构注意事项**：
  - 协议桥接在同协议原生透传时，**严禁仅维护静态短白名单而丢弃 `x-codex-*` / `x-openai-*` / `session-id` 等客户端演进头**，也不要在无需转换时重新序列化请求体。
  - 针对上游明确 403 拒绝的短路缓存必须使用有界容器（`BoundedMap`）并绑定 `(pathname, model, thread_id, turn_id)`，既防重试风暴，又不阻塞用户切源或发起新回合。
  - 模型菜单由外部恢复入口预设打开提供商子弹窗（`sourcesOpen = true`）时，禁止搜索框 `onOpenAutoFocus` 抢夺焦点导致子弹窗被关闭。

---

## 七、应用更新与懒加载恢复（App Update & Lazy Chunk Recovery）

### BUG-024：覆盖安装后旧进程未重启时点击 Bot「聊天」等懒加载标签出现白屏

- **状态**：已修复
- **分类**：懒加载恢复 / 应用覆盖安装 / 旧主进程残留 asar 缓存
- **现象**：在 Bot 视图顶部标签栏（`主页 | 连接器 | 聊天 | 文件`）点击「聊天」或「连接器」等首次加载的懒加载标签时页面白屏；`~/Library/Application Support/Tavro/logs/main.trace.ndjson` 记录旧主进程（pid 11934，启动于 07:47:04）在 15:58:26 出现 `lazy_chunk_reload`，动态导入失败消息为 `Failed to fetch dynamically imported module: file:///Applications/Tavro.app/Contents/Resources/app.asar/out/renderer/assets/BotConnectorsPanel-DcfRpl1r.js`，随后 15:58:41 `tavro-bots-db` 工作线程连续报 `MODULE_NOT_FOUND`；新进程于 15:59:04 启动后同一 Bot「聊天」标签在隔离复现中正常渲染且无异常。
- **根因**：
  1. 15:56 左右 `d55778a8f` 新包被原子覆盖到 `/Applications/Tavro.app` 时，旧主进程仍在运行；旧渲染器持有的 `index.html` 与 chunk 映射指向旧包哈希文件（如 `BotConnectorsPanel-DcfRpl1r.js`、旧版 `BotChatsPanel-*.js`），这些文件已随 `app.asar.unpacked/out/renderer/assets` 替换而不存在。
  2. 点击 Bot 顶部标签首次触发 `lazyWithRetry` 动态导入时连续重试失败，随后 `requestLazyChunkRecoveryReload` 尝试 `window.location.reload()`；旧主进程无法从新 asar 提供匹配的资源，重载导航留下白屏而不是恢复。
  3. 修复前 `lazy-with-retry.ts` 对所有宿主统一使用渲染器内 `location.reload()`，没有利用桌面 preload 已有的 `window.api.app.relaunch()` 重启完整主进程来加载新 asar。
- **修复方案**：
  - 在 `src/renderer/src/app-shell/startup/lazy-chunk-recovery-reload.ts` 新增 `desktopRelaunch()` 与 `requestLazyChunkRecoveryRestart()`：桌面窗口（非 `__TAVRO_WEB_CLIENT__`）遇到懒加载块失败时改调 `window.api.app.relaunch()` 走完整重启准备（热退出备份 + checkpoint + 主进程清理 + 新进程启动），避免旧主进程继续提供失效 chunk；网页端保留原有 reload 路径。
  - 在 `src/renderer/src/app-shell/startup/lazy-with-retry.ts` 将恢复调用改为 `requestLazyChunkRecoveryRestart(window)`（第 193 行），checkpoint 拒绝仍回落为 `checkpoint-refused`，不强行刷新覆盖未保存内容。
  - 增加跨 `relaunch()` 进程的 `localStorage` 时间戳冷却守卫（60 秒，非负年龄校验，拒绝未来时间戳系统时钟回拨），`localStorage` 不可读/不可写或时间戳损坏时 fail-closed 拒绝自动重启；`never-landed` 与拒绝路径派发 `TAVRO_APP_RESTART_ABORTED_EVENT` 清理重启锁。
- **回归测试**：
  - `src/renderer/src/app-shell/startup/lazy-with-retry.test.ts`：模拟打包桌面端 Bot chunk `Failed to fetch dynamically imported module`，验证恢复走 `window.api.app.relaunch()`、记录 `checkpoint-refused` 面包屑、重试后再重启、跨进程冷却窗口拒绝重复重启、时钟回拨拒绝、冷却过期放行、`localStorage` 读取/写入失败拒绝、`request-failed` 路径、`never-landed` 清理重启锁、以及 Web/无 bridge 兜底 reload 路径。
  - `src/renderer/src/components/bots/BotChatsPanel.test.tsx`：渲染真实 `BotChatsPanel`（含运行中工作者并展开）及真实 `RightSidebar`，依次点击 `主页`/`连接器`/`聊天`/`文件` 再回到 `主页`，断言无渲染异常且搜索框可见。
- **重构注意事项**：
  - 打包应用内懒加载 chunk 失败时**不要默认只做渲染器内 `location.reload()`**；应用可能正处于覆盖安装后的旧主进程，必须优先走完整应用 relaunch（或由主进程自检 asar 版本后退出重建），否则会白屏。
  - 任何覆盖 `/Applications/Tavro.app` 的安装流程必须先提示并退出正在运行的旧进程，避免旧主进程继续持有已替换的 asar/unpacked 文件；恢复逻辑必须保留未保存编辑器内容的 checkpoint 保护，checkpoint 拒绝时不得强制重载。

---

### BUG-025：Codex 经 Rust `CcSwitchProtocolBridge` 转发上游报 502 `error sending request for url`，请求端与 Codex 客户端不一致且错误链丢失

- **状态**：已修复（本次本地提交）
- **分类**：协议桥接 / 上游请求端一致性（HTTP/2、ALPN、请求头）/ 逐跳头过滤 / 传输错误可见性
- **现象**：Codex 会话经本地 Rust `CcSwitchProtocolBridge`（`http://127.0.0.1:<port>/bridge/<id>/v1/responses`）访问 `https://api666.zzzcoding.org/v1/responses` 时返回 `502 Bad Gateway: error sending request for url (https://api666.zzzcoding.org/v1/responses)`，Codex 连续重试 5/5 全部失败；响应正文只有 reqwest 的笼统发送错误，无法判断是 DNS、TCP、代理还是 TLS 失败。
- **根因**：
  1. `native/tavro-rust/crates/tavro-models/Cargo.toml` 中 `reqwest` 使用 `default-features = false` 且未启用 `http2`、`gzip`、`deflate`、`brotli`、`zstd` 特性，Rust 桥接上游客户端 TLS ALPN 只提供 `http/1.1`，与 Codex CLI 0.177.4（`reqwest 0.12.28` + `h2 0.4.19`，ALPN 提供 `h2,http/1.1`）不一致。
  2. `ccswitch_bridge.rs` 的原生透传头白名单未包含 `accept-encoding`，真实 Codex CLI 捕获请求中的 `accept-encoding: zstd,gzip` 被桥接丢弃，上游看到的请求头集合与 Codex 直连不一致；同时自定义头与 delegate 转发未统一剥离 RFC 逐跳头（`connection`、`keep-alive`、`proxy-connection`、`proxy-authorization`、`te`、`trailer`、`transfer-encoding`、`upgrade`）以及由桥接重算的 `host`/`content-length`。
  3. reqwest 传输失败在 Gemini、Responses 与 delegate 路径均只调用 `error.to_string()`，丢失 `std::error::Error::source()` 链（代理隧道、TCP connect、TLS 证书等），且错误文本中的 URL 用户信息没有统一脱敏。
- **修复方案**：
  - 在 `tavro-models/Cargo.toml` 为 `reqwest` 启用 `http2`、`gzip`、`deflate`、`brotli`、`zstd`，使 TLS ALPN 与 Codex 客户端一致为 `h2,http/1.1`，并按上游响应 `content-encoding` 增量解压；保留 `rustls-tls-native-roots`、`system-proxy`、`socks` 与既有 403 短路、fail-closed 防线。
  - 在 `ccswitch_bridge.rs` 原生 responses/anthropic 透传中补充经过白名单校验的 `accept-encoding`（仅允许 `gzip`/`deflate`/`br`/`zstd`/`identity`，未知编码回退到 reqwest 自动协商），统一过滤自定义头与 delegate 转发中的逐跳头、`connection` 声明头、`host` 与 `content-length`；`src/main/cc-switch/cc-switch-protocol-headers.ts` 的 Electron 适配路径同步过滤逐跳自定义头。
  - 新增 `format_error_chain()` 沿 `Error::source()` 拼接完整因果链，新增 `redact_url_credentials()` 脱敏任意 URL 的 userinfo 并对既有 key/token/delegate secret/proxy 凭据脱敏；所有桥接传输失败路径（Responses、Gemini、delegate、响应流）均输出完整脱敏链路。
- **回归测试**：
  - Rust 单测（`tavro-models/src/ccswitch_bridge.rs`）：`native_headers_forward_codex_accept_encoding_and_strip_hop_by_hop_headers`、`accept_encoding_only_forwards_supported_codecs`、`redaction_removes_url_credentials_from_error_text`、`transport_error_chain_includes_source_and_redacts_credentials`。
  - 真实 release 二进制 Vitest（`src/main/cc-switch/cc-switch-protocol-bridge-rust.test.ts`）：`matches Codex accept-encoding, strips hop-by-hop headers and decodes compressed SSE`、`returns the full redacted transport error chain when the upstream is unreachable`、`offers HTTP/2 ALPN and exposes TLS verification failures in the error chain`。
  - TS 头部过滤单测：`src/main/cc-switch/cc-switch-protocol-bridge.test.ts` 的 `strips hop-by-hop provider custom headers while keeping Codex client headers`。
- **重构注意事项**：
  - 任何经 `reqwest` 直连 Codex 上游或中转站的 Rust 路径，`default-features = false` 时必须显式启用 `http2` 与所需解压特性，并保持 ALPN/请求头与官方 Codex 客户端一致；修改透传白名单时必须对照真实 Codex 抓包，不得丢弃 `accept-encoding` 与 `x-codex-*`/`x-openai-*` 头。
  - 向上游构造请求头时必须统一剥离逐跳头、`connection` 列出的头、`host` 与 `content-length`，并将鉴权头交给桥接独占覆盖；新增错误返回路径必须走 `format_error_chain()` + `redact()`，禁止再直接输出 `error.to_string()` 或包含 URL 凭据。

### BUG-030：左下角账号菜单点击「检查更新」无任何可见响应

- **状态**：已修复（`b5f793723`、`6b4545b19`）
- **分类**：应用更新 / 侧边栏账号菜单 / 交互反馈
- **现象**：左下角账号菜单中即使右侧已显示 `• 1` 待更新角标，点击「检查更新」后界面既不打开更新详情面板，也不显示检查中、已是最新、发现新版本或失败提示，看起来完全无响应。
- **根因**：
  1. `SidebarAccountMenuContent.tsx` 的 `checkUpdates` 只静默触发 `window.api.updater.check({})` 与 `forceCheckAgentCliUpdates(local)`，没有打开任何更新视图，也没有订阅或展示检查状态；错误被空的 `.catch(() => {})` 吞掉。
  2. 账号菜单点击后不会关闭弹层，且 `SidebarUpdateIconButton` 在没有活跃更新状态时自身隐藏，导致已缓存 `• 1` 时点击只会再次后台检查，用户看不到任何变化。
  3. `AgentCliUpdateCenterBody` 对应用层 `checking`/`error` 状态均落入「Up to date」分支，失败信息也无法在更新中心呈现。
- **修复方案**：
  - 在 `SidebarAccountSwitcher.tsx` 新增 `updateCenterOpen` 状态，点击菜单「检查更新」时关闭账号弹层并打开复用的 `SettingsUpdateCenterDialog`；`SidebarAccountPopoverCard.tsx` 与 `SidebarAccountMenuContent.tsx` 改为通过 `onOpenUpdates` 回调触发，保留原有 `• 1` / 版本角标与其余菜单项行为。
  - 在 `use-agent-cli-update-center-state.ts` 新增 `options.forceCheckOnOpen`，仅在弹窗由关到开时执行一次强制检查，同时触发 `window.api.updater.check({})` 与 `forceCheckAgentCliUpdates`，并收集应用/CLI 检查失败信息为 `checkError`；修复因 `groups` 变化重复触发打开检查的问题，并加入单调递增请求代次守卫，关闭重开时丢弃旧请求的 `checking`/错误写回。
  - 在 `agent-cli-updates.ts` 让 `forceCheckAgentCliUpdates` 在真实 store 路径把 RPC 失败向上抛出，供更新中心展示失败；后台 `checkAgentCliUpdates` / `checkAgentCliUpdatesOnOpen` 仍通过静默包装吞掉错误并保留重试行为。
  - 在 `AgentCliUpdateCenterBody.tsx` 补充应用 `checking` 转圈与「检查中」、`error` 失败徽标与错误详情，以及 `checkError` 失败横幅，并在 `checking` / `error` / `checkError` 状态下隐藏头部「Everything is up to date」徽标；将 `checkError` 透传给侧边栏、应用栏和状态栏更新中心入口。
- **回归测试**：`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx`（无缓存更新时打开更新中心并触发应用+CLI检查且显示检查中、已有 `• 1` 时立即展示更新列表、检查失败显示错误信息、应用错误状态展示）、`src/renderer/src/components/sidebar/chrome/SidebarAccountPopoverCard.test.tsx`（`• 1` 角标与 `onOpenUpdates` 回调）、`src/renderer/src/store/slices/runtime-host-updates/agent-cli-updates.test.ts`（真实 store 强制检查抛错且静默轮询继续 resolve）、`src/renderer/src/components/status-bar/updates/use-agent-cli-update-center-state.test.tsx`（真实 store 失败传播与关闭重开旧请求代次丢弃）、`src/renderer/src/components/status-bar/updates/AgentCliUpdateCenterBody.test.tsx`（`checking`/`error` 隐藏最新徽标）。
- **重构注意事项**：
  - 菜单或托盘中的「检查更新」入口必须导向可见的更新视图并展示检查中/结果/失败状态，**禁止只调用后台检查 RPC 后吞掉错误**。
  - 更新中心打开时的强制检查必须用「打开边沿」触发，避免依赖项（如主机/更新列表）变化导致重复请求风暴。

---

## 八、网络代理与远程主机

以下问题于 2026-12-15 修复，实测范围及限制见[验证报告](reports/2026-12-15-proxy-and-server-connection-hardening.md)。

### BUG-031：无效代理可能清空原值，界面误报已保存或已连通

- **状态**：已修复
- **分类**：网络设置 / 代理输入校验 / 探测与脱敏
- **现象**：两个代理设置入口结果不一致，输入 `host:0` 或空端口可能被接受，IPC 对无效输入写入空字符串清空原配置；保存失败仍显示成功，异步探测结果覆盖新草稿，本地记忆保留带认证信息的地址。
- **根因**：
  1. 共享 `normalizeProxyUrl` 未拒绝端口零、尾随空端口和缺失协议头的输入，两个界面入口与 IPC 未统一走 `parseManualProxyInput`。
  2. 保存操作未等待确认，错误被静默吞掉；探测请求没有与草稿或请求序号绑定，先发后至的结果会覆盖新状态。
  3. 本地记忆直接保存原始代理地址，脱敏后的展示地址又可能被当作真实配置回填。
- **修复方案**：两个入口与 IPC 共用 `parseManualProxyInput`，拒绝零端口和空端口，IPC 无效输入抛错而不清空原值；保存确认后再反馈并保留失败草稿；探测结果绑定请求代号与草稿，明确区分 TCP 可达、本地候选端口（未应用）和已配置地址；清除带认证信息的旧记忆并拒绝回填脱敏地址。
- **回归测试**：`network-proxy.test.ts`、`proxy-probe-service.test.ts`、`agent-network-proxy-presentation.test.ts` 覆盖非法输入、IPC 拒绝覆盖、真实开关端口、并发探测与脱敏清理。
- **重构注意事项**：端口探测只证明 TCP 端口可达，不能表述为代理已验证可用；展示用的脱敏地址不得回填为真实配置。

### BUG-032：Git 和更新子进程未沿用桌面代理

- **状态**：已修复
- **分类**：代理覆盖 / 子进程环境 / 严格模式
- **现象**：开启桌面代理或严格模式后，主进程网络会话可经代理访问，但 Git、GitHub CLI 和 CLI 升级器在限制直连的网络中仍然直连失败。
- **根因**：
  1. Git 环境只设置英文诊断变量，在线命令未注入显式代理设置和绕过列表。
  2. GitHub CLI 执行环境直接继承父进程，未应用已有的 Go 工具代理规则或受管执行器端口。
  3. CLI 升级器单独启动子进程，未使用受管代理环境。
- **修复方案**：在线 Git 通过 `gitProxyEnvironment` 应用设置或受管执行器端口，离线读取（`GIT_ALLOW_PROTOCOL=none`）保持原环境；GitHub CLI 走 `withConfiguredProxyEnv`；严格模式下各进程统一使用受管端口，避免把上游地址直接暴露给子进程。
- **回归测试**：`configured-proxy-child-env.test.ts` 覆盖显式设置覆盖、离线读取不注入与继承规则；报告中的受限网络脚本验证经代理读取 GitHub 与隔离目录内 CLI 升级。
- **重构注意事项**：保持受管路由优先并保留离线 Git 不注入代理的边界，避免将上游地址直接写入严格模式子进程。

### BUG-033：SSH 错误端口被截断并保存

- **状态**：已修复
- **分类**：SSH 主机表单 / 端口解析 / 双入口一致性
- **现象**：输入 `22.9`、`22oops` 等非法端口会被 `parseInt` 截断为合法端口并保存；用户信息或主机写错时又退回原文当主机名保存。侧栏与设置页各自拼装保存内容。
- **根因**：
  1. 表单端口解析使用 `parseInt`，只读取数字前缀。
  2. 地址解析失败时 `?? draft.host.trim()` 保留未解析文本，空主机或带括号尾缀的输入也能生成目标。
  3. 侧栏和设置页重复实现保存字段拼装，容易漂移。
- **修复方案**：统一使用 `parsePort` 校验完整十进制端口，拒绝空主机、空白、`@`、斜杠和残缺 IPv6 括号；两个入口共用 `buildSshTargetSavePayload` 生成保存内容，保留显式端口与启动重连选项。
- **回归测试**：`ssh-target-draft.test.ts` 覆盖 IPv6、嵌入端口、显式端口优先、空主机和非法端口。
- **重构注意事项**：解析失败时保留用户草稿，禁止把未解析文本或截断端口当主机名保存。

### BUG-034：配对地址和版本判断不一致，保存后刷新失败被误报为添加失败

- **状态**：已修复
- **分类**：远程配对 / 地址校验 / Rust 与共享层一致性
- **现象**：Rust 手工切分配对地址，展开的 IPv6 回环地址可能分类错误或展示原文；缺失协议版本、超出安全整数的版本与计数仍可能通过校验；带用户信息的目的地址处理与共享层不一致；侧栏保存成功后刷新列表失败会提示添加失败。
- **根因**：
  1. Rust `parse_ws_endpoint` 与配对码解析手工切分字符串，未使用 URL 解析器归一化地址，也未与共享层同步用户信息规则。
  2. 版本与计数只检查 `as_u64()`，未限制在 JS 安全整数范围内，缺失服务端版本也未按最低兼容版本拒绝。
  3. 侧栏把保存与列表刷新放在同一 try/catch，刷新异常被归为保存失败。
- **修复方案**：Rust 改用 `url::Url` 解析配对码和 ws/wss 地址，统一拒绝带用户信息的地址并显示规范化主机；共享层同步拒绝带用户信息的配对码与目的地址；版本和计数统一限制安全整数范围；侧栏保留验证失败原因，保存后单独处理刷新失败并提示已保存。
- **回归测试**：`mobile_pairing_relay.rs` 单元测试及 `runtime-environment-pairing-verification.integration.test.ts` 真实加密连接覆盖回环确认、版本拒绝、中断、重配和重复添加。
- **重构注意事项**：按 URL/套接字解析后的地址判断回环与展示；重配验证完成前保留既有记录，列表刷新失败时避免引导重复添加。

### BUG-035：严格代理下 CLI 在慢速下载中被误判为无响应

- **状态**：已修复
- **分类**：代理传输 / CLI 升级器 / 超时判定
- **现象**：一次隔离安装在 182 秒内接收了 23096637 字节，npm 没有在标准输出打印进度，更新器在三分钟无输出后停止了仍在下载的进程。
- **根因**：严格模式下子进程经受管代理下载，更新器只监听子进程标准输出和错误输出来重置空闲计时，代理隧道或 HTTP 响应上的下载数据不会刷新活动时间。
- **修复方案**：每次升级通过 `withExecutorDownload` 临时分配独立的受管执行器端口；代理转发收到隧道或 HTTP 响应数据时回调更新该次升级的活动时间；退出时销毁该次连接并关闭监听器，避免并发下载互相续命或泄漏端口。
- **回归测试**：`network-protection.test.ts` 验证并发流量隔离以及成功、失败任务的端口回收；`agent-cli-update-timeout.test.ts` 验证静默进程仍会中止。
- **重构注意事项**：其他进程的下载不能延长当前任务的等待时间；保留三分钟无活动超时和十分钟总上限。

### BUG-045：CLI 更新停在「Updating to …」三分钟后被看门狗误杀

- **状态**：已修复（`ebfe09473`、`ac5e519f3`）
- **分类**：CLI 升级器 / 子进程环境 / 下载活动跟踪
- **现象**：在 Tavro 里更新用户自己的 CLI（如 Claude Code `2.1.346` 到 `2.1.348`）时，界面停在 `Updating to 2.1.348…` 三分钟没有任何输出或进度，随后报 `Stopped after 3 minutes without any output or download progress.`。实际网络可能正在下载，或更新器因环境变量和 stdin 挂起。
- **根因**：
  1. 之前的受管执行器下载跟踪只在严格代理模式开启时生效（见 BUG-035）。默认的捕获模式或普通代理模式下，更新器子进程使用捕获代理或配置代理下载，但看门狗只监听 stdout/stderr，下载字节不会刷新活动时间，大文件在慢速链路上超过三分钟就被误判为卡死。
  2. 捕获模式注入给子进程的是带随机凭据的本地代理地址，部分原生更新器不发送代理认证而阻塞；同时未忽略 stdin，也未清洗启动期注入的 `DISABLE_AUTOUPDATER`、`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` 等更新禁用变量，以及 CC Switch 的 `ANTHROPIC_*` / `OPENAI_*` 中转环境，可能让官方更新器访问错误域名或静默等待。
  3. 进度解析只按单块数据匹配百分号，stdout/stderr 共用尾部缓冲会跨流拼出虚假百分比，遇到 `\r` 刷新、跨 chunk 拆分或小数点拆分时也可能丢进度；下载期间也没有心跳推进界面百分比。
  4. 受管捕获路由可能在 macOS PAC/SOCKS5 系统代理或子进程独有代理下静默退回直连，而更新器独有代理被改写到受管端口后丢失；非严格模式的临时监听失败也缺少安全回退。
  5. Antigravity 直连下载只有整体八分钟超时，没有无数据停顿超时；反压等待每次重新挂 error 监听器会累积，异常/超时退出时也没有显式取消 response.body；失败提示没有网络、代理或手动运行命令指引。
- **修复方案**：
  - `src/main/agent-cli-update/agent-cli-updater-process.ts`：非严格模式先启动受管网络并检查 `await network.captureRoutingSupported()`，再读取 `captureUpstreamPolicies()` 与 `hasUncoveredUpdaterProxy()`；发现子进程独有代理或主策略未覆盖代理时保留原始代理环境直接运行。受管路由可用时把更新器挂到 `withExecutorDownload` 临时执行器端口，代理转发字节刷新空闲计时和进度心跳；临时监听创建失败时非严格模式回退原始环境，严格模式保持失败关闭。子进程使用 `stdio: ['ignore', 'pipe', 'pipe']`，stdout/stderr 各自维护独立百分比读取器，超时信息补充网络、代理与手动命令提示。
  - `src/main/agent-cli-update/agent-cli-updater-environment.ts`：复用 `STARTUP_UPDATE_PROMPT_SUPPRESSION_ENV` 汇总各 CLI 的更新禁用变量，清除 `ANTHROPIC_*`、CC Switch/中转路由、第三方 API 密钥和 `DISABLE_AUTOUPDATER`、`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` 等；保留标准 HTTP/HTTPS/ALL/NO_PROXY 大小写变体；大小写不敏感地清理并改写 `CLAUDE_CODE_HTTPS_PROXY`、`CLAUDE_CODE_HTTP_PROXY`、`CLAUDE_CODE_ALL_PROXY`、`CLAUDE_CODE_NO_PROXY`；受管端点判断覆盖匹配主策略或指向受管捕获端口的环境。
  - `src/main/agent-cli-update/agent-cli-antigravity-update.ts`：直连下载增加两分钟无数据停顿超时并区分停顿/总超时错误；反压等待改用 `events.once('drain')` 并配合单个错误监听器，错误时中止并取消响应流，异常/超时退出统一调用 `cancel()` 并释放 reader；解压 `tar` 同样忽略 stdin。
  - `src/main/network/managed/network-capture-controller.ts`、`network-service.ts`：提供 `captureUpstreamPolicies()` 复用捕获路由的主进程 HTTP/HTTPS 策略判断，`captureRoutingSupported()` 继续覆盖 PAC/SOCKS5 等不支持的系统代理。
- **回归测试**：新增 `src/main/agent-cli-update/agent-cli-updater-environment.test.ts`、`agent-cli-updater-process.test.ts`、`agent-cli-antigravity-update.test.ts`，扩展 `agent-cli-update-progress.test.ts` 与 `src/main/network/managed/network-capture.test.ts`。覆盖 stdin 忽略、环境清洗与大小写不敏感 Claude 代理变量、stdout/stderr 独立分块与跨块百分比、捕获路由不支持 / 独有代理 / 受管端点识别 / 临时监听回退 / 严格模式失败关闭、Antigravity 超时取消响应体与反压监听器不累积，以及静默下载跨过三分钟虚拟时间。定向 7 个文件 34 项、关联代理与更新器 11 个文件 61 项通过；Node/Web 类型检查、Oxfmt 与 Oxlint 通过。详见[交付报告](reports/2026-12-16-fix-cli-updater-3min-stall.md)。
- **重构注意事项**：
  - 任何用户 CLI 更新器都必须经过统一的受管执行器路由和下载活动跟踪，不能只在严格代理模式启用；重写子进程代理前必须确认捕获路由支持且子进程独有代理已被主策略覆盖，否则保留原代理环境；严格模式在临时监听失败时必须保持失败关闭。
  - 更新器子进程必须忽略 stdin，环境必须清洗中转/账号路由与更新禁用变量，但保留标准代理变量及其大小写别名；`CLAUDE_*_PROXY` 变量也要按大小写不敏感方式整体清理，不能残留旧拼写绕过受管端口。
  - 解析更新器进度时 stdout 与 stderr 必须各用独立缓冲，兼容 `\r`、跨块拆分和小数拆分，并在代理层有字节进展时推进心跳；节点流反压只能用一次性/自动清理的监听器，异常退出要取消响应体并释放 reader。
  - Rust 侧当前没有对应的用户 CLI 子进程更新链路；若以后迁移这部分，需保持相同的空闲/总超时、受管代理跟踪、环境清洗和流取消边界。

### BUG-048：更新 Antigravity CLI 静默挂起并在 12 分钟后报错

- **状态**：已修复
- **分类**：Agent CLI 更新器 / Antigravity 直连下载 / 网络代理与超时预算
- **现象**：在 Tavro 内触发更新 Antigravity CLI 时长时间停在下载阶段，没有字节进度，最终失败并提示 `The update did not finish within 12 minutes.`。慢速或半开连接、代理环境变量下更容易出现。
- **根因**：
  1. 超时预算叠加超过渲染层 12 分钟兜底：`agent-cli-antigravity-update.ts` 每次下载限 8 分钟并重试 2 次（理论上 16 分钟），下载失败回退 `runAgentCliUpdater` 运行 `agy update` 又给 10 分钟总上限；两段预算没有共享截止时间，第二次重试也没有扣除已耗时，渲染层 `RUN_TIMEOUT_MS = 12 * 60_000` 会先触发。
  2. 连接卡死与半开流检测不完整：下载只有 2 分钟无数据停顿超时，没有连接/响应头超时；`fetch` 与 `reader.read()` 若未及时响应 AbortSignal 没有外层兜底；响应体提前结束（实际字节少于 `Content-Length`）或真实连接被重置（如 undici `TypeError('terminated')`）会进入 SHA-512 校验并按不可重试的完整性错误返回；两次重试失败后下载错误被丢弃并继续回退 `agy update`，既延长等待又丢失可诊断原因；流取消在实现忽略取消时也可能永久挂起，超时后迟到的 fetch 响应没有人取消。
  3. 代理路由缺口：桌面端主进程 `getMainHttpClient()` 走 Electron 默认会话代理，但 Node 主机（`tavrod` / headless）的 `nodeHttpClient` 直接调用 `globalThis.fetch`，既不读取 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY`，也不接入 Tavro 已配置的代理设置；另外 Node 内置代理支持本身不识别 `ALL_PROXY`。早期修法通过修改 Node 全局 dispatcher 实现，会波及无关请求；失败错误直接透出，还可能泄露含裸 `@` 密码的代理 URL 后缀。
  4. 进度反馈不完整：进度事件只上报阶段与百分比，没有下载字节数；服务器未返回 `Content-Length` 时百分比一直停在 8%，界面无法反映真实传输进展。
- **修复方案**：
  - 新增 `src/main/agent-cli-update/agent-cli-antigravity-download.ts`：下载建立连接/响应头超时 30 秒、无数据停顿超时 60 秒、单次尝试总超时取调用方剩余额度；所有 `fetch` 与 `reader.read()` 都用 AbortSignal 竞速兜底，迟到的 fetch 响应立即在有界时间内取消；`reader.cancel()` 与响应体 `cancel()` 统一用 1 秒有界超时，绝不因取消方法不返回而挂起；识别 `terminated`、`other side closed`、`premature close`、错误 `cause` 与错误码等流中断并作为可重试错误；校验 `Content-Length` 未收满同样按可重试错误处理；下载过程按百分比、1 MiB 字节增量或 1 秒间隔上报 `downloadedBytes` / `totalBytes`，结束时补报最终字节数。
  - 新增 `src/main/agent-cli-update/agent-cli-update-redaction.ts`：脱敏匹配 URL 权威段中到最后一个 `@` 的全部 userinfo，修复裸 `@` 密码只被截掉前半段导致的密码后缀泄露；下载器、更新器错误与 `agent-cli-update-service.ts` 的回退异常、stdout/stderr 输出统一走同一脱敏函数。
  - 新增 `src/main/agent-cli-update/agent-cli-update-deadline.ts`：提供 `remainingBudgetMs`、`boundedStepTimeoutMs` 与 `withStepDeadline`。`src/main/agent-cli-update/agent-cli-antigravity-update.ts` 接收绝对 `deadlineMs`，刷新 pin、创建临时目录、下载及重试间隔、解压（同时传入受限 `timeoutMs` 并外层竞速）、检查/赋权/重命名安装步骤全部使用 `Math.min(stepTimeout, remainingBudgetMs)`；直连 8 分钟预算只是总预算的子集，预算耗尽后返回明确超时错误。
  - `src/main/agent-cli-update/agent-cli-update-service.ts`、`agent-cli-updater-process.ts`：Antigravity 更新总预算 9 分钟，低于渲染层 12 分钟兜底；直连回退 `agy update` 时传递同一个绝对 `deadlineMs`，剩余不足 15 秒直接给出明确超时错误。更新器子进程接收 `deadlineMs`，代理准备（`start`、捕获路由检查、策略读取、`withExecutorDownload` 包装）、子进程执行、空闲计时与退出后计时全部受剩余预算约束，预算到期以合成超时结果结束并中止子进程。
  - 新增 `src/main/network/node-proxy-fetch.ts` 并调整 `src/main/network/http-client.ts`、`agy-managed-runtime.ts`、`runtime-download-size.ts`：Node 主机为目标更新请求提供按请求创建的 `http.Agent` / `https.Agent({ proxyEnv })` 代理通道，归一化 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY` 与 Tavro 配置代理设置，支持重定向、流响应与中止；Antigravity manifest 查询、大小探测与归档下载走该通道，其他请求继续使用原有直连 fetch，不再修改 Node 全局 dispatcher。
  - `src/main/agent-cli-update/agent-cli-update-progress.ts`、`src/renderer/src/store/slices/runtime-host-updates/`、`AgentCliUpdateList.tsx`：进度事件扩展 `downloadedBytes` 与 `totalBytes`；渲染层解析并保存字节进度，更新列表在阶段和百分比后显示已下载 MB / 总 MB。
- **回归测试**：
  - `src/main/agent-cli-update/agent-cli-antigravity-update.test.ts`：停顿一分钟检测、重试后成功解压安装并验证实时字节/百分比进度、首次尝试正常完成、连接无响应且忽略 abort 的快速失败与重试、迟到 fetch 响应的取消、流取消永不返回时的有界退出、半关闭响应与 `TypeError('terminated')` 按可重试错误上报、含裸 `@` 密码与普通凭据的代理 URL 脱敏、持续慢速流达到 8 分钟直连预算后不重试、共享截止时间耗尽不启动请求、5 秒剩余预算封顶下载与重试、反压不累积 error 监听器。
  - `src/main/agent-cli-update/agent-cli-antigravity-http.test.ts`：真实本地 HTTP 服务器声明完整 `Content-Length` 后只发 3 字节即断开，验证自动重试第二次完整响应并成功解压安装。
  - `src/main/agent-cli-update/agent-cli-antigravity-deadline.test.ts`：解压进程挂起时按剩余 5 秒预算传入 `timeoutMs` 并超时失败。
  - `src/main/agent-cli-update/agent-cli-updater-process.test.ts`：调用方传入 `deadlineMs` 时按实际预算中止；受管代理启动与 `withExecutorDownload` 包装挂起时按共享截止时间结束且不启动更新器。
  - `src/main/agent-cli-update/agent-cli-update-run.test.ts`：服务层对回退异常原文与更新器输出中的裸 `@` 密码和普通凭据统一脱敏。
  - `src/main/network/http-client.test.ts`：真实本地代理验证 `HTTP_PROXY` 与 `ALL_PROXY` 路由生效，Node 运行时验证无关直连请求不受全局 dispatcher 影响，并校验 Tavro 配置代理设置与大小写环境变量归一化。
  - `src/main/agent-cli-update/agent-cli-update-progress.test.ts`：进度事件透传并取整字节数。
  - 定向 10 个文件 54 项在 Bun 与 Node 运行时均全部通过，关联 4 个文件 23 项全部通过；Node/Web 类型检查、`oxfmt --check`、`oxlint --deny-warnings` 均退出 0。详见[交付报告](reports/2026-12-16-fix-antigravity-update-12min-timeout.md)。
- **重构注意事项**：
  - Antigravity 与其它用户 CLI 更新的总预算必须低于渲染层 12 分钟兜底；必须传递绝对 `deadlineMs`，代理准备、下载、解压、安装与回退每个异步步骤都要取 `Math.min(stepTimeout, remainingBudgetMs)`，不能只在子进程超时参数上做限制。
  - 任何网络流读取都要对 AbortSignal 做外层竞速，不能假设底层 fetch/stream 会及时响应中止；错误与超时路径的所有 `cancel()` 都必须有有界短超时，迟到返回的 fetch 响应必须在回调中立即取消，同时校验已声明长度的完整性，并把流中断错误（含 `cause` 与错误码）识别为可重试。
  - 下载错误必须保留可诊断原因；URL 凭据脱敏必须匹配 URL 权威段到最后一个 `@`，不能只替换到第一个 `@`；服务返回的所有回退错误与命令输出都要走同一脱敏函数。
  - Node 主机代理只作用于更新目标请求（每请求独立 Agent），禁止再调用 `setGlobalProxyFromEnv` 修改 Node 全局 dispatcher 影响无关请求；同时必须显式归一化 `ALL_PROXY` 并接入 Tavro 代理设置；桌面端继续保持 Electron 会话代理。
  - 进度上报除阶段和百分比外必须携带字节数，未知 `Content-Length` 时也要能推进字节进度；渲染层解析新增字段时保持对旧事件缺省字段的兼容。

---

### BUG-049：连接远端 SSH 主机报「此 Tavro 构建不包含该服务器」，悬浮布局按钮升级后仍停在半空

- **状态**：已修复
- **分类**：远端主机 / 本地打包与模板分发；悬浮工作区 / 本地持久化迁移
- **现象**：新装的本地 macOS 构建点击连接 `chlos@192.168.0.103` 等 Linux SSH 主机时提示「此 Tavro 构建不包含该服务器」；同时右侧悬浮布局切换按钮升级后仍停在右侧偏上的半空位置，没有贴到最右下角。
- **根因**：
  1. 文案来自 `auto.components.settings.sshHostServer.cause.artifactsUnavailable`，主进程在 `hasTavrodTemplate()` 为假时返回 `artifacts_unavailable`。已安装应用的 `Contents/Resources/tavrod-template` 不存在：本地 `build-mac-local.mjs` 既不构建也不要求模板，`electron-builder` 对缺失的 `extraResources` 源目录只警告；`package.json` 的 `build:mac` 也没有构建模板步骤，于是本地包静默缺少所有 SSH 主机需要的服务端组件。
  2. 悬浮按钮仍使用 `tavro-floating-terminal-trigger-position-v2` 存储键，旧版本留下的任意半空锚点或绝对坐标都会被读取；上一轮只清理了 `(24, 72)` 这一窄范围，实机旧值如 `offsetY: 120~200`、顶边锚点或绝对 `left/top` 没有被迁移。
- **修复方案**：
  - 新增 `config/scripts/tavrod-distribution/template/local-tavrod-template-provisioning.mjs`：按优先级使用 `TAVRO_TAVROD_TEMPLATE_SOURCE`、已有合法 `out/tavrod-template`、`gh` 自动拉取最新匹配的 `tavrod-template` 制品并缓存到 `out/.tavrod-template-cache`、或本地补齐预构建槽位后调用 `build-tavrod-template.mjs --targets` 组装。本地默认目标为 `linux-x64-glibc`、`linux-arm64-glibc` 加本机目标，可用 `TAVRO_LOCAL_TAVROD_TARGETS` 覆盖；本机槽位由 `build-tavrod-prebuilds.mjs` 构建，Linux glibc 槽位使用固定摘要 manylinux_2_28 容器；发布通道仍严格校验全部 8 目标，本地子集逐文件校验所有列出目标的清单与 SHA-256。
  - `build-mac-local.mjs` 与 `build-linux-local.mjs` 在启动 `electron-builder` 前准备模板并强制 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1` 与 `TAVRO_TAVROD_TEMPLATE_VERIFY_TARGETS`；`package.json` 的 `build:unpack`、`build:win`、`build:mac:release` 补齐 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1`，并修复 `build:tavrod-template` 误写的 `build-tavro-template.mjs` 路径；`assertTavrodTemplateBuilt` 按发布严格全量或本地显式子集调用校验器；`hasTavrodTemplate` 与 `isTavrodTemplateDir` 使用 `lstatSync` 拒绝符号链接与非普通文件，并要求清单大小大于 0；校验器 `requireRegularFile` 与 `readManifest` 同样拒绝空文件和符号链接清单。
  - 悬浮按钮存储键升级为 `tavro-floating-terminal-trigger-position-v3`，读取、写入和重置时忽略并清理 `v2`/`v1` 旧键，删除窄范围半空坐标猜测，旧版持久化用户无条件落位到默认右下角（距右 8 像素、距下 6 像素）。
- **回归测试**：
  - `config/scripts/tavrod-distribution/template/local-tavrod-template-provisioning.test.mjs`：本地目标子集解析、模板源复制与子集校验、缺少目标被拒绝、主机槽位与 Docker manylinux 槽位构建路径、gh 制品最新匹配下载与缓存复用、跳过缺少目标的新制品、预构建不全时拒绝打包、严格全量与本地子集构建器保护、空/符号链接清单拒绝。
  - `config/scripts/desktop-distribution/macos/build-mac-local.test.mjs`：本地 macOS 打包先准备模板并携带 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1` 与校验目标列表，准备失败时不启动 `electron-builder`。
  - `src/main/tavrod/artifact-slots/tavrod-artifact-materializer.test.ts`：安装包缺少 `Resources/tavrod-template`、只有空目录、清单为空文件或符号链接时判定为无可用模板。
  - `src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.test.ts` 与 `FloatingTerminalToggleButton.test.tsx`：多组旧版半空坐标被丢弃并渲染到右下角，当前版本拖拽坐标保留。定向 5 个文件 38 项全部通过，Web/Node 类型检查退出 0，`oxfmt --check` 13 个文件与 `oxlint --deny-warnings` 12 个文件通过。本机干跑实际组装出包含 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 的合法 `out/tavrod-template` 并通过校验。详见[交付报告](reports/2026-12-16-fix-remote-server-bundle-and-floating-btn-persist.md)。
- **重构注意事项**：
  - 任何本地桌面打包入口都必须在 `electron-builder` 前准备并校验 `tavrod-template`，并传递 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1`，不能依赖 `electron-builder` 对缺失 `extraResources` 的警告；发布通道必须保持全部 8 目标的严格校验，本地子集至少要显式覆盖所选目标并逐文件校验清单与 SHA-256。
  - 模板存在性检查与清单读取必须拒绝符号链接、非普通文件和空文件，不能只用 `existsSync` 判断目录或文件存在。
  - 本地持久化布局迁移必须通过存储键版本号或显式 schema 版本丢弃旧数据，不能只按某个旧默认坐标做范围猜测；用户拖拽的新版本坐标仍要保留。

---

## 九、网络面板与请求捕获（Network Monitor & Capture）

### BUG-036：Tavro 网络面板漏报 Google / DeepSeek / Agent 与主进程出站请求

- **状态**：已修复
- **分类**：网络监控 / 捕获链路 / 代理透传与来源归属
- **现象**：即使关闭严格代理或 Claude 专用代理，Tavro 主进程、Electron 窗口、CC Switch 模型桥接以及 Antigravity（`agy`）、DeepSeek Harness（`dsh`）、Claude、Codex 等受管 Agent 仍会真实访问 `aicode.googleapis.com`、`daily-cloudcode-pa.googleapis.com`、`play.googleapis.com`、`api.deepseek.com`、`api.anthropic.com`、`api.openai.com`、`open.bigmodel.cn` 等地址，但这些请求在右侧「网络」面板中完全没有记录。
- **根因**：
  1. 本地捕获监听器只在 `strictProxy` 或 Claude 代理模式启用时才启动；普通模式下 Electron 会话仍直接使用系统/应用代理，请求不经过 `NetworkService`。
  2. Electron 会话的 `NetworkRequestObserver` 仅在严格保护或 Claude 代理启用时观察请求，普通模式下窗口 `net.fetch` 与主进程 HTTP 客户端请求被完全跳过。
  3. 受管 Agent/CLI 子进程环境只在严格保护或 Claude 代理启用时注入本地代理地址；普通模式下 Antigravity、DeepSeek Harness、CC Switch Rust 桥接等进程链不会经过任何捕获端口。
  4. 主进程直接调用的 Node `fetch`/`http`（GitHub、更新检查、模型列表、额度查询等）没有统一代理出口；CC Switch 原生桥接也仅按上游代理直连，不记录连接元数据。
- **修复方案**：
  - 将 `NetworkService` 改为常驻本地捕获代理，并为 `app`、`browser`、`claude`、`executor`、`agy`、`codex`、`deepseek`、`gemini`、`opencode`、`zhipu`、`openai` 等通道开放独立回环端口；普通模式按“应用设置代理 > 系统代理 > 环境变量 > 直连”解析上游，并沿用绕过规则与路由标签，记录真实上下行字节数，但绝不保存 URL、查询参数、请求头或正文。
  - Electron 会话（默认、浏览器、更新器）在非严格模式下固定走对应捕获端口，绕过规则交给捕获代理统一判断；主进程通过 `http.setGlobalProxyFromEnv` 接管原始 `fetch`/`http` 请求。
  - PTY 启动环境、`createProviderSpawnSpec` 受管 Provider 进程、结构化 Agent 启动环境、Claude/执行器/Go CLI 环境统一注入带通道归属的捕获代理变量；对通用父进程通过 `lsof`/`netstat` 与 `ps`/`tasklist` 做进程归属兜底识别。
  - CC Switch 原生桥接在可表示为原生代理时固定指向对应提供商通道的捕获端口；不再重复记录 Electron `webRequest` 观察条目，避免代理层与观察层双记。
  - 源标签中将 `app` 显示为 `Tavro (窗口)` / `Tavro (window)`，新增路径与通道映射、凭证脱敏和进程归属解析测试。
- **回归测试**：
  - `src/main/network/managed/network-capture.test.ts`（多通道直连/上游代理捕获、字节统计、阻断记录、请求秘密不入快照、Node 主进程全局 fetch 捕获）
  - `src/main/network/managed/capture-route.test.ts`（绕过规则、上游优先级、凭证脱敏、Agent/提供商通道归属、CC Switch 桥接决策）
  - `src/main/network/managed/capture-proxy-environment.test.ts`（子进程环境覆盖与别名清理）
  - `src/main/network/managed/connection-process-owner.test.ts`（lsof/netstat/ps/tasklist 归属解析）
  - `src/main/network/proxy-session-application.test.ts`（非严格会话走捕获端口、严格保护仍保持 `<-loopback>`）
- **重构注意事项**：
  - 后续迁移网络链路或调整 Electron 会话代理策略时，**普通模式也必须让窗口、主进程、CC Switch 桥接与受管 Agent 经过同一个常驻捕获出口**，不能只在严格代理开启时才记录。
  - 捕获层只保存域名、端口、时间、字节数、路由与来源元数据；**严禁把完整 URL、查询参数、请求头、Cookie、Authorization 或正文写入连接表、IPC 或日志**，代理地址必须去除凭据后再展示。
  - 每次新增 Agent 或 Provider 进程入口，都要确认其子进程环境被打上正确的捕获通道；未知子进程保留进程归属兜底，不要按域名猜测来源。

### BUG-037：网络捕获代理缺少本地通道鉴权且 CC Switch 展示标签可篡改严格路由

- **状态**：已修复
- **分类**：网络监控 / 本地代理鉴权 / 路由策略与展示分离
- **现象**：常驻捕获代理的本地端口没有认证，本机任意进程扫到端口即可当开放转发代理使用并触发上游代理凭据；同时 CC Switch 提供商仅因 `baseURL` 主机名命中其他厂商域名，就可能从 Claude 严格路由切到普通通道（或反之），导致 `claudeProxy`／managed 规则被绕过。另外系统 PAC／SOCKS 回退时 `webRequest` 观察器可能被提前关闭，私有 LAN 目标可能被误发到上游代理，进程归属探测在高并发时可能叠加派生系统进程，显式账号／启动代理环境也可能被捕获环境覆盖。
- **根因**：
  1. 捕获监听器只绑定回环地址，未校验 `Proxy-Authorization`；本地凭据没有生成、注册和透传机制。
  2. `captureChannelForProvider` 先按主机名映射通道，通道的 `source` 同时决定严格路由策略，导致展示标签影响路由语义。
  3. `captureSessionCovered` 基于静态策略可用性而非会话实际应用的代理规则判断是否关闭 `webRequest` 观察器。
  4. 自环检查只覆盖 `loopbackHost`，捕获路由未把私有 LAN 纳入直连；`NO_PROXY` 仅含回环地址。
  5. `resolveProcessOwners` 每次连接批次都直接启动 `lsof`/`netstat` 与 `ps`/`tasklist`，没有 in-flight 去重与冷却。
  6. `applyCaptureProxyToLaunch` 与 `structuredAgentLaunchEnv` 无条件清空并覆盖启动／账号显式代理变量。
- **修复方案**：
  - 新增 `src/main/network/managed/capture-proxy-auth.ts` 与 `capture-endpoint-directory.ts`：每次启动为每个通道生成 32 字节随机密码和 Basic 头，监听器在 HTTP、CONNECT、WebSocket 升级前做常量时间校验，未授权返回 407 且不创建连接记录、不接触上游；Electron 会话通过现有凭据映射注册本地凭据，Claude 会话请求走代理登录 fetch，子进程、主进程全局 `fetch` 与 Rust 桥接通过带凭据的代理 URL 透传，快照与日志不保存本地 token。
  - `capture-channels.ts` 将提供商通道拆分为按 `provider.app` 决定路由源的 `claude-*`／`agent-claude` 组合通道，`cc-switch-bridge-network.ts` 按 `claudeManaged` 选择路由通道，主机名只用于展示标签。
  - 新增 `src/main/network/capture-session-coverage.ts`，仅在会话实际应用结果是本地捕获端口时关闭 `webRequest` 观察；会话回退系统／上游代理时保留观察器。
  - `network-policy.ts` 增加 `unspecifiedHost`／`localListenerHost`，`capture-route.ts`、自环检查与 `ownsManagedEndpoint` 拒绝 `0.0.0.0`／`::`／回环自连，并让私有 LAN 与 `.local` 直连；新增 `CAPTURE_PROXY_NO_PROXY` 并用于捕获环境变量。
  - `connection-process-owner.ts` 新增 `ProcessOwnerLookup`，按代理端口做并发单飞和 1.5 秒冷却缓存。
  - 显式启动／账号代理环境在 `applyCaptureProxyToLaunch`、`structuredAgentLaunchEnv`、`withConfiguredProxyEnv` 中保留；`cc-switch-cliproxy-gateway.ts` 在捕获可用时将网关 `proxy-url` 指向 `agy` 捕获通道（配置写入仍为 0600，真实二进制代理认证未做端到端验证）。
- **回归测试**：
  - `src/main/network/managed/network-capture.test.ts`（407 未授权/跨通道拒绝且上游 0 接触、授权 CONNECT、本地 token 不出快照、私有 LAN 直连、0.0.0.0/:: 自环拒绝、双向策略路由、Node 主进程认证 fetch）
  - `src/main/network/managed/capture-proxy-auth.test.ts`（每通道高熵凭据、轮换、常量时间校验、凭据 URL 编码）
  - `src/main/network/managed/capture-route.test.ts`（私有 LAN 直连、提供商路由源与展示标签分离）
  - `src/main/cc-switch/cc-switch-bridge-capture.test.ts`（Claude+第三方 baseURL、非 Claude+Anthropic 域名双向回归）
  - `src/main/network/proxy-session-application.test.ts`（捕获/严格会话凭据注册、回退时观察器保留）
  - `src/main/network/managed/connection-process-owner.test.ts`（并发单飞与冷却）
  - `src/main/network/managed/capture-proxy-environment.test.ts`、`src/main/network/configured-proxy-child-env-capture.test.ts`（显式代理保留、捕获 NO_PROXY 与凭据环境）
- **重构注意事项**：
  - 任何新增本地捕获监听端口必须绑定随机每通道凭据并在转发前校验；**禁止出现无认证的回环开放代理**，也不得把本地 token 写入连接表、IPC 或日志。
  - 提供商路由策略只能由 `provider.app` 与既有 managed/claudeProxy 决策决定，主机名只能影响展示标签；不允许用域名推断切换严格路由。
  - 捕获代理回退到旧代理路径时，必须保留观察层，不能让窗口流量处于既不捕获也不观察的状态；本地 token 与上游代理凭据必须分离，未授权请求不得触发上游连接。

### BUG-038：默认会话未预热时主进程直接调用 Electron `net.fetch`／`net.request` 收到本地 407

- **状态**：已修复
- **分类**：网络监控 / Electron 代理认证 / 主进程请求包装
- **现象**：强制每通道 407 鉴权后，Electron 默认会话尚未被 `net.request` 认证预热时，任何直接 `net.fetch`（更新检查、发布说明、nudge、扩展商店、反馈等）连续收到本地捕获代理 407，且 `app.on('login')` 不会触发（`loginCalls=0`）。
- **根因**：Electron 中 `net.fetch` 遇到代理 407 不会像 `net.request` 一样派发 `login` 事件；主进程多处直接调用裸 `net.fetch`／`net.request`，没有统一挂载会话级 `login` 回调来返回本地或配置代理凭据。
- **修复方案**：
  - 在 `src/main/host/electron-proxy-login-fetch.ts` 新增 `createProxyLoginRequest` 与 `fetchWithSessionProxyLogin`：统一解析显式或默认会话，为 `net.request` 挂接一次性 `login` 回调并按 `getElectronProxyCredentialsForChallenge` 提供凭据；HTTP 请求在会话有捕获/配置代理凭据时改走 `net.request` 包装（先等待代理策略就绪），无凭据时回退普通 `net.fetch`。
  - 迁移全部主进程裸调用：`electron-manual-redirect-fetch.ts`、`electron-speech-services.ts`、`electron-http-client.ts`、updater 的 changelog／readiness／prerelease-feed／release-builds、nudge-campaign、webstore updater、feedback-request；保留 `electron-proxy-login-fetch.ts` 作为唯一直接访问 `net.fetch`／`net.request` 的模块。
  - 新增 `src/main/host/electron-proxy-login-fetch.test.ts`：用真实本地 407 HTTP 服务配合模拟 Electron `net.request` 的 `login` 事件验证默认会话冷启动首次请求自动补凭据成功，覆盖手动跳转包装与直接 request 包装，同时静态扫描 `src` 确保无裸 `net.fetch`／`net.request` 调用并校验受影响文件均引用包装模块。
- **回归测试**：`src/main/host/electron-proxy-login-fetch.test.ts`（3 项）；全量相关 Vitest 19 文件 72 项通过，Node 运行时 `network-capture.test.ts` 7 项通过。
- **重构注意事项**：
  - 主进程以后新增任何 Electron HTTP 请求必须使用 `fetchWithSessionProxyLogin` 或 `createProxyLoginRequest`，不得直接调用裸 `net.fetch`／`net.request`；静态回归测试会阻止遗漏。
  - 本地捕获凭据属于每个会话的代理登录凭据，必须继续通过 `getElectronProxyCredentialsForChallenge` 提供，禁止把 token 直接拼进 Electron `proxyRules`、日志或面板。

### BUG-095：右侧「网络」面板展开「高级网络路由」时与顶部出口卡片严重重叠

- **状态**：已修复
- **分类**：网络面板 / 右侧边栏纵向布局与溢出裁剪
- **现象**：在右侧「网络」面板中展开底部的「高级网络路由」折叠区后，顶部出口状态卡片（如 `正常 80.174.61.71 / 网站看到的 / IP 保持不变`）与下方展开的连接列表完全叠在一起、文字重叠不可读。
- **根因**：
  1. `NetworkPanel.tsx` 将 `<NetworkMonitorPanel visible />`（`flex-1 min-h-0`）与 `<details className="shrink-0">`（「高级网络路由」）作为纵向 flex 兄弟节点平铺；展开后 `ManagedNetworkConnections` 的长列表在 `sidebar` 模式下没有高度上限，直接把上方 `flex-1 min-h-0` 的 `NetworkMonitorPanel` 高度压到 `0px`。
  2. `NetworkMonitorPanel.tsx` 根容器缺少 `overflow-hidden` 裁剪，且 `NetworkEgressCard.tsx` 缺少 `shrink-0`，导致顶部出口状态卡片从被压扁的容器中向下溢出并直接绘制在「高级网络路由」列表上方。
- **修复方案**：
  - 为 `NetworkMonitorPanel` 增加可选 `footer` 插槽，根容器严格加上 `min-h-0 flex-1 flex-col overflow-hidden`，将 `NetworkEgressCard` 标记为 `shrink-0`，并把智能体健康列表、近期连接列表与底部的「高级网络路由」折叠区统一放进同一个 `min-h-0 flex-1 overflow-y-auto` 纵向滚动流中。
  - `NetworkPanel.tsx` 根 `<section>` 同步加上 `overflow-hidden`，移除原来与 `NetworkMonitorPanel` 争抢高度的 `shrink-0` 兄弟 `<details>` 节点，确保无论展开多少条连接记录，顶部出口卡片、智能体/域名列表与「高级网络路由」都绝不重叠。
- **回归测试**：
  - `src/renderer/src/components/right-sidebar/network/NetworkPanel.test.tsx`（校验根容器与监控容器严格 `min-h-0 overflow-hidden`、出口卡片 `shrink-0` 独立于滚动区、展开 25 条高级网络路由后仍在单一滚动流尾部顺序排布且不与出口卡片重叠）。
  - 实机 Electron + Playwright 交互验证展开「高级网络路由」后 `boundingBox` 零相交、零 `pageerror`。
- **重构注意事项**：
  - 右侧「网络」面板中新增底部折叠区或长列表时，禁止再以无高度上限的 `shrink-0` 兄弟节点直接拼在 `flex-1 min-h-0` 监控面板下方；必须放入统一的滚动容器或对两个区域都施加显式高度约束与 `overflow-hidden` 裁剪。

---

## 十、账号额度保护与用量（Quota Protection & Usage）

### BUG-040：Codex 1% 额度保护停止过慢且未确认暂停后兜底关闭过慢，额度被继续消耗至 0%

- **状态**：已修复
- **分类**：结构化会话 / 账号额度保护 / 停止与进程兜底
- **现象**：Codex 官方订阅账号开启 1% 额度保护后，实机在额度触及剩余 1% 时虽然写入了 `usageReserveReached` 暂停行，但停止回合耗时约 1.5 秒，日志记录 `Codex did not confirm quota-protection pause.`，随后进程又经过约 4 秒才退出；用户看到停止发生时额度已经跌至 0%。同期仓库内 Antigravity 与 Claude 会话只有供应商额度耗尽后的 continuation 处理，没有 1% 预留拦截实现，因此问题定位在 Codex 官方订阅保护链路。
- **根因**：
  1. `stopCodexGoal` 串行先调用 `thread/goal/get` 与 `thread/goal/set` 再发送 `turn/interrupt`，且共用 `CODEX_STOP_GRACE_MS`（1,500ms）总预算；目标 RPC 慢或超时会把停止预算耗尽并推迟打断当前回合，期间 Codex 可以继续发起下一轮模型请求。
  2. `stopCodexGoal` 用 `facts.errors.length === 0` 决定 `pause: 'acknowledged'`，一次瞬时的首轮 goal 探测错误会永久把暂停标记为 `unconfirmed`，即使后续重试成功也会误触发强杀。
  3. 额度保护兜底关闭走完整优雅退出链（stdin 结束 + SIGTERM 宽限，约 4 秒），未使用已有的 `grace: 'brief'` 快速关闭路径。
  4. 额度快照读取有 180 秒缓存有效期，且只在发送前或 `account/rateLimits/updated` 通知到达时更新；长任务多步工具调用期间没有主动刷新，通知缺失或延迟时会错过 1% 阈值。
  5. 阈值比较在渲染层与共享层各自写死 `>= 99` / `< 100 - 1`，缺少统一浮点边界处理。
- **修复方案**：
  - 将额度阈值判断收敛到共享 `quotaReserveReached()`（`quota-reserve-threshold.ts`）：对 usedPercent 做有限值与 0–100 归一化，按 `100 - used <= reserve + epsilon` 判断；主进程 Codex 预留状态机、共享 continuation/账号持有逻辑与渲染层提示统一使用它，同时保留 5 小时与每周双窗口检查。
  - 重写 `stopCodexGoal`：立即并行发起 `turn/interrupt` 与目标暂停协调，立即打断当前回合优先；暂停状态只由目标协调结果决定，瞬时的首轮错误不再阻止重试成功；为额度保护传入更短的 `graceMs`（600ms）。
  - 将额度保护未确认暂停后的兜底关闭改为 `forceCloseUnexpected(..., { brief: true })`，透传到连接层 `close({ grace: 'brief' })`，以更快 SIGTERM/SIGUSR2 回收进程组。
  - 新增 `CodexQuotaTurnWatcher`：活动回合期间按 3 秒间隔并在 `item/started` / `item/completed` 工具调用边界强制刷新最新额度快照（最小间隔 2 秒），没有通知也能在阈值命中后暂停；将发送前快照有效期从 180 秒收紧到 15 秒。
- **回归测试**：`src/main/codex/structured/catalog/codex-quota-reserve.test.ts`、`src/main/codex/structured/session-lifecycle/codex-quota-protection.test.ts`（18 项全部通过），覆盖剩余恰为 1%、低于/高于 1%、5 小时与每周窗口、发送前拦截、运行中无通知刷新暂停、目标探测阻塞时立即中断以及优雅暂停未确认后的 brief 强杀。
- **重构注意事项**：
  - 任何额度保护停止路径都必须先保证立即打断当前回合，再并行处理目标/后台任务；不可让辅助 RPC 占用打断预算。
  - 额度阈值不得再在渲染层或主进程复制 `>= 99` 等字面量，统一使用 `src/shared/agent-usage/rate-limits/quota-reserve-threshold.ts` 并同时检查所有受保护窗口。
  - 活动回合必须在通知缺失时也持续刷新额度快照；未确认暂停的兜底关闭必须使用短宽限快速回收进程，避免继续消耗账号额度。
  - 1% 预留保护当前仅针对 Codex 官方订阅；若后续扩展到 Antigravity 或 Claude，需先接入同一阈值 helper 与执行前守卫，不得把 API 来源计入订阅预留。

---

## 十一、原生聊天滚动与视图稳定性（Native Chat Viewport & Scroll）

### BUG-042：SSE 流式输出时聊天窗口垂直抖动、滚动回弹，回看历史时被强拉回底部

- **状态**：已修复
- **分类**：原生聊天 / 虚拟列表滚动 / SSE 流式输出
- **现象**：SSE 逐字/逐块输出时聊天窗口垂直抖动、滚动条反复跳动、视口容器位置漂移；用户向上滚动查看历史时会被重新拉回底部，或在思考/工具区块收拢后恢复输出时位置跳变。
- **根因**：
  1. 流式增量频繁触发行高测量，虚拟列表 `shouldAdjustScrollPositionOnItemSizeChange` 与 `scrollToFn` 在跟底期间仍按估算高度写入滚动修正，与 ResizeObserver 的底部 pin 竞争，产生反向 `scrollTop` 写入与虚拟核心 reconcile 循环。
  2. `nextFollowingEnd` 只比较 `distanceFromBottom` 是否增大来决定重新吸附；内容收拢或视口变高触发浏览器被动 clamp 到尾部时，会被误判为读者回到底部，后续流式增长时强行跟随造成回弹。
  3. 隐藏/显示或尺寸变化时依赖当前距离重新吸附，同样会在被动 clamp 场景重新绑定跟底。
- **修复方案**：
  - `use-native-chat-transcript-window.ts`：跟底时忽略虚拟列表的估算高度滚动修正与 `shouldAdjustScrollPositionOnItemSizeChange`，由 ResizeObserver 在最终布局上直接 pin 底部；保留滚回历史、prepend 锚定与跳转 settle 行为。
  - `native-chat-autoscroll.ts` / `use-native-chat-transcript-scroll.ts`：`nextFollowingEnd` 改为比较 `previous` 几何，仅当 `scrollTop` 实际上行且接近尾部时重新吸附；移除隐藏/显示与被动 clamp 后按距离重新吸附。
- **回归测试**：`src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-bottom-scroll-stability.test.tsx`（含 120 次高频流式追加单调增长、零反向写入、零 `scrollTo` 循环，以及被动 clamp 后保持脱离）；无头验证 `docs/reports/assets/2026-12-16-sse-jitter-and-bot-settings-model-sync/verify.mjs`（96 次流式追加 reversals=0、maxGap=1、viewTop 不变；回看时 span=0；收拢再增长 span=0）；详见[交付报告](reports/2026-12-16-sse-jitter-and-bot-settings-model-sync.md)。
- **重构注意事项**：
  - 跟底滚动只能由最终布局的 ResizeObserver 或显式 pin 单一路径写入；虚拟列表估算尺寸不得在跟底时同时修改 `scrollTop`。
  - 重新吸附必须要求读者实际朝底部滚动（`scrollTop` 上行）；禁止仅凭 `distanceFromBottom` 变小或归零判定用户回到底部，避免浏览器被动 clamp 把脱离的读者重新拉回。

---

## 十二、Bot 子会话与原生聊天挂载（Bot Subsession & Native Chat Mount）

### BUG-043：第二批合入后打开 Bot Home／文件夹工作区聊天触发「工作区工作台遇到错误」（React #185）

- **状态**：已修复（`7cc7dfd94`）
- **分类**：渲染进程 / Bot 子会话挂载 / `useSyncExternalStore` 快照稳定性
- **现象**：覆盖安装第二批合入版本后重启，左侧栏与右侧任务详情正常，但中间原生聊天直接落入 `terminal.workbench` ErrorBoundary，显示「工作区工作台遇到错误 / 此工作区中的终端、浏览器或编辑器渲染失败，请重试以重新挂载」。本机 `crash-reports.json` 记录 `react-error-boundary` + `Minified React error #185`，`active_view: terminal`、`active_tab_type: agent-session`，组件栈顶端为 `NativeChatStructuredSession`（压缩名 `IFe`），错误栈含 `forceStoreRerender` / `updateStoreInstance`。
- **根因**：`useOwningBotForSubsession` 在 `useAppStoreWithHostStatuses` 的 selector 里，当 `worktree` 为空时返回新数组字面量 `[]`。Bot Home 与文件夹工作区的 owner 是 `folder:<id>`，`findWorktreeById` 返回 `null`，于是每次 `getSnapshot` 都产生新引用；`useViewWithHostStatuses` 用 `Object.is` 比较并持续判定变化，触发 React 无限更新（#185）。该 hook 原本只在 `pageBot` 为空时条件挂载的 `BotSubsessionReturnBar` 内调用，潜伏未发；第二批「统一 Bot 子会话头」提交 `760bde658` 将调用提升到 `useBotStageChrome` 并由 `NativeChatStructuredSession` 无条件调用，导致 Bot Home 聊天启动即崩。
- **修复方案**：在 `src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.ts` 新增模块级稳定空数组 `NO_ANCESTOR_FOLDERS` 作为 selector 的空 owner 回退，保持 `useSyncExternalStore` 快照引用稳定；新增 `src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx`，以真实组件挂载验证文件夹工作区（`folder:fw-rust`）与空 owner 两种情况正常挂载。修复前该测试复现 `The result of getSnapshot should be cached to avoid an infinite loop` 与 `Maximum update depth exceeded`（React #185），修复后 2 项通过。
- **回归测试**：`src/renderer/src/components/bots/dispatches/bot-dispatch-navigation.test.tsx`（2 项）；关联 `BotSubsessionUnifiedHeader.test.tsx`、`bot-dispatches-interaction.test.tsx`、`use-dispatch-route-identities.test.tsx` 共 4 文件 13 项通过。证据与报告见 `docs/reports/2026-12-16-p0-workbench-error-boundary-fix.md`。
- **重构注意事项**：
  - 传给 `useAppStoreWithHostStatuses`、`useAppStore` 或其他 `useSyncExternalStore` 的 selector 必须返回引用稳定的值；禁止在 selector 内直接返回 `[]`、`{}` 或 `new Map()` 等新对象/新数组，空回退必须使用模块级常量。
  - 将原本在条件渲染子组件里的 hook 提升到共享 hook／父组件无条件调用前，必须检查所有非 worktree 工作区（Bot Home、文件夹工作区、空 owner）的输入分支，不能假设旧调用场景即全部输入。
  - 线上出现 React #185 时，优先排查 `crash-reports.json` 错误栈里的 `forceStoreRerender`／`updateStoreInstance` 以及 selector 是否每次分配新引用；错误边界与压缩组件栈可能指向旁观组件，不能按边界名盲修。

---

## 十三、聊天翻译（Chat Translation）

### BUG-044：Kernex / DeepSeek Flash 聊天翻译报「翻译 API 流无法读取或格式无效，原文已保留。」

- **状态**：已修复
- **分类**：主进程 / 聊天翻译 / SSE 流解析与 JSON 兜底
- **现象**：设置 → 聊天界面 → 聊天翻译中来源选择 `Kernex`（CC Switch 供应商，模型 `deepseek-flash`），开启「发送前翻译」与「翻译完成的回复」后，在输入框用 `文A 中→英` 发送消息失败，提示条显示「翻译 API 流无法读取或格式无效，原文已保留。」。
- **根因**：
  1. 文案唯一来源是 `src/main/tavro-tools/translation/translation-transport.ts` 的兜底 catch：旧实现只透传 `TranslationTransportError`，其余异常（`JSON.parse` 的 `SyntaxError`、`translationStream.consume` 的 Zod 错误或普通 `Error`、`TextDecoder({ fatal: true })` 的 UTF-8 解码错误、`reader.read()` 异常）都统一改写成该文案，掩盖了真实原因。
  2. 旧解析按配置协议分叉且严格假设单一响应格式。Anthropic / Responses 分支在 `JSON.parse` 前不识别 `data: [DONE]`，中转站（如 Kernex）追加该终止符时会直接抛 `SyntaxError` 落入兜底；中转端点返回跨协议事件（如 `/messages` 或 `/responses` 返回 OpenAI `choices` 分片）时因缺 `type` 触发 Zod 错误；Anthropic / Responses 的严格终态、块校验或未知生命周期事件会抛普通 Error；OpenAI 兼容分支把 `reasoning_content` 当作非正文直接失败，而不是跳过；SSE 末尾无空行残余事件未 flush；响应 `Content-Type` 不是 `text/event-stream` 时直接拒绝，上游忽略 `stream: true` 返回完整 JSON 时没有兜底。
  3. CC Switch 供应商的 `customHeaders` 未传入翻译请求，且请求体与响应解析共用同一套严格假设；发送前翻译与已完成回复翻译都经过 `ChatTranslationService.translate` → `translateWithProvider`，因此两条链路同时受影响。
- **修复方案**：
  - 统一流式解析到 `src/main/tavro-tools/translation/translation-stream.ts` 与 `src/main/tavro-tools/translation/translation-json-text.ts`：同一解析器兼容 OpenAI Chat Completions `choices[].delta.content`、Responses `response.output_text.delta` / `response.completed`、Anthropic `content_block_start` / `content_block_delta`，并支持非流式完整 JSON（OpenAI / Anthropic / Responses）。仅含 `reasoning_content` 或 `thinking` 时跳过推理内容并继续提取正文，不把推理混入译文；`[DONE]` 在所有协议下都作为终止符并忽略 `done` 后的 `ping` 与 `[DONE]`；允许 Anthropic 省略 `message_start`、`stop_sequence` 终态和未知生命周期事件；跨 chunk 不完整行、`\r\n`、`data:` 无空格、末尾无换行残余事件均由 `feed('\n\n')` 冲刷。JSON/SSE 解析 schema 集中到 `src/main/tavro-tools/translation/translation-stream-schemas.ts`，对 `choices`、`delta`、`message`、`content`、`reasoning_content`、`reasoning`、`refusal`、`tool_calls`、`finish_reason`、`index`、Anthropic 文本/思考字段等常见可空字段统一使用 `.nullish()`，兼容 DeepSeek / Kernex 中转返回的 `null`。
  - 新增 `src/main/tavro-tools/translation/translation-response-reader.ts`：不再依赖响应 `Content-Type`，按响应体首个非空白字符识别 JSON 或 SSE；统一用 `TextDecoder('utf-8', { stream: true })` 并在流结束后 `decode()` 冲刷多字节尾部；限制响应字节数、事件大小与译文长度；非流式 JSON 兜底改为分片累积，单次追加前检查 `MAX_JSON_RESPONSE_CHARACTERS`（1,000,000 字符）并在超限时直接拒绝，避免异常超大 JSON 造成内存膨胀；`finally` 中的 `reader.cancel()` 与 `releaseLock()` 用 `try/catch` 包裹，避免取消异常掩盖原始主错误；错误按原因细分（空响应、仅推理无正文、无法解析的流事件、JSON 无法解析、提前结束、含工具调用/拒答、响应超过上限等），并保留原文回退。上游 200 错误 JSON 的诊断信息会截断并脱敏 API Key 与 Bearer 值。
  - `src/main/tavro-tools/translation/translation-transport.ts` 改为请求构建与传输入口：`Accept: text/event-stream, application/json`；清理并透传 CC Switch `customHeaders`（禁止 hop-by-hop、host、content-length，强制覆盖 `Content-Type`、`Accept` 与鉴权头）；`src/main/tavro-tools/translation/translation-ipc.ts` 传递 `provider.customHeaders`；`chat-translation-service.ts` 缓存键纳入 `customHeaders`。
  - 新增 `src/main/tavro-tools/translation/translation-transport.test.ts` 覆盖 10 项场景，并在 `chat-translation-service.test.ts` 增加 Kernex OpenAI 兼容供应商同时驱动发送前翻译与已完成回复翻译的用例。
- **回归测试**：`translation-transport.test.ts`（10 项）、`translation-stream.test.ts`（6 项）、`translation-cc-switch-protocol.test.ts`（3 项）、`chat-translation-service.test.ts`（5 项）共 4 个文件 24 项全部通过；覆盖 OpenAI 兼容 SSE（`reasoning_content` + `content`、多字节 UTF-8 跨 chunk、`\r\n`、`data:` 无空格、末尾无换行 `[DONE]`、可空中转字段与 `choices: null` 用量分片）、Anthropic `content_block_delta`（含可空中转字段）、Responses `output_text.delta`、非流式 OpenAI / Anthropic JSON 兜底（含 `Content-Type` 标错为 `text/event-stream` 与可空字段）、超大 JSON 响应上限拦截、reader 取消失败不掩盖主错误、非法/空响应与 API Key 脱敏、以及两条翻译链路。说明：本机未抓取 Kernex 实网响应，根因以协议差异夹具复现并在单测中验证；未改动 `/Applications/Tavro.app`。
- **重构注意事项**：
  - 聊天翻译两条链路必须继续共用 `ChatTranslationService` → `translateWithProvider` → `readTranslationResponse` 这一解析入口，不要按方向或供应商再复制解析器。
  - 不应再按配置协议假设响应格式或要求 `Content-Type` 必须为 `text/event-stream`；所有协议事件统一进入 `translationStream`，非流式完整 JSON 走 `translationJsonText`。
  - 跳过 `reasoning_content` / `thinking` / `signature` 等推理字段，不能把它们拼入译文或当作失败；工具调用与拒答仍应拒绝采用正文。
  - 错误信息必须保留可诊断原因且不能泄露密钥：复用 `sanitizeDetail` 的脱敏逻辑，不要在错误消息里拼接请求头或原始鉴权信息。
  - `customHeaders` 必须遵守过滤规则并由显式鉴权头覆盖；新增供应商请求头时同步检查缓存键是否需要纳入。

---

## 十四、项目重开与工作区定位

### BUG-046：重加子目录别名时误认父项目、显示旧目录名或无法打开

重新添加仓库内的文件夹时，父项目是否仍在列表里会改变结果。Code 模式还可能在登记成功后提示无法加载，侧栏没有定位到项目。

- **根因**：BUG-028 的子目录判定依赖父仓库已登记。选择器可能解析别名，旧主工作区保存磁盘默认名。Code 模式按输入路径查找最长祖先，无法匹配另一种路径拼写，重开还可能复用恢复归档前的列表或停在活动视图。
- **修复**：先按选中目录判定身份，根别名和关联检出按同主机真实路径去重。自动注册返回选中路径，Code 模式精确匹配本地主工作区或选中检出。重新加载工作区并显示项目侧栏，旧默认名按项目名展示。
- **回归测试**：本地和 runtime 注册、Git 识别、Code 工作区匹配及侧栏状态共 5 个文件 12 项通过，见[复核报告](reports/2026-12-16-fix-readd-previous-project-pipinew1.md)。
- **重构注意事项**：区分注册项目与配置宿主，保留主机、检出和文件夹实例边界。不能靠名称或路径前缀去重，也不能为改名重写已有工作区 ID。

---

## 十五、Bot 交接与项目可见性（Bot Handover Visibility）

### BUG-047：将会话/工作区交给 Bot 后，整个项目及项目下会话从侧边栏「项目 → 全部」中消失

- **状态**：已修复
- **分类**：侧边栏项目列表 / Bot 归属过滤 / 交接后可见性
- **现象**：在左侧边栏把某个项目下的工作区「交给 Bot（Hand to bot / Take over）」后，该工作区连同它所在的项目从「项目 → 全部」里消失。单工作区项目会整个项目都找不到；多工作区项目则只剩其它工作区，被移交的工作区及其会话不再出现。切到「未读 / 进行中」时同样无法看到或计数。
- **根因**：
  1. 交接会把工作区 parent 设为 Bot 的 home folder，使其进入 `useBotListedWorktreeIdentities` 的 Bot 归属集合；`useMainListModel`、`useVisibleSidebarWorktrees`、`useSidebarHostVisibleScope` 和共享 feed builder 把这个集合当作排除名单，在可见性与分组前直接从 Projects 中过滤掉了。空项目占位只覆盖「仓库本身没有任何 worktree」的情况，所以只被移走唯一工作区的项目不会留下项目头，整个项目消失。
  2. `ProjectFlatSessionList` / `buildProjectFlatSessionsProjection` 对 `live-bot` 归属的 worktree 直接跳过全部会话，导致即使行还在，平铺会话列表里也看不到该项目下的会话。
  3. 该排除逻辑在 `359b8cab0` 后不再读取 `hideBotCreatedWorkspaces`，所以选项里的「隐藏 bot 工作区」无法恢复显示；移动端 `useHostListSections` 也同步按 `listedIdentities` 预过滤项目行。
- **修复方案**：
  - 从共享侧边栏选择、feed、渲染层可见 worktree 与文件夹可见范围中移除 Bot 归属排除，Bot 归属只用于归属提示、Bots 分区与调度，不再作为 Projects 的删除依据；`computeVisibleWorktrees`、`sidebar-feed-rows.ts`、`use-host-visible-scope.ts`、`use-main-list-model.ts`、`use-visible-worktrees.ts` 与移动端项目列表同步调整。
  - `buildProjectFlatSessionsProjection` 保留 `live-bot` 归属 worktree 的全部会话并标记 `isBotOwned`，保留已删除 Bot 的 `Bot 历史` 兜底；`ProjectFlatSessionList` 与工作区卡片始终显示轻量 Bot 头像归属提示（`useWorktreeBot` 不再受隐藏选项限制），行上保留 `data-bot-owned` 标识。
  - 侧边栏「Reveal current」与 reveal 归属判定把 Bot 工作者的项目行导回 Projects；移除与需求冲突的「隐藏 bot 工作区」选项行，清理 `BotSidebarEntry` 与自动展开记忆中的残留读取，持久化字段保留用于旧配置兼容。
  - `useWorktreeBot` 在文件夹祖先之外补充 `worktree.bot` 标记匹配（ById 或忽略大小写名称），覆盖仅有标记的场景。
  - 移动端 `host-bot-sections` 拆出 `homeIdentities`（Bot Home 与 Group Home），由 `projectListRows` / `isProjectListRow` 仅从项目列表排除 home 行，并通过 `excludedWorktreeIdentities` 同步到共享 feed builder，legacy、feed、botsOff、unreachable 路径不再泄漏 home，同时移交 Bot 的工作区保持可见；`host-bot-worker-lines` 为 Bot 工作区行设置唯一 `sectionListKey`（`bot-worker:<home>:<worker>`），避免与 Projects 行合并后在 SectionList 中重复 key。
  - 选择器稳定性保持：新增/修改的 `useSyncExternalStore` selector 继续返回模块级常量或缓存集合，不返回新分配的数组/对象。
- **回归测试**：
  - `src/renderer/src/components/sidebar/worktree-list/listing/handover-project-visibility.test.ts`（单工作区项目与多工作区项目在移交 Bot 后仍保留项目头与工作区行、Bot 归属集合仍包含移交工作区、未读过滤与计数包含该行）
  - `src/renderer/src/components/sidebar/worktree-list/listing/handover-visible-worktrees.test.ts`（真实 `useVisibleSidebarWorktrees` hook 在 Bot 归属集合包含该工作区时仍返回可见行）
  - `src/renderer/src/components/sidebar/worktree-list/listing/project-sessions-projection.test.ts`（移交/活跃 Bot 会话保留在项目平铺会话、单工作区项目可见、孤儿 Bot 历史标记、分页与展开）
  - `src/renderer/src/components/sidebar/worktree-list/rows/ProjectFlatSessionList.selection.test.tsx`（Bot 归属 mock 下项目会话仍渲染且选中高亮唯一）
  - `src/renderer/src/components/bots/use-worktree-bot.test.tsx`（仅有 `worktree.bot` 标记时按名称/ID 匹配 Bot、未知标记为空、禁用 Bot 返回空）
  - `mobile/src/bots/host-bot-sections.test.ts`（listed / botsOff / unreachable 路径只排除 Bot Home 与 Group Home，移交 Bot 的工作区与普通文件夹可见）
  - `mobile/src/bots/host-bot-worker-lines.test.ts`（Bot 工作区行 `sectionListKey` 唯一且不同于项目行 key）
  - 关联 `VirtualizedWorktreeViewport.mount.test.tsx`、`ProjectFlatSessionList.context-menu.test.tsx`、`sidebar-activity-focus-filter.test.ts`、`bot-dispatch-navigation.test.tsx`、`bot-worker-activity.test.tsx` 同步通过。
- **重构注意事项**：
  - Bot 归属是展示提示与 Bots 分区的归属信息，**禁止**再在 Projects 的可见性/分组/会话投影层把 Bot 归属 worktree 或 folder workspace 直接从原项目删除；如果需要隐藏，只能做不改变原项目可见性的展示级收敛。
  - 增加新的「移入 folder / bot」路径时，必须同时回归单工作区项目与多工作区项目的「项目 → 全部 / 未读 / 进行中」可见性、计数与平铺会话列表。
  - 传给 `useSyncExternalStore` 的 selector 空回退必须使用模块级常量；`useWorktreeBot` 等按工作区订阅的 hook 只能返回缓存数组或稳定空数组。
  - 移动端同一工作区同时出现在 Bots 与 Projects 两个分区时，自定义 `sectionListKey` 必须带分区前缀且全局唯一，不能直接复用 Projects 的 row key；项目列表过滤只允许排除 `homeIdentities`（Bot Home / Group Home），不能按整个 Bots 归属集合排除。
  - `useWorktreeBot` 解析归属时必须同时覆盖文件夹祖先与 `worktree.bot` 标记，避免只有标记的工作区丢失轻量提示。

---

## 十六、Agent CLI 更新下载与代理

### BUG-050：更新 Antigravity CLI 报「download timed out after 1 minute」

- **状态**：已修复
- **分类**：Agent CLI 更新器 / Antigravity 下载 / 系统代理与 SOCKS5 / 重试与超时归因
- **现象**：在 macOS 上更新 Antigravity CLI 时约一分钟后失败，提示 `Antigravity CLI download timed out after 1 minute. Check your network or proxy settings, then try again or run agy update in a terminal.`。终端里执行 `agy update` 可通，但 Tavro 内下载卡在超时；网络较慢时重试最终还会给出误导性的“1 分钟”超时文案。
- **根因**：
  1. Node 侧更新 HTTP 客户端只从 `process.env` 与 Tavro 应用设置读取代理。从 Finder 启动的 GUI 进程通常没有用户 shell 的 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY`，macOS 系统代理（`scutil --proxy`）与登录 shell 代理都未参与发现，导致打包后的 Antigravity 更新请求绕过系统代理直连超时。
  2. Node 内置 `http.Agent({ proxyEnv })` 仅支持 HTTP/HTTPS 代理，对 `socks5://` 地址会静默忽略并退回直连；系统/配置/环境变量给出的 SOCKS5 代理在 Node 主机上实际不生效。
  3. 重试下载会丢弃已下载文件并从零开始，而且单次超时文案只格式化“本次重试的剩余预算”。当第一次尝试消耗了大部分 8 分钟直连预算（慢速分块或中途流断开）后，第二次只剩约 1 分钟，最终报错就变成“1 minute”，既浪费已下载字节又掩盖真实原因。
  4. 桌面 Electron 主进程本身通过默认会话的 Chromium 网络栈和代理登录包装发起请求，但 `electronHttpClient` 没有显式声明 `fetchProxied`，更新代理通道依赖未写明的回退行为，容易与 Node 路径混淆。
- **修复方案**：
  - `src/main/network/http-client.ts`：新增异步 `resolveNodeProxyEnvironmentForUrl` 与 `fetchNodeHttpClientProxied`，按“应用设置与显式环境变量 > macOS 系统代理（`readMacosSystemProxyEnvironment`） > 登录 shell 环境（缓存、单飞、3 秒探测超时）”的顺序解析代理；为自动发现的代理补充 `localhost,127.0.0.1,::1` 回环绕过规则，本地测试与回环服务不经过代理。`resolveNodeProxyEnvironment` 保持原有同步语义并继续支持 `ALL_PROXY`。
  - 新增 `src/main/network/node-socks5-proxy.ts`：实现 SOCKS5 CONNECT 客户端，支持 `socks://`、`socks5://`、`socks5h://`、用户名/密码认证、IPv4/IPv6/域名目标、握手阶段中止与错误码诊断。
  - 拆分 `src/main/network/node-proxy-fetch.ts` 为 `node-proxy-fetch.ts`、`node-proxy-request.ts` 与 `node-proxy-bypass-rules.ts`：按目标协议选择代理，HTTP/HTTPS 代理继续使用每请求独立 Agent，SOCKS5 代理经隧道连接并在 HTTPS 目标上完成 TLS 握手；重定向链每一跳都重新走代理，SOCKS5 路由同样执行 `NO_PROXY` 匹配（域名、通配符、端口、IP、CIDR、`<local>`）。不修改 Node 全局 dispatcher。
  - `src/main/host/electron-http-client.ts`：显式实现 `fetchProxied`，桌面下载始终走 Chromium 默认会话网络栈（原生解析系统代理、PAC、SOCKS 与配置代理，并保留 407 登录凭据包装）。
  - `src/main/agent-cli-update/agent-cli-antigravity-download.ts`、`agent-cli-antigravity-update.ts`、新增下载辅助模块：下载请求发送 `Accept-Encoding: identity`，重试时携带 `Range: bytes=<已提交字节>-` 与上一次的 SHA-512 状态从断点续传；校验 `Content-Range` 起点与总长度，服务器忽略 Range 返回 200 时自动清空重来；每个分块落盘后再提交检查点，重试前按检查点截断文件并定位写入；重试失败不再删除已下载归档。单次总超时在重试场景按“整段下载已耗时”格式化，避免把剩余 1 分钟误报成整段只给了 1 分钟。
  - 保留 BUG-048 的全部防线：9 分钟总预算与 8 分钟直连预算、30 秒连接超时、60 秒停顿超时、1 秒有界取消、迟到响应取消、提前结束/流中断可重试、裸 `@` 凭据脱敏、按请求代理 Agent、不触碰全局 dispatcher。
  - 独立审查加固：跨源重定向剥离 `Authorization`、`Proxy-Authorization`、`Cookie`、`Host`，同源重定向也清理旧 `Host`，`redirect: 'error'` 收到 3xx 直接抛错；带 Range 的请求收到 416 时清空半截文件、重置检查点与偏移并在同一预算内从头重新下载；206 强制校验 `Content-Range` 起点与 `total`，子分片或提前 EOF 判为不完整并继续续传/重试；续传请求基于首段 `ETag`/`Last-Modified` 发送 `If-Range`，远端变化返回 200 时清空重下；续传进度与百分比单调不回退，仅 200 全量重下时重置。macOS 仅开启 SOCKS 时返回 `ALL_PROXY=socks5://host:port` 并让捕获路由保持 unsupported（Electron 继续走原生系统代理），登录 shell 保留 `socks5h://` 并合并进程 `NO_PROXY`；SOCKS5 凭据解码遇到非法 `%` 回退原文不抛 `URIError`，IPv4-mapped IPv6 目标正确编码为 16 字节地址，TLS 握手期间底层 socket 提前关闭立即 reject。
- **回归测试**：
  - `src/main/network/node-proxy-fetch.test.ts`（9 项）：HTTP 代理跨域名 302 重定向每一跳走代理、跨源剥离敏感头与同源清理 Host、`redirect: 'error'` 拒绝重定向、带认证 SOCKS5 与 `socks5h://` 隧道、SOCKS5 下 `NO_PROXY` 直连、SOCKS5 握手可取消、IPv4-mapped IPv6 编码与非法百分号凭据容错、TLS 底层 socket 提前关闭及时 reject。
  - `src/main/network/http-client.test.ts`（9 项）：无环境变量的 macOS 系统代理发现并路由、纯 SOCKS 系统代理发现、系统代理缺失时回退登录 shell 代理并保留 `socks5h://` 与合并进程 `NO_PROXY`、自动发现的代理不劫持回环请求、显式环境变量优先于系统代理、主客户端优先使用 `fetchProxied`，以及 `ALL_PROXY` 的 SOCKS5 归一化。
  - `src/main/agent-cli-update/agent-cli-antigravity-update.test.ts`（14 项）与 `agent-cli-antigravity-resume.test.ts`（3 项）：新增中断后带 `Range` 与 `If-Range` 续传并通过完整 SHA-512 校验安装、续传进度单调不回退、416 清空半截文件从头重下、206 子分片未达 total 判不完整并续传、Last-Modified `If-Range` 遇 200 全量重下、重试总超时按整段已耗时报告“8 minutes”而非“1 minute”；既有停顿、取消、脱敏、提前结束、`terminated`、预算截止测试全部保持通过。
  - `src/main/agent-cli-update/agent-cli-antigravity-http.test.ts`（3 项）：新增经真实本地 HTTP 代理跨域名 302 下载并安装、真实连接中途断开后发 `Range` 续传；既有响应截断自动重试通过。
  - `src/main/network/macos-system-proxy-environment.test.ts`、`src/main/network/managed/capture-route.test.ts` 与 `src/shared/network/network-proxy.test.ts` 补充纯 SOCKS 系统代理解析、捕获路由不将其误判直连与 `socks5h://` URL 校验。
  - 定向 16 个测试文件 98 项在 Bun 与 Node 运行时均全部通过；Node 类型检查、Web 类型检查（`--composite false`）、22 个改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0。详见[交付报告](reports/2026-12-16-fix-antigravity-download-1min-timeout.md)。
- **重构注意事项**：
  - 任何新增或调整的用户 CLI 更新下载必须继续走 `fetchMainHttpClientProxied`；Node 主机代理发现必须保留“显式设置/环境变量优先、系统代理其次、登录 shell 兜底”的顺序，并保持回环地址直连。
  - Node 侧必须显式支持或拒绝 SOCKS5，不能把 `socks5://` 交给 Node 内置 `proxyEnv` 后静默直连；HTTPS 目标经 SOCKS5 时必须完成 TLS 握手，重定向每一跳都要重新解析并应用代理，`NO_PROXY` 规则必须真正生效。
  - 可恢复下载在重试前必须校验 `Content-Range` 与检查点一致，按检查点截断文件并使用显式文件位置写入，防止“哈希正确但文件错位”；哈希只能在分块成功写入后提交检查点。服务器返回 200 忽略 Range 时要从零重置文件和哈希。
  - 超时文案在重试场景必须报告整段下载已耗时与明确阶段（连接/停顿/总预算），不能只用最后一次重试的剩余预算格式化；必须保留总预算与取消有界化，禁止回退成无上限重试。
  - 桌面端不得让更新下载绕过 Electron 会话代理直接使用 Node 环境变量；`electronHttpClient.fetchProxied` 必须显式保留，避免被 `setMainHttpClient(null)` 或未来重构带回 Node 直连路径。

### BUG-051：Linux SSH 登录目录缺失时 Tavro 无法启动服务器

已修复可复现的目录选择和错误提示缺陷，fnOS 实机重连待验证。Wave 6 主机行只提示重新连接，登录终端显示 `Could not chdir to home directory /home/fnos: No such file or directory`。原机器探测直接返回缺失的 HOME，机器声明随后尝试在其中创建 `.tavro-remote`。原点击的退出码未留存。

Linux SSH 现在先检查目录，必要时使用经过所有者和权限验证的私有目录。安装、状态、启动和标准输入输出隧道共用选址规则。主进程记录脱敏错误，未分类错误有细节时引导查看主机详情。

回归测试覆盖真实 shell 声明、重复连接、只读目录、符号链接、退出码脱敏及提示分类。重构时禁止绕过已有状态、锁和机器声明，禁止将完整 SSH 命令写进诊断日志。fnOS 上 `/var/tmp` 不满足该严格校验时由 [BUG-052](#bug-052fnos-连接-ssh-主机报错tavro-unsafe-vartmp) 的回退链继续处理。详见[交付报告](reports/2026-12-17-fix-tavrod-start-server-on-host.md)。

### BUG-052：fnOS 连接 SSH 主机报错「Tavro: Unsafe /var/tmp」

- **状态**：已修复，fnOS 实机重连待验证
- **分类**：Linux SSH 登录目录回退 / 候选目录安全校验 / 诊断信息
- **关联**：[BUG-051](#bug-051linux-ssh-登录目录缺失时-tavro-无法启动服务器)
- **现象**：在 fnOS（`chlos@192.168.0.103`）连接 SSH 主机时，弹窗输出 `SSH command failed (exit 1): Could not chdir to home directory /home/fnos: No such file or directory` 与 `Tavro: Unsafe /var/tmp`。登录目录缺失时的回退逻辑已接入，但 `$HOME` 不可用时只检查了 `/var/tmp` 一个候选，fnOS 上 `/var/tmp` 不满足脚本要求的严格组合（例如为符号链接、指向其他挂载卷、权限不是 `1777` 或属主不是 `root`）就直接失败退出，既不尝试用户私有的标准运行时目录 `/run/user/<uid>`（`XDG_RUNTIME_DIR`），也不回退到 `/tmp`。
- **根因**：
  1. `tavrod-linux-home.ts` 只能选择 `/var/tmp/tavro-<uid>`，探测失败即输出 `Unsafe /var/tmp`，没有候选链。
  2. 目录属性探测只依赖 `ls -ldn` 的一条固定模式，缺少对 GNU/BusyBox `stat` 输出差异的兼容与回退，也未区分 SELinux `.` 与扩展 POSIX ACL `+` 后缀。
  3. 所有候选均失败时只给出笼统错误，无法判断是类型、模式还是属主不满足要求。
- **修复方案**：
  - 在 `src/main/managed-server/host-state/tavrod-linux-home.ts` 中把单一 `/var/tmp` 改为有序候选链：先探测持久化的 `/var/tmp`，再探测 `/tmp`，最后才探测系统标准用户运行时目录 `/run/user/<uid>`（即 systemd/fnOS 的 `XDG_RUNTIME_DIR` 路径；不读取单次 SSH 会话的环境变量，避免某条链路有环境变量而另一条没有导致目录错位；要求真实目录、非符号链接、属主为当前 `id -u`、权限 `0700`）。`/var/tmp` 与 `/tmp` 要求真实目录、非符号链接、属主 `0`、粘滞位 `1777`；把 `/var/tmp` 放在首位保留跨会话持久化目录，避免未开启 linger 时 systemd-logind 在会话退出后销毁 `/run/user/<uid>` 影响 detached tavrod。前一个候选不合格时按顺序继续。
  - 属性探测优先使用 `stat -c '%f %a %u'`（兼容 GNU coreutils 与 BusyBox 的十六进制 raw mode、八进制权限和数字属主，兼容前导零与大小写差异），失败或格式不识别时回退 `ls -ldn`，仅剥离末尾单个 `.`（SELinux），保留并严格拒绝带 `+` 的扩展 POSIX ACL 权限串；解析 `stat`/`ls` 输出前临时 `set -f` 关闭路径名展开，解析后恢复。
  - 选中候选后仍严格执行 `umask 077` 创建 `tavro-<uid>`，再次校验非符号链接、属主为当前 `uid`、权限 `0700`；已有恶意符号链接或错误属主目录时拒绝继续，不静默换目录。
  - 所有候选都不安全时保持 fail-closed，错误信息附带固定候选标签及脱敏后的 `type/mode/owner` 检查结果，不输出环境中的真实目录路径。
  - 更新 `tavrodFallbackHome` 仅识别 `/var/tmp/tavro-<uid>`、`/tmp/tavro-<uid>` 与 `/run/user/<uid>/tavro-<uid>`（运行时目录要求两处 uid 一致）及其 `.tavro`、`.tavro-<8位十六进制>` 状态后缀，拒绝 `/home/tavro-<uid>` 等普通路径、uid 不匹配和路径穿越；`tavrodMachineHomeProbeCommand` 增加可选测试命令参数，生产默认不变。
- **回归测试**：
  - 新增 `src/main/managed-server/host-state/tavrod-linux-home.test.ts`（15 项）及隔离 shell 夹具 `src/main/managed-server/testing/tavrod-linux-home-shell.fixture.ts`：验证优先使用持久化 `/var/tmp`（即使 `/tmp` 与 `/run/user/<uid>` 可用）并在其中创建 `0700` 回退目录、`/var/tmp` 为符号链接/非 `1777`/不存在时回退 `/tmp`、持久化候选均不安全时才使用标准 `/run/user/<uid>` 且不随 `XDG_RUNTIME_DIR` 导出与否变化、运行时目录权限或属主不符时保持 fail-closed、无 `stat` 时 `ls -ldn` 带 SELinux `.` 后缀仍判定合法、`ls -ldn` 带 ACL `+` 的候选目录与私有目录均被拒绝、畸形 `stat` 元数据不会被当前目录通配符展开、BusyBox 风格补零八进制与大写十六进制 raw mode 兼容、全部候选不安全时退出码 1 且输出脱敏逐项原因、`tavrodFallbackHome` 路径识别与普通路径/uid 不匹配/穿越拒绝。
  - 更新 `src/main/managed-server/host-state/tavrod-machine-home.test.ts` 走隔离候选根：缺失 `HOME` 时在候选根创建私有目录并完成机器声明、拒绝预置符号链接、只读 `HOME` 已有 Tavro 状态时拒绝。
  - 相关定向 6 个测试文件 36 项全部通过；Node、Web 类型检查退出 0；5 个改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均通过。详见[交付报告](reports/2026-12-17-fix-fnos-unsafe-var-tmp-fallback.md)。
- **重构注意事项**：
  - 候选顺序固定为持久化 `/var/tmp` → `/tmp` → 标准用户运行时目录 `/run/user/<uid>`，保留 `/var/tmp` 优先并只把会话化目录作为最后兜底：未开启 linger 时 systemd-logind 会在会话退出后销毁 `/run/user/<uid>`，提前优先会破坏 detached tavrod；同时不得改为依赖单次 SSH 会话的 `XDG_RUNTIME_DIR` 环境变量，否则部署、启动与 stdio 隧道可能选中不同目录。不得为了“能连上”放宽符号链接、属主、权限或粘滞位校验，私有目录的 `umask 077` 与非符号链接/属主/`0700` 复核不可省略。
  - 属性探测必须同时保留 `stat` 与 `ls -ldn` 回退；解析权限串时只允许剥离末尾单个 SELinux `.`，必须保留并拒绝 `+` 扩展 ACL 权限串，不得用 `substr($1,1,10)` 截断吞掉 ACL 标记；解析前需关闭路径名展开（`set -f`）并在解析后恢复。
  - 全部候选失败时必须 fail-closed，诊断只输出固定候选标签和类型/模式/属主，不得把完整 SSH 命令或真实用户目录写入日志。
  - 新增回退根时同步更新 `tavrodFallbackHome` 与启动/状态目录路径推断，避免远端上下文选中了新目录但 detached 启动没有传入 `HOME`。

---

## 十七、Bot 巡视默认关闭与额度提示

### BUG-053：Bot「巡视（Look around）」默认开启，后台按计划自动消耗额度

- **状态**：已修复
- **分类**：Bot 后台任务 / 默认开关 / 额度提示 / 调度器
- **现象**：新建 Bot 以及从未显式设置过 `lookAround` 的既有 Claude/Codex Bot，会在后台按工作日每 4 小时自动发起只读会话，在用户未主动开启的情况下消耗模型套餐额度。设置页只在关闭状态说明它只读，没有说明默认状态，也没有提示开启后会按计划在后台消耗额度。
- **根因**：`src/shared/bots/bot-look-around.ts` 中 `LOOK_AROUND_DEFAULTS.on` 硬编码为 `true`，`botLookAround` 在字段缺失时回退到该默认值。`BotLookAroundRunner.tick`、Up next、Look now 与设置页都按 `botLookAround(bot).on` 判断，因此未配置过的 Bot 被默认纳入调度。
- **修复方案**：
  - 将 `LOOK_AROUND_DEFAULTS.on` 改为 `false`，字段缺失（`absent`）语义改为 opt-in：新建 Bot 与未显式设置 `lookAround` 的既有 Bot 一律默认关闭，调度器 tick、Look now 与 Up next 均不会自动触发。用户显式开启（`on: true`）后仍按原计划运行，`patchLookAround` 在从关到开时记录 `since = now`，不补跑开启前槽位。
  - 在 `BotLookAroundSection` 开关下方新增常驻提示 `settings.bots.lookAround.optInHint`，说明默认关闭以及开启后会按计划在后台运行并消耗对应模型套餐额度。英文与全部 11 个桌面语种目录已同步，`en-runtime-required.json` 已运行同步与校验命令。
  - 本次未改动任何 Zustand 或 `useSyncExternalStore` selector 与订阅形状，沿用 `useBotHostRead` 的稳定快照，没有新增 `React #185` 风险。
- **回归测试**：
  - `src/shared/bots/bot-look-around.test.ts`：验证 `LOOK_AROUND_DEFAULTS` 与缺省 Bot 返回 `on: false`，只修改其他字段仍保持关闭；显式 `on: true` 记录 `since` 且保持开启。
  - `src/main/bots/bot-look-around-runner.test.ts`：验证缺省 `lookAround` 的 Bot 在 `tick()` 下不会读取会话或启动巡视（`hadConversation`、`startConversation`、`power.settled` 均未调用）；显式 `on: true` 的 Bot 在到期槽位正常启动一次巡视并完成记录。
  - `src/renderer/src/components/settings/bots/BotLookAroundSection.test.tsx`：验证开关默认关闭且渲染包含默认关闭与后台额度消耗的提示，显式开启后开关为开且提示仍在。
  - 相关 3 个测试文件 6 项全部通过；Node、Web 类型检查退出 0；改动源文件与全部桌面语种 JSON 通过 `oxfmt --check`，改动源文件通过 `oxlint --deny-warnings`，运行时英文目录校验通过。详见[交付报告](reports/2026-12-17-fix-look-around-default-off.md)。
- **重构注意事项**：
  - 禁止将 `LOOK_AROUND_DEFAULTS.on` 或缺失字段回退重新改回 `true`。合并上游分支时复查 `src/shared/bots/bot-look-around.ts`、`src/shared/bot-types.ts` 的注释以及 `BotLookAroundRunner.tick`，防止上游默认开启逻辑回流。
  - 巡视是 opt-in 的后台消耗额度功能：默认关闭语义必须在共享类型、调度器、RPC（`bots.lookAround.set` 与 `lookNow`）和 UI 上保持一致。显式开启必须继续走 `patchLookAround` 写入 `since`，避免开启瞬间补跑当日历史槽位。
  - 新增或调整巡视设置文案时，保持 11 个桌面语种目录与 `en-runtime-required.json` 校验通过，并保留开关附近关于默认关闭与后台额度消耗的提示。

---

## 十八、Codex 会话隔离与多账号安全（Codex Session Isolation）

### BUG-054：Tavro 启动的 Codex 会话仍落盘到 `~/.codex/sessions/` 并污染官方 Codex App

- **状态**：已修复
- **分类**：Codex 会话隔离 / 系统默认账号 / 会话历史恢复 / 符号链接安全
- **关联**：[BUG-018](#bug-018codex-后台辅助会话写入-codexsessions-且-tavro-project-context--污染官方-codex-app-侧边栏标题)
- **现象**：选择默认系统账号（`account:system`）时，Tavro 普通项目/文件夹 Codex 聊天、Bot 主会话与 Bot 派发 Codex Worker、结构化会话、终端启动以及标题/提交信息等非交互调用均以 `~/.codex` 作为 `CODEX_HOME`；所有新建会话写入 `~/.codex/sessions/`，会直接出现在官方 Codex Desktop 侧边栏中，同时与官方 Codex App 的 SQLite state 和 history 争用同一目录。
- **根因**：
  1. 运行时服务 `CodexRuntimeHomeService.prepareForCodexLaunch` 对 `isHostSystemDefaultRealHomeSelected()` 直接返回 `null`，`resolveHostCodexHomePathForLaunchReadOnly`、配额探测与结构化账号目录解析也把系统默认账号映射到 `getSystemCodexHomePath()`，导致所有未指定独立托管账号的 Codex 启动都不注入 Tavro 自己的 `CODEX_HOME`。
  2. 结构化会话启动层在缺少账号准备结果时直接回落到 `environment.CODEX_HOME || getSystemCodexHomePath()`，且环境变量仅在账号目录非空时注入 `CODEX_HOME`；旧记录或绕过账号准备时仍会落到 `~/.codex`。
  3. 会话扫描器、文件解析器、使用量扫描、清理与历史恢复链路只覆盖 `~/.codex`、托管账号目录与旧共享镜像目录；若只改启动而不纳入扫描与 resume，重启后或旧会话恢复会丢失或重新写回 `~/.codex`。旧会话恢复路径还使用硬链接，会在恢复后把新写入传播回 `~/.codex/sessions/`。
- **修复方案**：
  - 新增 `src/main/codex/configuration/homes/codex-isolated-home.ts`、`codex-isolated-home-sync.ts` 与 `codex-isolated-home-files.ts`：在 `userData/codex-home` 建立权限 `0700` 的持久化隔离 `CODEX_HOME`，拒绝被符号链接替换，启动时清理 `sessions`、`archived_sessions`、`history.jsonl`、`rollout-migrations` 与 SQLite state 等禁止条目上的符号链接。
  - 同步共享用户配置与资源：复制 `auth.json`（`0600`，仅接受常规文件，不跟随符号链接）、`config.toml`、`version.json`，并通过现有资源同步窄名单链接 `skills`、`hooks`、`plugins`、`AGENTS.md` 等；同步状态仅记录 SHA-256 摘要，不保存凭据明文，也不写日志。隔离副本的合法同身份且更新的 token 刷新经原子替换写回 `~/.codex/auth.json`，格式非法或身份不匹配的副本绝不覆盖原始 `auth.json`。
  - 系统默认账号的启动、只读启动目录解析、配额探测与只读 app-server 准备统一返回隔离目录；禁止把系统默认会话回填到 `~/.codex/sessions/`（`isHostSystemDefaultSessionMigrationEligible` 返回 false，迁移启动入口返回 null）；保留自定义 `CODEX_HOME`/`TAVRO_CODEX_HOME` 与独立托管账号目录的原有路由。
  - 结构化启动层在账号目录为空或旧记录仍指向 `~/.codex` 时强制重定向到隔离目录，并始终注入 `CODEX_HOME`；系统默认账号种类识别为 `system`；PTY 面板新增 `isolated-home` 路由，区分旧 `real-home` 遗留面板与隔离启动面板。
  - 会话扫描根、解析器、使用量统计、历史清理、CLI 会话候选与可信恢复目录均纳入隔离目录，同时保留 `~/.codex` 旧历史只读扫描；旧会话恢复通过 `codex-isolated-session-resume.ts` 与 `codex-resume-rollout-install.ts` 把 rollout 复制进隔离 `sessions/`（不硬链接），终端恢复、结构化恢复与历史采纳均改写到隔离目录，原 `~/.codex` 历史保持可读且不被修改。
  - **审查加固（P1/P2）**：CC Switch `codex/system` 订阅目录改指向隔离 `CODEX_HOME`，`cc-switch-native-account.ts` 同步识别隔离目录为系统账号，`cc-switch-ipc.ts` 的模型目录指纹与启动账号路径保持一致。旧会话迁移新增严格来源白名单，只接受系统默认/旧共享目录或隔离目录本身，拒绝托管账号布局与 WSL UNC 路径，避免劫持其他账号凭据；`codex-session-resume-launch-preparation.ts` 在系统默认隔离模式下迁移失败直接向上抛出并禁止返回 `~/.codex`，`codex-ai-vault-session-resume.ts` 对无法准备隔离目录的系统旧会话同样 fail-closed。不可信托管账号的只读启动目录解析改为返回隔离目录而非 `null`；`syncSystemCodexResourcesIntoManagedHome` 透传 `options.sourceCodexHome`；符号链接创建遇 `EEXIST` 时先校验目标已指向同一来源再接受，不再 `rmSync+cpSync` 覆盖；同步状态继续经临时文件原子 rename 写入；`~/.codex` 登出删除 `auth.json` 时同步清理隔离凭据，隔离目录 `auth.json` 损坏或非 JSON 对象时从源文件自愈重拷。
- **回归测试**：`codex-isolated-home.test.ts`、`codex-isolated-session-launch.test.ts`、`codex-isolated-home-hardening.test.ts` 与 `codex-isolated-home-race.test.ts`（共 16 项，覆盖系统默认启动返回隔离目录且权限 `0700`、共享 auth/config/version/skills/AGENTS、绝不复制或软链 sessions/history/SQLite、合法 token 刷新写回与损坏 auth 自愈、登出清理、禁止 session 符号链接与符号链接 home 拒绝、普通 Codex 与 Bot Worker 启动注入隔离 `CODEX_HOME`、旧记录强制隔离、扫描器发现隔离与 `~/.codex` 历史并解析恢复、旧会话复制而非硬链接恢复、CC Switch `codex/system` 路径/账号分类/目录指纹一致、托管账号与 WSL 来源防劫持、迁移失败 fail-closed 不回退 `~/.codex`、不可信托管账号只读回退隔离、`sourceCodexHome` 资源透传、并发 EEXIST 符号链接接受与状态文件临时文件原子 rename）；相关 14 个测试文件 68 项全部通过。
- **永久防回归约束与重构注意事项**：
  - 以后任何新增或调整的本地 Codex 启动入口（PTY、结构化聊天、Bot 主会话、Bot Worker、自动化、文本生成、配额/目录探测、标题与后台任务）只要未指定独立托管账号，一律必须注入 Tavro 持久化隔离 `CODEX_HOME`，禁止向 `~/.codex/sessions/` 落盘、硬链接或回填，禁止热恢复/迁移时把会话写回 `~/.codex`。
  - 隔离目录与 `~/.codex` 的共享只允许认证与用户资源，严禁以软链接、目录联接、硬链接或复制方式把 `sessions/`、`archived_sessions/`、`history.jsonl`、`rollout-migrations/`、`state*.sqlite*`、日志或临时目录引入隔离目录；共享写入前必须检查目标路径为真实目录、目标文件不是符号链接，禁止跟随符号链接穿越。
  - 历史扫描与恢复链路必须同时注册隔离目录与旧 `~/.codex` 目录；恢复旧会话只能把 rollout 复制到隔离目录（复制产物必须与源 inode 独立），绝不可直接以 `CODEX_HOME=~/.codex` 启动或通过硬链接让新写入回写原目录。
  - 凭据同步不得在日志、状态文件或错误信息中输出 `auth.json` 明文；只允许在内容合法、身份一致且刷新时间更新时原子写回，任何解析或写入冲突必须保持原 `auth.json` 不变；源登出删除时需清理隔离副本，隔离副本损坏时从源自愈。
  - 旧会话迁移的来源白名单必须同时拒绝托管账号布局与 WSL UNC 路径；系统默认隔离模式下迁移异常、安全校验失败或无法映射 rollout 时必须 fail-closed，禁止静默回退以 `~/.codex` 启动；AI Vault 与启动准备两条恢复链路都要保持这一约束。
  - CC Switch `codex/system`、原生账号识别与模型目录指纹必须继续解析到同一隔离 `CODEX_HOME`；资源同步必须使用调用方给出的 `sourceCodexHome`，并发创建相同符号链接遇 `EEXIST` 只能接受已指向同一来源的链接，状态文件必须经临时文件原子 rename 写入，禁止直接覆盖。

---

## 十九、侧边栏账号卡片按需显示边界（Sidebar Account Presence）

### BUG-055：侧边栏账号按需显示误隐藏系统默认已登录 Codex / Claude 账号

- **状态**：已修复
- **分类**：侧边栏账号卡片 / 系统默认账号 / 账号存在性判定 / 用量快照
- **现象**：用户已登录系统默认 Codex 账号（例如 `c1762035794`，`~/.codex/auth.json` 与隔离 `codex-home/auth.json` 均完好），但 Wave 10 引入「侧边栏账号卡片按需显示」后，该账号从切换账号浮层与侧边栏底部账号卡片中消失；只登录系统默认 Claude 账号且未添加托管账号时同样被隐藏。
- **根因**：
  1. `src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts` 的 `providerHasAddedAccounts` 对 `codex` / `claude` 只检查 `settings.codexManagedAccounts.length > 0` / `settings.claudeManagedAccounts.length > 0`，完全忽略没有 settings 行、只存在于 `rateLimits` / `providers` 中的已登录系统默认账号。只登录系统默认账号时托管列表长度为 0，于是被误判为「无账号」，`filterProvidersWithAddedAccounts` 把对应 provider 从 `providers` 中过滤掉，`hasAccounts` 变为 false，整个底部卡片和浮层分组一起消失。
  2. 渲染层系统默认登录态与托管账号的字段不同：Codex 已登录时 `rateLimits.codex` 为 `status: 'ok'`（瞬时失败可为 `status: 'error'`，成功时有 `session`/`weekly` 窗口与 `usageMetadata.authProvenance`）；未登录时主进程探测 `auth.json` 缺失后返回 `status: 'unavailable'`、`error: 'Codex not signed in'`，不进入状态栏可见 provider。Claude 已登录时 `rateLimits.claude` 为 `status: 'ok'` 或可恢复的 `status: 'error'`（附带 `usageMetadata.authProvenance: 'system'` / 窗口数据）；未登录时返回 `status: 'unavailable'`、`error: 'No subscription plan — API key billing'`、`usageMetadata.failureKind: 'missing-credentials'`，或 `error: 'Sign in again to use this account.'` 且 `failureKind: 'missing-credentials'`。`ccSwitch.accounts` 的 `account:system` 条目在未登录时也会存在（名称回退为 `ChatGPT` / `Claude`），Claude 的 `systemDefaultEmail` 在零托管账号时也不会填充，因此不能用 accounts 列表判断登录态。
  3. 旧组件夹具把「零账号」写成「无托管账号但 `rateLimits.codex` 仍是 `status: 'ok'` 的读取快照」，把「无 Claude 账号」写成「无托管账号但 `rateLimits.claude` 是 `status: 'ok'`」，实际上编码了同一误判前提。
- **修复方案**：
  - 在 `src/renderer/src/components/sidebar/chrome/sidebar-account-presence.ts` 中把 `AccountPresenceRateLimits` 扩展到 `claude` 与 `codex` 的 `ProviderRateLimits` 快照，并新增 `hasSignedInSystemDefaultAccount`：复用 `status-bar-provider-visibility.ts` 的 `isProviderConfigured` 判定快照已配置，同时排除 `status: 'idle'`、`usageMetadata.failureKind === 'missing-credentials'`、以及远端占位/不可验证快照（`ownerNotSetUp`、`unverifiableOwner`）。
  - `providerHasAddedAccounts` 的 `codex` / `claude` 分支改为「托管账号数量 > 0 **或** 已登录系统默认账号快照存在」；其余提供商判定保持不变，既无托管账号也无已登录系统默认账号时仍返回 false，隐藏空分组和底部卡片的行为不变。
  - `use-sidebar-account-switcher.ts` 继续把完整的 `controller?.ownerUsage.rateLimits` 传入过滤；`SidebarAccountSwitcher.tsx`、`SidebarAccountSwitchView.tsx`、`SidebarToolbar.tsx` 和 `buildProviderQuotaAccountMap` 沿用过滤后的 `providers` / `accountsByProvider`，系统默认条目由现有 `HOST_SYSTEM_DEFAULT_USAGE_IDS` 逻辑生成（`codex-system-default` / `claude-system-default`），无需改渲染结构。
  - 更新 `SidebarToolbar.fixture.tsx`：`accountCardZeroAccounts` 使用未登录的 Codex `unavailable` 快照，`accountCardFilteredPopover` 的 Claude 快照改为未登录 `unavailable` / `missing-credentials`，与真实未登录字段一致；没有新增 Zustand 或 `useSyncExternalStore` selector，零 React #185 风险。
- **回归测试**：
  - `src/renderer/src/components/sidebar/chrome/sidebar-account-presence.test.ts`：覆盖 `codexManagedAccounts: []` + 已登录系统默认 Codex 只显示 `codex`、`claudeManagedAccounts: []` + 已登录系统默认 Claude 只显示 `claude`、两者均未登录返回空且全部提供商隐藏，以及 `missing-credentials`、远端占位、不可验证占位和 `idle` 快照不误判为已登录。
  - 新增 `src/renderer/src/components/sidebar/chrome/sidebar-account-system-default.test.tsx`：渲染真实 `SidebarAccountSwitcher`，验证零托管账号时系统默认 Codex / Claude 分别显示对应分组标题与 `codex-system-default` / `claude-system-default` 账号卡片；未登录 Codex 不渲染卡片，全部提供商无账号时整个切换器不渲染。
  - 相关 30 个测试文件 153 项全部通过（含侧边栏目录、`active-session-provider-account-sync.test.ts`、`session-quota-accounts.test.ts`）；Web 类型检查退出 0；改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 通过。详见[交付报告](reports/2026-12-17-fix-sidebar-account-show-system-codex-claude.md)。
- **重构注意事项**：
  - Codex / Claude 的账号存在性判定必须同时覆盖托管账号列表与系统默认登录快照，不能只数 `codexManagedAccounts` / `claudeManagedAccounts`；否则只登录系统默认账号的用户会再次失去侧边栏账号卡片和切换入口。
  - 不要把 `ccSwitch.accounts` 中存在 `account:system` 当作登录证明，也不要依赖 `systemDefaultEmail` 在零托管账号时存在；判定系统默认登录必须读取 `rateLimits.codex` / `rateLimits.claude` 的真实状态字段，并继续排除 `unavailable`、`missing-credentials`、远端占位和 `idle` 快照，保持「真正无账号时隐藏分组与卡片」的边界。
  - 远端账号主机（SSH / 配对主机 / WSL）仍通过 `ownerUsage.rateLimits` 透传快照，修改侧边栏过滤时不得改用本机 `settings` 代替归属主机的用量状态；新增夹具必须使用与主进程一致的已登录 / 未登录快照形状，防止旧夹具重新固化误判假设。

---

## 二十、DeepSeek 运行态活动栏（DeepSeek Activity）

### BUG-057：DeepSeek 运行中活动栏下方大面积空白且状态文案为蓝色

- **状态**：已修复（待独立只读审查后统一合入与打包）
- **分类**：原生聊天 / DeepSeek 活动状态 / 实时预览 / 主题令牌
- **现象**：DeepSeek 会话运行命令时，状态行显示蓝色三叶花与蓝色「正在运行 3 条命令，用时 11 秒 …」，其下到输入框之间约 80~90px 没有任何实时预览内容，只剩画布白色空白；用户要求下方恢复正常实时预览，并将蓝色改为黑色（暗色为中性浅色），同时保留丝滑扫光动效。
- **根因**：
  1. `src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.tsx` 中 `NativeChatActivityPreview` 的 `open` 条件专门写了 `&& !deepSeek`，`src/renderer/src/components/native-chat/messages/reasoning/NativeChatTurnActivityLine.tsx` 同样写了 `open={!open && !deepSeek}`，导致 DeepSeek 运行中不渲染三行活动预览（命令/文件/思考），状态行下方只剩空白画布。
  2. `src/renderer/src/assets/main.css` 浅色主题 `--chat-thinking-deepseek` 为 `#4d6bfe`、深色主题为 `#7b93ff`，且 `src/renderer/src/components/native-chat/messages/reasoning/DeepSeekActivity.tsx` 的 `ActivityShimmerOverlay` 使用蓝色 `text-chat-file-link`，使图标、文案与扫光层全部呈蓝色。
  3. 排查确认没有硬编码 `bg-white`、纯白遮罩或未折叠占位容器；白色来自主题画布 `bg-chat-canvas`。`src/renderer/src/components/native-chat/appearance/native-chat-appearance-style.ts` 的 `pb-18`（72px）是既有的输入框顶部小宠物避让留白（见 2026-12-09 报告），所有模型共用，不是 DeepSeek 专属异常，本次保留不改。
  4. DeepSeek 标题图标内联在 `DeepSeekActivity` 中，预览若沿用星形图标与原缩进会出现标题与预览左边缘错位。
- **修复方案**：
  - `NativeChatToolRun.tsx`：移除 `&& !deepSeek`，恢复运行中预览；DeepSeek 视为 plainThought（不画星形），思考行加 `ps-1` 使其文字与标题文案左缘对齐，保留 340ms grid/opacity 收起过渡与 reduced-motion 直接卸载。
  - `NativeChatTurnActivityLine.tsx`：移除 `&& !deepSeek`；DeepSeek 使用 `plainThought` 且预览 `ps-6` 对齐标题文案（24px）；由于 DeepSeek 运行标题固定显示「深度求索中」，首行思考不再被判重跳过，判重条件继续只给 Claude/Codex 的 `phasedThought`。
  - `main.css`：`--chat-thinking-deepseek` 浅色改为 `#18181b`（与 `--chat-thinking-gpt` 一致），深色改为 `#e4e4e7`（中性浅色）；全仓已无 `#4d6bfe` / `#7b93ff` 主题引用。
  - `DeepSeekActivity.tsx`：保留 `data-deepseek-activity` 与 `text-chat-thinking-deepseek` 契约类名，提示文案与三叶花图标继承纯黑/中性浅色；把扫光层 `ActivityShimmerOverlay` 的 `text-chat-file-link` 改为 `text-chat-foreground-faint`（在活动摘要内解析为中性深灰/中灰 `--chat-log-ink`），使黑色文案上扫光带清晰可见，并原样保留 2.2s linear infinite 连续 mask 扫光与 2.5s 旋转、pulse 动效，未降帧、未改 `steps()`。
  - `DeepSeekLive.fixture.tsx`：新增 `deepSeekLive` 夹具，覆盖 DeepSeek 思考行与工具运行行双实时预览，用于明暗主题截图复核。
  - 本次未改动任何 Zustand / `useSyncExternalStore` selector，无 React #185 风险。
- **回归测试**：
  - 新增 `src/renderer/src/components/native-chat/messages/reasoning/DeepSeekActivity.test.tsx`：校验无 `text-chat-file-link`、保留 `text-chat-thinking-deepseek` 与 `.live-activity-focus` 扫光层、扫光层为中性 `text-chat-foreground-faint`；校验 `main.css` 两套主题令牌为 `#18181b` / `#e4e4e7` 且无蓝色旧值。
  - 更新 `src/renderer/src/components/native-chat/tools/runs/native-chat-activity-preview.test.tsx`：新增 DeepSeek 工具运行预览 3 行、运行结束收起卸载、思考预览无星形且缩进对齐，以及 DeepSeek 思考行预览与中性扫光用例。
  - 定向运行 4 个测试文件 43 项通过（含 `BotSubsessionUnifiedHeader.test.tsx`），连同 `workbench-render-smoke.test.tsx` 共 5 个测试文件 47 项全部通过；`pnpm tc:web` 退出 0；改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 通过。详见[交付报告](reports/2026-12-20-deepseek-activity-black-live-preview.md)。
- **重构注意事项**：
  - 禁止在 `NativeChatToolRun` / `NativeChatTurnActivityLine` 恢复 `&& !deepSeek` 之类的按模型隐藏实时预览分支；DeepSeek 预览缩进需分别匹配标题图标内联位置（工具行 `ps-5.5` + 思考行 `ps-1`，思考行 `ps-6`）。
  - `--chat-thinking-deepseek` 必须保持与 GPT 一致的中性单色（浅 `#18181b`、深 `#e4e4e7`），不得回退为蓝色；扫光层不得重新使用 `text-chat-file-link` 或与底色相同的颜色，也不能删除 `ActivityShimmerOverlay`、旋转或 pulse 动效或改成 `steps()`。
  - `data-deepseek-activity` 与 `text-chat-thinking-deepseek` 类名被 `BotSubsessionUnifiedHeader.test.tsx` 等契约引用，移除或改名需同步检查。
  - 主对话区 `pb-18` 是为输入框顶部小宠物预留的可点击避让区，不要误当成 DeepSeek 空白缺陷删除；如要调整需同步验证最后一行复制/回退按钮不被遮挡。

---

## 二十一、Antigravity 凭据槽位与账号纠正（Antigravity Credential Slots）

### BUG-058：Antigravity 统一登录已保存新账号却读回旧账号，切换账号失效，登录回退与头像刷新出现误报

- **状态**：已修复（已按独立只读审查加固，待统一合入与打包）
- **分类**：Antigravity 账号 / 原生凭据存储 / 统一登录标记 / 登录流程 / 头像刷新
- **现象**：
  1. 本机 agy 已在统一登录项中保存新账号，账号页「添加当前账号」仍读回原有旧钥匙串项并把旧账号再次保存；切换托管账号时凭据与激活槽位不一致，甚至回退到旧账号。
  2. 统一登录下登录流程先执行 `agy acp --login`，只在输出包含固定文案 `unified Google session is active` 时才改走手动登录；旧版 CLI 缺少手动登录语法或错误文案变化时登录失败。
  3. 托管账号 access token 已过期时，头像刷新仍用过期令牌请求 Google 用户信息接口，收到 401 后在当前账号旁显示认证失败错误。
  4. 文件存储模式下，聊天 home 的 `unified-session` 标记文件在并发启动同一会话时因 `flag: 'wx'` 遇 `EEXIST` 跳过复制或告警；重复切换到 legacy 时 `unlink` 对不存在的标记抛 `ENOENT`。
- **根因**：
  1. agy 1.6 将登录拆成两个凭据槽位：legacy 使用钥匙串项 `gemini/antigravity`（或文件 `antigravity-oauth-token`），unified 使用钥匙串项 `gemini/antigravity-unified`（或文件 `antigravity-oauth-token-unified`），当前激活槽位由 `.gemini/antigravity-unified-session`（钥匙串主机）或 `.gemini/antigravity-cli/antigravity-oauth-token-unified-session`（纯文件主机）标记文件决定。原实现只读写 legacy 项与文件名，没有槽位概念。
  2. `parseAntigravityNativeCredential` 不识别 `unified: true` 标记，也不解析 `token.expiry`，无法区分统一凭据、无法得知 access token 已过期。
  3. 登录流程按旧版行为先走 ACP，并依赖具体英文错误文案判断是否切换到手动登录；头像刷新没有在请求前检查令牌过期时间。
  4. 凭据复制、头像/账号探测和额度暂存只处理 legacy 文件；`forcesAntigravityFileStore` 未识别 `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1/true`。
- **修复方案**（按 [Orca f871d5f](https://github.com/stablyai/orca/tree/f871d5f48e54d892ceb181107a8b4caaba88d36f/src/main/antigravity) 选择性移植，许可见[源码来源登记](source-provenance.md)）：
  - 新增 `src/main/antigravity/native-credential-slot.ts`：提供按槽位解析文件名与钥匙串目标、`agyLoginSlots`（读取激活槽位、发布槽位标记）与 `slottedCredentials`（跨槽位写入先写目标槽位、校验源槽位未变、发布标记并回读确认；统一凭据缺失时不回退 legacy，抛冲突错误）。`AGY_UNIFIED_LOGIN` 缺省/`1`/`true`/`on` 启用统一登录，其他值关闭。
  - `native-credential-backend.ts`：macOS 按槽位选择钥匙串目标，纯文件主机按槽位选择文件，均经 `slottedCredentials` 包装；保留 keyring fallback 标记、冲突检测与 Windows 凭据管理器/Linux 桌面密钥环既有 legacy 路径；macOS 无现有内容时新写入走钥匙串。
  - `native-credential-codec.ts`：校验并保留 `unified` 布尔字段，解析 `token.expiry` 为 `accessTokenExpiresAt`。
  - `agy-credential-presence.ts`：按当前激活槽位检查对应文件或 macOS 钥匙串项，无法判定时返回 `locked`。
  - `native-file-credentials.ts`：`AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1/true` 强制文件存储。
  - `agy-login-copy.ts` 与 `antigravity-agy-tavro-home.ts`：仅复制激活槽位凭据到聊天 home，移除另一槽位旧副本；离开 Google 或退出统一登录时清理标记；新增 `publishSessionFlag` 以 `lstat` 检查既有条目，常规文件直接 `chmod 0600`，非文件（含符号链接）先删除再以 `wx`、`0600` 创建且不跟随链接，遇并发 `EEXIST` 复核为常规文件后 `chmod 0600` 视为幂等成功；临时文件清理正则覆盖 unified/session 临时文件。
  - `antigravity-chat-sign-in.ts` 与 `antigravity-sign-in-failure.ts`：改为先执行手动授权 `agy login --no-browser`，仅当输出明确显示不支持该命令语法（`unknown command "login"`、`unexpected argument "login"`、`unknown flag: --no-browser` 或 `flag provided but not defined: --no-browser`）且尚未展示授权链接时才回退 `agy acp --login`，不重放已发出的授权挑战。
  - `antigravity-saved-account-usage.ts`：按凭据 `unified` 标记暂存对应槽位令牌文件，并在统一槽位写入 `unified-session` 标记。
  - `native-account-profiles.ts`：`accessTokenExpiresAt <= now` 时跳过用户信息查询并保留已有头像，不再因过期令牌 401 误报头像错误。
  - 审查加固：`native-credential-slot.ts` 的 `publish('legacy')` 改用 `rm(flag, { force: true })`，标记文件不存在时重复发布幂等不抛错。
- **回归测试**：
  - 新增 `src/main/antigravity/native-credential-slot.test.ts`：验证无标记文件时重复 `publish('legacy')` 幂等、legacy 与 unified 双向往返切换、新统一登录保存为新账号而不复用旧钥匙串账号、切换后各槽位互不串用。
  - 更新 `src/main/antigravity/antigravity-agy-tavro-home.test.ts`：验证纯文件模式只复制激活的 unified 文件且离开 Google 时两个文件与标记一并清理；重复复制幂等并把预先存在的符号链接标记替换为 `0600` 常规文件且不触碰链接目标；8 路并发启动同一 home 不产生告警且凭据与标记保持完整。
  - 更新 `src/main/antigravity/antigravity-chat-sign-in.test.ts`：验证手动登录优先、仅在明确拒绝手动登录语法时回退 ACP，以及展示过挑战后不再启动第二次登录；`src/main/antigravity/native-account-profiles.test.ts`：验证过期 access token 不触发身份查询也不产生 `avatarError`。
  - 定向运行 `vitest run --config config/vitest.config.ts src/main/antigravity src/main/rate-limits/providers/antigravity src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2`，24 个测试文件 157 项全部通过；全部改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 通过，`tc:node` 与 `tc:web` 退出 0。详见[交付报告](reports/2026-12-21-antigravity-credential-slots.md)。
- **重构注意事项**：
  - 不得把 unified 凭据缺失回退到 legacy 账号；任何跨槽位写入必须保持「写目标槽位 → 复核源槽位与目标内容 → 发布激活标记 → 回读验证」顺序，冲突时抛错而不是静默覆盖。
  - 激活标记路径必须区分 `fileOnly`（`.gemini/antigravity-cli/antigravity-oauth-token-unified-session`）与钥匙串主机（`.gemini/antigravity-unified-session`）；新增凭据入口（存在性探测、聊天 home 复制、额度暂存）必须继续按激活槽位选择文件和钥匙串目标，不得硬编码旧文件名或旧钥匙串账号。
  - `publish('legacy')` 删除标记必须幂等忽略缺失；统一登录标记发布必须保持并发幂等、不跟随符号链接、文件权限 `0600`，不得恢复未处理 `EEXIST` 的裸 `flag: 'wx'` 写入或对符号链接调用 `chmod`。
  - Google 登录必须保持手动授权优先，只在明确拒绝手动登录命令语法时回退 ACP，且展示授权链接后绝不重放或启动第二次登录。
  - 头像刷新遇到已过期 access token 不得再用该令牌查询用户信息；应由 agy 刷新令牌后再更新头像，避免过期凭据 401 误报为当前账号错误。
  - 测试只能使用合成凭据与临时目录，禁止改动用户真实钥匙串项或账号库。

---

## 二十二、Wave 16 网络模式保留、子会话关闭页与启动更新日志（Wave 16 Integration）

### BUG-059：Claude 显式网络模式在启动时被强制迁移覆盖

- **状态**：已修复（`bd2d4672d`，Wave 16 已合入）
- **分类**：Claude 网络 / 启动初始化 / 配置持久化
- **现象**：用户在「设置 → 高级 → 网络」显式选择「沿用当前网络设置」或「直接连接」后，重启应用时配置被改写为 `auto`，填写了明确地址时甚至被改写为 `proxy`，显式选择丢失。
- **根因**：`initializeReadyNetwork()` 启动时读取 `claudeProxy.mode`，对 `inherit`/`direct` 调用 `saveSettings` 执行一次性迁移，覆盖已保存的显式选择。
- **修复方案**：
  - 移除 `src/main/startup/main-process-ready-network.ts` 中的启动迁移逻辑，启动只载入并应用已保存配置；新 profile 默认仍为 `auto`。
  - 保留代理启动失败时仅在 `inherit` 且保护未激活时降级告警，以及代理请求守卫与登录处理。
- **回归测试**：
  - 新增 `src/main/startup/main-process-ready-network.test.ts`：覆盖 `inherit`/`direct`/`auto`/`proxy` 与空地址/保留地址共 6 种组合，断言启动后磁盘配置快照与保存前完全一致。
- **重构注意事项**：
  - 启动初始化不得改写 `claudeProxy.mode`；`inherit`/`direct` 是用户显式选择，需要调整默认值时只改新配置默认值，禁止静默迁移覆盖。
  - `managedNetwork.start()` 失败时仅允许 `inherit` 且 `protectionActive` 为 false 时降级告警，其他模式与故障必须继续抛出。

### BUG-060：子会话已关闭状态页绑定到错误聊天，且无布局工作区下不显示

- **状态**：已修复（`708ace77d`，Wave 16 已合入）
- **分类**：Bot 子会话 / 关闭状态页 / 布局兼容 / 用量历史
- **现象**：
  1. 同一工作区多次派发子会话时，关闭状态页可能显示其他派发的任务、标题或用量：绑定逻辑曾用工作区首个聊天的 `entry.sessionId` 兜底，且只取第一个已关闭派发。
  2. 工作区没有 `effectiveActiveLayout`（已退役布局或最后一页被移除）时关闭状态页整体不渲染，内容区空白；无活动标签时也被提前隐藏。
  3. 用量历史固定最多读 6 页，离开页面后仍继续翻页；游标异常时会展示不完整用量。
- **根因**：
  1. `findSubsessionDispatchEntry` 只按 `worktreeId` 过滤并优先返回第一个已关闭项，未按活动聊天的 `worker.chatSessionId` 匹配，也未取最新派发。
  2. `BotSubsessionClosedOverlay` 依赖 `activeGroupId` 与 `RetainedPaneHost` 挂载，`TerminalSurface` 在无布局时未挂载覆盖层，`tabs.length === 0` 时被隐藏。
  3. 用量读取没有中止信号，固定页数上限且未校验翻页游标。
- **修复方案**：
  - `subsession-closed-model.ts`：`findSubsessionDispatchEntry` 支持按活动聊天 `worker.chatSessionId` 精确过滤，并在匹配项中取 `startedAt ?? updatedAt` 最新的一条；不传 `sessionId` 时保持兼容取最新。
  - `BotSubsessionClosedOverlay.tsx`：会话 ID 只取 `worker.chatSessionId`，仅在有活动标签或零标签时显示；无布局时以 `absolute inset-0` 直接渲染页面，不再要求 `activeGroupId`；关闭标签时若仍有其他标签则保留工作区，否则返回 Bot；任务标题优先取 worker/entry 标题。
  - `TerminalSurface.tsx`：在无 `effectiveActiveLayout` 的终端视图挂载 `BotSubsessionClosedOverlay` 并传入 `withoutLayout`。
  - `subsession-closed-usage.ts`：改用 `AbortController` 持续按游标读到历史起点，离开页面立即中止；游标 epoch 不一致或序列不回退时记录警告并隐藏不完整用量。
  - `BotSubsessionClosedPage.test.tsx`：增加同工作区多派发按会话身份绑定、错配会话返回 `null` 的断言。
- **重构注意事项**：
  - 关闭状态页绑定必须以 `worker.chatSessionId` 与活动聊天为准，不得回退到 `entry.sessionId`（工作区首个聊天）或仅按 `worktreeId` 取首个已关闭派发。
  - 无布局/已退役布局工作区必须保留覆盖层挂载入口；`tabs.length === 0` 时仍需显示关闭状态页，关闭最后一个标签后返回 Bot。
  - 用量分页必须可中止并读到历史起点；游标异常时隐藏用量，禁止展示截断数据。

---

## 二十三、Antigravity 初版界面恢复与历史活动步骤（Antigravity Phase 1 Restore）

### BUG-061：历史多段交替活动行重复显示同一耗时并残留运行中图标，且 Antigravity 初版界面与 `antigravity-cli` 映射丢失

- **状态**：已修复（待独立只读审查后统一合入与打包）
- **分类**：原生聊天 / 活动流耗时 / 历史运行态 / Antigravity 初版 UI / 智能体别名映射
- **现象**：
  1. 同一轮「正文 → 工具运行 → 正文 → 工具运行 → 正文 → 正在运行」的多段交替输出中，上方历史活动行仍挂着三点运行图标，并全部错误显示同一个 `已用时 14s`，且继续随挂载时间一起跳秒。
  2. Antigravity 会话（以及持久化的 `antigravity-cli` / `agy` 标识）被统一到紧凑 WorkLog：经典工具头、无外框细竖线与分类彩标、默认展开、带退出码胶囊的独立命令卡片、动词在前且带 `AntigravityFileIcon` 的文件胶囊、星芒活动行与淡蓝紫四角星思考块均丢失或未生效。
- **根因**：
  1. `NativeChatToolRun.tsx` 用 `turnIsWorking = turnWorkedSeconds == null && (activeTurnIsWorking ?? live) === true` 决定计时；同一活动回合内所有历史行的 `activeTurnIsWorking` 都为 `true`，而 `turnStartedAt` 只传给尾部行，历史行调用 `useNativeChatElapsedSeconds(null, true)` 回退到各自的挂载时间，于是同一批挂载的历史行一起显示相同的 `已用时 14s` 并持续计秒。
  2. `native-chat-tool-run-header.ts` 的 `live` 只看 `activeTurnIsWorking` 和非尾部时的块内 `running` 状态，未强制要求当前分段仍是尾部活跃分段；流程已经推进到后续分段后，历史行里残留的 `state: 'running'` 仍会让它渲染为运行中。WorkLog 摘要头还会对 `thoughtCount > 0` 的历史行渲染 `ThinkingIcon`（Claude 三点/Codex 点阵球）。
  3. `NativeChatTranscriptRow.tsx` 把回合级 `turnStartedAt`/`turnEndedAt` 传给任意 `trailingWorkRun`，即使活跃前沿已经移到后续正文；`NativeChatMessageRow` 也把 `activeTurnIsWorking` 直接传给历史 `NativeChatReasoningRow` 与工作流内的思考行，未按 `trailingRun` 收口。
  4. `agent-runtime.ts` 的 `launchers` 没有 `antigravity-cli` 与 `agy` 映射；`NativeChatSurface.tsx` 直接把原始 `agent` 写入 `data-native-chat-agent`，导致 `antigravity-cli` 不命中 Antigravity 令牌与样式选择器。
  5. 此前提交 `e1a4f33c2` / `69e2125a8` 将 Antigravity 统一进 WorkLog，移除了 `use-native-chat-transcript-slots.ts`、`native-chat-transcript-work-runs.ts`、`NativeChatTranscriptRow.tsx`、`NativeChatToolRun.tsx` 中的 `isAntigravity` 经典分支；`3a6b43161`、`5ff977e5d`、`d3cac7c11` 又精简了经典命令卡片、文件胶囊和 Antigravity 令牌覆盖。
- **修复方案**：
  - `src/shared/native-chat/tools/native-chat-tool-run-header.ts`：`live` 必须同时满足 `activeTurnIsWorking !== false && trailing !== false`，历史分段即使残留 running 调用也立即进入 settled 静默态。
  - `NativeChatToolRun.tsx`：实时计时只在 `live === true` 时启动，起点优先取本分段 `segmentStartedAt`；完成态优先取回合尾部记录耗时，其次取本分段 `segmentStartedAt → segmentCompletedAt`，再回退到分段内工具耗时，缺失时不伪造耗时；移除历史 WorkLog 摘要头的 `ThinkingIcon`，只有活跃行才显示运行中动画图标，DeepSeek 完成态同样使用本分段耗时。新增 `native-chat-tool-run-duration.ts` 与 `native-chat-tool-run-preview.ts` 拆出耗时和预览计算。
  - `use-native-chat-work-run.tsx` / `NativeChatAssistantMessageRow.tsx` / `NativeChatTranscriptRow.tsx`：工作流记录首成员 `startedAt` 与末成员 `completedAt`，消息行把本分段起止时间传给工具运行；回合级实时计时只传给真正活跃的尾部行，思考行与工作流思考按 `trailingRun` 收口，历史行不再继承回合运行态。
  - `agent-runtime.ts`：`launchers` 增加 `antigravity-cli → antigravity`、`agy → antigravity`；`NativeChatSurface.tsx` 用 `agentRuntimeId` 归一化 `data-native-chat-agent`；`antigravity-chat-tokens.css` 选择器同时匹配 `antigravity` 与 `antigravity-cli`。
  - 恢复 Antigravity 初版 UI：`use-native-chat-transcript-slots.ts`、`native-chat-transcript-work-runs.ts`、`NativeChatTranscriptRow.tsx`、`NativeChatToolRun.tsx` 恢复 `isAntigravity` 绕过紧凑 WorkLog 的经典分支；`use-native-chat-tool-run-disclosure.ts` 增加 `defaultOpen` 让经典工具运行默认展开；`NativeChatClassicToolLine.tsx` 恢复 `data-antigravity-command-card` 命令卡片、`exit N` 胶囊与 `data-antigravity-file-pill` + `AntigravityFileIcon` 文件胶囊，命令默认展开；`NativeChatMarkdown.tsx` 恢复 Antigravity 专属 `data-antigravity-file-pill` 与 `AntigravityFileIcon`；`AntigravityFileIcon.tsx` 与 `antigravity-chat-tokens.css` 恢复初版语言品牌图标和令牌样式；`NativeChatDiffCard.tsx` 恢复有框文件胶囊；`NativeChatReasoningRow.tsx` 恢复「已思考 Ns」四角星折叠标题；`NativeChatTurnActivityLine.tsx` 恢复 Antigravity 经典星芒脉冲行。
- **回归测试**：
  - 新增 `src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx`（15 项）：覆盖 `antigravity` / `antigravity-cli` / `agy` 运行时映射与 Surface 属性归一化、冰蓝右对齐用户气泡、经典工具运行（绕过 WorkLog、默认展开、文件胶囊、命令卡片与 `exit 0`）、Markdown 文件胶囊、四角星思考耗时与星芒活动行。
  - 新增 `src/renderer/src/components/native-chat/tools/runs/native-chat-history-activity.test.tsx`（7 项）：覆盖 Claude/Codex/DeepSeek 多段交替历史流只让活跃尾行显示运行中图标与实时计时、历史行各自显示 `2s`/`3s`/`4s`（DeepSeek `2 秒`/`3 秒`/`4 秒`）且推进计时后不变、不再重复 `14s`；覆盖历史行残留 `running` 调用与思考图标清除；覆盖 Antigravity 经典历史行 settled 与无实时扫光。
  - 更新 `native-chat-activity-preview.test.tsx` 与 `p3-mixed-history-regression.test.tsx` 对 Antigravity 经典分支的断言；定向运行 16 个相关测试文件 93 项全部通过，另复跑 7 个相关测试文件 32 项全部通过；`workbench-render-smoke.test.tsx` 4/4 通过；`tc:web` 退出 0；全部改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 通过。详见[交付报告](reports/2026-12-21-restore-antigravity-phase1-and-fix-history-steps.md)。
- **重构注意事项**：
  - 只有尾部且仍在工作的分段可以是 `live`；任何历史分段不得因为块内残留 `running`、`activeTurnIsWorking` 为 true 或 `thoughtCount > 0` 而显示运行中动画、微光或计时。
  - 历史活动分段耗时只能来自自身 `startedAt → completedAt`（工作流取首成员开始到末成员完成）或自身块/ aside 耗时，不得广播整轮 `turnWorkedSeconds` / `turnStartedAt` 或挂载时间；没有独立耗时时显示已完成而不能伪造或复用其他分段的秒数。
  - 新增智能体别名必须同步登记到 `agent-runtime.ts` 的 `launchers`，并保持 `NativeChatSurface` 归一化后的 `data-native-chat-agent` 与 `antigravity-chat-tokens.css` 的 `:is([data-native-chat-agent='antigravity'], [data-native-chat-agent='antigravity-cli'])` 匹配。
  - Antigravity 初版分支必须继续以 `useIsAntigravityNativeChat` / `thinkingStyle === 'gemini'` 隔离，不得影响 Claude、Codex、DeepSeek 等 Agent 的 WorkLog 路径；经典 Antigravity 保留 `data-antigravity-tool-run`、`data-antigravity-command-card`、`data-antigravity-file-pill` 契约属性与丝滑 CSS 动效，禁止改为步进或降帧动画。
  - 【2026-12-30 更新】用户确认会话区统一后，Antigravity 只保留冰蓝气泡、四角星与文件名样式；状态行、步骤行和整轮收起与其他智能体共用一套组件，命令不再是卡片，`data-antigravity-tool-run` 与 `data-antigravity-command-card` 已移除。见[报告](reports/2026-12-30-chat-center.md)。
  - 本次未新增或修改任何返回新建数组/对象的 Zustand 或 `useSyncExternalStore` selector，无 React #185 风险；预览与耗时抽取函数保持纯函数，便于后续扩展。

---

## 二十四、已退出聊天 Worker 句柄结算与进行中计数（Zombie Exited Worker Handle）

### BUG-062：已退出的聊天 Worker 长期占用 active 句柄和侧边栏「进行中」计数

重启中断或提供商进程退出后，未发送 `worker_done` 的受监督聊天可能仍显示 `ready / in_progress / active`。旧的工作状态也会让 Bot 侧边栏继续计数。

- **根因**　终端退出已有结算逻辑，聊天退出只发通知。失败请求会抑制空闲退出通知，恢复扫描又会跳过没有本轮中断记录的旧句柄。工作区和聊天列表还可能读到残留的 `working`。
- **修复**　恢复和运行时共用退出结算，核对本机当前会话、退出证据、资源归属和续跑状态。复用 `failDispatch` 使 Worker 进入 `failed`、句柄进入 `reclaimable`，保留聊天和后续发信能力。工作区清除退出后的工作状态，聊天树、活动及派发列表以退出判定为准。
- **回归测试**　覆盖有无中断记录的恢复、提供商拒绝后退出、旧代通知、正常存活、启动续跑、用户保留、发信重启，以及退出与存活混合时的计数。见[交付报告](reports/2026-12-21-fix-zombie-exited-worker-handle.md)。
- **重构注意事项**　错误文案或失联不能证明退出。保留进程代次和事务内归属校验，避免关闭可续跑会话或删除历史。计数使用稳定状态投影，禁止在订阅选择器中创建派生引用。

---

## 二十五、可视化大图预览与图片 Lightbox（Visual Preview Zoom & Lightbox）

### BUG-063：聊天内嵌 `::tavro-visual` 可视化无法点击放大/全屏查看，内部图片点击无响应

- **状态**：已修复（待独立只读审查后统一合入与打包）
- **分类**：原生聊天 / 内嵌可视化 / iframe 消息桥 / 图片 Lightbox / 沙箱安全
- **现象**：主人在聊天里查看 `::tavro-visual` 内嵌 HTML 可视化（含 base64 `data:` 图片或草图）时，点击可视化里的图片不会弹出大图预览；可视化卡片右上角也缺少一键放大/全屏查看入口，小字细节无法看清。
- **根因**：
  1. `src/renderer/src/components/native-chat/media/visuals/NativeChatVisualFrame.tsx` 只解析 `size`、`open-link`、`reader-scroll` 消息，没有图片预览消息通道。
  2. `src/shared/native-chat/visuals/native-chat-visual-shell.ts` 的 bootstrap 点击监听只处理 `a[href]`，不识别可视化内 `<img>` 的受信任点击，也不向宿主上报图片源。
  3. `NativeChatInlineVisual.tsx` 顶部工具栏只有「在新标签页中打开」和分享按钮，没有应用内大尺寸预览层；iframe 自身为不透明源且隐藏滚动条，浏览器默认缩放不可用。
  4. 普通 Markdown 图片与本地 `file://` 图片已走 `ExpandableMarkdownImage` / `PanZoomImageDialog` 与 `NativeChatMarkdownImage` 本地图片读取链路，排查后未发现点击失效，本次补充回归测试锁定。
- **修复方案**：
  - 新增 `src/shared/native-chat/visuals/native-chat-visual-bootstrap.ts`：将沙箱注入脚本拆出以保持模块行数上限（重构行为不变），并加入受信任 `<img>` 点击检测（`event.isTrusted`）与图片源校验；对安全图片 `preventDefault` 后通过 `postMessage` 发送 `tavro-visual-open-image`，不拦截普通文本或非法图片点击。
  - `src/shared/native-chat/visuals/native-chat-visual-shell.ts`：新增 `NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE`、`isNativeChatVisualImageSrc` 与消息解析分支。只接受 `data:image/(png|jpg|jpeg|gif|webp|avif|bmp|svg+xml)`（可带参数、非空 payload、最长 16 MiB、无控制字符）或 `NATIVE_CHAT_VISUAL_CDN_ORIGINS` 内的 `https:` 地址；拒绝 `javascript:`、`data:text/html`、`file:`、`http:`、`blob:`、未知域名及空/超长 payload。宿主仍校验 `event.source === frame.contentWindow` 与每帧随机 `channel`。
  - `src/shared/native-chat/visuals/native-chat-visual-height-governor.ts`：`clampNativeChatVisualHeight` 与 governor 支持可选 `maxHeight`，供大预览层突破聊天内联 2000px 高度上限（默认值不变）。
  - `NativeChatVisualFrame.tsx`：新增 `theme`、`reservedHeight`、`maxHeight`、`onImageOpen` 属性；`open-image` 消息仅在校验通过后回调宿主，主题由父组件统一计算并传入，避免重复观察者；保留原有链接需用户激活和冷却时间的限制。
  - 新增 `NativeChatVisualPreviewDialog.tsx`：基于 `Dialog` 的 `surface="panel"` 大尺寸模态层（最大 `95vw × 1440px`），显示标题与关闭按钮，内容区滚动容纳完整可视化，复用同一 `NativeChatVisualFrame` 沙箱 shell（`sandbox="allow-scripts"`，无 `allow-same-origin`）；Esc、点击背景与关闭按钮均关闭。
  - `NativeChatInlineVisual.tsx`：工具栏右上角新增轻量「放大预览」按钮（`Maximize2` 图标 + Tooltip/aria-label），接入预览模态层；通过 `postMessage` 回调打开原生 `PanZoomImageDialog` 大图 Lightbox（支持缩放、适应屏幕、点击背景/Esc 关闭），预览层内图片同样可继续点开 Lightbox。
  - 11 个语言目录补充 `components.native-chat.visualPreview` 与 `visualPreviewClose` 文案；未新增或修改任何返回新建数组/对象的 Zustand / `useSyncExternalStore` selector，无 React #185 风险；仅复用 Radix 对话框既有平滑过渡与淡入动画，未新增步进/降帧动效。
- **回归测试**：
  - 新增 `src/shared/native-chat/visuals/native-chat-visual-shell.test.ts`（19 项）：校验安全 `data:image` / 固定 CDN 图片源与消息解析、拒绝 `javascript:` / `data:text/html` / `file:` / `http:` / `blob:` / 未知域名 / 控制字符 / 超长 payload / 错误 channel；并用 happy-dom 实际执行生成的 bootstrap 脚本，验证受信任点击安全图片会 `preventDefault` 并发送 `tavro-visual-open-image`，非图片或非法 src 不发送。
  - 新增 `src/renderer/src/components/native-chat/media/visuals/NativeChatInlineVisual.test.tsx`（7 项）：点击「Zoom preview」打开大预览模态层（校验 iframe `sandbox="allow-scripts"`、标题与预览内容）、Esc 关闭；模拟 iframe `postMessage` 图片点击打开原生 Lightbox 并显示对应 `data:` 图片、Esc 关闭；非法 URL 与非本帧/错误 channel 消息被忽略。
  - 新增 `src/renderer/src/components/native-chat/media/images/NativeChatMarkdownImage.lightbox.test.tsx`（2 项）：验证普通 Markdown `data:` 图片与本地 `file://` 图片点击均打开原生 Lightbox 并显示同一图片源。
  - 定向运行上述 3 个新测试文件 + `NativeChatImageGallery.test.tsx` + `workbench-render-smoke.test.tsx` 共 5 个文件 44 项全部通过；`tc:web`（`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`）退出 0；全部改动代码 `oxlint --deny-warnings`、`oxlint --config config/oxlint-design-system.json --deny-warnings` 与 `oxfmt --check` 通过。详见[交付报告](reports/2026-12-21-fix-visual-preview-zoom-lightbox.md)。
- **重构注意事项**：
  - 可视化 iframe 必须永久保持 `sandbox="allow-scripts"`，禁止加回 `allow-same-origin`、弹窗或导航权限；宿主对 `open-image` 必须坚持「仅本帧 source + 匹配 channel + `isNativeChatVisualImageSrc` 严格校验」，不得放行任意 URL 或 `data:text/html`。
  - 新增图片 MIME 类型需要同时更新 `ALLOWED_IMAGE_SUBTYPES` 与 bootstrap 注入脚本的校验配置（`native-chat-visual-bootstrap.ts` 无运行时导入，常量由 `native-chat-visual-shell.ts` 统一传入），避免脚本与宿主规则漂移。
  - 沙箱脚本是模板字符串内嵌代码，正则中的 `/` 必须写成 `\\/`，并保留实际执行 bootstrap 脚本的测试以防转义错误再次引入语法错误。
  - 预览层与内联帧必须复用同一 `NativeChatVisualFrame` 沙箱与高度 governor；预览层 `maxHeight` 可放宽但不得绕过 runaway 高度防护；保留 Radix 对话框默认过渡动效，不要改为步进/降帧动画。

## 二十六、Bot 设置「API 提供商与模型」弹窗三栏挤压（Bot Provider Model Popover）

### BUG-064：Bot 设置三栏选择器左列厂商名被截断、中列账号名被徽章与额度圆环挤成单字

- **状态**：已修复（待独立只读审查后统一合入与打包）
- **分类**：Bot 设置 / 模型选择弹窗 / 响应式布局
- **现象**：
  1. Bot 设置 → 智能体 → 「API 提供商与模型」弹窗整体偏窄，仅 760px；左列厂商导航出现 `Ope...`、`Clau...`、`DeepS...` 截断。
  2. 中列账号行同时放置图标、账号名、`默认`/`订阅`、`PLUS` 与 `5h`/`7d` 两个额度圆环，账号名可用宽度被压到约 1 个字符（`客`、`d.`、`c..`、`O.`），无法辨认账号。
- **根因**：
  1. 左列固定 `w-[78px]`，而 `scrollbar-sleek` 占 12px、滚动区 `px-1.5` 占 12px，按钮沿用 `size="sm"` 的 `has-[>svg]:px-2.5` 又吃掉 20px 左右内边距，文字实际只剩约 34px 宽。
  2. 中列固定 `274px`，账号卡片首行同时放账号名、类型标签与等级徽章，卡片右侧又固定占约 74px 放双额度圆环，首行账号名实际可用宽度不足 40px。
- **修复方案**：
  - `src/renderer/src/components/bots/BotApiModelPicker.tsx`：弹窗宽度改为 `min(960px, calc(100vw - 24px))` 并加 `max-w-[calc(100vw-24px)]` 视口钳位，保持 `align="end"` 向左展开。
  - `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx`：左列加宽至 `w-[104px]`；厂商按钮改用 `size="menu"` 规避 `has-[>svg]:px-2.5` 额外内边距，标签取消 `truncate` 改为 `whitespace-nowrap`。
  - `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx`：中列改为 `clamp(288px, 40vw, 420px)`（上限 420px），窄屏（≤560px）仍保持纵向堆叠与全宽。
  - `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx`：账号卡片首行只保留完整账号名与 `默认`/`订阅`/`中转` 类型标签，`PLUS` 等级徽章移入第二行状态/模型数区域；额度圆环固定在右侧并垂直居中，不再挤占首行名称宽度。
- **回归测试**：
  - 更新 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.layout.test.tsx`：断言左列宽度 104px、厂商标签不截断且按钮无 `has-[>svg]:px-2.5`；中列宽度 clamp 上下限；新增带 `PLUS` 徽章与 `5h`/`Weekly` 双圆环的账号行测试，断言账号名保留在首行并具备 `min-w-0 flex-1 truncate` 与完整 `title`，徽章和圆环不在首行。
  - 定向运行 `NativeChatModelRoutePicker.layout.test.tsx`、`NativeChatModelRoutePicker.single-line.test.tsx` 共 7 项通过；`workbench-render-smoke.test.tsx`、`tc:web`、`oxlint --deny-warnings`、`oxfmt --check` 均通过。详见[交付报告](reports/2026-12-21-fix-bot-settings-provider-model-popover.md)。
- **重构注意事项**：
  - 左列宽度必须覆盖滚动条与滚动区内边距后的最长厂商短名（如 `DeepSeek`）；新增 `Button` 尺寸变体时注意 `has-[>svg]:px-*` 会覆盖普通 `px-*`。
  - 中列账号卡片首行不得再塞入等级徽章或额度圆环，账号名必须始终保留 `min-w-0 flex-1 truncate` 与完整名称 `title`。
  - 弹窗宽度与中列宽度必须保留 `100vw`/`vw` 钳位与 `≤560px` 堆叠分支，避免窄视口或聊天内复用场景溢出。
  - 本次未新增或修改任何返回新建数组/对象的 Zustand 或 `useSyncExternalStore` selector，无 React #185 风险；未引入步进或降帧动画。

## 二十七、子会话自动关闭倒计时恢复与可见失焦轮询（Worker Auto-Close Restore）

### BUG-065：子会话完成后自动关闭宽限期被缩短为 20 秒，且可见窗口失焦后倒计时不显示

- **状态**：已修复（当前隔离分支，待独立只读审查后统一合入与打包）
- **分类**：子会话 / 自动关闭倒计时 / 窗口可见性 / 前端轮询
- **现象**：
  1. 临时工作代理完成后，终端顶部横幅与 Bot 子会话标题栏胶囊提示的自动关闭宽限期从 2 分钟变成 20 秒，用户来不及查看结果或点击「保持打开」。
  2. 应用窗口保持可见但暂时失焦时，倒计时不再展示也不再走向零点，随后主进程仍按 `autoReleaseAt` 按时关闭标签页，用户看不到关闭前的剩余时间。
- **根因**：
  1. 性能提交 `68e60cbed` 将 `WORKER_AUTO_CLOSE_GRACE_MS` 从 `2 * 60_000` 改为 `20_000`，并把横幅运行态文案从 `{{minutes}}` 改成 `{{seconds}}`。
  2. 同一提交在 `useWorkerAutoClose` 中引入 `useWindowEngaged()` 门禁；该状态等于「聚焦且可见」，窗口可见但失焦时即为 `false`，导致获取 `autoReleaseAt` 的轮询和本地倒计时时钟同时被暂停。
- **修复方案**：
  - `src/shared/orchestration/workers/worker-auto-close.ts`：将 `WORKER_AUTO_CLOSE_GRACE_MS` 恢复为 `120_000`，倒计时继续以 `m:ss` 格式显示（`2:00` → `1:58`）。
  - `src/renderer/src/components/terminal-pane/worker-lifetime/worker-auto-close-banner.tsx` 与全部 11 份语言包：运行态文案恢复 `{{minutes}}`（如 `Closes {{minutes}} min after finishing`、`完成后 {{minutes}} 分钟关闭`），横幅与 `SubsessionLifecyclePill` 共用同一份 `workerAutoCloseCopy`。
  - `src/renderer/src/lib/window-activity/window-engagement.ts`：新增只读取文档可见性的 `useWindowVisible()`（`snapshot.visible`，布尔值稳定 selector，不新建对象/数组）；`src/renderer/src/runtime/agent-orchestration/worker-auto-close.ts` 改用它门控轮询与 1 秒倒计时，仅在窗口真正隐藏/最小化到后台不可见时暂停。
- **回归测试**：
  - 更新 `src/main/runtime/orchestration/db/worker-terminal/worker-terminal-auto-release.test.ts`：断言宽限期为 `120_000`、截止时间等于 `nowMs + WORKER_AUTO_CLOSE_GRACE_MS`、`2:00` 与两秒后 `1:58` 的倒计时格式及到点领取行为。
  - 新增 `src/renderer/src/runtime/agent-orchestration/worker-auto-close.test.tsx`（2 项）：覆盖窗口可见但失焦时仍请求 `orchestration.workerAutoClose`、发布 `closesAt` 并每秒推进 `nowMs`；文档隐藏时不发起轮询。
  - 更新 `src/renderer/src/lib/window-activity/window-engagement.test.ts`：断言失焦仍保持 `visible: true` 而 `engaged: false`，文档隐藏后 `visible: false`。
  - 定向运行 7 个相关测试文件 30 项全部通过（含 `worker-auto-close-banner.test.tsx`、`BotSubsessionUnifiedHeader.test.tsx`、`mirrored-terminal-orchestration.test.ts` 与 `workbench-render-smoke.test.tsx` 4/4）；`tc:node` 与 `tc:web` 均退出 0；全部改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 通过。详见[交付报告](reports/2026-12-21-restore-worker-2min-autoclose.md)。
- **重构注意事项**：
  - `WORKER_AUTO_CLOSE_GRACE_MS` 必须与主进程自动释放调度及前端进度条共用，保持 2 分钟；不得再次以性能优化为由缩短。
  - 倒计时轮询与本地时钟只能以窗口可见性（`document.visibilityState === 'visible'`）暂停，不得用「聚焦且可见」的 `useWindowEngaged()` 门控；否则窗口可见但失焦时主进程继续关闭而界面无倒计时。
  - 保持 `useWindowVisible()` 返回稳定布尔值，不新增返回新建对象/数组的 selector；前台倒计时动画不得降帧或改为步进。

## 二十八、Antigravity 运行中实时流式预览与阶段计时（Antigravity Live Processing Preview）

### BUG-066：Antigravity 运行中只显示静止「处理中...」且与「已处理 Ns」并存，缺少预览与实时秒数

- **状态**：已修复（待独立只读审查后统一合入与打包）
- **分类**：原生聊天 / Antigravity 活动行 / 实时预览 / 阶段计时 / 状态栏去重
- **现象**：
  1. Antigravity 会话运行期间，上方回合栏显示 `[头像] 已处理 18s`，下方 `✦ 处理中...` 静止无秒数、下方空白无流式内容预览，等待与思考时看起来像卡死。
  2. 「已处理」与「处理中...」同时出现，语义互相矛盾。
- **根因**：
  1. `NativeChatTurnActivityLine.tsx` 的 `gemini` 分支在 Wave 17 恢复时禁用了 `useNativeChatElapsedSeconds` 计时，并让 `thinkingPreviewEntries` 直接返回空；同时 `isGemini` 分支未渲染 `NativeChatActivityPreview`，也没有活跃工具输出预览。
  2. Antigravity 的实时标签只复用静态 `nativeChatThinkingLabel` / `statusLabel('working')`，未区分思考、工具执行与等待模型响应阶段。
  3. `NativeChatWorkingStatus.tsx` 对 Antigravity 运行中仍渲染 `workingFor`（中文「已处理 {{value0}}」）并可独立计秒，与底部星芒活跃行重复表达运行态。
  4. `nativeChatLiveLine` 只暴露实时思考块，没有把当前仍在运行的工具调用暴露给活跃行；`NativeChatActivityPreview` 在 entries 变空时直接返回 `null`，无法在阶段结束时播放收起过渡。
- **修复方案**：
  - `src/shared/native-chat/transcript/row-content/native-chat-live-line.ts`：新增 `selectNativeChatLiveTool`，只在活跃工作回合的尾部工具消息中挑选仍处于 `running`（或工作态下无生命周期）的工具调用，并与同段结果配对为可选 `activeTool`；思考中与停止中不携带活跃工具，避免把已完成工具误报为运行中。
  - `NativeChatTurnActivityLine.tsx`：Antigravity `gemini` 分支恢复实时秒数（`正在思考` / `正在执行工具` / `等待模型响应` + `· Ns`，停止仍显示停止文案且不计时）；思考流预览改为截取最新最多 3 行（`nativeChatActivityTailLines`），活跃工具时展示工具摘要与最新输出尾部（`nativeChatToolPreviewEntries`）；复用 `NativeChatActivityPreview` 作为紧凑柔灰预览（无逐行星芒、`ps-7` 左缩进对齐）。其他 Agent 的 WorkLog / 思考分支保持原逻辑。
  - `NativeChatActivityPreview.tsx`：新增 `nativeChatActivityTailLines`（长行按 96 字符分段、取最新尾部）、`nativeChatToolPreviewEntries`（工具动词/目标摘要 + 最新至多 2 行输出尾部，合计至多 3 行）；渲染时保留最后一次非空 entries 直到收起过渡完成，使阶段结束或 entries 清空时仍以既有 340ms 网格/透明度过渡丝滑收起（reduced-motion 立即卸载）。
  - `NativeChatWorkingStatus.tsx`：Antigravity 运行中（`workedSeconds == null && !pendingLabel`）不再渲染「已处理 Ns」与独立秒表，仅保留机器人头像/名称身份；无身份且无操作按钮时整行返回 `null`；回合真正结束后恢复既有耗时文案；其他 Agent 与非 Antigravity 路径不变。
  - `src/renderer/src/i18n/locales/zh.json` / `en.json`：新增 `antigravityThinking`（正在思考）、`antigravityRunningTool`（正在执行工具）、`antigravityWaiting`（等待模型响应）三个文案键及英文默认值。
- **回归测试**：
  - 更新 `src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx`（21 项通过）：新增 6 项覆盖流式思考显示最新 3 行并随结束后收起、无输出显示等待阶段与实时跳秒、活跃工具显示摘要与最新输出行且完成后回到等待态、运行中不出现「已处理」且结束后显示用时、无身份时隐藏活跃回合栏 / 有机器人身份时仅保留头像名称、转写回合栏与实时行合起来只有底部一个活跃计时。
  - 更新 `native-chat-history-activity.test.tsx` 与 `native-chat-activity-preview.test.tsx` 的 Antigravity 活跃态断言（不再存在独立活跃 `[data-native-chat-turn-status]` 与「已处理」文案）；定向运行 `antigravity-phase1`、`native-chat-thinking-style`、`native-chat-activity-preview`、`native-chat-history-activity`、`workbench-render-smoke` 共 5 个测试文件 67 项全部通过（其中 smoke 4/4）。
  - `tc:web` 退出 0；全部改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 通过；React Compiler 兼容性 ratchet 通过（6657 functions compile）。详见[交付报告](reports/2026-12-21-agy-live-processing-preview-and-phase.md)。
- **重构注意事项**：
  - Antigravity 活跃状态必须是唯一计时来源：回合栏在活跃态只保留头像/名称身份，不得再渲染 `workingFor`「已处理 Ns」或独立秒表；只有轮次结束才显示 settled 耗时。
  - `nativeChatLiveLine` 的 `activeTool` 只能来自当前活跃工作回合尾部仍为 `running`（或无生命周期工作态）的工具调用；已完成调用必须返回 `null`，思考态与停止态不得携带工具，防止「正在执行工具」误报。
  - Antigravity 分支继续以 `thinkingStyle === 'gemini'` / `useIsAntigravityNativeChat` 隔离，不得改变 Claude / Codex / DeepSeek 的标签、预览与 WorkLog 行为；经典冰蓝气泡、四角星思考块、工具行、文件胶囊、命令卡片与 `BUG-061` 历史步骤计时修复必须保留。
  - 【2026-12-30 更新】用户确认会话区统一后，Antigravity 只保留冰蓝气泡、四角星与文件名样式；状态行、步骤行和整轮收起与其他智能体共用一套组件，命令不再是卡片，`data-antigravity-tool-run` 与 `data-antigravity-command-card` 已移除。见[报告](reports/2026-12-30-chat-center.md)。
  - 预览继续复用 `NativeChatActivityPreview` 的 CSS 连续过渡与 reduced-motion 分支，禁止改为步进或降帧动画；新增 entries 结果必须保持纯函数且 memo 稳定，避免每帧新数组导致渲染循环。
  - 本次未新增或修改任何返回新建数组/对象的 Zustand 或 `useSyncExternalStore` selector，无 React #185 风险。

## 二十九、历史思考行活跃态收口（Historical Reasoning Row Liveness）

### BUG-067：历史思考块在后续正文、工具运行与新思考出现后仍显示运行中图标

- **状态**：已修复（当前隔离分支，待独立只读审查后统一合入与打包）
- **分类**：原生聊天 / 历史思考行 / 工作流思考 / 活跃态判定 / 动效
- **现象**：同一运行中 Turn 内已经出现后续正文、多组工具命令与新的流式思考后，最上方历史 `reasoning` 行仍挂着运行中三点/点阵图标或运行态样式，看起来像没有结束；下方工具行已按 `BUG-061` 正确静默并显示独立耗时。
- **根因**：
  1. `use-native-chat-work-run.tsx` 把工作流级 `activeTurnIsWorking` 布尔值传给工作流内每一条思考行，尾部工作流仍活跃时，同一工作流里更早的历史思考行也一起进入活跃态；`NativeChatReasoningRow` 又直接以 Turn 级 `turnIsWorking` 推导 `streaming`。
  2. `native-chat-transcript-slots.ts` 只有 `trailingRun`（最后发言/行动消息）而没有「当前 Turn 尾部唯一思考块」判定；历史单行思考行以 `trailingRun` 收口但无法表达思考块后续是否已有正文、工具或新思考。
  3. 历史非 Antigravity/DeepSeek 思考折叠头在完成态仍渲染与运行态相同的三点/点阵图标（`StillThinkingIcon`），即使动画已停，视觉上仍与运行中图标难以区分。
- **修复方案**：
  - `native-chat-reasoning-row.ts` 新增 `nativeChatActiveReasoningId`：只把当前活跃工作 Turn 最后一条会绘制内容的助手/思考消息视为尾部候选，且仅当它是思考块时返回其 id。
  - `native-chat-transcript-slots.ts` / `native-chat-transcript-slot.ts` / `native-chat-transcript-work-runs.ts`：在槽位构建与工作流合并时标记并传递唯一 `liveReasoningId`。
  - `NativeChatTranscriptRow.tsx` / `NativeChatMessageRow.tsx` / `use-native-chat-work-run.tsx`：单行思考与工作流思考都只按 `liveReasoningId` 判定活跃，不再把 Turn 或工作流级 `activeTurnIsWorking`、`trailingRun` 直接广播给历史思考行。
  - `NativeChatReasoningRow.tsx`：非 Antigravity、非 DeepSeek 的静默思考头移除三点/点阵图标，仅保留摘要文本与折叠箭头；保留 Antigravity 四角星思考头、DeepSeek 中性黑灰完成态与尾部流式思考行原有连续动效；补充 `data-native-chat-reasoning-state` 与 `data-native-chat-reasoning-id` 观测属性。
- **回归测试**：
  - 更新 `src/renderer/src/components/native-chat/tools/runs/native-chat-history-activity.test.tsx`：覆盖同一运行中 Turn 的「思考块 → 正文 → 工具运行 → 正在运行思考块」场景，断言前序历史思考块为 `settled` 且不含 `data-thinking-orbit` / `data-thinking-orb` / `data-thinking-still` / `data-deepseek-activity`，而实时活动行仍按 Claude / Codex / DeepSeek / Antigravity 显示对应运行态动效；新增 Antigravity 尾部工作流多思考块测试，断言只有最后一个思考块为 `live`。
  - 更新 `use-native-chat-work-run.performance.test.tsx` 适配 `liveReasoningId` 选项；定向运行 10 个相关测试文件 89 项全部通过（含 `native-chat-history-activity`、`DeepSeekActivity`、`antigravity-phase1`、`native-chat-thinking-style`、`NativeChatReasoningRow` 与 `use-native-chat-work-run` 性能约束、流式槽位性能约束、`p3-mixed-history-regression`、`native-chat-activity-preview`、`workbench-render-smoke`）；`workbench-render-smoke.test.tsx` 单独复跑 4/4 通过。
  - `tc:web` 退出 0；全部改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 通过。详见[交付报告](reports/2026-12-21-fix-historical-reasoning-row-liveness.md)。
- **重构注意事项**：
  - 思考行活跃态必须坚持「当前 Turn 正在运行 + 当前思考块之后没有任何正文、工具运行或新思考块」的尾部唯一判定；禁止再次把 Turn 级或工作流级 `activeTurnIsWorking` / `trailingRun` 直接传给所有历史思考行。
  - 工作流内思考必须按成员消息 id 匹配唯一 `liveReasoningId`，同一工作流中的历史思考不得因为工作流含尾部成员而获得运行态。
  - 历史静默思考头不要再渲染三点/点阵等与运行中相同的图标；Antigravity 四角星思考头、DeepSeek 中性黑灰完成态与 `BUG-061` 历史工具行独立计时必须保留。
  - 尾部活跃思考行继续复用既有连续动效，不得改为步进或降帧；本次未新增或修改任何返回新建数组/对象的 Zustand 或 `useSyncExternalStore` selector，无 React #185 风险。

## 三十、安装热覆盖与运行期 app.asar 变更（Safe App Replacement and Runtime Bundle Guard）

### BUG-068：运行中覆盖应用包造成旧主进程加载新分片失败

- **状态**：已实现，待门禁验证
- **分类**：桌面安装 / 应用生命周期 / 子进程模块加载 / 恢复
- **现象**：Tavro 主进程运行期间覆盖 `/Applications/Tavro.app` 后，旧主进程启动的新 worker 按旧 chunk 哈希读取新 `app.asar`，产生 `Cannot find module './chunks/...'`，导致模型选择器、事项刷新和消息发送异常。
- **根因**：安装路径允许在主进程仍运行时替换包内容；应用本身没有校验启动时的 `app.asar` 文件身份，因此无法提示用户重启到一致版本。
- **修复方案**：`scripts/install-macos-app-safely.mjs` 检测 Tavro 主进程，运行中复制到独立暂存包，退出后以同卷 rename 原子替换；非运行态直接复制到同目录临时包再 rename。打包主进程异步记录 inode、mtime 和大小，在焦点恢复及模块加载故障时异步核对并通知工作台；横幅提供重启和关闭操作。
- **回归测试**：安全安装脚本测试覆盖运行中识别与暂存计划、非运行态替换调用、缺失暂存包拒绝；主进程测试覆盖文件指纹变化与损坏模块错误识别；工作台覆盖依赖 `workbench-render-smoke.test.tsx`。
- **重构注意事项**：检测必须只在打包态运行且使用异步文件 I/O；子进程错误只触发检查，不能仅凭一次错误就提示升级；原子切换必须先保留旧包并在替换失败时恢复，不能先删除目标。横幅订阅使用稳定回调，无 Zustand 派生 selector 或动效。

### BUG-069：左下角额度微胶囊与速览卡只显示 Antigravity、不显示其他供应商额度

- **状态**：已修复并验证
- **分类**：侧边栏额度微胶囊 / 速览卡 / 多供应商账号联动
- **现象**：用户同时登录 Codex、Antigravity、Claude 等多个供应商账号时，左侧底部微胶囊与悬停/固定 L1 速览卡仅显示 Antigravity 额度，其他供应商额度不可见。
- **根因**：
  1. `use-sidebar-account-switcher.ts` 中 `sessionProvider` 仅从 `ccSwitch.selection` 推导且未读取当前会话的 `agentSessionAgent`；当无活动会话或原生会话无 ccSwitch 路由时，回退逻辑写死 `hasAntigravity ? 'antigravity' : ...`，导致只要登录了 Antigravity 就强制选中它。
  2. `SidebarAccountSummaryCard.tsx` 仅接收单个 `activeProvider` 与 `currentAccount` 属性，未接收 `providers` 与 `accountsByProvider`，导致 L1 悬停/固定速览卡只能渲染单一供应商，其余已登录供应商完全被隐藏。
- **修复方案**：
  - `src/renderer/src/components/status-bar/usage/use-active-session-quota-accounts.ts`：额外返回当前焦点会话原始 `activeAgent`（经原始值 selector 读取 `selectActiveAgentSessionTarget(state)?.agent ?? null`，无派生引用）。
  - `src/renderer/src/components/sidebar/chrome/use-sidebar-account-switcher.ts`：移除 `hasAntigravity` 硬编码回退；优先匹配 `ccSwitch` 路由与焦点会话 `activeAgent` 对应的供应商，无绑定会话时改按 `resolveTightestProvider` 选取所有已登录供应商中剩余额度最紧的供应商。
  - `src/renderer/src/components/sidebar/chrome/SidebarAccountSummaryCard.tsx`：支持传入 `providers` 与 `accountsByProvider`，L1 悬停与固定速览卡同时渲染全部已登录且有活跃账号的供应商（焦点供应商置顶，其余紧随其后并带独立图标、账号邮箱与限额进度条）。
  - `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx`：向 L1 传递全部 `providers` 与 `accountsByProvider`；多供应商时 L0 微胶囊保留 24px 紧凑宽度并显示 `+{N}` 轻量指示，原生 `title` 悬浮提示汇总所有供应商剩余额度。
- **回归测试**：更新 `SidebarAccountSwitcher.test.tsx` 与 `sidebar-account-system-default.test.tsx`，覆盖同时登录 Codex + Antigravity + Claude 时无会话取最紧额度、切换不同引擎会话联动对应供应商、L1 悬停与固定速览卡同时展示全部供应商、以及单供应商与窄栏不挤压齿轮零回归。
- **重构注意事项**：禁止在 `use-sidebar-account-switcher.ts` 恢复对任意单一供应商的硬编码回退；`useActiveSessionQuotaAccounts` 新增的 `activeAgent` selector 必须保持返回原始 `string | null`，禁止返回新建对象或数组引用以免触发 React #185；L1 速览卡在多供应商时需保留可滚动上限与既有三层单状态机属性。

### BUG-070：点击「立即重启」重开 Tavro 后顶部依然误报「应用文件已更新」横幅

- **状态**：已修复并验证
- **分类**：桌面应用生命周期 / Electron ASAR 文件系统 / 指纹校验
- **现象**：用户重启进入包含 Wave 23（`app-asar-integrity.ts` + `AppBundleUpdatedBanner.tsx`）的新版 Tavro 后，窗口刚获得焦点便立即弹出「检测到 Tavro 应用文件已更新，重启后恢复完整功能并生效新版」横幅，即使磁盘 `app.asar` 未发生任何改动。
- **根因**：
  1. `src/main/app-bundle/app-asar-integrity.ts` 直接导入 `node:fs` 的 `promises.stat` 读取 `app.asar` 指纹；在打包态 Electron 中，`node:fs` 经过虚拟 ASAR 补丁层，会把 `app.asar` 当作虚拟目录返回虚拟 `Stats`（`ino` 为 `undefined`/`0`、或时间戳/大小与真实磁盘文件不一致），既无法感知真实磁盘替换，又在 `Number(stat.ino)` 产生 `NaN` 时使 `NaN !== NaN` 在首次 `browser-window-focus` 立即误判为变更。
  2. `appAsarFingerprintChanged` 与 `readAppAsarFingerprint` 缺少 `Number.isFinite` 校验；`installAppAsarIntegrityGuard` 的 `lastCheck` 初始值为 `0`、且卸载清理未重置 `disposed` 与 `bundleUpdated` 状态。
- **修复方案**：
  - `src/main/filesystem/asar-transparent-fs.ts` 新增并导出 `statOriginal`（通过 `original-fs` 的异步 `promises.stat` / callback `stat`，在纯 Node 测试环境回退 `node:fs`），绕过 Electron 虚拟 ASAR 补丁层读取真实 `app.asar` 文件元数据，不新增任何同步 fs 调用。
  - `src/main/app-bundle/app-asar-integrity.ts` 改用 `statOriginal`（并支持测试注入 `stat`），补充 `isValidAppAsarFingerprint` 对 `ino`、`mtimeMs`、`size` 做 `Number.isFinite` 校验；`installAppAsarIntegrityGuard` 等待 `initialReady` 且确认基准指纹有效后再比对，初始 `lastCheck = -Infinity`，并在卸载时标记 `disposed = true` 与复位状态。
- **回归测试**：
  - `src/main/app-bundle/app-asar-integrity.test.ts`（7/7 通过）：覆盖 `NaN` 虚拟指纹不触发、`original-fs` `statOriginal` 默认调用与非有限值拒绝、冷启动焦点/异步基准竞态零误报、基准读取失败不误报、真实指纹变化才触发通知。
  - `src/renderer/src/app-shell/AppBundleUpdatedBanner.test.tsx`（2/2 通过）与 `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4 通过）。
- **重构注意事项**：打包态读取 `app.asar` 文件自身元数据必须走 `original-fs` 异步接口，禁止改回被 Electron patch 的 `node:fs`；指纹比对必须保留有限数值校验，防止 `NaN !== NaN` 假阳性；未建立有效初始基准前禁止将 `bundleUpdated` 置为 `true`。

### BUG-071：Tavro Shield 标准防护误判本机存活代理离线/熔断，且未装 Docker/OrbStack 时按钮仍显示「启动」

- **状态**：已修复并验证
- **分类**：安全防护 / 网络探针 / 虚拟机引导 / 桌面 UI
- **现象**：
  1. 宿主机 `FlClashCore` 正常监听 `127.0.0.1:7890` 时，点击「标准防护」/「测速连通」/「刷新体检」后节点误报红标「离线」、顶部显示「尚未检测网络出口」、「DNS 防泄漏」与「IPv6 防泄漏」亮红灯、整体状态误判「已熔断」。
  2. 宿主机未安装 `OrbStack.app` 或 `Docker.app` 时，完全隔离卡片主按钮仍显示「启动 Docker / OrbStack」，点击仅提示未安装而无下载引导。
  3. 尚未完成首次体检（`probedAt` 为空）时，4 盏体检灯可能提前显示红灯或绿灯而非中性灰。
- **根因**：
  1. `src/main/security/shield/shield-exit-probe.ts` 仅请求单点 `https://ipapi.co/json/` 且超时仅 `1500ms`，一旦触发 `ipapi.co` 429 限流或冷握手超时即整体失败，导致测速离线与出口为空。
  2. `src/main/security/shield/shield-health-probe.ts` 直接将 `dns.status !== 'ok'` 和 `ipv6.status !== 'ok'` 映射为 `dnsLeak: true` / `ipv6Leak: true`；在 macOS 系统代理模式下，`checkSystemDns()` 与 `checkGlobalIpv6()` 对路由器 DNS 和物理网卡公网 IPv6 返回 `warn`，被 `shield-panel-backend-adapter.ts` 转为 `error` 红灯并触发 `deriveShieldChipState()` 误报「已熔断」。
  3. `shield-vm-runtime-probe.ts` 与 `shield-vm-app-launch.ts` 仅探测 `/Applications` 而未覆盖 `~/Applications`，且 `TavroShieldBlockedCard.tsx` 在 `installedAppName` 为空时仍渲染启动按钮而非下载引导。
- **修复方案**：
  - `src/main/security/shield/shield-exit-probe.ts`：超时放宽至 `4000ms`，增加 `ipinfo.io/json` → `ip-api.com/json` → `ipapi.co/json` 多源降级容错与统一字段解析。
  - `src/main/security/shield/shield-health-probe.ts`：仅在 `status === 'error'` 或 `status === 'warn' && !killSwitchReady` 时标记 `dnsLeak` / `ipv6Leak`，标准防护（Seatbelt + 代理可达）不再因系统 DNS / 物理网卡 IPv6 的 `warn` 误报熔断（保留 `shield-launch.ts` 启动前严格校验不变）。
  - `shield-panel-backend-adapter.ts` 与 `shield-panel-view-model.ts`：未完成首次体检（`probedAt` 为空 / `managedHealth` 为空）时，4 盏灯统一呈中性灰（`off`）。
  - `shield-vm-runtime-probe.ts`、`shield-vm-app-launch.ts`、`src/main/ipc/shield.ts`、`shield-bridge.ts`、`TavroShieldBlockedCard.tsx`：异步补齐 `~/Applications` 探测；新增 `shield:openVmInstallPage`（`shell.openExternal('https://orbstack.dev/download')`），未安装时主按钮切换为「下载 OrbStack（轻量推荐）」，已安装时显示「启动 OrbStack」或「启动 Docker」。
- **回归测试**：
  - `shield-exit.test.ts`（9/9）、`shield-auto-detect.test.ts`（8/8）、`shield-vm-runtime-probe.test.ts`（6/6）、`TavroShieldPopover.test.tsx`（16/16）、`workbench-render-smoke.test.tsx`（4/4）全部通过，并完成真机 `127.0.0.1:7890` 实测。
- **重构注意事项**：出口探针必须保留多源降级与共享解析逻辑；标准防护下不得把系统级 `warn` 直接等价为会话红灯熔断；`~/Applications` 与 `/Applications` 探测必须保持全异步 `fs.promises.access`，禁止引入同步 fs/exec。

### BUG-072：Rust 推理网关直连局域网自签 CA HTTPS 端点误走系统代理且未加载 `NODE_EXTRA_CA_CERTS` 导致 `502: tls handshake eof`

- **状态**：已修复并验证
- **分类**：Rust 推理网关 / TLS 根证书 / 系统代理绕行
- **现象**：调用局域网自签 CA HTTPS 提供商（如 `https://192.168.0.103:9000/v1/messages`，`issuer=CN=Kernex LAN CA`）时，宿主机 `curl` 正常返回 `HTTP/2 200`，但 Tavro 本地 Rust 网关（`tavro-rust models-ccswitch-bridge`）持续返回 `502 error sending request for url (...): client error (Connect): tls handshake eof`。
- **根因**：
  1. `native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs` 中 `route_client()` 仅对回环地址（`is_loopback_target`）使用 `.no_proxy()` 直连客户端；当 `route.proxy_url` 为空时，局域网私有 IP（如 `192.168.0.103`）落入启用 `system-proxy` 的默认 `reqwest::Client`。在 macOS GUI 进程未继承终端 `NO_PROXY` 环境变量时，`reqwest` 0.12 读取 `SCDynamicStore` 系统代理（如 `127.0.0.1:7890`）却忽略 `ExceptionsList`，将局域网 TLS 流量转发到本机代理后被对端直接 EOF 断开。
  2. `build_http_client()` 与 `build_local_http_client()` 依赖 `reqwest` `rustls-tls-native-roots` 加载系统钥匙串与 `SSL_CERT_FILE`，但未额外解析 Electron/Node 常用的 `NODE_EXTRA_CA_CERTS` 自定义 CA PEM 包。
- **修复方案**：
  - 在 `native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs` 新增 `is_direct_local_or_lan_target()`，当 `route.proxy_url` 为空时对回环地址、RFC1918 私有 IPv4、链路本地地址、IPv6 ULA/链路本地地址以及 `localhost` / `*.local` 域名统一路由到 `no_proxy()` 直连客户端 `local_client`。
  - 新增 `extra_ca_cert_paths_from_env()`、`load_extra_root_certificates()` 与 `apply_tls_root_certificates()`，在保留 `tls_built_in_root_certs(true)`（OS 原生根证书）的前提下，将 `SSL_CERT_FILE` 与 `NODE_EXTRA_CA_CERTS` 指定的 PEM 证书包叠加注入两个客户端，严禁使用 `danger_accept_invalid_certs(true)`。
- **回归测试**：
  - `ccswitch_bridge::tests::local_or_lan_target_bypasses_system_proxy_for_loopback_and_private_lan`：覆盖私有 LAN IPv4/IPv6、链路本地、`*.local` 与公网地址区分。
  - `ccswitch_bridge::tests::extra_ca_pem_bundle_trusts_custom_ca_and_rejects_untrusted_tls`：使用 `openssl` 自签 CA 与局部 TLS 服务验证未加载自定义 CA 时严格拒绝连接、加载后正常返回 `200 OK`。
  - 通过实机 `tavro-rust models-ccswitch-bridge`（清空代理环境变量）直连 `https://192.168.0.103:9000/v1/messages` 验证 TLS 握手通过并收到上游响应。
- **重构注意事项**：严禁在 `ccswitch_bridge.rs` 中启用 `danger_accept_invalid_certs(true)`；`is_direct_local_or_lan_target()` 仅在未显式配置 `route.proxy_url` 时绕行系统代理，显式传入代理（如 Tavro Shield 或抓包代理）时仍遵循 `route.proxy_bypass`。

### BUG-075：Bot 主聊天输入框上方「需你确认」横条撑满全宽且遮挡输入框顶边小宠物

- **状态**：已修复并验证
- **分类**：Bot 聊天界面 / 横幅对齐 / 桌面小宠物屋顶高度
- **现象**：Bot 主聊天界面中，输入框正上方的浅黄色「需你确认 … 立即处理 >」横条撑满了整个右侧聊天区宽度，与下方居中固定最大宽度（`--chat-content-max-width`）的输入框明显错位；同时横条紧贴在输入框上方，直接压住并遮挡了趴在输入框顶边的小宠物（半个身子被横条盖住，头上的音符透在半透明横条里）。
- **根因**：
  1. `BotComposerNeedsYouBar`（`src/renderer/src/components/bots/dispatches/BotComposerNeedsYouBar.tsx`）直接作为 `NativeChatDock` 的子元素渲染，根节点仅设置了 `w-full`，缺少与 `NativeChatComposerField` 一致的外层水平留白（`px-3 sm:px-4`）及内层居中最大宽度约束（`mx-auto max-w-(--chat-content-max-width)`），导致横条撑满整个右侧聊天区；同时行容器缺少 `min-w-0`、标签缺少 `whitespace-nowrap`。
  2. `watchNativeChatMascotRoof`（`src/renderer/src/components/native-chat/composer/controls/native-chat-mascot-roof.ts`）仅监听了排队消息托盘 `[data-native-chat-queue]` 来计算 `--queue-roof-height`，未计入上方动态挂载的 `[data-bot-composer-needs-you]` 横条，导致 84px 高的小宠物舞台仍锚定在输入框卡片顶边，直接与横条在垂直方向重叠穿帮。
- **修复方案**：
  - 在 `BotComposerNeedsYouBar.tsx` 外层增加 `w-full px-3 sm:px-4` 对齐容器，内层横条增加 `mx-auto max-w-(--chat-content-max-width)`，使左右边距和最大宽度与下方居中输入框严格对齐；同时为行容器补充 `min-w-0`、为标签补充 `whitespace-nowrap`，保证窄屏下长标题省略号截断且右侧「立即处理 >」按钮不换行、不挤压。
  - 在 `native-chat-mascot-roof.ts` 中通过 `MutationObserver` 与 `ResizeObserver` 同步监听 `[data-native-chat-dock]` 内的 `[data-bot-composer-needs-you]`，当横条存在时将 `--queue-roof-height` 抬升至横条顶边与输入框卡片顶边的距离（并在横条消失时平滑落回），确保小宠物无论在横条顶边任何水平位置都与横条零重叠、零遮挡。
- **回归测试**：
  - `src/renderer/src/components/bots/dispatches/BotComposerNeedsYouBar.test.tsx`（1/1 通过）：验证外层留白、内层居中最大宽度、截断与不换行类。
  - `src/renderer/src/components/native-chat/composer/controls/native-chat-mascot-roof.test.ts`（4/4 通过）：验证横条挂载时 `--queue-roof-height` 抬升及移除时平滑落回并触发 `land`。
- **重构注意事项**：
  - 凡挂载在 `NativeChatDock` 内、位于输入框上方的提示/确认横条，均需使用 `px-3 sm:px-4` + `mx-auto w-full max-w-(--chat-content-max-width)` 与 `NativeChatComposerField` 对齐，且必须纳入 `watchNativeChatMascotRoof` 的屋顶高度计算，避免与桌面小宠物垂直重叠。

### BUG-076：聊天翻译「本机免费」一键安装报「网络连接失败，无法下载所需文件」

- **状态**：已修复并验证
- **分类**：聊天翻译 / 本机模型下载 / Electron 系统代理
- **现象**：用户在「设置 → 聊天与输入 → 聊天翻译」选择「本机免费」并点击一键安装（尤其是「阿里通义高精度版（约 4.7 GB）」`qwen2.5-7b`）时，直接报错 `网络连接失败，无法下载所需文件，请检查网络后重试。`
- **根因**：
  1. `src/main/tavro-tools/translation/local-translation-catalog.ts` 中 `qwen2.5-7b` 指向 `Qwen/Qwen2.5-7B-Instruct-GGUF` 的单文件 `qwen2.5-7b-instruct-q4_k_m.gguf`，但官方仓库将该量化文件拆分为分片（`00001-of-00002`），导致 ModelScope 与 HF-Mirror/HuggingFace 主备源均返回 `HTTP 404`。
  2. `local-translation-downloader.ts` 与 `local-translation-manager.ts` 默认使用 Node 原生 `globalThis.fetch`，在 macOS Electron 主进程下不读取系统代理设置，且单源缺少独立连接超时与流停滞超时，导致部分网络环境下直接连接失败或长时间挂起。
  3. 镜像下载失败时未记录具体 URL 与 HTTP 状态码/错误原因，不利于定位哪一源失效。
- **修复方案**：
  - `src/main/tavro-tools/translation/local-translation-catalog.ts`：将 `qwen2.5-7b` 切换为实测返回 HTTP 200 的单文件 GGUF 镜像（`bartowski/Qwen2.5-7B-Instruct-GGUF` 的 ModelScope / HF-Mirror / HuggingFace 三源），并为 `1.5B` 与 `3B` 补齐 HuggingFace 直连第三备用源。
  - `src/main/tavro-tools/translation/local-translation-downloader.ts` 与 `local-translation-manager.ts`：新增 `resolveDefaultFetcher()`，在 Electron 主进程下优先复用 `fetchWithSessionProxyLogin`（走 Electron `net.fetch` 自动继承 macOS 系统代理并支持代理认证），在非 Electron 单测环境平滑回退到 `globalThis.fetch`；将单源固定 600s 总超时拆分为 `20s` 连接超时 + `45s` 流停滞超时，避免 4.7 GB 大文件正常下载被误杀同时快速切换失效镜像；在 `downloadWithMirrors` 记录 `console.warn` 失败 URL 与状态码，全部源失败仍返回大白话提示。
- **回归测试**：
  - `local-translation-manager.test.ts` 新增 3 档模型多镜像 URL 校验、单源 404 自动回退备用源及 `console.warn` 日志、Electron `net.fetch` 代理包装器优先与非 Electron 回退测试；全部翻译 vitest 测试与 `electron-proxy-login-fetch.test.ts` 通过，实机 `curl -sIL` 验证 3 档模型与 `llama-server` 全部 11 个 URL 均返回 HTTP 200。
- **重构注意事项**：主进程不得绕过 `fetchWithSessionProxyLogin` 直接调用 `electron.net.fetch`（受 `electron-proxy-login-fetch.test.ts` 门禁约束）；面向用户的错误文案保持大白话，不暴露内部工程术语。

## 三十一、Codex Token 统计口径与上下文重复注入（Codex Token Accounting & Context Deduplication）

### BUG-077：非包含式 CC Switch 上游触发 `cached_input > input` 时被 Rust 截断且被实时 UI 丢弃，分叉会话与推理输出在扫描器中重复计费

- **状态**：已修复（`c070c9f77`）
- **分类**：Token 统计口径 / Rust 解析 / 实时转写 / AI Vault 扫描器
- **现象**：2026-12-22 使用 `tavro_cc_switch` 路由的 Codex 会话 `01a29c44-a8b8-7733-9db8-57accdff2907` 共 19 条记录中有 17 条出现 `cached_input_tokens > input_tokens`（例如 `input=18,183`、`cached_input=76,832`、`total=18,314`）；`tavro-usage` 将缓存输入静默截断为 `18,183`，实时 Turn 用量直接返回 `null` 丢弃，分叉会话首次 `token_count` 在 AI Vault 扫描器中把父会话 1.75M 累计 Token 再次计入。
- **根因**：
  1. `native/tavro-rust/crates/tavro-usage/src/codex_record.rs` 对正数 `cached_input_tokens` 执行 `.min(delta.input_tokens)`，把非包含式上游上报的「非缓存输入 + 独立缓存读取」误当作越界并截断。
  2. `src/main/codex/structured/journal/codex-turn-token-usage.ts` 在 `cachedInputTokens > inputTokens` 时直接返回 `null`，`codex-context-usage.ts` 也未补回未计入 `totalTokens` 的 `cachedInputTokens`。
  3. `src/main/usage/reporting/usage-event-log.ts` 对非 Claude 事件一律执行 `Math.max(0, input - cached)`，在 `cached > input` 时把非缓存输入归零。
  4. `src/main/ai-vault/scanners/codex/session-scanner-codex-parser.ts` 在 `total_token_usage` 与 `last_token_usage` 共存时优先用 `total - previousTotals`，导致分叉会话首条记录重复计入父线程累计值；`session-scanner-token-values.ts` 的 `tokenTotal` 回退路径把 `reasoning_output_tokens` 与已含推理的 `output_tokens` 重复相加。
- **修复方案**：
  - `codex_record.rs`：移除对正数 `cached_input_tokens` 的截断，识别 `input_tokens >= 0 && cached_input_tokens > input_tokens` 为非包含式语义并还原总输入（`input + cached`）与总 Token；为 `forked_from_id` 会话初始化 `total_only_baseline_pending`。
  - `codex-turn-token-usage.ts` / `codex-context-usage.ts`：识别非包含式 `cachedInputTokens > inputTokens`，保留完整非缓存与缓存读取计数并修正上下文占用计算。
  - `session-scanner-token-values.ts` / `session-scanner-codex-parser.ts`：新增 `resolveCodexTokenDelta` 优先取单次 `last_token_usage` 并还原非包含式总输入；从 `tokenTotal` 回退求和移除重复的 `reasoning` 字段。
  - `usage-event-log.ts`：对 `cached > input` 的非 Claude 事件保留原始非缓存输入并补全总 Token。
- **回归测试**：`cargo test -p tavro-usage` 56/56 通过（含新增 2026-12-22 CC Switch 样本与分叉测试），`codex-turn-token-usage.test.ts`（3/3）与 `usage-billing-breakdown.test.ts`（5/5）通过。
- **重构注意事项**：
  - 严禁通过 `.min(input_tokens)` 或 `Math.max(0, input - cached)` 静默掩盖非包含式上游的 `cached_input > input` 数据。
  - Codex `output_tokens` 已包含 `reasoning_output_tokens`，任何总计计算不得再把两者相加。
  - 分叉会话的 `total_token_usage` 包含父线程历史累计，首次增量必须优先取 `last_token_usage` 或建立基线。

### BUG-078：Codex 每轮 `turn/start` 重复发送未变化的 12 KB `Tavro project context` 开发者指令

- **状态**：已修复（`ab6c5bc78`）
- **分类**：Codex 上下文注入 / 提示词缓存 / Token 优化
- **现象**：同一 Codex 会话多轮对话中，即使 `Tavro project context` 内容与上一轮完全一致，每轮 `turn/start` 仍在 `collaborationMode.settings.developer_instructions` 中重复发送约 12,000–13,600 字符（约 3,000–3,500 Token）的完整项目上下文，导致 `codex-cli` 在每轮追加新的 `thread_settings_applied` 载荷。
- **根因**：`startCodexTurn`（`src/main/codex/structured/turns/codex-structured-turn-start.ts`）未记录当前 `threadId` 最近一次成功下发的 `developer_instructions` 文本，每轮均无条件拼接 `baseDeveloperInstructions` 与 `turnDeveloperContext`。
- **修复方案**：在 `CodexTurnHost`（`codex-structured-turn-contract.ts`）记录 `lastSentDeveloperInstructions?: { threadId: string; text: string }`；`startCodexTurn` 在 `turn/start` 成功后写入该状态，后续同线程请求若 `combinedDeveloperInstructions` 未变化则向 `collaborationMode.settings.developer_instructions` 传 `null`。
- **回归测试**：`codex-project-context-isolation.test.ts`（11/11 通过），覆盖同线程连续两轮相同指令跳过重复下发、以及指令修订后重新下发。
- **重构注意事项**：必须在 `turn/start` 成功后才更新 `lastSentDeveloperInstructions`，避免请求失败时误跳过后续重试；不得影响不同 `threadId` 之间的独立注入。

## 三十二、底部状态栏与 Worker Dock 失败计数口径（Footer Failed Dispatch Count）

### BUG-079：Bot 主聊天底部状态栏「X 个失败」红点持续统计已被接棒重试或所属 Item 已关闭的历史失败记录

- **状态**：已修复（待提交）
- **分类**：Worker Dock / 底部状态栏 / Bot Item 联动
- **现象**：Bot 主聊天底部状态栏（例如 `● 4 个失败  rust · 缓存 98% · 上下文 16%`）在当前所有任务已完成或已关闭后，仍长期保留红点 `4 个失败`。
- **根因**：
  1. `workerDockCurrentRowsSql`（`src/main/runtime/orchestration/db/worker-dock-eligibility.ts`）仅排除同 `task_id` 下有更新 `dispatch_contexts` 或 `tasks.status = 'completed'` 的失败记录，未排除已交接（`worker_dispatches.handover_json IS NOT NULL`）以及跨 `task_id` 明确重试/接续（`retry_of_dispatch_id` / `follow_up_of_dispatch_id`）的旧失败记录。
  2. `bot_items` 独立存储，所属 Bot Item 关闭（`done` / `canceled`）时未同步确认（acknowledge）并刷新对应 `origin_ref` 的历史失败记录。
- **修复方案**：
  - `worker-dock-eligibility.ts`：在 `workerDockCurrentRowsSql` 中排除已交接（`handover_json IS NOT NULL`）以及存在 `retry_of_dispatch_id` / `follow_up_of_dispatch_id` 后续派发的失败记录（不以同 `origin_ref` 泛化排除，避免误吞同一未关闭 Item 下并行独立任务的真实失败）。
  - `create-graph-tables-sql.ts` / `schema-column-probes.ts`：为 `dispatch_contexts(retry_of_dispatch_id)` 补齐局部索引 `idx_dispatch_contexts_retry_of`（`WHERE retry_of_dispatch_id IS NOT NULL`），避免候选失败行触发全表扫描。
  - `dispatch-context-store.ts`：创建包含 `retry_of_dispatch_id` / `follow_up_of_dispatch_id` 的派发时同步失效原派发所在 `workerDockSources`。
  - `worker-dock-acknowledgment.ts` / `bots-items-write-support.ts` / `bots-items-owner-methods.ts` / `bots-items-owner-quota-switch.ts` / `worker-dock-methods.ts`：新增 `acknowledgeClosedBotItemDispatches` 与 `readUnacknowledgedFailedBotItemUids`，在 Bot Item 关闭时立即确认对应 `bot-item:<uid>` 失败记录并推送刷新，同时在 `workerDockRead` / `workerDockSubscribe` 时对存量已关闭 Item 做幂等异步对账。
- **回归测试**：`worker-dock-current.test.ts` 新增纯未解决失败计数、交接/重试/接续覆盖归零、同 `origin_ref` 并行独立任务不误吞未解决失败、已关闭 Item 确认归零及混合场景过滤用例；`src/main/runtime/orchestration/dock/` 全部 5 个测试文件通过。
- **重构注意事项**：不得仅按同工作区（`worktree_id`）其他任务成功来隐藏无关任务的真实未解决失败；跨表关闭状态须通过 `worker_dock_acknowledgments` 持久化并触发 `workerDockSources` 失效，确保顶部/展开面板与底部状态栏读数同源一致。

## 三十三、Tavro Shield「完全隔离」OrbStack / Docker 自动探测与一键启动闭环

### BUG-080：Tavro Shield「完全隔离」无法自动感知本机已安装 OrbStack 及点击启动后按钮消失/状态不刷新

- **状态**：已修复（含审查加固提交，已补齐 P1/P2 回归单测；未推送远端）
- **分类**：Tavro Shield / 完全隔离 / 虚拟环境探测与一键配置闭环
- **现象**：用户本机已安装 `/Applications/OrbStack.app`（及 `~/.orbstack/run/docker.sock`），但 Tavro Shield「完全隔离」弹窗仍提示下载 OrbStack；或点击「启动」后按钮立即消失、弹窗状态不自动刷新，无法一键完成隔离环境配置。
- **根因**：
  1. Electron GUI 进程默认 `PATH` 不包含 `/opt/homebrew/bin`、`/usr/local/bin`、`~/.orbstack/bin` 与 `~/.docker/bin`，`shield-vm-runtime-probe.ts` 仅依赖裸命令名探测 `orbctl` / `docker`，导致已安装软件被误判为未安装。
  2. `launchLocalVmApp` 仅触发 `open -a` 后即返回，未等待虚拟环境就绪并串联镜像构建、代理自动识别与体检；前端 `use-tavro-shield-panel.ts` 缺少弹窗打开、窗口 `focus` / `visibilitychange` 静默刷新与未就绪时的低频温和轮询，`probeHealth` 依赖 `snapshot` 还会导致健康探测后重复触发 `refreshVmRuntime` 覆盖状态。
- **修复方案**：
  - `src/main/security/shield/vm/shield-vm-runtime-probe.ts`：新增 `buildHostEnv()`、`detectVmInstallation()` 与 `ProbeShieldVmRuntimeDeps`，完整探测 `/Applications/OrbStack.app`、`~/Applications/OrbStack.app`、`/Applications/Docker.app`、`~/Applications/Docker.app`、常见 CLI 绝对路径、`~/.orbstack/run/docker.sock`、`/var/run/docker.sock`、`~/.docker/run/docker.sock` 及 `PATH` 兜底，输出清晰三态（未安装 / 已安装未启动 / 已就绪）。
  - `src/main/security/shield/vm/shield-vm-app-launch.ts`、`src/main/ipc/shield.ts`、`src/preload/api/security/shield-bridge.ts`、`src/shared/security/shield-types.ts`、`src/renderer/src/web/preload-api/security/web-shield-api.ts`：新增 `setupShieldVmIsolation` 与 `getShieldVmSetupProgress`，实现「拉起 → 带超时轮询就绪 → 自动构建隔离环境与代理配置及体检」三步闭环，失败或超时返回大白话提示并保留重试能力。
  - `src/renderer/src/components/native-chat/composer/shield/`（`use-tavro-shield-panel.ts`、`use-shield-auto-actions.ts`、`TavroShieldBlockedCard.tsx`、`TavroShieldPopover.tsx`、`shield-panel-api-dispatch.ts`、`shield-panel-types.ts`）与 `en.json` / `zh.json`：增加去重防抖的弹窗打开、`focus` / `visibilitychange` 静默刷新与低频轮询（卸载/就绪立即清理），展示 1/3 → 2/3 → 3/3 分步进度并在失败时保留重试按钮；使用 `snapshotRef` 稳定 `probeHealth` 引用避免刷新覆盖；全部面向用户文案使用大白话。
- **审查加固（第二轮）**：
  - 恢复进度轮询（P1-1）：弹窗重开/重建同步到 `active` 进度时，按 350ms 自动恢复轮询；轮询/同步收到非 `active` 帧（完成、失败或回退 `idle`）立即结束 loading、停止轮询并刷新面板，不再忽略。
  - 重试竞态（P1-2）：前端用 `pollGenRef` 代际 + `shownRunIdRef` 作废在途旧响应，主进程进度带 `runId` 且 `getShieldVmSetupProgress()` 始终返回帧（空闲为 `runId: 'idle'` 的空帧），旧 `failed`/迟到 `progress` 不会覆盖新一次重试。
  - 后台轮询（P1-3）：`use-shield-vm-runtime-polling.ts` 接入共享窗口可见态与 `document.visibilityState`，隐藏时清除 3.5s 定时器、不再 IPC 探测；回到 `visible` 且弹窗仍开、未就绪时自动补一次刷新并恢复轮询。
  - 错误文案（P2-1）：`toPlainShieldUiError` 统一把原始 `err.message` / IPC 报错映射成中文大白话，详细技术信息只写 `console.warn`，不进 UI。
  - 运行时来源（P2-2）：`probeShieldVmRuntime` 以实际提供服务的 daemon 决定 `installedAppName`，双装 OrbStack（未启）+ Docker（已启）时准确标记为 Docker，colima 不误标。
- **回归测试**：
  - `shield-vm-runtime-probe.test.ts`（9/9 通过）：覆盖三态探测、Electron 空 `PATH`、常见路径探测，以及双装 OrbStack 未启 + Docker 已启标记 Docker、colima 无 appName、orbstack 运行标记 OrbStack。
  - `shield-vm-app-launch.test.ts`（5/5 通过）：覆盖一键启动到就绪闭环、超时/权限失败大白话提示、未安装兜底，以及进行中进度带 `runId` + 并发调用共享同一 Promise + 重置后为空闲帧。
  - `shield-vm-setup-progress.test.ts`（5/5 通过）：覆盖进度帧状态机（active 保留、终态结束 loading、idle 归零、不同 runId 的迟到 active 忽略、失败文案映射、pending 帧）。
  - `TavroShieldPopover.test.tsx`（18/18 通过）：覆盖分步进度条、失败保留重试按钮、`focus` / `visibilitychange` 自动刷新与卸载清理定时器。
  - `TavroShieldVmSetupRecovery.test.tsx`（5/5 通过）：覆盖重开后恢复 active 轮询并在终态退出 loading、失败重试丢弃旧轮询迟到响应无闪回、并发点击只触发一次、前端 catch 不透出英文/IPC 报错、document 隐藏时停止 3.5s 轮询并在 visible 后恢复。
- **重构注意事项**：`probeShieldVmRuntime` 测试中若仅 mock CLI 执行函数，必须显式传入 `checkAccess` 与 `envPath: ''`，避免读取真实宿主机器的 `/Applications/OrbStack.app`；面向用户的提示语严禁暴露内部工程术语。

## 三十四、Tavro Shield「完全隔离」容器网络与体检（Shield VM Isolation Egress）

### BUG-081：开启 Tavro Shield「完全隔离」后完全断网、无法与 AI 交互

- **状态**：已修复并实机验证
- **分类**：Tavro Shield 完全隔离 / 隔离容器网络 / DNS / 出口体检
- **现象**：用户在盾牌面板选择「完全隔离」（`isolationTier: 'vm-isolation'`）后启动 Agent 会话，沙箱内完全没有网络，AI 请求全部失败；而面板体检与出口探测仍显示正常（绿灯），直到运行期才暴露断网。
- **根因**（`file:line` 为修复前位置）：
  1. **隔离容器内 DNS 解析器指向回环地址**：`src/main/security/shield/vm/shield-vm-net-sidecar.ts:13,166` 把容器 `/etc/resolv.conf` 写成 `nameserver 127.0.0.1`。sing-box 的 `hijack-dns` 只捕获经 `tun0` 入站的 53 端口流量，回环上的 127.0.0.1:53 不会进入 `tun0`，内核直接返回 `ECONNREFUSED`，容器内所有域名解析失败。
  2. **sing-box 代理自举解析循环**：`shield-vm-net-sidecar.ts:14-42` 的 `buildTunConfig()` 只有 `route.rules/final`，缺少 `route.default_domain_resolver`。DoH 上游经 `detour: 'managed'` 的 HTTP 代理出站，该代理需要解析自身 server 域名时又回到同一个被劫持的 DNS，形成解析循环；即便 DNS 进入 `tun0` 也全部超时。
  3. **stdio 桥丢掉了受管监听端口的一次性鉴权凭据**：`shield-vm-net-sidecar.ts:179-182` 只把 `endpoint` 的 `port` 传给 `attachProxy`，网关容器里的 `guestBridge`（`shield-vm-proxy.ts:6-34`）原样转发字节、不携带 `Proxy-Authorization`；而宿主 `withAccountListener`（`network-listeners.ts:110-128`）要求 `Basic` 凭据，所有 CONNECT 被 `407 Proxy Proxy Authentication Required` 拒绝，隔离容器完全无出口。
  4. **体检只查宿主、不查沙箱**：`shield-health-probe.ts:96-133` 的 `killSwitchReady` 只由宿主 `probeTcpProxyEndpoint(nodeUrl)` 与 `vmRuntime.available` 决定，从未在隔离网络命名空间内实测「解析域名 + 连通 AI 出口」，所以链路断了仍显示绿灯。
- **修复方案**：
  - `shield-vm-net-sidecar.ts`：把容器解析器改为 TUN 网关地址 `172.19.0.2`（`resolver`），使 53 端口 DNS 进入 `tun0` 被 `hijack-dns` 捕获；`buildTunConfig()` 增加 `route.default_domain_resolver: 'remote'` 消除自举解析循环；sidecar 容器本身也挂载同一 `/etc/resolv.conf`（只读）。
  - 新增 `src/main/security/shield/vm/shield-vm-bridge-proxy.ts`：`endpointAuthorization()` 从凭据型 `endpoint` 提取 `Basic` 凭据；`authorizedBridgeProxy` 在隔离命名空间内起一个本地 HTTP 代理（`127.0.0.1:8124`），在 CONNECT 请求上补 `Proxy-Authorization` 后经 stdio 桥（`127.0.0.1:8123`）转发到宿主唯一的受管监听端口。sing-box `outbounds.managed` 指向该本地代理，隔离容器唯一出口就是带鉴权的受管监听。
  - 新增 `src/main/security/shield/vm/shield-vm-egress-probe.ts`：`egressProbe` 在隔离命名空间内校验 `tun0`、`/etc/resolv.conf ro`、`dns.resolve4(target)` 与 `https.get('https://'+target)`；`withProbeProxyListener()` 起一个与真实会话同构的「Basic 鉴权 → 上游 CONNECT」临时监听；`runSandboxEgressProbe()` 通过 `docker exec` 进 sidecar 共享网络命名空间执行真实探测。
  - `shield-vm-net-sidecar.ts` 的 `buildSidecarArgs(name, hostname, endpoint, resolvConf?)` 支持挂载只读 `resolv.conf`；新增 `probeSandboxEgress(host, hostname, endpoint, target)` 起真实 sidecar 并执行上述探测，失败即返回 `{ ok: false, reason }`。
  - `shield-health-probe.ts`：在 `vm` 档且节点 TCP 可达时，用 `withProbeProxyListener(upstream, endpoint => probeSandboxEgress(...))` 真实探测沙箱内 DNS+HTTPS，`killSwitchReady` 仅当沙箱探测通过才为真，否则写入大白话 `lastBlockedReason`（「隔离环境内无法访问 AI 服务」/「隔离环境尚未就绪，无法确认能正常上网」）；`getManagedNetworkIfConfigured()` 缺失时同样 fail-closed。
  - `shield-session-launch.ts`：导出 `buildRouteFromStore` 供体检复用（不改变行为）。
  - 新增 `shield-vm-egress-probe.test.ts`（5 项）与 `shield-vm-health-egress.test.ts`（2 项），并更新 `shield-vm-net-sidecar.test.ts`（4 项）断言 TUN 配置、解析器地址与鉴权凭据。
- **实机验证（OrbStack + 本机 FlClash 7890）**：
  - 隔离容器内 `dns.resolve4('api.anthropic.com')` 成功，`https://api.anthropic.com/` 返回 404；`api.openai.com`、`generativelanguage.googleapis.com` 探测同为 `{ ok: true }`。
  - 上游代理断开时 `probeSandboxEgress` 返回 `{ ok: false, reason: '隔离环境内连通性检测未能完成' }`，体检 `killSwitchReady: false`。
  - 隔离容器网络命名空间仅有 `lo` 与 `tun0`（无 `eth0`），直接 `connect(1.1.1.1:443)` 被 `tun0` 捕获、只能经 `managed` 出站，未出现绕过出口。
- **重构注意事项**：
  - 解析器必须是 TUN 网关，不能用回环地址；`route.default_domain_resolver` 不能丢，否则代理自举解析循环会再次断网。
  - 隔离命名空间内任何出口都必须携带宿主受管监听的一次性凭据，不能直连宿主 `127.0.0.1` 端口或 `host.docker.internal`。
  - 体检必须做「沙箱内真实探测」并 fail-closed，不能只看宿主 TCP 探测。
  - 面向用户提示/体检原因保持大白话（如「隔离环境内无法访问 AI 服务」），不暴露内部工程术语。

- **加固（2026-12-23，审查 4 P1 + 3 P2 修复）**：
  - P1-1：凭据彻底移出 `docker run` 参数与容器环境——容器内只保留无鉴权的 `guestBridge`；宿主机另起 `hostBridgeForwarder` 子进程，经其私有环境读入 Basic 凭据后立即 `delete`，在 CONNECT 上注入 `Proxy-Authorization` 再转发到受管监听；`docker inspect` / 容器 env / 进程 argv / 日志均不含凭据。
  - P1-2：宿主侧转发器与探针桥补齐双向 `error`/`close` 销毁、空闲超时、先缓存再解析 CONNECT 头（首包后紧跟分片不丢）、仅在 `listen` 回调后发出 `ready`。
  - P1-3：`egressProbe` 对 `tun0` 做短间隔轮询（总超时 8s）；体检首次启用无 `vm-identity.json` 时按需 `ensureVmIdentity` 生成身份并照常执行真实沙箱探测，不再恒定误报。
  - P1-4：`withProbeProxyListener` 全程追踪并回收 socket/tunnel/AbortController；所有底层英文错误经 `toPlainBlockedReason` 映射为大白话中文，技术细节不进 `lastBlockedReason`。
  - P2-1：`ShieldSettingsStore.probeHealth` 对同一账号做 in-flight 并发去重。
  - P2-2：新增桥接代理/宿主机注入转发器、探针监听器异常清理、`tun0` 轮询、无历史身份首次探测、大白话映射、体检去重的真实单测。

## 三十五、Tavro Shield「完全隔离」开启后真实发消息仍被拦住 / 隔离环境缺少 Agent CLI（BUG-082）

### BUG-082：开启 Tavro Shield「完全隔离」后实际聊天仍发不出去消息

- **状态**：已修复并实机端到端验证
- **分类**：Tavro Shield 完全隔离 / 真实消息发送链路 / 镜像供给
- **现象**：用户更新到 `1.4.217-local.1797958472860.7b55b71fe77e`（已含 BUG-080 / BUG-081）并重启后，在桌面端开启「完全隔离」发消息依然失败；上一轮单测与隔离容器内 `curl` 体检均通过，但真实聊天发不出去。
- **实机日志证据**（`~/Library/Application Support/Tavro/logs/main.trace.ndjson`）：
  - `2026-12-22T20:21:50Z`、`2026-12-23T09:57:07Z` 的 `agentSession.provider-start` 均记录 `TavroShieldBlockedError: DNS 防泄漏检查未通过。系统 DNS 仍指向路由器或运营商 [SHIELD_DNS_LEAK]`；本机 `scutil --dns` 解析器为 `fe80::…%en0, 2400:3200::1, 192.168.1.1, 192.168.0.1`，`checkSystemDns()` 返回 `warn`。
  - 本机 `checkGlobalIpv6()` 同样返回 `warn`（3 个公网 IPv6）。
  - 镜像 `tavro-shield:3.5.0`（本机 2026-12-22 23:21 构建）`docker image history` 只有两层 RUN，缺 `locales` 与 `npm install` 层；容器内 `command -v claude codex agy` 三者全部缺失，`claude` / `codex` 无法执行；`agy` 根本没有出现在 Dockerfile 里。
- **根因**：
  1. **启动门禁与体检口径不一致，宿主 DNS/IPv6 被错误地当成完全隔离的启动门槛**：`src/main/security/shield/shield-launch.ts:69-83` 在 `vm-isolation` 下仍由 `probeShieldExit()` 的宿主 `checkSystemDns()` / `checkGlobalIpv6()` 判定 `SHIELD_DNS_LEAK` / `SHIELD_IPV6_LEAK`。但完全隔离沙箱里没有宿主网卡（只有 `lo` + `tun0`），宿主解析器和公网 IPv6 根本进不了容器，真正该验的是沙箱内 TUN 出口。BUG-081 只改了体检（`shield-health-probe.ts` 的沙箱探测通过后 `dnsLeak/ipv6Leak` 归零），没改启动门禁，于是「面板绿灯、发消息仍被拦」。
  2. **镜像没有按当前配方重建，Agent CLI 缺失**：`probeShieldVmRuntime`（`shield-vm-runtime-probe.ts:166`）只检查镜像是否存在（`docker image inspect --format {{.Id}}`），旧/残缺镜像也算 `available`，`bootstrapShieldVm` 不会重建；容器里没有 `claude` / `codex`，`docker exec` 直接「executable file not found」。
  3. **完全隔离镜像压根没装 Antigravity CLI（`agy`）**：用户 Shield 绑定的是 `antigravity`（`shield-settings.json:19`），Antigravity 聊天走 `agy acp`，而 `shieldDockerfile` 只装了 OpenAI Codex 与 Claude Code，`docker exec … agy …` 必然找不到可执行文件。
- **修复方案**：
  - `src/main/security/shield/shield-launch.ts`：`vm-isolation` 启动时跳过宿主 `dns`/`ipv6` 两个门禁（仍保留出口可达性、出口漂移与时区校验）；标准隐私档行为不变。
  - `src/main/security/shield/vm/shield-vm-runtime-probe.ts`：新增 `imageRecipe`（`shield-image-4`）与 `LABEL tavro.shield.recipe` 标签；`probeShieldVmRuntime` 要求镜像带当前配方标签才算 `available`，旧镜像/缺 CLI 镜像判为未就绪。镜像配方新增按 `dpkg --print-architecture` 选择 `linux-arm64` / `linux-x64` 的 `agy` 1.6.2 安装（`sha512sum -c -` 校验后解出 `antigravity` 并安装到 `/usr/local/bin/agy`）。
  - `src/main/security/shield/vm/shield-vm-orchestrator.ts`：`ensureShieldVmReady` 在引擎运行但镜像未就绪（缺失或配方过旧）时先 `bootstrapShieldVm()` 重建一次再继续，避免带着半成品镜像发消息失败。
- **回归测试**：
  - `shield-vm-launch.test.ts`：新增「`vm-isolation` 启动不因宿主 DNS/IPv6 告警被拦」用例（把 `probeShieldExit` 的 `dns/ipv6` mock 成 `warn` 仍能启动；回退 `shield-launch.ts` 该用例即失败）；新增「镜像打配方标签并安装 Linux Antigravity CLI」断言。
  - `shield-vm-runtime-probe.test.ts`：新增「镜像存在但没有当前配方标签（缺 CLI）判为未就绪」用例，并同步更新 mock 返回值。
- **实机端到端验证（本机 OrbStack + FlClash 127.0.0.1:7890）**：
  - 真实 `bootstrapShieldVm()` 重建镜像成功（证据 `rebuild-verify.txt` 记录约 127 秒），`docker image inspect` 配方标签为 `shield-image-4`；容器内 `claude 2.1.63`、`codex-cli 0.110.0`、`agy 1.6.2` 均可执行。
  - 用真实 `NetworkService.withShieldSession({ isolationTier: 'vm-isolation', … })` 走 `withShieldLaunch` 启动（真实 socks5 节点、真实隔离 sidecar、真实账号 profile）：修复前会抛 `SHIELD_DNS_LEAK`，修复后 `LAUNCH OK`；隔离容器内 `claude --version`、`codex --version`、`agy --version` 成功；容器内 `https://api.anthropic.com/` 经 TUN 返回 `404`，`https://turborouter.net` 经 TUN 可达（当前该中转站返回「TurboRouter is asleep」页面，属上游状态，与隔离无关）；`agy acp` 在隔离容器内能启动。
- **重构注意事项**：
  - 完全隔离的防泄漏验证必须在沙箱内做（TUN + 受管鉴权桥），宿主 DNS/IPv6 只适用于标准隐私档；不要在 `vm-isolation` 上重新加回宿主 DNS/IPv6 启动门禁。
  - 镜像配方变更时同步递增 `imageRecipe`；`bootstrapShieldVm` 的入口依赖配方标签判定，不可退回只看镜像 ID。
  - 新增/变更镜像里的 CLI 安装时保持版本与 sha512 固定，使用 `dpkg --print-architecture` 选择架构以兼容旧版 Docker builder（无 `TARGETARCH`）。
  - 审查加固：`bootstrapShieldVm` / `ensureShieldVmReady` 单飞并带测试重置钩子；重建进度同步到一键配置状态、失败原因大白话不吞错且最多重建一次；`agy` 下载加 `--proto '=https' --tlsv1.2` 与 root 所有安装；镜像检查合并为单次 `docker image inspect`（缺 ID 或配方不符即未就绪）。

## 三十六、Tavro Shield「标准防护」开启后发消息仍被 DNS 警告拦截（BUG-083）

### BUG-083：标准防护下体检显示正常，但发消息仍被宿主 DNS/IPv6 告警拒绝

- **状态**：已修复并完成本地实机启动验证
- **分类**：Tavro Shield 标准防护 / 启动门禁 / 体检口径一致性
- **现象**：用户更新到 `1.4.218-local.1797995355413.e923455a16b7`（含 BUG-080~082）后，在 2026-12-23 13:58–14:00 反复发送「现在」和反馈「不行，我开 tavro shield 后，还是无法使用，不能发出去消息」。主进程在 `13:59:02.549` 记录 `TavroShieldBlockedError: DNS 防泄漏检查未通过。系统 DNS 仍指向路由器或运营商 [SHIELD_DNS_LEAK]`（`~/Library/Application Support/Tavro/logs/main.trace.ndjson:7597`）；当时 `scutil --dns` 解析器为 `fe80::…%en0, 2400:3200::1, 192.168.1.1, 192.168.0.1`，`checkSystemDns()` 返回 `warn`，`ifconfig` 也有公网 IPv6。
- **根因**：
  1. **标准档启动门禁把 `warn` 当成阻断性泄漏**：`src/main/security/shield/shield-launch.ts:78,84` 对非 `vm-isolation` 使用 `result.dns.status !== 'ok'` / `result.ipv6.status !== 'ok'`，而 macOS 系统代理下 `checkSystemDns()` 与 `checkGlobalIpv6()` 对路由器 DNS、物理网卡公网 IPv6 返回的是 `warn`（仅建议开启 TUN/DNS 劫持，并非会话流量实际泄漏）。BUG-071 在 `shield-health-probe.ts:252-253` 已把这些 `warn` 在 `killSwitchReady` 时降级为不报红，却明确保留了启动侧严格校验，于是面板四灯全绿、真实发送仍被 `SHIELD_DNS_LEAK` 拦下。
  2. **发送链路归属**：13:58:37 起已进入 Antigravity Structured Chat（`ce1a36cd-2b67-45c3-8433-587152f5992f`），启动走 `src/main/acp/session/acp-structured-acquire.ts:105` → `prepareShieldLaunch` → `NetworkService.withShieldSession` → `withShieldLaunch`；渲染进程 `Composer` 没有 `shieldState.blocked` 置灰门禁。10 条「现在」在 `13:58:37/13:59:02` 的 `submissions` 里已入库，被主进程启动门禁拒绝后只留下 `restartFailed`（`ownerVerdict: exited`），原始 `SHIELD_DNS_LEAK` 只出现在主进程 trace，前端看起来就是「发不出去」。
  3. **配置时序证据**：`profiles/local-default/shield-settings.json` 的 APFS 创建/修改时间均为 `13:59:08.639`，文件内容为 `enabled: false, isolationTier: "off"`（`killSwitchEnabled: true`，节点 `127.0.0.1:7890`，绑定 `antigravity/default`）。该文件在 13:59:08 才首次生成，晚于失败时刻 6 秒，因此无法用当前 off 配置解释 13:59:02 的失败；13:59:02 的失败由当时内存中的标准档（隐私盾）启动路径触发。`docker ps -a` 在 14:00 后仅有 10:21 退出的 `thirsty_satoshi`，证明当时不是 VM 完全隔离档。
- **修复方案**：
  - `src/main/security/shield/shield-launch.ts`：新增 `hostLeakBlocked = !vm && !policy.killSwitchEnabled`；非 VM 且 kill switch 已启用时，DNS/IPv6 只有 `status === 'error'` 才抛 `SHIELD_DNS_LEAK` / `SHIELD_IPV6_LEAK`，`warn` 与体检口径一致不再拦发送；未启用 kill switch 时 `warn` 仍阻断（fail-closed）；`status === 'error'` 任何情况都阻断；`result.ok` 的出口漂移、上游不可达等仍照旧阻断。
- **回归测试**：
  - `src/main/security/shield/__tests__/shield-exit.test.ts`：新增 kill switch 开启时 `warn/warn` 通过启动的用例；新增 `SHIELD_DNS_LEAK` / `SHIELD_IPV6_LEAK` 分别在 `error` 以及无 kill switch 的 `warn` 下仍断开的用例（共 12 条通过）。
- **本地实机启动验证**：
  - 真实宿主 `withShieldLaunch({ tier:'privacy-shield', killSwitchEnabled:true, driftGuardEnabled:true, route: socks5 127.0.0.1:7890, provider:'antigravity' })`：修复前抛 `SHIELD_DNS_LEAK`；修复后返回监听回调 `LISTENER OK socks5h://127.0.0.1:7890` 并得到 `RESULT ok`。同一宿主改为 `killSwitchEnabled:false` 后仍返回 `ERR SHIELD_DNS_LEAK`，确认不是无条件放行。
- **重构注意事项**：体检与启动门禁必须同口径；标准档 kill switch 已把进程出口锁到受管监听和代理时，宿主 DNS/IPv6 `warn` 是建议性提示，不能阻断发消息；`error` 与无 kill switch 的 `warn` 仍必须阻断，禁止简单删掉整段校验。

## 三十七、Tavro Shield「完全隔离」开启后未同步已登录账号态导致报「尚未登录」（BUG-084）

### BUG-084：勾选开启「完全隔离」后直接发消息报「Antigravity 尚未登录」并卡在已排队队列

- **状态**：已修复并完成本地实机（OrbStack + 真实 `tavro-shield:3.5.0` 镜像）隔离容器内登录态验证
- **分类**：Tavro Shield 完全隔离 / 隔离账号凭据同步 / 会话启动体验
- **现象**：用户在宿主机已登录 Antigravity（或 Claude / Codex），在右侧网络面板勾选开启「完全隔离（独立虚拟环境）」后直接发「你好」，立即报错 `Antigravity 尚未登录`、`您的消息未发送`（会话停在已排队队列）。
- **根因**：
  1. **隔离账号目录在宿主机侧是空的**：`prepareShieldLaunch`（`src/main/security/shield/shield-session-launch.ts:118-125`）为 `vm-isolation` 创建 `shield-profiles/<agent>/<accountKey>`，`withShieldVm` 把这个目录整体 bind 到容器 `/shield-profile`，容器内 `HOME=/shield-profile`。启动链从未把宿主机**当前激活账号**的登录凭据带进该目录，因此容器里 `agy` / `claude` / `codex` 找不到任何登录态，只能回 `尚未登录`（上一轮报告已记录：空隔离账号目录「需用户重新登录」，但用户期望的是与宿主机已登录态一致）。
  2. **各 agent 实际读取的凭据路径不同**：`agy` 从 `<HOME>/.gemini/antigravity-cli/antigravity-oauth-token`（及 `settings.json`）读取登录，而不是 `ANTIGRAVITY_HOME`；Claude 读取 `<CLAUDE_CONFIG_DIR>/.credentials.json`（macOS 默认存在 Keychain，`Claude Code-credentials` 服务名，无文件）；Codex 读取 `<CODEX_HOME>/auth.json`。只设环境变量无法让容器内看到登录态。
- **修复方案**：
  - 新增 `src/main/security/shield/vm/shield-vm-credential-sync.ts`：`syncShieldVmCredentials(agent, profileDir)` 只复制**当前激活账号**的最小认证文件，绝不复制其他账号或宿主机无关文件（源缺失时写入 `skipped`，目标目录权限 0700、凭据文件 0600）。
    - **Antigravity**：复制 `~/.gemini/antigravity-cli/antigravity-oauth-token`、`antigravity-oauth-token-unified`（存在时）、`antigravity-oauth-token-unified-session`、`antigravity-cli/settings.json` 与 `~/.gemini/settings.json` 到 `<profile>/.gemini/...`；容器内 `HOME=/shield-profile`，`agy` 直接按此路径读取。
    - **Claude**：复制当前源账号的 `.credentials.json` 与 `.claude.json` 到 `<profile>/`；若宿主机没有 `.credentials.json` 文件，则从 macOS Keychain 的 `Claude Code-credentials` 读出并写成 `<profile>/.credentials.json`。
    - **Codex**：只复制当前源账号的 `auth.json` 到 `<profile>/`（不复制 `config.toml`：宿主机配置带 `service_tier = "default"` 等应用侧设置会被 Codex CLI 拒绝）。
  - `src/main/security/shield/vm/shield-vm-orchestrator.ts`：`withShieldVm` 在 `buildVmRunArgs` 之后、`withSidecar` 之前调用 `syncShieldVmCredentials(launch.provider, profile)`（失败不阻断，由容器内 agent 自行提示登录）。这样首次开启隔离后的对话启动前就已同步。
- **回归测试**：
  - `src/main/security/shield/__tests__/shield-vm-credential-sync.test.ts`：用例 1 断言 antigravity 只复制当前激活账号的 token/settings 三个目标、不复制无关 `.gemini/other-account.json`；用例 2 断言 codex 的 `auth.json` 与 claude 的 `.credentials.json` 被复制到隔离 profile。
- **实机端到端验证（本机 OrbStack + 真实 `tavro-shield:3.5.0` 镜像）**：
  - 用 `syncShieldVmCredentials('antigravity', profileDir)` 对默认宿主 `~/.gemini` 同步后，按 `withShieldVm` 等价参数（`--read-only`、`--cap-drop=ALL`、`--user uid:gid`、`-v profile:/shield-profile`、`HOME=/shield-profile`）现实启动隔离容器：`/shield-profile/.gemini/antigravity-cli/antigravity-oauth-token` 存在且为 0600；容器内 `agy --version` 输出 `1.6.2`；`agy models` 实际返回模型列表（`gemini-4-neon-*`、`claude-opus-*` 等），`EXIT=0`，不再报未登录。
  - Codex：仅同步 `auth.json` 后在隔离容器内执行 `codex exec --skip-git-repo-check "say OK"`，正常进入模型会话并输出 session id，未触发登录拒绝；不复制 `config.toml` 避免 `service_tier = "default"` 导致容器内 Codex 配置解析失败。
  - Claude：为验证凭据写入路径，用宿主 Keychain 读取并写入隔离 profile；因宿主机 `Claude Code-credentials` 项内的 `accessToken`/`refreshToken` 为空（`expiresAt=0`，mtime 自 2026-11-22 起未变），宿主自身 `claude -p` 同样返回 `Not logged in · Please run /login`；隔离容器内行为与宿主一致，属宿主登录态已过期，不是同步失败。
- **其它同轮相关修复（同属用户反馈的盾牌与网络面板体验）**：
  - 点击输入框左下角盾牌（`TavroShieldChip`）不再静默只展开右侧网络栏，而是弹出 `TavroShieldGuide` 快捷引导弹窗（状态/出口摘要、透明观测 vs 完全隔离卡片、未就绪时配置提示、以及「查看实时网络流量与连接」入口）；点击该入口后才关闭弹窗并切换 `setRightSidebarTab('network')` + `setRightSidebarOpen(true)`。
  - `shield-panel-backend-adapter` 在 `tier === 'container' && vmRuntime.available` 时把 `proxyConnected` 与 `killSwitch` 检查按就绪判定为正常，避免就绪隔离仍亮黄色告警；`deriveShieldChipState` 保持 `off` / 过期 / 阻断判定不变。
  - `network-telemetry.ts` 过滤纯 IPv4/IPv6 字面量连接（`isBareAddressDomain`，如 `1.1.1.1`、`8.8.8.8`、`172.217.*`），「最新连接」只展示域名连接；`network-monitor.test.ts` 新增用例。
  - `NetworkEgressCard` 开启后副标题从矛盾的「下次对话生效」改为「已开启，当前及后续对话均在独立隔离环境中运行」；`NetworkMonitorPanel.test.tsx` 同步断言。
- 隔离源账号解析：`prepareShieldLaunch` 把 `accountKey`（恰好是 Claude/Codex 解析后的 `CLAUDE_CONFIG_DIR`/`CODEX_HOME` 绝对路径时）记为 `credentialHome`，经 `ShieldRequest` → `ShieldLaunch` 传到 `withShieldVm` 作为 `sourceHome`；同步的永远是当前激活账号而不是默认 `~/.claude` / `~/.codex`。
- **重构注意事项**：
  - 只同步当前激活账号的最小认证文件（`antigravity-oauth-token`、`.credentials.json`、`auth.json` 等），不要复制整个 `~/.gemini`、`~/.claude`、`~/.codex` 或其他账号目录；同步在 `withShieldVm` 每次启动前刷新，保证宿主机登录态变化能带到下一次隔离会话。
  - 隔离环境 `HOME` 为 `/shield-profile`，`GEMINI_HOME`/`CLAUDE_CONFIG_DIR`/`CODEX_HOME` 不随 `buildVmExecCommand` 透传，凭据必须落在 `/shield-profile` 对应默认路径下。
  - 凭据文件以 0600 写入，目标目录 0700；`withShieldVm` 中同步失败不得阻断启动，由容器内 agent 自行给登录提示。

## 三十八、Tavro Shield 快捷引导弹窗缺少关闭按钮、遮挡主界面无法操作（BUG-085）

### BUG-085：点开盾牌快捷引导弹窗后没有关闭按钮，弹窗挡住输入框和按钮点不了

- **状态**：已修复并完成本地实机（隐藏 Electron + CDP）交互验证
- **分类**：Tavro Shield 快捷引导弹窗 / 关闭路径 / 点击遮挡
- **现象**：用户在 `1.4.221` 反馈「防护弹窗来一个关闭按钮，不然我的都按不了」。点击输入框左下角盾牌弹出「网络与隔离」快捷引导弹窗（`TavroShieldGuide`）后，标题栏右上角只有状态标签，没有可见的关闭按钮；弹窗浮在输入框与发送按钮上方，想关掉只能靠点外面或按 Esc 或再点一次盾牌，用户不知道也不容易脱离。
- **根因**：
  1. **快捷引导弹窗从没有关闭控件**：`TavroShieldGuide` 头部只有标题和状态胶囊，没有 × 按钮；`TavroShieldPopover`（完整盾牌面板）同样没有关闭按钮。用户没有一条看得见、点得到的关闭路径。
  2. **同一体系的弹窗缺少显式关闭**：`ClaudeLeakProtectionChip` 的防护弹窗只有「重新检测」按钮；`DshPurgeChip` 的清理弹窗头部也只有复制按钮，都没有 ×。
  3. **盾牌按钮与弹窗的点击边界没隔离**：`TavroShieldChip` 的 `PopoverContent` 没把盾牌触发器本身排除在「点外部关闭」之外，也没给弹窗加 `max-w-[calc(100vw-2rem)]` 约束；在小窗口下弹窗可能撑出可视区。此前 `1.4.221` 刚把盾牌的「静默开右栏」改成快捷引导弹窗，同时保留了 Radix 的默认外部点击与 Esc 关闭，但用户最直觉的「点 × 关掉」路径完全缺失。
- **修复方案**：
  - `src/renderer/src/components/native-chat/composer/shield/TavroShieldGuide.tsx`：头部改为「标题 + 状态胶囊 + 副标题」左列、右上角独立 `×` 按钮；使用现有图标库 `X`，`size="icon-xs"` 且 `size-7`（约 32×32 热区，≥28×28），带 `aria-label`/`title`（`common.close`，中文「关闭」）和 hover 背景反馈。
  - `src/renderer/src/components/native-chat/composer/shield/TavroShieldChip.tsx`：向 `TavroShieldGuide` 传 `onClose={() => setOpen(false)}`；给盾牌按钮挂 `chipRef`，`onPointerDownOutside` 命中盾牌本身时 `preventDefault()`，确保再点盾牌走 toggle 收起而不是「先关再开」；弹窗加 `max-w-[calc(100vw-2rem)]`。
  - `src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.tsx`：头部抽到 `TavroShieldPopoverHeader.tsx`（原文件已达 max-lines 400 上限），新增可选 `onClose` 时在刷新/复制诊断按钮右侧渲染同样的 `×`（`shield-popover-close-btn`）。
  - `src/renderer/src/components/native-chat/composer/controls/ClaudeLeakProtectionChip.tsx`：防护弹窗头部「重新检测」右侧补 `×`（`claude-leak-close-btn`），点击 `setOpen(false)`。
  - `src/renderer/src/components/native-chat/composer/controls/DshPurgeChip.tsx`：清理弹窗头部补 `×`（`dsh-purge-close-btn`），点击 `setOpen(false)`。
  - 全部沿用 `common.close` 既有中英文文案与现有 `Button`/`X` 规范，没有新增内部工程术语。
- **回归测试**：
  - `src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.test.tsx` 新增两条：一条覆盖 `×` 点击关闭且无残留 popover 节点/定位包装层、点外部关闭、Esc 关闭、再点盾牌 toggle 关闭（`aria-expanded=false`）；另一条断言 `TavroShieldPopover` 传入 `onClose` 时渲染 `shield-popover-close-btn` 并触发回调。原有 18 条全部保留。
  - `tests/tools/shield-popover-rendered/run.mjs`：隐藏 Electron + CDP 实机测试扩为 10 项断言——打开弹窗后 `×` 可见、`aria-label/title` 为「关闭」、实测按钮盒 ≥28×28 且在弹窗内；点 `×` 后弹窗节点为 0、Radix 定位包装层为 0、主界面坐标可命中；点外部、Esc、再点盾牌 toggle 均关闭且能再次打开；CTA 打开网络面板行为不变；全程 `pageerror` 为空。
- **实机验证（隐藏 Electron + CDP）**：
  - `env -u ELECTRON_RUN_AS_NODE TAVRO_BACKGROUND_LAUNCH=1 node tests/tools/shield-popover-rendered/run.mjs` 全部断言通过；截图 `docs/reports/assets/shield-popover-close-btn/01-shield-popover-close-button.png`（弹窗右上角 × 清晰可见、无截断）、`02-after-close-button-click.png`（点 × 后弹窗彻底消失、主界面可见）、`03-network-panel-opened.png`（CTA 打开右侧网络面板）；断言明细 `report.json`。
  - 门禁：`pnpm tc:node` 退出 0、`pnpm tc:web` 退出 0；改动文件 `oxlint --deny-warnings` 0 错 0 警、`oxfmt --check` 通过；相关 Vitest 3 文件 28/28（含 `TavroShieldPopover` 20 条、`TavroShieldVmSetupRecovery` 5 条、`NativeChatComposerActions` 3 条）；`workbench-render-smoke.test.tsx` 4/4。
- **重构注意事项**：
  - 所有防护/安全浮层（盾牌快捷引导、完整盾牌面板、防泄漏、DSH 清理）都必须同时保留 `×` 按钮、点外部关闭、Esc 关闭与触发器 toggle 四条关闭路径；新增同类浮层时在 `PopoverContent` 上给触发器加 ref 并排除其 `onPointerDownOutside`，不要只依赖外部点击。
  - `×` 按钮须保持 `size-7` 以上热区（≥28×28）与 `aria-label`/`title`；不要再把按钮缩到图标本身大小。
  - 浮层标题栏不要放回让宽度撑出视口的布局，内容宽度固定时务必带 `max-w-[calc(100vw-2rem)]`。
  - `TavroShieldPopover.tsx` 已接近 max-lines 预算，继续加内容前先拆子组件（头部已拆到 `TavroShieldPopoverHeader.tsx`）。

## 三十九、1.4.224 重启后提供商不显示、顶栏右侧边栏按钮点不了（BUG-086 / BUG-087）

### BUG-086：重启后聊天输入框和网络面板里的提供商整行消失

- **状态**：提供商名称显示已修复。全 0 快照回退显示全部未联网智能体已撤回：谁都没联网时只展示空态提示，已联网的才出现在列表里。截图 `docs/reports/assets/fix-14224-providers-and-sidebar-btn/03-settings-providers.png`。
- **分类**：模型选择触发器 / 网络面板提供商列表
- **现象**：升级到 `1.4.224` 并重启后，用户看到「提供商没有显示」。聊天输入框里模型名和思考等级还在，提供商名称被收成仅供读屏的隐藏文字。右侧网络面板在进程刚启动、流量计数还是 0 时，把全部提供商滤掉，只剩一句「还没有智能体联网」。设置里的「AI 提供商账户」和左下角「切换账号」在已有账号时仍会列出提供商，这两处没有被这次改动清空。
- **根因**：
  1. `NativeChatPickerTrigger` 把 `sourceLabel`（提供商）放进 `sr-only`，按钮高度又被锁成单行，提供商画不出来。
  2. `05cec35a4` 的 `agentShowsNetworkActivity` 只认大于 0 的字节、次数、拦截和直连。连接记录若 `count` 还是 0、`NaN` 或还没写入字节，对应提供商会消失。全员都还没联网时列表为空是预期空态。`6b270c959` 在全 0 快照时把全部未联网智能体放了回来，和「没联网的不用显示」相反，这一回退已撤回。
- **修复方案**：
  - 模型名和思考等级保持同一行，提供商名称显示在这一行下方（`data-model-trigger-provider`）。读屏用的「提供商 · 思考等级」全文仍留在 `data-model-trigger-detail`。
  - `selectVisibleNetworkAgents`：只保留已经有流量、请求、拦截、直连，或已经有一条连接记录的智能体。全 0 且没有任何连接记录时返回空列表，面板展示「当前还没有智能体产生联网活动」。不要在全员未联网时把列表回退成全部提供商。连接记录的次数还是 0 或 `NaN` 时，仍显示这一条对应的提供商，非数字次数按 0 累加。
- **回归测试**：`NativeChatPickerTrigger.test.tsx` 断言提供商在模型行下方且不是 `sr-only`，模型名行带 `min-w-0 max-w-full`，长名称不会把思考等级和闪电图标挤出按钮。`NetworkMonitorPanel.test.tsx` 覆盖全 0 快照为空列表并出现空态、零计数连接仍显示对应提供商、已有流量时继续隐藏空闲提供商。`T3AgentProvidersPanel.test.tsx` 覆盖选中原本藏在「其他提供商」里的 Grok 后只出现一行，计数与下方列表同步。
- **重构注意事项**：
  - 不要再把提供商名称只留给读屏。模型与思考等级同一行，提供商在下一行。
  - 网络面板只显示已经产生联网活动的智能体。全部未联网时展示空态，不要用全 0 快照把未联网智能体整表放回来。
  - 设置里选中「其他提供商」中的某一项时，它只留在上方列表，下方列表和计数都要去掉这一项。
  - squeeze 态不要把模型选择按钮锁成单行高度 `1.875rem`，否则会裁切下面的提供商名称。

### BUG-087：工作区顶栏右上角右侧边栏按钮点击没有反应

- **状态**：已修复。2026-12-24 本机 Electron 点击顶栏「切换右侧边栏」：`elementFromPoint` 命中按钮，`pointer-events` 为 `auto`，点击后 `rightSidebarOpen` 从 false 变为 true，再点关闭按钮回到 false。截图 `docs/reports/assets/fix-14224-providers-and-sidebar-btn/01-right-sidebar-closed.png`、`02-right-sidebar-open.png`。
- **分类**：顶栏 / 右侧边栏开关 / 点击命中
- **现象**：工作区（以及新建工作区）顶栏右上角的右侧边栏按钮（竖栏图标）看得到，点下去侧栏不展开。Bot 页、普通页面走标题栏里的同一按钮时，按钮本身带 `no-drag`，不走这条浮层。
- **根因**：`165e13e75` 把重启提示和右侧边栏按钮放进同一个绝对定位槽，并给槽加了 `pointer-events-none`，免得挡住标签页。重启提示卡片自己加了 `pointer-events-auto`，右侧边栏按钮没有加，点击穿过按钮落到下面的页面。
- **修复方案**：`RightSidebarToggle` 的按钮加上 `pointer-events-auto`。外层槽继续 `pointer-events-none`，标签页区域仍可点击。按钮继续使用 `titlebar` 变体自带的 `-webkit-app-region: no-drag`，避免被标题栏拖拽区吃掉。
- **回归测试**：`RightSidebarToggle.test.tsx` 把按钮放进 `pointer-events-none` 父节点，断言按钮带 `pointer-events-auto`。
- **重构注意事项**：凡是放进 `pointer-events-none` 标题栏槽里的可点控件，必须自己恢复 `pointer-events-auto`。不要为了给槽让路而去掉按钮上的 `no-drag`。

## 四十、Tavro Shield 实机 5 项问题根治（BUG-088 ~ BUG-092）

### BUG-088：防护弹窗缺少「关闭防护」入口，右侧网络面板取消「完全隔离」后输入框仍残留绿色「已防护」

- **状态**：已修复
- **分类**：Tavro Shield 状态同步 / 弹窗关闭与停用入口
- **现象**：1）点击输入框左下角盾牌弹出的「网络与隔离」浮层里只有「透明观测」和「完全隔离」，没有关闭防护入口；2）在右侧「网络」面板关闭「完全隔离」后，底部输入框左下角仍长期残留绿色的「已防护」徽章，且浮层内仍显示「完全隔离已开启」，两边状态不同步。
- **根因**：
  1. `TavroShieldGuide` 的模式列表只渲染了 `standard` 与 `container`，未提供 `off` 模式及停用按钮。
  2. `NetworkMonitorPanel` 与 `useTavroShieldPanel` 各自只在挂载或打开弹窗时拉取一次快照，主进程变更设置后没有广播事件，导致跨组件状态长期陈旧。
  3. `TavroShieldChip` 在 `standard`（透明观测）模式下也使用绿色 `text-status-success` +「已防护」，与「完全隔离」混淆。
- **修复方案**：
  - 主进程 `src/main/ipc/shield.ts` 在所有变更类 IPC 完成后向全部窗口广播 `shield:snapshotChanged`，并通过 `preload`（`onShieldSnapshotChange`）与前端同窗口事件总线 `shield-snapshot-sync.ts` 实现双向实时同步。
  - `TavroShieldGuide` 新增 `关闭防护` 模式卡片（`shield-guide-mode-off`）和底部快捷「关闭防护」按钮（`shield-guide-disable-btn`），保持右上角 `×`、点外部、按 `Esc` 均可关闭。
  - `TavroShieldChip` 仅在真正开启 `container`（完全隔离）时显示绿色「已防护」，`standard` 显示中性「仅观测」，`off` 显示灰色「已关闭」。
- **回归测试**：`TavroShieldPopover.test.tsx` 断言弹窗含关闭防护入口且右侧网络面板关闭隔离后徽章立即从绿色 `container` 变为灰色 `off`。
- **重构注意事项**：所有读写 Shield 设置的 UI 必须共享 `onShieldSnapshotChange` + `shield-snapshot-sync.ts`，禁止组件私自缓存隔离状态而不订阅变更事件。

### BUG-089：Grok 智能体聊天界面输入框左下角缺少「防护（网络与隔离）」按钮

- **状态**：已修复
- **分类**：Grok 原生聊天 / 输入框工具栏
- **现象**：Antigravity / Claude / Codex / DeepSeek 聊天界面输入框左下角都有「网络与隔离」按钮，但 Grok 聊天界面完全缺失。
- **根因**：`ShieldEngineId` 与 `resolveShieldEngine()` 白名单未包含 `grok`，导致 `NativeChatComposerActions` 过滤掉了 `TavroShieldChip`。
- **修复方案**：在 `shield-panel-types.ts` 与 `shield-panel-view-model.ts` 中将 `grok` 加入 `ShieldEngineId`、`ENGINE_LABELS` 与 `resolveShieldEngine()`。
- **回归测试**：`TavroShieldPopover.test.tsx` 参数化用例新增 `['grok', 'grok']`。

### BUG-090：开启防护/完全隔离后 Grok 启动直接失败（`FS_PERMISSION_DENIED: Operation not permitted (os error 1)` 与容器内启动退出）

- **状态**：已修复
- **分类**：Grok 沙箱与容器运行
- **现象**：开启完全隔离或标准防护后，Grok 启动即报错 `FS_PERMISSION_DENIED: Operation not permitted (os error 1)` 或 `Grok stopped before it finished starting`。
- **根因**：
  1. `ShieldProvider`、`PROVIDER_ALLOWED_ENV_KEYS`、`shieldAccountHomeEnv`、`syncShieldVmCredentials` 与 `shieldDockerfile` 均遗漏了 `grok`：环境变量 `GROK_HOME`/`XAI_API_KEY` 被清洗，容器内未安装 `grok` 二进制，也没有同步 `auth.json`。
  2. 非容器沙箱模式下，Grok 未被分配可写的 `GROK_HOME`/`XDG_*` 目录，且未将账号目录加入可写白名单，触发系统 `EPERM (os error 1)`。
- **修复方案**：
  - 在 `shield-types.ts`、`shield-environment-scrubber.ts`、`shield-account-isolation.ts`、`shield-vm-credential-sync.ts`、`shield-vm-orchestrator.ts`、`shield-vm-runtime-probe.ts`（升级镜像 recipe 至 `shield-image-5` 并安装 Linux `grok` CLI）与 `shield-session-launch.ts` 中完整接入 `grok`；非容器模式下为其分配可写 profile 并同步 `auth.json`，避免 `os error 1`。
  - 在 `acp-structured-acquire.ts` 传递 `GROK_HOME` 并补充启动失败日志。
- **回归测试**：`shield-vm-launch.test.ts` 与 `shield-session-switch.test.ts` 覆盖 Dockerfile 安装 `grok`、环境变量白名单、可写目录映射及 `auth.json` 同步。

### BUG-091：Antigravity 在「完全隔离」容器内工作区路径错误（报 `no such directory`）

- **状态**：已修复
- **分类**：完全隔离容器路径映射 / ACP 握手
- **现象**：开启完全隔离后，容器内挂载的是 `/workspace`，但 Antigravity 收到的 `Command Working Directory` 仍是宿主机路径 `/Users/...`，导致执行命令或读目录时报 `no such directory`。
- **根因**：`acp-structured-handshake.ts` 调用 `connection.start({ cwd: launch.cwd })` 时直接发送了宿主机路径，未映射为容器内 `/workspace`。
- **修复方案**：在 `shield-vm-orchestrator.ts` 新增 `mapHostPathToShieldContainer`，在 `PreparedShieldLaunch` 暴露 `mapPath`，并由 `acp-structured-acquire.ts` 将映射后的 `runtimeCwd` 传给 `initializeAcpStructuredSession` 的 `connection.start`（宿主机侧 `withAcpSessionOpen` 仍保持宿主机路径）。
- **回归测试**：`shield-vm-launch.test.ts` 覆盖工作区根路径、子路径与 profile 路径映射。

### BUG-092：切回「透明观测」或关闭「完全隔离」时，已有会话进程仍滞留在容器内且无提示

- **状态**：已修复
- **分类**：会话生命周期 / 隔离模式切换
- **现象**：从「完全隔离」切回宿主机后，已打开的老会话子进程仍停留在容器内继续运行，后续命令仍在容器里报错，且界面无任何提示。
- **根因**：切换隔离模式只写入了配置，未通知 `StructuredAgentSessionHost` 回收旧环境子进程，也没有向用户提示生效时机。
- **修复方案**：
  - 新增单调递增的 `shield-isolation-generation.ts`，在子进程创建时记录 `shieldIsolationGeneration`。
  - `shield:updateSettings` 检测到隔离模式变化时递增代数，调用 `releaseIdleChatsOnShieldModeChange` 立即回收所有空闲会话子进程；正在执行中的会话标记为延迟回收，并在下条消息发送前由 `retireOutgrownStructuredAgentSessionChild` 自动切到新环境。
  - 前端在切换模式后通过 `sonner` 弹出大白话轻提示（「已切回本机运行，当前会话将在下条消息生效」等）。
- **回归测试**：`shield-session-switch.test.ts` 覆盖空闲会话立即回收与忙碌会话延迟切换统计。

### BUG-093：开启「完全隔离」后只提示环境没准备好，没有一键配置

- **状态**：已修复
- **分类**：完全隔离 / 浮层与右侧网络面板
- **现象**：升级后开启「完全隔离」，浮层只写「隔离环境还没准备好，点开下方查看并完成一键配置。」下方按钮只是去看网络流量。右侧网络面板里也没有配置按钮或进度，用户无法继续。
- **根因**：隔离镜像配方升到 `shield-image-5` 后，本机旧镜像被判定为不可用（`vmRuntime.available === false`）。`TavroShieldGuide` 在这种状态下只渲染一句提示，没有调用已有的一键配置。右侧网络面板的开关只保存设置，不检查环境，也不提供配置入口。
- **修复方案**：
  - 浮层黄色提示里按状态给出可点按钮：没安装时「一键下载 OrbStack」和「重新检测」；已安装但没打开时「一键启动并配置」；已经在运行但环境要更新时「一键配置隔离环境」。配置过程中显示步骤进度并禁止重复点击。失败时保留「重试配置」和白话原因。
  - 在浮层点「完全隔离」，且隔离软件已经安装但环境还没准备好时，切换后直接开始配置。
  - 右侧网络面板在完全隔离已打开且环境未就绪时显示同一套提示、进度和按钮。刚打开开关且软件已安装时，直接开始配置。完成后刷新隔离状态，输入框徽章跟着更新。
- **回归测试**：`TavroShieldPopover.vm-setup.test.tsx` 覆盖浮层按钮、自动开始、下载、失败重试和完成后按钮消失。`NetworkMonitorPanel.test.tsx` 覆盖右侧面板的自动配置、进度、重试和完成后消失。原 `TavroShieldPopover.test.tsx` 已到单测行数上限，浮层新用例放在旁边的文件里。
- **重构注意事项**：不要再只留一句「去下面配置」而不放按钮。配置进行中可以禁用按钮，失败后按钮必须还在。不要在 Zustand 选择器里新造数组或对象。用户能看到的句子保持白话。

### BUG-094：完全隔离把智能体管家关进容器，且 Claude 启动参数仍带本机路径

- **状态**：已修复
- **分类**：完全隔离 / 会话启动 / 容器路径
- **现象**：开启完全隔离后，Bot 管家进了 Linux 容器，看不到本机其他仓库，也不能执行本机打包。Claude 在容器里收到的工作目录和 `--settings`、`--mcp-config`、`--add-dir` 等参数仍是 `/Users/...`，启动被拦截或找不到目录。容器里还缺少 git、pnpm、ripgrep、python3。
- **根因**：
  1. `prepareShieldLaunch` 只要全局是完全隔离，就把所有工作区送进容器，没有区分 `~/.tavro/bots/<name>` 管家目录和普通项目。
  2. Claude 流式会话把宿主机 `cwd` 原样交给启动参数；`rewriteVmExecArgs` 只处理了 Antigravity / Grok 的个别参数，Claude 的配置路径要么被红线拦住，要么原样漏进容器。
  3. 镜像配方 `shield-image-5` 的系统包只有 locales 和 zsh。
- **修复方案**：
  - 管家工作区在完全隔离开启时直接在本机启动，不进容器。普通项目仍进入容器；没有容器时继续报环境未就绪。
  - 容器模式下把 Claude 的 `cwd` 映射为 `/workspace`。挂载内的 `--settings`、`--mcp-config`、`--add-dir`、`--plugin-dir` 映射进容器；挂载外的配置文件先复制到账号目录再引用；挂载外的目录参数直接丢掉。裸露的 `/Users/...` 参数仍然拒绝。
  - 镜像配方升到 `shield-image-6`，安装 git、ripgrep、python3、curl、ca-certificates 和 pnpm@12.18.0。
  - 防护浮层在管家对话且全局为完全隔离时说明：管家留在本机调度，项目工作区已完全隔离。
- **回归测试**：`shield-bot-host.test.ts`、`shield-vm-claude-args.test.ts`、`TavroShieldGuide.host-bot.test.tsx`
- **重构注意事项**：不要为了让管家跑起来而放宽未授权本机路径的拦截。管家豁免只看 bots 根目录之下的工作区，派到普通项目里的会话仍要进容器。镜像内容变化必须同时递增 `imageRecipe`。

### BUG-096：真实 Native Chat 打开「上下文」透视浮层全为 0

- **状态**：已修复
- **分类**：上下文透视 / Rust 用量解析 / Antigravity 会话日志
- **现象**：在真实 Antigravity / Bot / Claude / Codex 结构化会话中，底栏已正常显示 `上下文 45% · 缓存 100%`，但点开「上下文」透视浮层后 7 项构成、本会话累计与上次请求全部显示 0。
- **根因**：
  1. `use-composer-inspector-query.ts` 仅从 `state.agentConversationsByPaneKey` 读取 `providerSession.id`、`transcriptPath` 与 `agent`，而结构化 Native Chat 会话的实时标识、模型、上下文占用与缓存指标来自 `structuredTransport` / `contextUsage` / `turnTelemetry`，导致发往 Rust 的 `sessionId` 和 `transcriptPath` 均为空。
  2. Rust `session_inspector.rs` 与 `session_inspector_walk.rs` 尚未按 `sessionId` 自动定位 Antigravity 的 `~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript.jsonl`（以及 `~/.gemini/antigravity/brain/...` 与 `antigravity-agy-chat` 路径），且未适配 Antigravity `USER_INPUT` / `SYSTEM_MESSAGE` / `PLANNER_RESPONSE` / `GENERIC` 字段（如 `created_at`、独立 `cache_read_tokens` 与 `{ name, args }` 形式的 `tool_calls`）；尚无落盘日志时也缺少实时 `contextUsage`/`turnTelemetry` 平滑兜底。
- **修复方案**：
  - 前端在 `use-structured-agent-session.ts`、`use-native-chat-structured-composer-transport.ts`、`NativeChatComposerWorkspace.tsx`、`use-composer-inspector-query.ts` 与 `use-session-inspector.ts` 打通结构化会话的 `agent`、`providerSessionId`、`transcriptPath`、`modelLabel` 及实时 `liveUsedTokens`/`liveCacheReadTokens`/`liveCacheHitPercent`/`liveOutputTokens` 透传，并保留 `agentConversationsByPaneKey` 回退。
  - Rust `session_inspector.rs` 与 `session_inspector_walk.rs` 在严格路径白名单内新增 Antigravity brain transcript 定位与真实 schema 解析，结合工作区 `MEMORY.md`/`AGENTS.md`/`CLAUDE.md`/`SOUL.md` 协调 7 项上下文，并在无落盘 transcript 时使用实时指标平滑展示。
- **回归测试**：`native/tavro-rust/crates/tavro-usage/tests/session_inspector.rs`、`src/renderer/src/components/native-chat/usage/session-inspector-ui.test.tsx`。
- **重构注意事项**：结构化 Native Chat 与旧 PTY 会话的会话元数据来源不同，任何统计/透视入口必须优先消费结构化会话字段再回退 `agentConversationsByPaneKey`；新增自动寻址路径必须经过 `allowed_transcript_roots` 规范化白名单校验。

### BUG-097：非 Git 文件夹工作区（如 Bot Home `rust`）点击「分支」报 `Access denied`

- **状态**：已修复
- **分类**：工作区类型判定 / Git 流水线 IPC 兜底
- **现象**：在 Bot Home 或普通文件夹工作区底栏仍出现「分支 rust」按钮，点击后浮层弹出红色英文堆栈 `Error invoking remote method 'git:getPipelineSnapshot': Error: Access denied: unknown repository or worktree path`。
- **根因**：
  1. `NativeChatComposerWorkspace.tsx` 仅凭 `Boolean(path)` 就渲染 `GitPipelineTrigger`，未排除 `kind === 'folder'` 与无 Git 仓库的工作区。
  2. 主进程 `filesystem-git-pipeline-handlers.ts` 在 `resolveRegisteredWorktreePath` 拒绝非 Git 目录时直接向上抛错，前端原样展示 Electron IPC 错误堆栈。
- **修复方案**：
  - `NativeChatComposerWorkspace.tsx` 仅在 `path && (kind === 'main' || kind === 'worktree')` 时渲染 `GitPipelineTrigger`。
  - `filesystem-git-pipeline-handlers.ts` 对未注册或非 Git 目录返回带 `unavailableReason: 'not-git'` 的干净空快照（不访问文件系统、不抛原始异常）；`GitPipelineTrigger.tsx` 与 `GitPipelinePopover.tsx` 隐藏非 Git 触发器或展示友好中文提示，拦截裸露的 `Error invoking remote method` / `Access denied`。
- **回归测试**：`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx`、`src/main/ipc/filesystem/source-control/filesystem-git-pipeline-handlers.test.ts`。
- **重构注意事项**：切勿假设每个工作区都是 Git worktree；所有 Git 快捷控件必须先判断工作区类型，主进程对预期内的非 Git 目录应返回结构化状态而非未捕获 IPC 异常。

### BUG-098：底部状态栏多账号额度环内嵌图标偏心与尺寸过小

- **状态**：已修复
- **分类**：底部状态栏 / 账号额度环 / SVG 几何对齐
- **现象**：左下角账号栏与轨道中的多账号额度环形徽标（Antigravity、Codex、Grok、Claude、DeepSeek 等）出现两个视觉问题：一是内嵌 provider 图标与外圈进度环未严格居中对齐，相邻图标肉眼可见上下偏移；二是内嵌图标仅有 `11px`（外环 `22px`），在环内显得局促、辨识度低且留白比例失调。
- **根因**：
  1. `SidebarAccountSwitcher.tsx` 中的内嵌图标容器仅为普通行内 `<span className="text-worktree-sidebar-foreground">`，且 `provider-icons.tsx` 与 `AgentIcon.tsx` 中多个 `<svg>` / `<img>` 缺少 `block shrink-0`，触发 inline baseline 换行盒留白，导致图标垂直上偏且不同元素类型（`<svg>` 与 `<img>`）基线不一致。
  2. `QuotaMicroRing` 采用 `22px` 环内嵌奇数 `11px` 图标，产生 `5.5px` 半像素偏移；`ProviderQuotaRing` 在 `36px` 环内也使用奇数 `15px` 图标。
  3. `GrokIcon` 路径高度仅 `987.43 / 1024`，在 `viewBox="0 0 1024 1024"` 中自带 `-1.79%` 垂直偏心；`OpenCodeGoIcon` 使用非正方形尺寸 `height = round(size * 300 / 240)`，在环形容器内破坏对称留白；`ProviderIcon` 未转发 `className` 且未处理 `deepseek`/`dsh`。
- **修复方案**：
  - 将 `SidebarAccountSwitcher.tsx` 的额度环升级为偶数 `24px`（`size-6`，`viewBox="0 0 24 24"`，`cx=12, cy=12, r=10.75, strokeWidth=1.8`，外环 `<svg>` 使用 `absolute inset-0 block shrink-0 -rotate-90`），内嵌图标容器改为 `absolute inset-0 flex items-center justify-center`，图标放大至偶数 `14px`（与内壁保留约 `2.8px` 均匀留白且整数偏移 `5px`）。
  - 统一 `provider-icons.tsx`、`provider-usage-panel.tsx`、`AgentIcon.tsx` 与 `ProviderQuotaRing.tsx`：所有图标补充 `block shrink-0`；`GrokIcon` 修正为光学居中留白的 `viewBox="-70 -88 1164 1164"` 避免斜线尖端贴环；`OpenCodeGoIcon` 统一为正方形 `width={size} height={size} viewBox="-30 0 300 300"`；`ProviderIcon` 支持透传 `className` 与 `deepseek`/`dsh` 图标；`ProviderQuotaRing` 内嵌图标改为偶数尺寸（`36px` 环内 `16px`/`18px`）。
- **回归测试**：`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.test.tsx`、`src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.ring-geometry.test.tsx`、`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`，并通过 Electron 实机 Playwright `boundingBox()` 实测所有额度环 `|dx| <= 0.5px`、`|dy| <= 0.5px` 及特写截图验收。
- **重构注意事项**：任何环形进度徽标的外圈 SVG 与内嵌图标必须同为偶数尺寸（或保持精确共心），外圈 `<svg>` 与内嵌图标均须显式 `block shrink-0`，内嵌容器须用 `absolute inset-0 flex items-center justify-center`，并核验新引入 SVG 的路径外接框重心是否落在 `viewBox` 正中。

### BUG-099：默认模式与故障切换期间代理变量漏注、`NO_PROXY` 绕过及静默回退直连导致暴露真实 IP

- **状态**：已修复
- **分类**：网络代理防泄漏 / Fail-Closed / 子进程环境注入 / Rust 桥接
- **现象**：在未开启全虚拟环境隔离或外部代理软件（FlClash / Clash 等）重启、切换节点期间，部分子智能体进程（ACP、MCP、终端非 Claude 进程、Node 24 原生 `fetch`）及出口探测请求会绕过代理或静默回退本机直连，导致 Claude 等账号触发双 IP / 真实 IP 风控。
- **根因**：
  1. `proxyEndpointEnvironment` 与 `buildConfiguredProxyEnv` 未注入 `NODE_USE_ENV_PROXY=1`，Node 24 原生 `fetch`/`undici` 忽略 `HTTP_PROXY`/`HTTPS_PROXY`。
  2. `applyPtyManagedNetworkEnv` 将 `captureEndpoint` 排在 `protectedProxyEndpoint` 之前，且对普通终端未注入保护代理；`applyCaptureProxyToLaunch` 将 `NO_PROXY` 也当作已有代理而跳过注入；`acp-structured-launch-resolution.ts`、`acp-launch-command.ts`、`codex-app-server-session.ts`（`cliPath === null` 时）与 `shared-mcp-processes.ts` 未统一应用 `managedExecutorEnvironment`。
  3. `managed-network-settings-save.ts` 在开启 `strictProxy` 时未立即生效与启动本地监听；`main-process-ready-foundation.ts` 启动时未先拉起托管监听再应用 Electron session / 主进程代理；`http-client.ts` 与 `network-egress-probe.ts` 在代理不可达时静默回退直连 `fetch`。
  4. `NO_PROXY` 校验在 TS 侧与 Rust `ccswitch_bridge.rs` 均放行 `*`、顶级域通配符及 AI 厂商域名（`anthropic.com`、`claude.ai`、`openai.com`、`chatgpt.com`、`googleapis.com`、`x.ai`、`github.com`、`deepseek.com` 等）。
  5. 右侧「网络」面板设置抽屉缺少大白话的「强制全部走固定代理」锁定开关与状态提示。
- **修复方案**：
  - 新增共享守卫 `src/shared/network/no-proxy-guard.ts` 并在 Rust `ccswitch_bridge.rs` 同步实现，禁止 `*`、泛顶级域及全部 AI 厂商域名进入 `NO_PROXY` / `reqwest::NoProxy`；同时在 `hostBypassesNoProxy` 与 `hostMatchesBypassRules` 增加纵深兜底。
  - 在 `proxyEndpointEnvironment`、`buildConfiguredProxyEnv` 补齐 `NODE_USE_ENV_PROXY=1`；修复 `applyPtyManagedNetworkEnv`、`applyCaptureProxyToLaunch`、`codex-app-server-session.ts`、`acp-structured-launch-resolution.ts`、`acp-launch-command.ts` 与 `shared-mcp-processes.ts` 的全量代理注入。
  - 拆分 `NetworkService.strictRoutingActive` 使「强制全部走固定代理」保存后立即生效、启动监听、切断旧非回环连接并同步 `session.defaultSession` 与主进程全局代理；`http-client.ts` 与 `network-egress-probe.ts` 在锁定态下严格 Fail-Closed，绝不回退直连。
  - 在右侧「网络」面板设置抽屉新增纯大白话的「强制全部走固定代理」开关、固定代理地址输入框与「已锁定代理」状态徽章，同步补齐 `zh.json` 与 `en.json` 对称键。
- **回归测试**：`src/shared/network/no-proxy-guard.test.ts`、`src/main/network/managed/proxy-anti-leak.test.ts`、`src/main/network/managed/capture-route.test.ts`、`src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.strict-proxy.test.tsx`、`native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs`。
- **重构注意事项**：任何新增子进程（Agent / MCP / CLI / 探测）必须经由托管代理环境注入且携带 `NODE_USE_ENV_PROXY=1`；`NO_PROXY` 边界不得放行 `*` 或任何 AI 厂商域名；开启强制固定代理时所有出网与探活路径禁止静默回退 `DIRECT`。

### BUG-100：一次性结构化子智能体（Native Chat）完工 `worker-release` 后左侧边栏与 `worktree ps` 不自动关闭

- **状态**：已修复
- **分类**：多智能体编排 / 结构化会话释放 / 侧边栏与 `worktree ps` 状态同步
- **现象**：协调者通过 `tavro orchestration worker-start`（未传 `--keep-open`）派发 `mode=structured`（Native Chat）一次性子智能体并在独立子工作区完工上报 `worker_done` 后，`tavro orchestration worker-list` 已显示 `liveness=exited`、`terminalState=released`（手动 `worker-release` 或 `autoReleaseAt` 到期释放），但 `tavro worktree ps` 与左侧边栏工作区卡片下该子智能体会话行（`tavro_session_id:...`）仍以 `agent ... idle` 状态一直滞留，直到重启应用或手动逐个关闭。
- **根因**：
  1. `settleProvenExitedWorkerTerminal`（`worker-release-proven-exit.ts`）在结构化子智能体进程已退出时直接将 `worker_terminal_resources.release_state` 置为 `released`，但未回收该会话的 `AgentSessionTabTable` 可见态、`agentHookServer` 状态行、`mobileSessionTabsByWorktree` 快照及渲染进程标签页。
  2. `captureStructuredSessionSurface`（`structured-agent-session-close.ts`）在 `captureStructuredAgentSessionPresentation` 抛错（如新建子工作区 host 作用域不可用）时整体返回 `null`，且 `structuredSessionSurfaceIsCurrent` 在缺少 `presentation` 时直接返回 `false`，导致 `retireCapturedStructuredSessionSurface` 静默跳过 `setSessionTabVisibility(sessionId, false)` 与 `forgetStatus(sessionId)`。
  3. 与 PTY 终端关闭（`notifyRendererOfHeadlessTerminalClose`）及移动端关闭（`closeRenderedStructuredSessionTab`）不同，`retireCapturedStructuredSessionSurface` 未在桌面窗口附着时通过 `notifier.closeSessionTab` 直接通知渲染进程关闭标签页，且 `shouldPreserveHeadlessMobileSessionTab`（`mobile-session-publication-preservation.ts`）对 `agent-session` 无条件返回 `true`，在 `syncWindowGraph` 竞态下会复活已隐藏的标签页。
  4. 渲染进程 `closeMobileSessionTabInStore` 仅按 `tab.id === tabId` 匹配，当本地 tab ID 与 `agent-session:<sessionId>` 不一致时无法命中关闭；且 `closeUnifiedTab` 关闭 `agent-session` 标签页时未同步调用 `removeAgentStatus`，导致侧边栏仍短暂或持续残留 `agent ... idle` 状态行。
- **修复方案**：
  - `structured-agent-session-close.ts` / `structured-agent-session-surface-retirement.ts`：拆分 `tableId` 与 `presentation` 捕获，确保 presentation 捕获失败不阻断 `setSessionTabVisibility(false)` 与 `forgetStatus`；在 `retireCapturedStructuredSessionSurface` 补充当前 snapshot 兜底回收，并新增 `notifyRenderer` 选项在释放完成后通过 `notifyRendererOfStructuredSessionTabClose`（复用 `closeRenderedStructuredSessionTab`）通知桌面窗口关闭标签页，同时完整保留磁盘对话记录与历史。
  - `restored-chat-tab-changes.ts`：在 runtime 新增 `notifyRendererOfStructuredSessionTabClose`，以 advisory 方式调用 `closeRenderedStructuredSessionTab` 并吞掉 `SESSION_TAB_NOT_FOUND_ERROR`。
  - `worker-release-proven-exit.ts`：当 `settleDeadWorkerTerminalRelease` 成功结算已退出结构化 worker 时（仍严格受 `decideWorkerTerminalRelease` 保护，绝不触碰 `user_kept`/`--keep-open` 或非 owned 复用会话），同步回收其 `/clear` 谱系会话可见态、状态行、快照与渲染进程标签页，并释放 worker 邮箱绑定。
  - `mobile-session-publication-preservation.ts`：`shouldPreserveHeadlessMobileSessionTab` 过滤已通过 `structuredSessionTabRetired` 隐藏的结构化会话，防止 `syncWindowGraph` 复活已释放标签页。
  - `mobile-session-tab-close.ts` 与 `tabs-close-actions.ts`：在保留 `isBotChatTab` 保护的前提下，支持按 `structuredAgentSessionIdFromTabId(tabId)` 回退匹配 `agent-session` 标签页，并在关闭非保留结构化会话标签页时同步调用 `removeAgentStatus(structuredAgentSessionPaneKey(tab.id, tab.entityId))` 清理侧边栏状态行。
- **回归测试**：`src/main/runtime/rpc/methods/orchestration/worker/release/structured-worker-release-sidebar-close.test.ts`（覆盖正常释放、presentation 捕获异常兜底、`settleProvenExitedWorkerTerminal` 回收、`--keep-open` 保留保护及历史记录不删）。
- **重构注意事项**：
  - 结构化子智能体的释放链路（含 `completeWorkerTerminalRelease`、`autoReleaseAt` 与 `settleProvenExitedWorkerTerminal`）必须同步收敛四处状态：`AgentSessionTabTable`（持久化可见态）、`agentHookServer`（`worktree ps` 状态行）、`mobileSessionTabsByWorktree`（主进程快照）与桌面窗口 `unifiedTabsByWorktree`（侧边栏），且严禁删除磁盘 transcript/对话记录。
  - 任何 headless/window graph 合并逻辑在保留 `agent-session` 标签页前，必须检查 `structuredSessionTabRetired`，禁止复活已释放会话。

### BUG-101：「选择提供商」顶部筛选栏出现两个重复的 DeepSeek 蓝色鲸鱼图标

- **状态**：已修复
- **分类**：模型选择器 / 提供商分类筛选 / 品牌去重
- **现象**：打开底部模型选择器的「选择提供商」浮层时，顶部横向圆圈筛选栏同时出现两个完全相同的蓝色鲸鱼（DeepSeek）图标——一个是 `dsh`（DeepSeek Harness），另一个是 `ccs-brand:deepseek`（CC Switch · DeepSeek），导致筛选入口视觉重复混乱。
- **根因**：`buildProviderSourceCategories`（`provider-source-categories.ts`）在已经向 `categories` 推入 `dsh` 客户端分类且把 `ccsBrandCounts.get('deepseek')` 计入 `dsh` 总数（`filterClientGroupsForCategory(clients, 'dsh')` 也已合并返回 `DeepSeek Harness` 与 `CC Switch · DeepSeek` 条目）之后，遍历 `MODEL_BRAND_ORDER` 时未跳过 `brand === 'deepseek'`，导致再次推入 `ccs-brand:deepseek` 分类圆圈。
- **修复方案**：在 `buildProviderSourceCategories` 中记录 `dshCategoryAdded`；当 `dsh` 分类已生成时，遍历 `MODEL_BRAND_ORDER` 跳过 `brand === 'deepseek'`，将 DeepSeek 家族收口为唯一的蓝色鲸鱼筛选圆圈，同时完整保留 `DeepSeek Harness` 与 `CC Switch · DeepSeek` 两个分组条目；当不存在 `dsh` 客户端组时仍保留 `ccs-brand:deepseek`。
- **回归测试**：`src/renderer/src/components/native-chat/session/options/controls/provider-source-categories.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/dsh-cc-switch-model-choices.test.tsx`。
- **重构注意事项**：凡是已将某品牌 CC Switch API 提供商聚合到专属客户端分类（如 `antigravity` 聚合 `google`、`dsh` 聚合 `deepseek`）的逻辑，必须在生成 `ccs-brand:*` 分类时同步去重，避免顶部图标栏出现同品牌双圆圈。

### BUG-102：DSH 提供商配置 `api: "anthropic-messages"`（如 `kernex`）被误判为 `This provider uses an unsupported API.` 无法选用

- **状态**：已修复
- **分类**：DeepSeek Harness / CC Switch 解析 / 协议兼容与报错本地化
- **现象**：用户在 CC Switch（`app_type = 'dsh'`）中配置的 `kernex` 提供商（`api: "anthropic-messages"`、`baseURL: "http://192.168.0.103:9001"`、`models: { "deepseek-flash": ... }`）在「选择提供商」弹窗中被归入「需处理 / 异常账号」，直接报红英文 `This provider uses an unsupported API.` 且右侧仅显示「去认证」，无法选中对话。
- **根因**：
  1. `cc-switch-dsh-settings.ts` 的 `protocolOf` 仅识别 `anthropic`、`openai-completions`、`chat-completions`、`openai`、`responses`、`gemini`，漏掉了 DeepSeek Harness / CC Switch 实际写入的 `anthropic-messages`（以及 `openai-responses`、`google-gemini` 等协议别名），返回 `undefined` 触发 `This provider uses an unsupported API.`。
  2. `parseDshSettings` 将 `bearer` 硬编码为 `true`，对使用 `options.apiKey` 的 Anthropic Messages 提供商未按协议区分 `x-api-key` 认证头。
  3. `provider-source-failure-reason.ts` 与 `NativeChatModelRoutePicker.tsx` 直接透传底层英文 `unavailableReason`，未通过 i18n 映射为大白话中文文案。
- **修复方案**：
  - `cc-switch-dsh-settings.ts`：`protocolOf` 做空白裁剪与小写归一化，合法映射 `anthropic-messages` → `anthropic`、`openai-completions`/`chat-completions`/`openai` → `chat-completions`、`openai-responses`/`responses` → `responses`、`google-gemini`/`gemini` → `gemini`；同时按 `bearer: protocol !== 'anthropic'` 生成正确认证方式。
  - `provider-source-failure-reason.ts`、`NativeChatModelRoutePicker.tsx`、`en.json`、`zh.json`：新增 `localizeUnavailableReason` 及对称的 `modelRoute.failureUnsupportedApi` 等文案键，将真正未知协议或异常配置转为大白话提示。
- **回归测试**：`src/main/cc-switch/cc-switch-dsh-provider.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/provider-source-account-presentation.test.ts`。
- **重构注意事项**：DSH 与 CC Switch 协议解析必须覆盖官方配置常见协议全称与别名，且主进程返回给渲染进程展示的 `unavailableReason` 须经过 `localizeUnavailableReason` 统一本地化，避免直接暴露硬编码英文。

### BUG-106：发送消息至首字回复（TTFT）全链路存在多余缓冲、冗余选项 RPC 与重复 SQLite/DNS 探测

- **状态**：已修复
- **分类**：性能剖析 / 流式首字推送 / ACP 选项去重 / CC Switch 缓存 / 代理桥 SSE 零缓冲
- **现象**：用户反馈发送消息后智能体首字上屏明显慢于官方客户端，即使模型已经开始返回首字，前台仍需等待明显延迟才开始渲染。
- **端到端分段实测根因与 Before vs After 毫秒对比**：
  1. **主进程与渲染进程双层流式合并器均对首字强制等待完整合并窗口**：`createAgentSessionDeltaCoalescer` 固定等待 `AGENT_SESSION_DELTA_COALESCE_MS = 60ms`（实测 `62.62ms`），`createStructuredAgentSessionEventCoalescer` 固定再等待 `STRUCTURED_AGENT_SESSION_CLIENT_COALESCE_MS = 48ms`（实测 `50.29ms`），每轮首字无条件白等 `112.90ms`；优化为首字 `0ms` 立即直出、后续高频增量继续按窗口合并后，双层合计降至 **`0.21ms`（-99.8%）**。
  2. **ACP 新会话首轮发送冗余串行 `set_config_option` RPC**：`applyAcpMessageOptions` 在 `session/new` 返回的 `configOptions` 已命中请求的 `model` / `effort` / `fastMode` / `thinking` 时，仍因 `resolvesConfig` 与 `appliedInput` 为空而串行发送 `3` 次无意义选项写入 RPC（按每次 40ms 计耗时 `126.79ms`，真实远端代理下可达 `200ms–1500ms+`）；新增 `matchesActiveNativeOption`（在无在途写入且当前值已观测时直接比对当前生效值）后，匹配默认值时降至 **`0` 次 RPC（`0.19ms`）**。
  3. **CC Switch SQLite worker 无内存缓存且 30s 即回收线程**：重复 `bind` / `bound` / `providers` / `selection` 每次都跨 `worker_threads` 查库，且空闲 30s 后触发冷启动重建（实测冷启动 `34.03ms`，重复查询 `0.50ms / 0.38ms`）；新增基于 `db` / `-wal` / `-shm` `mtimeMs + size` 校验的 `CcSwitchRouteStampCache` 并将空闲保活延长至 `120s`，重复查询降至 **`0.15ms / 0.07ms`（零 worker 唤醒）** 且外部改库即时失效。
  4. **本地托管代理桥缺少 TCP `setNoDelay(true)` 与 SSE `flushHeaders()`**：`forwardManagedHttp` 转发 `text/event-stream` 时未调用 `response.flushHeaders()` 且未设置 `x-accel-buffering: no`，导致响应头被 Node 缓冲至首个正文分片才一起吐出（实测响应头延迟 `11.43ms` ≈ 首片 `11.55ms`）；补齐 `enableLowLatencySocket`（`setNoDelay(true)`）、`withUnbufferedSseHeaders` 与 `response.flushHeaders()` 后，响应头立即透传（实测 **`4.80ms`，-58.0%**，在正文分片到达前即完成响应头下发）。
  5. **Shield `checkSystemDns()` 每次均同步派生 `/usr/sbin/scutil --dns`**：未做短时缓存（实测首次 `14.32ms`、二次 `5.42ms`）；新增 `15s` TTL 内存缓存与并发去重后，重复检查降至 **`0.00ms`**，且完整保留安全防泄漏拦截语义。
- **修复方案**：
  - `src/main/native-chat/agent-session-wire/publication/subscribers/agent-session-delta-coalescer.ts`：新增首字零延迟直出（`flushFirstDelta`，默认开启，保留背压重试），后续增量仍按 `60ms` 合并。
  - `src/shared/agent-session/view/live-read/structured-agent-session-coalescer.ts`：追踪已下发条目的最高 revision（`seenItemRevisions`），可见窗口遇到新 `assistant` / `reasoning` 条目首字时 `0ms` 立即渲染，同时过滤晚到的旧 revision 快照，隐藏窗口继续按原策略合并暂存。
  - `src/main/acp/options/acp-structured-options.ts`、`src/main/acp/turns/acp-message-execution-options.ts`：在无在途控制写入且当前值已观测时跳过与 `session/new` / `session/load` 当前值完全一致的冗余 `set_config_option` / `set_model` RPC。
  - `src/main/cc-switch/cc-switch-route-stamp-cache.ts`、`src/main/cc-switch/cc-switch-route-worker-client.ts`：引入 SQLite + WAL + SHM 文件时间戳/大小校验内存缓存，延长 worker 空闲保活至 `120s`。
  - `src/main/network/managed/network-transport.ts`、`src/main/network/managed/network-forwarding.ts`、`src/main/network/managed/claude-leak-health.ts`：全链路 socket 启用 `setNoDelay(true)`，HTTP/SSE 转发立即 `flushHeaders()` 并补充 `x-accel-buffering: no`，`checkSystemDns()` 增加 `15s` 缓存与并发去重。
- **回归测试**：
  - `src/main/native-chat/agent-session-wire/publication/subscribers/agent-session-delta-coalescer.test.ts`
  - `src/shared/agent-session/view/live-read/structured-agent-session-coalescer-held-text.test.ts`
  - `src/main/acp/turns/acp-message-execution-options.test.ts`
  - `src/main/cc-switch/cc-switch-route-worker-client.test.ts`
  - `src/main/network/managed/network-forwarding-sse.test.ts`
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4 通过）
- **重构注意事项**：
  - 主进程与渲染进程的所有流式 coalescer 必须坚持「**首字 0ms 直出、后续分片按帧/窗口合并**」，并在合并器中防止旧 revision 快照覆盖已渲染的新 revision。
  - 任何本地代理/隧道转发 SSE 或流式响应时，必须同时启用 TCP `setNoDelay(true)`、`x-accel-buffering: no` 与 `response.flushHeaders()`，禁止默认缓冲响应头或正文。
  - 缓存 CC Switch SQLite 查询时必须联合校验主库、`-wal` 与 `-shm` 三个文件的 `mtimeMs + size`，确保外部 CC Switch 应用写入后即时失效。

### BUG-107：发送消息等待 4–5 秒的秒级大头瓶颈（冷启动未预热、CLI 版本探测无缓存、HTTP 代理未复用 Keep-Alive 与思考流折叠静默）

- **状态**：已修复
- **分类**：性能剖析 / 会话按需预热 / ACP 启动并行化 / 托管代理 Keep-Alive 池 / 思考流首包即时预览
- **现象**：用户升级到 `1.4.244` 后反馈发送消息后仍需等待约 `4–5s` 才看到模型回应，明显慢于官方客户端/CLI。
- **本机端到端秒级分段实测根因与 Before vs After 对比**：
  1. **空闲/新建聊天在用户按回车前零预热（最大头，`3.25–4.15s`）**：本机实测 `agy acp` 冷启动 `spawn + initialize` 耗时 `62.4–124.5ms`，而 `session/new` 单次 RPC 耗时高达 **`3,871.6–4,087.2ms`**（合计冷启动 **`3,996.2–4,149.6ms`**）；`claude stream-json` 冷启动首轮 `4,676.5ms` vs 复用常驻子进程次轮 `1,422.0ms`（冷启动开销 **`3,254.5ms`**）。原架构仅在 `agentSession.send` 入队后才拉起子进程，用户打开聊天与打字的数秒完全空转。新增受限后台预热器 `createStructuredAgentSessionPrewarmer`（复用正常 `claimOperationStart` 与 Shield/代理/账号隔离；全局上限 `MAX_PREWARM_LIVE_CHILDREN = 4`、`MAX_CONCURRENT_PREWARMS = 1`、失败冷却 `60s`、渲染端 `15s` 节流）后，用户打开/切入空闲聊天即按需后台预热，按下回车直接复用已就绪或正在进行中的 `startFlight`，将回车后冷启动等待压至 **`0.0ms`（热命中）**。
  2. **ACP 启动前串行读取且 `readAgentCliVersion` 每次重复派生 `--version`（`58–95ms`）**：本机实测 `agy --version` `57.7–66.1ms`、`claude --version` `92.1ms`、`codex --version` `95.4ms`，且 `acpStructuredLaunchPart` 串行等待 `launchDirectory` / `visuals` / `linkedSkills`。新增基于可执行文件 `mtimeMs + size` 校验的 `readAgentCliVersion` 内存缓存并并行化前置读取后，重复版本探测降至 **`0.15ms`（-99.7%）** 且升级二进制即时失效。
  3. **托管代理 HTTP 转发强制 `keepAlive: false` + `connection: close`**：`forwardManagedHttp` 每次新建一次性 `HttpAgent({ keepAlive: false })` 并在请求结束时销毁上游 socket；同时本机实测经 FlClash（`127.0.0.1:7890`）新建 TLS 握手耗时 `api.anthropic.com` `740.4ms`、`generativelanguage.googleapis.com` `1,099.7ms`。新增按 `(channel, route, host, port)` 严格隔离的 `ManagedHttpKeepAlivePool`（单键上限 4、全局 32 键 LRU、30s 空闲回收，并在代理设置变更与关闭时立即 `clear()`），保留 SSE 零缓冲与按路由字节计量，实测本地环回 20 次请求均耗时从 `0.42ms` 降至 **`0.13ms`（-67.9%）**、上游拨号次数从 `2` 降至 **`1`**。
  4. **思考/推理流到达时折叠标题静默空白（感知延迟 `2–4s`）**：`NativeChatReasoningRow` 默认折叠且在 `streaming === true` 时将 `summary` 置空，导致开启 `Medium` / `High` 思考时用户在前 `2–4s` 只能盯着静态「思考中」转圈。新增 `liveReasoningPreview` 提取最新一行去 Markdown 符号的思考进展，在流式折叠态下首包即于标题旁实时展示（`data-native-chat-reasoning-preview="live"`），完成后自动恢复原态。
  5. **明确区分外部网络与大模型推理固有耗时**：经本机 FlClash 代理 `CONNECT` 耗时 `2.6ms`，远端 TLS 握手 `738–1,097ms`，大模型首字推理（如 `gemini-4-neon-high` 简单问答）约 `8.3–9.8s`、`claude` 热态简单问答 `1.42s`，属外部代理与云端推理固有耗时；本次优化砍掉了 Tavro 侧可消除的 `3.3–4.2s` 冷启动等待与思考态空白等待。
- **修复方案**：
  - `src/main/native-chat/agent-session-wire/startup/structured-agent-session-prewarm.ts`、`src/main/native-chat/agent-session-wire/acquisition/structured-agent-session-entry-delegates.ts`、`src/main/native-chat/agent-session-wire/host/structured-agent-session-host.ts`、`src/main/native-chat/agent-session-wire/termination/structured-agent-session-conversation-lifetime.ts`、`src/shared/rpc-contract/structured-agent-session/structured-agent-session-params.ts`、`src/shared/rpc-contract/rpc-params-catalog.generated.ts`、`src/main/runtime/rpc/methods/structured-sessions/structured-agent-session.ts`、`src/renderer/src/components/native-chat/composer/focus/use-native-chat-composer-prewarm.ts`、`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`：新增受限按需后台预热 `agentSession.prewarm`。
  - `src/main/agent-launch/preflight/agent-cli-version-probe.ts`、`src/main/acp/launch/acp-structured-launch-resolution.ts`：引入可执行文件 `mtimeMs + size` 校验的 CLI 版本缓存并并行化 ACP 启动前置读取。
  - `src/main/network/managed/network-http-keepalive-pool.ts`、`src/main/network/managed/network-forwarding.ts`、`src/main/network/managed/network-service.ts`：新增按 `(channel, route, host, port)` 隔离的 HTTP Keep-Alive 上游连接池，并在设置变更与关闭时清空。
  - `src/renderer/src/components/native-chat/messages/reasoning/NativeChatReasoningRow.tsx`：新增 `liveReasoningPreview`，在流式思考折叠态下首包即展示实时思考进展。
- **回归测试**：
  - `src/main/native-chat/agent-session-wire/startup/structured-agent-session-prewarm.test.ts`
  - `src/main/agent-launch/preflight/agent-cli-version-probe.test.ts`
  - `src/main/network/managed/network-forwarding-sse.test.ts`
  - `src/renderer/src/components/native-chat/messages/reasoning/NativeChatReasoningRow.test.tsx`
  - `src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx`
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4 通过）
- **重构注意事项**：
  - 预热必须始终复用宿主正常的 `claimOperationStart` 与 `startFlights` 轨道，严禁绕过 Shield 隔离、Fail-Closed 代理策略或账号绑定，并必须保持活体上限、并发上限与失败冷却。
  - `ManagedHttpKeepAlivePool` 的池键必须包含 `channel.key` 与 `entry.route`，且每次代理/Shield 设置更新或服务关闭时必须调用 `clear()`，避免跨安全路由复用连接。

### BUG-108：Claude 稳号防封 P0 基线缺失（主进程伪造 OAuth 轮询、透传宿主中国区时区/语言、托管代理未拦截遥测域名）

- **状态**：已修复
- **分类**：Claude 稳号防风控 / 额度被动采集 / 轻量进程守护 / 托管代理遥测拦截
- **现象**：与 Muyu v2.2.2 对比实测发现，Tavro 在未开启重型容器/VM 隔离时更容易触发 Claude 429 与风控封号。
- **根因**：
  1. `DEFAULT_GLOBAL_SETTINGS.claudeOAuthUsageEnabled` 与 `RateLimitServiceFetchPolicy.isClaudeOAuthUsageEnabled()` 默认值为 `true`，导致主进程每 60s 用 Electron/Node TLS 栈直连 `https://api.anthropic.com/api/oauth/usage`（含非活跃账号扫刷），且 `claude-oauth-usage-request.ts` 硬编码了过时的 `'User-Agent': 'claude-code/2.1.0'`。
  2. 未开启重型 Shield/VM 时，`managedClaudeEnvironment` 完全透传宿主中国区 `TZ`/`LANG`/`LC_ALL` 且未注入禁用遥测环境变量。
  3. 托管本地代理层 `network-forwarding.ts` 未拦截 `statsig.anthropic.com`、`event-logging.anthropic.com`、`o1158394.ingest.sentry.io`、`o1158394.ingest.us.sentry.io` 遥测上报域名。
- **修复方案**：
  - 将 `claudeOAuthUsageEnabled` 默认值与 `isClaudeOAuthUsageEnabled()` 回退均改为 `false`，移除硬编码 `'User-Agent': 'claude-code/2.1.0'`，并新增 `claude-stream-json-rate-limit.ts` 在 `openClaudeStreamJsonConnection` 收到官方 `claude` CLI `stream-json` `rate_limit_event` 时被动更新本地限额缓存（零额外伪造 HTTP 请求）。
  - 在 `ManagedNetworkSettings` 新增默认开启的 `claudeProcessGuard` 与 `claudeTelemetryBlock`；`applyClaudeProcessGuardEnvironment` 为官方 Claude 会话自动注入 4 项禁遥测变量（`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`、`DISABLE_TELEMETRY`、`DISABLE_ERROR_REPORTING`、`DO_NOT_TRACK`）并按实测出口时区/语言对齐 `TZ`/`LANG`/`LC_ALL`/`LC_CTYPE`/`LANGUAGE`（中国区未探测完成安全回退 `America/Los_Angeles` + `en_US.UTF-8`），同时严禁改动第三方 `ANTHROPIC_BASE_URL` / CC Switch / 代理变量。
  - 在 `network-forwarding.ts` 与 `NetworkService` 新增 4 个遥测域名黑洞，在 `CONNECT` 与 HTTP 转发入口直接返回 `403 Forbidden`（不拨号上游）并计入网络监控拦截统计。
  - 在右侧「网络」→「设置」抽屉新增小白大白话开关「Claude 账号防关联轻守护」并补齐对称 `zh.json` / `en.json` 文案。
- **回归测试**：
  - `src/main/rate-limits/providers/claude/claude-anti-ban-p0.test.ts`
  - `src/main/network/managed/claude-anti-ban-p0.test.ts`
  - `src/renderer/src/components/right-sidebar/network/monitor/NetworkMonitorPanel.strict-proxy.test.tsx`
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4 通过）
- **重构注意事项**：
  - 严禁重新将主进程后台 `/api/oauth/usage` 轮询默认打开或硬编码过时 `claude-code/*` User-Agent；额度刷新应优先被动消费官方 `claude` CLI `stream-json` `rate_limit_event` 与 `statusLine`。
  - 轻量进程守护必须跳过第三方 `ANTHROPIC_BASE_URL` 与 Bedrock/Vertex/Foundry，且绝不可破坏代理或 CC Switch 环境变量；`ManagedNetworkSettings` 新增开关必须带 `.default(true)` 以兼容旧配置文件。

### BUG-110：Tavro 内 `computer-use` / `cua-driver` 插件无法正常启动与透传（裸命令 `ENOENT`、Codex 隔离目录漏链 `computer-use`、非中继 MCP 缺回环 `NO_PROXY` 与 Shield 清洗剥离桌面环境变量）

- **状态**：已修复
- **分类**：MCP 插件启动 / Computer Use / Codex 隔离主目录 / 代理回环与 Shield 边界
- **现象**：在 Tavro 中从 MCP 目录添加或通过各 Agent（Claude、Codex、Antigravity/ACP、共享 MCP 进程、`tavro mcp connect`）使用 `cua-driver` / Codex `computer-use` 插件时，常出现 `spawn cua-driver ENOENT`（或提示找不到命令）、Codex 隔离 `CODEX_HOME` 下缺少 `computer-use` 资源目录、以及开启代理/Shield 时本地回环或桌面显示环境变量缺失。
- **根因**：
  1. macOS 上官方 `CuaDriver.app` 将可执行文件安装在 `/Applications/CuaDriver.app/Contents/MacOS/cua-driver`（或 `~/Applications/...`），不会默认写入 `$PATH`；而 Tavro MCP 目录预填裸命令 `cua-driver`，且 `mcp-host-list-add.ts`、`acp-mcp-server.ts`、`shared-mcp-processes.ts`、`bot-tools-claude.ts`、`bot-tools-codex.ts`、`mcp-connect-bridge.ts` 均未在 `$PATH` 未命中时回退探测 `CuaDriver.app` 包内二进制。
  2. `codex-managed-home-resources.ts` 的 `CODEX_SYSTEM_RESOURCE_ENTRIES` 遗漏 `'computer-use'`，导致 Tavro 隔离/托管 `CODEX_HOME` 缺少 `~/.codex/computer-use` 符号链接（影响 Codex 内置 `computer-use@openai-bundled` 与 `unified-computer-use@openai-bundled` 插件）；同时 `codex-account-history-links.ts` 的 `PRIVATE_DIRECTORIES` 需同步排除 `'computer-use'`。
  3. `withSessionMcpToolsEnv` 仅在 `tools.relayed === true` 时补写 `NO_PROXY=127.0.0.1,localhost,::1`，非中继本地 stdio MCP（如 `cua-driver`）及 `mcp-connect-bridge.ts` 子进程在宿主机配置代理时可能把本地回环/CDP 请求送入代理；`shield-environment-scrubber.ts` 亦未放行 `DISPLAY`/`WAYLAND_DISPLAY`/`XAUTHORITY`/`XDG_RUNTIME_DIR` 与 Codex 的 `SKY_CUA_SERVICE_PATH`。
  4. `CuaDriverPermissionSetup.tsx` 的 `isMacCuaDriver` 仅按字面名称 `cua-driver` 匹配，自定义名称或重命名后的 `cua-driver` 无法展示 macOS 辅助功能/屏幕录制一键引导。
- **修复方案**：
  - 新增 `src/main/mcp-servers/cua-driver-command-resolution.ts`，统一探测 `/Applications/CuaDriver.app/Contents/MacOS/cua-driver` 与 `~/Applications/CuaDriver.app/Contents/MacOS/cua-driver`，并接入 `mcp-host-list-add.ts`、`acp-mcp-server.ts`、`shared-mcp-processes.ts`、`bot-tools-claude.ts`、`bot-tools-codex.ts` 与 `mcp-connect-bridge.ts`。
  - 在 `codex-managed-home-resources.ts` 与 `codex-account-history-links.ts` 补充 `'computer-use'` 链接与私有目录保护。
  - 在 `session-mcp-tools.ts` 与 `mcp-connect-bridge.ts` 为所有挂载 MCP 服务的会话/桥接进程补齐回环 `NO_PROXY`/`no_proxy`（仅放行 `127.0.0.1,localhost,::1`，不放宽外网代理保护）；在 `shield-environment-scrubber.ts` 放行桌面显示变量与 Codex `SKY_CUA_SERVICE_PATH`。
  - 增强 `CuaDriverPermissionSetup.tsx` 的 `isMacCuaDriver` 匹配逻辑并补充大白话提示及对称 `zh.json`/`en.json` 文案。
- **回归测试**：
  - `src/main/mcp-servers/cua-driver-command-resolution.test.ts`
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4 通过）
- **重构注意事项**：
  - 凡是 macOS `.app` 包内置 CLI（未写入 `$PATH`）作为 MCP server 时，必须通过统一二进制解析器在添加与启动双侧兜底，避免仅靠 `$PATH` 触发 `ENOENT`。
  - 新增 Codex 系统级资源目录（如 `computer-use`、`plugins`）时，必须同步维护 `CODEX_SYSTEM_RESOURCE_ENTRIES` 与 `codex-account-history-links.ts` 的 `PRIVATE_DIRECTORIES`，防止共享历史逻辑误搬迁系统符号链接。
  - 回环免代理仅允许 `127.0.0.1,localhost,::1`，严禁向 `NO_PROXY` 追加通配符或 AI 厂商外网域名。

### BUG-111：已开标签页/聚焦/Bot 群聊预热盲区、预热选项签名不一致与「等待模型响应」生硬提示文案

- **状态**：已修复
- **分类**：性能剖析 / 会话预热命中率 / 启动选项签名一致 / 多智能体状态文案打磨
- **现象**：
  1. 升级到 `1.4.245` 后，用户在已有历史标签页切换回来、输入聚焦或使用 Bot 群聊发送消息时，体感仍需等待数秒冷启动；若用户在发送前调整过模型/思考等级，已预热的子进程会因选项签名不一致被销毁重建或额外补发配置 RPC。
  2. Antigravity 及其他智能体在收到消息后的等待/思考状态行出现生硬的「等待模型响应」「处理中…」等机翻腔/工程腔文案。
- **根因**：
  1. `useNativeChatComposerPrewarm` 仅挂在 `NativeChatComposerWorkspace` 且 `useEffect` 仅监听 `[enabled, runtimeEnvironmentId, sessionId, sessionPending]`：Tavro 标签页切走时组件常驻不卸载，空闲回收后切回并点击输入框不会再次触发预热；且收到 `skipped: 'busy'` 后客户端仍锁死 15s 节流。
  2. `agentSession.prewarm` 未携带当前发送选项（`model` / `effort` / `fastMode` / `interactionMode`），导致 `claimOperationStart` 仅以旧 `record.options` 启动子进程，发送时触发 `requiresModelTransitionRestart` 销毁重建或额外 `setOption` 串行 RPC；同时 `MAX_CONCURRENT_PREWARMS = 1` 与 `MAX_PREWARM_LIVE_CHILDREN = 4` 在多标签切换下易触发 `busy` / `capacity` 跳过。
  3. `BotGroupChat` 传入的是合成房间 ID `bot-group:<roomId>`，导致 `store.getRecord` 恒未命中，未能预热真实目标 Bot 会话 `chosenId`。
  4. `zh.json` / `en.json` 与 `NativeChatTurnActivityLine.tsx` 中 `antigravityWaiting` 使用「等待模型响应」/`Waiting for response`、`status.working` 使用「处理中…」/`Working…`，与自然优雅的思考/回复状态脱节。
- **修复方案**：
  - `src/shared/rpc-contract/structured-agent-session/structured-agent-session-params.ts`、`src/main/runtime/rpc/methods/structured-sessions/structured-agent-session.ts`、`src/main/native-chat/agent-session-wire/startup/structured-agent-session-prewarm.ts`、`structured-agent-session-agent-start.ts`、`structured-agent-session-start-eligibility.ts`：为 `PrewarmParams` 增加可选 `options` 并贯通至 `startupOptions`，使预热子进程启动签名与下次 `send` 100% 一致；将受限上限调整为 `MAX_CONCURRENT_PREWARMS = 2`、`MAX_PREWARM_LIVE_CHILDREN = 6`。
  - `src/renderer/src/components/native-chat/composer/focus/use-native-chat-composer-prewarm.ts`、`NativeChatComposerPane.tsx`、`NativeChatComposerWorkspace.tsx`、`use-structured-agent-session.ts`、`use-native-chat-structured-composer-transport.ts`、`BotGroupChat.tsx`：在可见切换、输入框 `focusin` 与键入时触发预热并携带 `readPrewarmOptions()`；`skipped: 'busy'` 立即释放客户端节流以便下次聚焦重试；跳过合成 `bot-group:` ID 并在 `BotGroupChat` 中直接预热真实 `chosenId`。
  - `src/renderer/src/components/native-chat/messages/reasoning/NativeChatTurnActivityLine.tsx`、`DeepSeekActivity.tsx`、`src/renderer/src/i18n/locales/zh.json`、`src/renderer/src/i18n/locales/en.json`：全面打磨等待/思考/回复/工具执行状态文案（如「思考中…」「正在深入思考…」「正在回复…」「正在执行操作…」「正在准备环境…」及对称英文），彻底清除「等待模型响应」。
- **回归测试**：
  - `src/main/native-chat/agent-session-wire/startup/structured-agent-session-prewarm.test.ts`
  - `src/renderer/src/components/native-chat/composer/focus/use-native-chat-composer-prewarm.test.tsx`
  - `src/renderer/src/components/native-chat/antigravity/antigravity-phase1.test.tsx`
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4 通过）
- **重构注意事项**：
  - 任何预热入口都必须透传与 `useStructuredAgentSessionSendOptions` 同源的选项快照，并仅对可见且非合成 `bot-group:` 会话触发，避免隐藏页签空转与预热命中失效。

---

## 十二、限额与额度监控（Rate Limits & Quota）

### BUG-112：限额弹窗（`/usage`）、额度保护提醒、自动恢复与模型选择器限额条存在多处仅限 Codex 的硬编码限制

- **状态**：已修复
- **分类**：限额监控 / 全智能体支持 / P0 防封红线 / 模型选择器与侧栏额度展示
- **现象**：用户反馈限额功能只有 Codex 可以用，切换到 Claude、Antigravity、Grok、DeepSeek Harness（`dsh`）等其他智能体时，`/usage` 不可用、底部 `≤ 1%` 额度保护提醒不触发、Antigravity 缺备用账号快切、Grok 月度/余额耗尽（402）展示缺失、Claude 重启后被动额度缓存丢失、DeepSeek Harness 等按量路由冷冰冰显示「无窗口限额」。
- **根因**：
  1. `supportsSessionAccountUsage`（`src/shared/agent-session/lifecycle/accounts/agent-session-account-usage.ts`）硬编码 `record?.provider === 'codex'`，`structured-agent-session-account-usage.ts` 仅依赖 Codex 的 `adapter.readAccountUsage`，且 `NativeChatAccountUsageDialog.tsx` / `NativeChatAccountUsageCard.tsx` 硬编码 `'Codex usage'` 与 `<ProviderIcon provider="codex" />`。
  2. `NativeChatInterruptedContinue.tsx` 仅读取 `agent === 'codex' ? s.rateLimits.codex : null`，未覆盖 Claude、Antigravity（`buckets`）、Grok（`monthly`）等智能体。
  3. `usage-limit-account-usage.ts` 与 `service-account-refresh.ts` 的 `usageReading`/`requestUsageReading` 仅放行 `'claude' | 'codex'`，`alternate-account-quota.ts` 仅检查 `codex` 与 `claude`，漏掉 `antigravity`；`NativeChatUsageLimitActions.tsx` 的快捷切换模型/提供商按钮也存在 `pane.agent === 'codex'` 限制。
  4. `service-fetch-policy.ts` 的 `liveClaudeUsage` 仅存内存，重启后丢失，且启动初期 `lastClaudeAuthSnapshot` 未就绪时会直接丢弃早期 `stream-json` `rate_limit_event`；`antigravity-usage-failure.ts` 未解析错误响应中的 `Resets in ...` 倒计时；`grok-fetcher.ts` 未针对 HTTP `402` 余额耗尽与 `429` 重置时间及 `prepaidBalance` 做结构化映射；`provider-field-quota-summary.ts` 漏掉 `reading.monthly` 与 `extraUsage` 余额展示。
- **修复方案**：
  - 新增 `src/shared/agent-usage/rate-limits/agent-rate-limit-lookup.ts` 统一所有智能体的限额映射与全窗口（`session`/`weekly`/`monthly`/`buckets`）保护线判定，并接入 `NativeChatInterruptedContinue.tsx`、`structured-agent-session-account-usage.ts`、`NativeChatAccountUsageDialog.tsx` 与 `NativeChatAccountUsageCard.tsx`。
  - 放开 `supportsSessionAccountUsage` 至所有本地智能体；在 `structured-agent-session-account-usage.ts` 为非 Codex 智能体接入 `RateLimitService` 实时状态，并为 `dsh`/按量路由返回友好按量计费卡片。
  - 新增 `src/main/rate-limits/providers/claude/claude-live-usage-cache.ts`，在严格保持 `claudeOAuthUsageEnabled: false` 与零伪造 `User-Agent: claude-code/2.1.0` 轮询（P0 防封红线）前提下，将 `stream-json`/`statusLine` 被动捕获的 Claude 限额持久化到磁盘并在重启后自动恢复未过期窗口。
  - 在 `antigravity-usage-failure.ts` 解析 `Resets in ...` 倒计时生成 100% 已用窗口与重置时间；在 `alternate-account-quota.ts` 补齐 Antigravity 备用账号快切；在 `grok-fetcher.ts` 补齐 HTTP 402 余额耗尽、HTTP 429 `Retry-After`/`x-ratelimit-reset` 与 `extraUsage` 余额；在 `provider-field-quota-summary.ts` 与 `provider-source-account-quota.ts` 补齐 Grok 月度/余额及 DeepSeek Harness 友好按量文案，并同步 `zh.json`/`en.json`。
- **回归测试**：
  - `src/main/rate-limits/all-agents-quota-limits.test.ts`
  - `src/main/rate-limits/providers/claude/claude-anti-ban-p0.test.ts`
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4 通过）
- **重构注意事项**：
  - 严禁在 `/usage`、额度保护提醒、备用账号切换或模型选择器限额条中写死 `provider === 'codex'` 或 `agent === 'codex'`；统一走 `agent-rate-limit-lookup.ts` 与 `RateLimitState`。
  - Claude 严禁重新开启默认 60s OAuth 轮询或发送伪造 `User-Agent: claude-code/2.1.0`；持久化仅保存被动流式/状态栏上报的未过期窗口。

---

## 四十一、右侧边栏顶部标签栏视觉统一（Right Sidebar Top Activity Bar）

### BUG-113：右侧边栏顶部标签栏选中「主页」时其余标签展开文字、「网络」选中态多出黑色底线且图标尺寸色阶不统一

- **状态**：已修复
- **分类**：右侧边栏 UI / 标签栏选中态与图标一致性
- **现象**：
  1. Bot 页面选中「主页」时，旁边的「连接器」「聊天」「文件」全部展开文字，唯独「网络」保持纯图标；切换到其余 4 个标签时又收敛为仅当前项展开文字。
  2. 选中「网络」（及普通工作区任意顶部标签）时，浅灰圆角胶囊底部多出一条突兀的黑色短下划线（`bg-activity-bar-indicator`）。
  3. 「网络」地球图标未选中时渲染为 `20px` + `opacity-60` + `size-10`，明显大于且浅于前 4 个标签的线性图标。
- **根因**：
  1. `RightSidebar.tsx` 在选中 `bot-activity`（主页）时将面板宽度扩至 `defaultBotWidth`（368–420px），触发 `getTopActivityBarLayout` 返回空 `compactIds`；而 `ActivityBarButton` 中 `showLabel = isTop && (isPill ? active || !compact : active)` 让带 `labeledTab: true` 的 4 个标签在宽栏下同时展开文字，未标记 `labeledTab` 的 `network` 则不展开。
  2. `ActivityBarButton` 对 `active && isTop && !isPill` 额外渲染 `bg-activity-bar-indicator` 底部短横线，且 `isPill` 与 `!isPill` 分支对未选中按钮使用了不同的尺寸（`w-7` vs `size-10`）、图标大小（`18` vs `20`）与透明度（100% vs `opacity-60`）。
- **修复方案**：
  - 统一 `ActivityBarButton` 顶部栏（`layout === 'top'`）为单一视觉规范：`showLabel = isTop && active`（永远仅当前选中项展示浅灰圆角胶囊 `bg-foreground/10` + 图标 + 文字），未选中项一律为统一 `h-9 w-8 rounded-md` 纯图标 + Tooltip；彻底移除顶部栏的 `bg-activity-bar-indicator` 黑色底线（仅保留侧栏模式 `layout === 'side'` 的右侧竖线）。
  - 统一顶部栏所有标签与溢出按钮图标为 `size={16}` + `size-4 shrink-0` 及 `text-muted-foreground hover:bg-foreground/5 hover:text-foreground`；`RightSidebarTopActivityBar` 统一使用 `gap-0.5`；`right-sidebar-default-activity-items.ts` 为 `network` 补齐 `labeledTab: isBot`；`getTopActivityBarLayout` 将未选中的 `labeledTab` 项恒定计入 `compactIds`。
- **回归测试**：
  - `src/renderer/src/components/right-sidebar/activity-bar/activity-bar-label.test.tsx`
  - `src/renderer/src/components/right-sidebar/activity-bar/activity-bar-overflow.test.ts`
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4 通过）
- **重构注意事项**：
  - 顶部标签栏不得按 `labeledTab` 或面板宽度拆出两套未选中图标尺寸/透明度或叠加 `bg-activity-bar-indicator` 底线；新增顶部标签一律复用 `ActivityBarButton` 统一胶囊与 `size-4` 图标规范。

---

## 四十二、ACP 会话 MCP 绝对路径解析与失效服务器兜底（ACP MCP Command Resolution）

### BUG-114：ACP（DeepSeek Harness 等）报 `Invalid params: mcpServers[2].command must be an absolute path` 导致会话启动失败、无法发送消息

- **状态**：已修复
- **分类**：ACP 会话启动 / MCP 服务器命令解析
- **现象**：
  - 在 `1.4.249` 中使用 DeepSeek Harness（`dsh --profile acp`）等 ACP 代理发送消息时，会话直接启动失败并报错：`DeepSeek Harness couldn't start. Send your message to try again.` / `Invalid params: mcpServers[2].command must be an absolute path`，一条消息都发不出去。
- **根因**：
  1. ACP 协议的 `session/new` / `session/load` 严格要求每个 stdio MCP 服务器的 `command` 为绝对路径。
  2. `src/main/acp/launch/acp-mcp-server.ts` 的 `resolveAcpMcpServerCommands` 存在三处缺陷：未展开 `~/` 前缀（被误当成相对路径拼到 `cwd` 下）；搜索 `PATH` 时未合并进程 `PATH` 与 `/opt/homebrew/bin`、`/usr/local/bin`、`~/.local/bin`、`/usr/bin`、`/bin` 等常见目录；当任意裸命令（如本机未安装的命令或空命令）无法解析为绝对路径时直接原样透传给 ACP，导致单个失效 MCP 拖垮整个 ACP 会话。
- **修复方案**：
  - 在 `src/main/acp/launch/acp-mcp-server.ts` 统一增强 `resolveAcpMcpServerCommands`：
    - 支持 `~/` 与 `~\` 展开为 `os.homedir()`；
    - 合并服务器自定义 `PATH`、会话 `env.PATH`、进程 `process.env.PATH` 以及平台常见系统目录（`/opt/homebrew/bin`、`/usr/local/bin`、`~/.local/bin`、`/usr/bin`、`/bin` 等），复用 `resolveCliCommandAsync` 解析全部裸命令为真实绝对路径；
    - 保留 `cua-driver` 的 `PATH` 优先 + macOS `CuaDriver.app` 兜底；
    - 对解析后仍非绝对路径或为空的 stdio MCP 服务器，打印 `[acp-mcp]` 警告日志并安全过滤跳过，绝不向 ACP 传入非法相对路径。
- **回归测试**：
  - `src/main/acp/launch/acp-mcp-server.test.ts`
  - `src/main/mcp-servers/cua-driver-command-resolution.test.ts`
  - `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`（4/4 通过）
- **重构注意事项**：
  - 所有传给 ACP `session/new` / `session/load` / `session/resume` 的 `mcpServers` 必须经过 `resolveAcpMcpServerCommands`，且该函数必须保持不变量：返回的任意 stdio 服务器其 `command` 均为绝对路径，不可解析的条目一律记录警告并跳过。

---

## 四十三、新建会话与空白草稿

### BUG-115：项目新建会话打断输入，空白草稿切换工具时重复开页

2026-12-28 修复。项目铅笔原先先显示整份工具菜单，快捷键打开工作区表单。跨工具选择模型总会启动新会话，单独修改渲染进程标签还会被主进程旧快照覆盖。

现在两个入口共用项目启动逻辑。原生工具、账号对应的路由、模型和思考等级按执行主机记忆。右键和更多菜单共用指定工具与隔离工作树选项。主进程核实发送记录、对话内容和进程归属后才可替换草稿配置，随后同步现有标签。

重构注意事项如下。

- 不用可见消息数量判断草稿。已有发送、分叉、恢复的历史或无法确认的记录都不可覆盖。只有当前空白草稿预热生成的句柄可随工具更换而释放。
- 旧工具停止且写入权限释放后才切换。保留会话、标签、分组及未发送文字。切换后再次接收标签快照也不能回退，禁止给旧会话再开空页。
- 状态订阅只选取稳定引用或标量。切换时不得将本机账号路由带到远程主机。文件夹项目不展示隔离工作树入口。

验证覆盖 `project-direct-chat.test.tsx`、`switch-draft-record.test.ts`、预热测试、四视图渲染和 Electron 实机点击。详见[本次报告](reports/2026-12-28-direct-new-chat.md)。

---

## 四十四、侧栏额度环

### BUG-116：普通会话左下角仍显示全部智能体额度环

普通会话原先只把当前供应商排到第一位，仍将完整账号列表渲染为额度环。切换草稿智能体时，旧会话的异步账号结果还可能影响新会话。

- **修复方案**：Bot 主页、主聊天、群聊和无活动智能体时保留全部已配置入口。普通原生聊天按当前标签页、终端按当前分屏识别智能体，仅过滤左下角的环。弹窗保留全量账号，优先展示当前智能体。按量计费的 DeepSeek Harness 使用中性环，不估算剩余额度。
- **重构注意事项**：Zustand 和 `useSyncExternalStore` 的 selector 只能返回原始值或稳定引用。禁止在返回值中新建 `[]`、`{}` 或派生数组，过滤和排序放入 `useMemo`。账号快照须同时匹配会话 ID 和智能体，切换标签或原地换模型都要复核。保持 24px 环与 14px 图标同心。
- **回归测试**：`sidebar-account-system-default.test.tsx` 用真实 store 切换前台状态并检查无关写入的渲染次数。几何测试、四视图冒烟及 Electron 截图见[验证报告](reports/2026-12-27-sidebar-rings-context.md)。

---

## 四十五、侧栏左下角设置齿轮直达与账号菜单收口

### BUG-117：左下角独立设置齿轮交互与系统工具项归属反复回退

2026-12-28 初版恢复齿轮后把整套二级菜单挂回齿轮按钮；**2026-12-30 经用户明确确认最终交互（提交 `e70fda01e`，覆盖 12-28 旧规）**：设置齿轮直接一键打开设置页，其余工具项统一收口在头像账号菜单的「管理账号」下方。

- **最终确认方案（2026-12-30）**：
  - 在 `src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.tsx` 保留左下角最右侧独立「设置（⚙️）」齿轮按钮（`data-sidebar-settings-button=""`），点击**直接一键打开设置页**（`openSettingsFromAccountMenu()`，不再弹出二级菜单），保留快捷键提示（`⌘,`）与有更新时的提醒黄点。
  - 在 `src/renderer/src/components/sidebar/chrome/SidebarAccountMenuContent.tsx` 统一由头像/用户名按钮（`data-sidebar-tavro-account-button=""`）承接账号与工具弹窗（`data-sidebar-account-menu=""`）：顶部展示当前头像/用户名/邮箱与「管理账号」（未登录态保留去登录入口），其下方统一放置「添加账号」「显示/隐藏 Tavro 宠物」「环境检测」「重启更新（仅待重启时）」「检查更新」（原地切换带右上角关闭按钮的更新中心浮层）与「关于 Tavro」，底部（已登录态）保留「退出登录」。
- **重构注意事项**：
  - **严禁**再把二级弹窗菜单挂回设置齿轮按钮，也严禁移除左下角直达设置的独立齿轮按钮；左下角更新重启采用两阶段流转：检测到新包时**先仅弹出白黑色 `SidebarRestartConfirm` 卡片（「重启 / 稍后」），不叠加黄色条**；点击「稍后」收起卡片后切换为底部黄色 `SidebarDeferredRestartBar` 提醒条，点击黄条「重启」重新弹出白黑卡片。齿轮右上角的小黄点（`bg-status-warning`）必须与内部一一对应：点进设置页后，左侧「通用」导航项、首屏顶部「下载与更新」行与「新版本已安装 · 重启更新」条、以及「关于」标题均亮同款小黄点；头像菜单的「重启更新 / 检查更新」行亦带同款小黄点。所有用户已确认的交互修改必须直接落到源码并提交到分支，不能停留在未提交的设计稿或原型中。
  - 保持 Zustand / `useSyncExternalStore` selector 仅返回原始值或稳定引用，禁止返回每次新建的 `[]` / `{}` / 派生数组。
- **回归测试**：
  - `SidebarTavroAccountMenu.test.tsx`、`SidebarAccountSwitcher.test.tsx`、`SettingsHomeTop.test.tsx`、`workbench-render-smoke.test.tsx`（4 套 38 项全部通过）。

---

### BUG-118：新建空白会话切换跨 CLI 品牌或提供商后，底层未同步切换目标 CLI

2026-12-28 修复。新建空白会话沿用上一个智能体后，在底部模型选择器切换品牌或通过「选择提供商」弹窗切换到跨 CLI 提供商时，界面或底层 `record.provider` 未同步切换到目标 CLI。

- **根因**：
  1. `resolveBrandBrowseTarget` 在 `localChat` 场景下未优先路由到目标原生 CLI：当当前客户端的共享 API 供应商目录同时包含其他品牌模型时，点击顶层品牌图标会停留在原 CLI。
  2. `useNativeChatModelBrowser` 未将 `dshProviders` 传入 `sourceCatalogs`，且 `cross-client-api-source.ts` 中 `providersForApp` 对 `dsh` 直接返回空数组，导致跨 CLI 选择 DeepSeek Harness 时无法解析其供应商目录。
  3. `NativeChatSessionOptionPopover` 在构造 `routeFor` 时未按 `app === currentClientApp` 隔离 `currentEffort` / `defaultEffort`，且跨 CLI 切换后未关闭弹窗；`startNativeChatModelRoute` 与 `useNativeChatCcSwitch.startChat` 的 `model` 参数必传，阻碍了无显式模型时的跨 CLI 切换。
  4. `NativeChatModelSources` 在选择跨 CLI 官方/订阅账号（`detectCcsProviderBrand` 返回 `other`）时直接回退到旧会话的 `props.brand`，导致切到 Codex 等目标 CLI 后模型列表仍拉取旧品牌的官方目录。
- **修复方案**：
  - 在 `resolveBrandBrowseTarget` 增加 `localChat` 分支，将 `google`、`xai`、`openai`、`anthropic` 品牌分别路由到 `antigravity`、`grok`、`codex`、`claude` 原生 CLI；在 `useNativeChatModelBrowser` 与 `providersForApp` 补齐 `dshProviders` 支持。
  - 在 `NativeChatSessionOptionPopover` 按 `app === currentClientApp` 隔离 effort，跨 CLI 切换成功后自动关闭弹窗，并将 `startNativeChatModelRoute` / `startChat` 的 `model` 放宽为可选；在 `NativeChatModelSources` 对跨 CLI 或账号类提供商回退为 `clientModelBrand(app)`。
  - 主进程 `switchDraftChat` 在确认 `admittedSendCount === 0` 且无历史消息后，先调用 `host.cancelDraftPrewarm(sessionId)` 停止旧预热进程并释放 lease，再原子更新 `record.provider`、`accountHome`、`ccSwitch`、`options` 并刷新标签。
- **回归测试**：`src/main/cc-switch/switch-draft-chat.test.ts`、`src/renderer/src/components/native-chat/session/options/controls/cross-client-api-source.test.ts`、`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`。
- **重构注意事项**：禁止在 Zustand / `useSyncExternalStore` selector 中返回每次新建的 `[]` / `{}` 或派生数组引用；`resolveBrandBrowseTarget` 在 `localChat` 下不得被共享 API 目录拦截；`switchDraftChat` 必须先校验无真实发送记录并取消预热，才允许原地切换底层 CLI。

---

### BUG-122：Claude 封闭隔离环境下 Shield 清洗剥离防遥测/时区变量且 macOS 沙箱未拦截本机系统指纹探测

2026-12-28 修复。Claude 运行在受保护/代理隔离环境时，存在三处隐私与指纹防探测缺口：一是 `shield-environment-scrubber.ts` 的白名单未保留防遥测环境变量（`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`、`DISABLE_TELEMETRY`、`DISABLE_ERROR_REPORTING`、`DO_NOT_TRACK`）和 `TZ`，也未锁定 `LC_CTYPE` / 清理 `__CF_USER_TEXT_ENCODING`、`LC_TIME` 等本机区域泄露变量，导致启用隔离后反而剥离防遥测与出口时区、回退暴露本机 `Asia/Shanghai` 与 `zh-Hans_JP`；二是 `shield-session-launch.ts` 仅读取 `binding.trustedTimezone` 与 `node.timezone`，未复用 `ShieldSettingsStore.healthCache` 或 `NetworkMonitorService` 已有缓存的出口时区，无显式绑定时无法自动对齐 `TZ`；三是 macOS Seatbelt 沙箱规则未限制 `system_profiler`、`ioreg`、`scutil`、`networksetup`、`ifconfig`、`arp` 等硬件/网络指纹探测命令及 `.GlobalPreferences.plist`、`/Library/Preferences/SystemConfiguration/*.plist` 等系统偏好读取。

- **根因**：
  1. `PROVIDER_ALLOWED_ENV_KEYS.claude` 缺少 Claude 防遥测环境变量；`scrubShieldEnvironment` 在 `launch.timezone` 为空时不保留非中国区出口 `TZ` 也无 Claude 兜底，且未清理 macOS 编码/细粒度 `LC_*` 泄露变量。
  2. `prepareShieldLaunch` 未从内存缓存（`ShieldSettingsStore.healthCache` 与 `NetworkMonitorService.snapshot().egress`）读取已探测的代理出口时区。
  3. `shield-seatbelt-profile.ts` 仅限制了写权限与个人敏感目录，未对非开发必需的系统指纹探测工具与系统偏好文件加 `process-exec` / `file-read*` 限制。
- **修复方案**：
  - 在 `src/main/network/managed/claude-process-guard.ts` 导出无阻塞缓存出口时区解析函数（`readCachedNetworkMonitorEgress`、`resolveTimezoneFromEgress`、`isChinaRegionTimezone`），并在守护环境注入时剥离 `__CF_USER_TEXT_ENCODING` 与 `LC_TIME` 等细粒度区域变量。
  - 在 `src/main/security/shield/shield-environment-scrubber.ts` 白名单补齐 Claude 防遥测变量及 `CARGO_HOME`/`RUSTUP_HOME`/`PNPM_HOME`/`VIRTUAL_ENV` 等工具链路径变量，锁定 `LANG=en_US.UTF-8`、`LC_ALL=en_US.UTF-8`、`LC_CTYPE=en_US.UTF-8`、`LANGUAGE=en_US:en`，并为 Claude 自动保留出口 `TZ` 或优雅兜底为 `America/Los_Angeles`（绝不在启动热路径发起阻塞网络请求）。
  - 在 `src/main/security/shield/shield-settings-store.ts` 增加纯内存只读 `getCachedTimezone`，并在 `src/main/security/shield/shield-session-launch.ts` 按 `binding.trustedTimezone → node.timezone → healthCache → networkMonitor.egress → America/Los_Angeles` 顺序同步对齐启动 `TZ`。
  - 在 `src/main/security/shield/shield-policy.ts`、`shield-seatbelt-profile.ts`、`shield-types.ts`、`shield-context.ts` 收紧 macOS 沙箱规则：对非标准隔离档禁用 `system_profiler`/`ioreg`/`scutil`/`networksetup`/`ifconfig`/`arp` 执行，禁止读取 `.GlobalPreferences.plist`、`Library/Preferences/ByHost` 与 `/Library/Preferences/SystemConfiguration/{preferences,NetworkInterfaces,com.apple.airport.preferences}.plist`，同时保持 `git`/`node`/`pnpm`/`python`/`cargo`/`rustc`/Claude CLI 及本地代理连接正常工作。
- **回归测试**：`src/main/security/shield/__tests__/shield-environment-scrubber.test.ts`、`src/main/network/managed/claude-anti-ban-p0.test.ts`、`src/main/security/shield/__tests__/shield.test.ts`、`src/renderer/src/app-shell/workbench-render-smoke.test.tsx` 及真实 macOS `sandbox-exec` 实机验证。
- **重构注意事项**：
  - 严禁在 `prepareShieldLaunch` 等启动热路径发起同步或阻塞网络探测；出口时区只允许复用已有内存缓存或优雅兜底。
  - 任何 Shield 环境清洗改动不得剥离 `CLAUDE_CONFIG_DIR`、代理变量、`PATH`、开发工具链路径或 Claude 防遥测变量，且必须维持 P0 防封红线（`claudeOAuthUsageEnabled=false`、零伪造 `User-Agent`）。
  - 后续调整 Seatbelt 规则后必须在真实 macOS 上验证 `git`、`node`、`pnpm`、`python3`、`cargo`、`rustc` 与 `claude --version` 均可正常执行。

---

### BUG-123：Claude 使用期间代理断流/停住未及时硬拦截与切断活跃隧道，存在静默卡死或泄露风险

2026-12-28 修复。对标 Muyu.app 的 `strictFailClosed` 与 `cutFailedRoute` 机制审计发现：当代理软件停止、端口关闭或端口仍监听但上游卡死/黑洞无流量时，Tavro 原先缺少运行期断流熔断与首字节停滞检测——已建立的 Claude 隧道不会即时切断，新请求仍会重复拨号等待 10 秒超时，且 `refreshAutoClaudeProxy` 异步完成时在手动代理模式下存在误触发 `onRouteChanged` 的竞态；界面也缺少面向普通用户的大白话拦截提示。

- **根因**：
  1. `network-transport.ts` 与 `network-forwarding.ts` 仅有初始 10 秒连接超时，对代理端口开着但 `CONNECT` 握手卡死或乐观返回 `200` 后上游零字节黑洞无响应的场景无停滞检测。
  2. `NetworkService` 缺少 Claude 代理断流熔断器：代理端口关闭或活跃隧道因代理进程退出而被重置时，不会立即拉闸拦截后续请求或主动切断其他活跃外部 Claude 隧道。
  3. `ManagedNetworkRouting.refreshAutoClaudeProxy` 未判断当前是否仍处于无手动地址的 `auto` 模式，后台探测返回后可能误断已切换为手动代理的连接。
  4. 渲染层未订阅代理断流状态，用户无法在第一时间看到清晰的大白话拦截提醒。
- **修复方案**：
  - 新增 `src/main/network/managed/claude-proxy-liveness-probe.ts`、`claude-proxy-stall-guard.ts` 与 `claude-proxy-stall-guard-factory.ts`，实现零外部流量/零本地 DNS 解析的本地代理协议探活（HTTP `OPTIONS *` / SOCKS5 握手）、首字节停滞计时器（仅在收到首字节前生效，绝不误杀正常慢速流式思考或空闲连接）及断流熔断器。
  - 在 `network-forwarding.ts`、`network-service-connections.ts`、`network-service.ts` 与 `network-transport.ts` 接入熔断与强制 Fail-Closed 校验：受保护 Claude 外部请求绝不回退直连或触发本地 DNS 解析；一旦检测到代理端口不可达、握手超时或首字节黑洞无流量，立即本地返回 `503` 拦截并切断全部活跃外部 Claude 隧道；代理恢复响应后自动解除拦截。
  - 修复 `managed-network-routing.ts` 中 `refreshAutoClaudeProxy` 仅在 `mode === 'auto' && !url` 时触发 `onRouteChanged`。
  - 通过 `network-settings-ipc.ts` 与 preload 广播 `settings:managed-network:claude-proxy-guard-changed`，新增 `ClaudeProxyBlockNoticeCard.tsx`（挂载于 `AppNotificationCards.tsx`）并同步更新 `NetworkClaudeGuardBanner.tsx`、`use-claude-guard-watchdog.ts` 与 `ClaudeLeakProtectionChip.tsx`，使用大白话文案并支持右上角 `×`、点击外部与 `Esc` 关闭。
- **回归测试**：`src/main/network/managed/claude-proxy-stall-guard.test.ts`（含可控本地模拟代理「正常放行 → 黑洞无流量停滞 → 关闭端口 → 零直连与零 DNS 泄露 → 恢复后自动放行」全流程集成验证）、`src/renderer/src/components/notifications/ClaudeProxyBlockNoticeCard.test.tsx`、`src/main/network/managed/proxy-anti-leak.test.ts`、`src/main/network/managed/claude-leak-health.test.ts`、`src/renderer/src/app-shell/workbench-render-smoke.test.tsx` 及隔离 Electron 实机截图验证。
- **重构注意事项**：
  - 首字节停滞计时器必须在收到上游任意首字节（`firstResponseAt`）后立即清除，严禁对已建立的正常慢速思考/流式响应或空闲长连接误触发断流拦截。
  - 受保护 Claude 外部连接在 `connectServiceConnection` 中必须硬断言存在上游代理 URL，禁止任何异常分支回退直连或触发本机 DNS 解析。
  - 面向用户的断流提示卡片与横幅严禁出现「Kill-Switch」「Seatbelt」「Fail-Closed」「出口漂移硬拦截」「Wave」等内部术语，且浮层必须保留右上角 `×`、点击外部与 `Esc` 关闭能力。

---

### BUG-124：Codex/Claude 模型来源选择器与左下角额度环切换器中同一订阅账号跨源重复显示 3 条

2026-12-29 修复。同一订阅账号（如同一 ChatGPT Team 工作区）在模型来源选择器（`NativeChatModelSources` / `NativeChatModelSourceList`）中重复出现 3 条订阅卡片（`account:system` + 托管账号 `account:<uuid>` + CC Switch DB `OpenAI Official (...)`），在左下角额度环切换器（`SidebarAccountSwitcher`）中也会同时出现托管账号与 `__system_default__` 两条同工作区记录。与 `BUG-009` 不同：`BUG-009` 仅隐藏了合成的「客户端当前配置」（`showNative`）占位行，未处理 `ccSwitch:accounts` 内部 `account:system` 与托管账号的同工作区重复，也未处理 `ccSwitch:list` 中 CC Switch `authentication: 'official'` 占位行与 `account:*` 的跨源重复。

- **根因**：
  1. `cc-switch-ipc.ts` 与 `cc-switch-effective-route.ts` 调用 `projectSubscriptionProvidersViaRust` 时未传递 `providerAccountId`、`workspaceAccountId`、`organizationUuid` 等强身份字段；Rust `project_subscription_providers` 无条件追加 `account:system` 且仅按 Tavro 内部 UUID 去重。
  2. `use-cc-switch-providers.ts` 直接 `parts.flat()` 拼接 `ccSwitch:accounts` 与 `ccSwitch:list`，未在存在 `account:*` 订阅条目时过滤 CC Switch DB 中不持独立凭据的 `authentication: 'official'`（`ccs-*`）占位行。
  3. `provider-quota-ring-accounts.ts`（`buildProviderQuotaAccountEntries`）仅按 `accountId` 去重，未按 `providerAccountId` / `workspaceAccountId` / `organizationUuid` 折叠同工作区的 `__system_default__` 记录。
- **修复方案**：
  - 在 `CodexSystemDefaultIdentity` 补齐 `workspaceAccountId`，并在 `cc-switch-ipc.ts`、`cc-switch-effective-route.ts` 与 `rust-account-projection-client.ts` 将 `systemDefault` 与托管账号的强身份字段（`providerAccountId`、`workspaceAccountId`、`organizationUuid`）传入 Rust `project_subscription_providers`。
  - 在 `native/tavro-rust/crates/tavro-usage/src/account_projection.rs` 按强身份匹配折叠重复的 `account:system`（若 `activeAccountId === null` 则将 `current: true` 继承给匹配托管账号）；当同邮箱指向不同 `workspaceAccountId` / `providerAccountId` / `organizationUuid`（如 Personal vs Team）时严格保留 `account:system` 不误删。
  - 在 `src/renderer/src/hooks/use-cc-switch-providers.ts` 新增纯函数 `filterDuplicateOfficialCcSwitchProviders`，当 `codex`/`claude` 存在 `account:*` 时过滤非 `account:*` 的 `authentication: 'official'` 占位行，同时绝不过滤 `authentication: 'api'` 提供商，并在 `use-native-chat-cc-switch.ts` 保留当前会话已显式选中的历史 `ccs-*` `official` 路由。
  - 在 `provider-quota-ring-accounts.ts`、`use-active-session-quota-accounts.ts`、`use-sidebar-account-switcher.ts` 与 `ProviderQuotaRingRail.tsx` 同步引入基于强身份的系统默认折叠规则，保持左下角额度环切换器与模型来源选择器去重一致。
- **回归测试**：`native/tavro-rust/crates/tavro-usage/src/account_projection.rs`（`cargo test`）、`src/main/rate-limits/rust-account-projection.test.ts`、`src/renderer/src/hooks/use-cc-switch-providers.test.ts`、`src/renderer/src/components/status-bar/usage/session-quota-accounts.test.ts`、`src/renderer/src/app-shell/workbench-render-smoke.test.tsx` 及隔离 Electron 实机明暗主题截图验证。
- **重构注意事项**：
  - 去重必须以强身份（Codex `providerAccountId`/`workspaceAccountId`，Claude `organizationUuid`）为准，严禁仅按邮箱字符串折叠同邮箱下的 Personal 与 Team 不同工作区。
  - 任何对 `ccSwitch:list` 的去重过滤必须严格限定于 `authentication === 'official'` 且非 `account:*` 的占位项，严禁过滤 `authentication === 'api'` 中转提供商，且需兼容历史会话已显式绑定的 `ccs-*` 路由。
  - 修改 `native/tavro-rust` 后必须同步执行 `pnpm run build:rust-runtime` 重新生成本地 `tavro-rust` 二进制，确保 Vitest 与 Electron 加载最新原生产物。

---

### BUG-128：出口 IP 主源 `api.ipapi.is` TLS 重置或超时时串行降级单源导致「网络详情」大面积「未知」且跨国广播识别失效

2026-12-29 修复。当 `https://api.ipapi.is/` 在代理链路上发生 TLS `ECONNRESET`、超时或限流时，原 `network-egress-probe.ts` 串行降级到 `ip-api.com` 后直接返回，导致运营商网站（`carrierDomain`）、地址段（`routeCidr`）、滥用名单（`abuseList`）及许多住宅/跨国广播 IP 的 `as`/`reverse` 缺失，且部分节点将实际美国落地 IP 误报为西班牙注册地，造成右侧「网络详情」大面积显示「未知」且跨国广播识别失效。

- **根因**：
  1. `EXIT_PROBE_URLS` 采用串行单源降级，任一备选源成功即直接返回，无法聚合多源优势字段。
  2. `network-egress-payload-parser.ts` 仅覆盖 `api.ipapi.is`、`ip-api.com`、`ipinfo.io`、`ipapi.co`，未解析 `ip.guide`（`network.cidr` / `autonomous_system`）、`ipwho.is`（`connection.domain` / `timezone.id`）、`api.ipquery.io`（`risk` 风控标记）与 `api.ip.sb`（数值 `asn` / `asn_organization`）。
- **修复方案**：
  - 在 `src/main/security/network-monitor/network-egress-source-parsers.ts` 与 `network-egress-payload-parser.ts` 新增 `ip.guide`、`ipwho.is`、`api.ipquery.io`、`api.ip.sb` 结构解析与异常载荷防御（`success: false` / `error: true` / 对象错误）。
  - 在 `src/main/security/network-monitor/network-egress-multi-source.ts` 实现 `mergeMultiSourceEgressSignals`：IP 多数/权威一致性保护（丢弃不一致脏源）、实际落地位置优先序（`ipinfo.io` > `ip.guide` > `ipwho.is` > `api.ip.sb` > `ipapi.co` > `ip-api.com` > `ipquery.io`）、跨国广播注册地（`registeredCountryCode`）交叉识别、BGP 地址段（`routeCidr`）与 ASN、运营商域名（`carrierDomain`）与剥离 `AS\d+` 前缀的运营商名称、基于 `risk` + `hosting` 的 `networkType` 与 `abuseList` 合并。
  - 在 `src/main/security/network-monitor/network-egress-probe.ts` 保留 `api.ipapi.is` 单请求快速路径；主源失败时并发（`Promise.allSettled`）请求 5 个高权威源并交叉合并，全部失败时再依次回退 `api.ip.sb/geoip` 与 `ipapi.co/json/`，全程走当前代理 + `family: 4` + 严格超时，不引入 `electron` 顶层依赖。
- **回归测试**：`src/main/security/network-monitor/__tests__/network-egress-multi-source.test.ts`、`src/main/security/network-monitor/__tests__/network-monitor-egress-probe.test.ts`、`src/main/security/network-monitor/__tests__/p1-hardening.test.ts`、`src/main/security/network-monitor/__tests__/network-monitor-proxy.e2e.test.ts`、`src/main/network/managed/proxy-anti-leak.test.ts`、`src/renderer/src/app-shell/workbench-render-smoke.test.tsx` 及隔离 Electron 实机明暗主题截图验证。
- **重构注意事项**：
  - `src/main/security/network-monitor/` 必须保持纯 Node / `daemon-entry` 兼容，严禁引入任何 `electron` 顶层导入。
  - 并发多源合并必须先按多数/权威 IP 过滤掉不一致的条目，防止切换代理节点瞬间混拼两个不同出口 IP 的字段。

---

### BUG-134：聊天发送翻译对纯文本或带 `[Image #N]` 消息误报保留标记错误，且错误横幅透出原始 Electron IPC 与错误类名前缀

2026-12-29 修复。启用聊天发送翻译（尤其是本地 `llama-server` 小参数模型）后，用户发送普通纯文本（如 `现在你看看环境咋样`）或带图片附件前缀的消息（如 `[Image #1] 这个图片你无法访问查看么？`）时，输入框上方红色错误横幅弹出原始技术报错 `Error invoking remote method 'nativeChatTranslation:outgoing': TranslationPlaceholderError: 翻译时未能完整保留原文中的代码或链接，已保留原文。请重试翻译，或关闭翻译后直接发送原文。`。

- **根因**：
  1. **纯文本无占位符仍注入 `[[KEEP_N]]` 指令并执行占位符校验**：`translationBlockPrompt()` 在 `values.length === 0` 时依然向模型下发 `Preserve ... every [[KEEP_N]] placeholder verbatim` 提示词，本地小模型容易幻觉输出 `[[KEEP_0]]` / `[[KEEP_N]]` 或括号片段；同时 `restoreTranslation()` 未在 `values.length === 0` 时直接返回，导致纯文本误触发 `TranslationPlaceholderError`。
  2. **`[Image #N]` 大小写漏匹配且未做边界隔离**：`chat-translation-text.ts` 中 `protectTranslation()` 的正则 `\[(?:image|file|attachment)[^\]\n]*\]` 区分大小写，未匹配大写开头的 `[Image #1]`；且 `chat-translation-blocks.ts` 仅隔离整行 `<attached-image .../>`，未隔离独立行或行首/行尾的 `[Image #N]` / `<attached-image .../>` 标记，使其被送入小模型翻译或占位符替换。
  3. **渲染层错误清洗正则仅匹配固定 `Error: `**：`nativeChatTranslationError()`（`src/renderer/src/components/native-chat/translation/native-chat-translation-state.ts`）仅剥离 `/^Error invoking remote method '[^']+': Error: /`，当主进程抛出自定义子类 `TranslationPlaceholderError`（`this.name = 'TranslationPlaceholderError'`）时匹配失败，导致整个 IPC 通道名和 JS 错误类名透出到用户可见横幅。
- **修复方案**：
  - `src/shared/tavro-tools/chat-translation-blocks.ts`：扩展独立附件行与段落首尾边界隔离，将独立行及行首/行尾的 `[Image #N]` / `[File #N]` / `[Attachment #N]` / `<attached-image|file .../>` 标记拆分为 `preserved` 段，完全不送入翻译模型；`[Image #N](url)` 是 Markdown 链接，不拆分，整条仍由占位符保护。
  - `src/shared/tavro-tools/chat-translation-text.ts` 与 `src/main/tavro-tools/translation/translation-segment-executor.ts`：
    - `protectTranslation()` 兼容 `[Image ...]` / `[File ...]` / `[Attachment ...]` 大小写，保护句中附件标记；
    - `restoreTranslation()` 与 `restorePartialTranslation()` 在 `values.length === 0` 时直接返回译文，纯文本绝不触发 `TranslationPlaceholderError`；
    - `translationBlockPrompt()` 增加 `hasPlaceholders` 开关，当当前分段无受保护占位符时省略 `[[KEEP_N]]` 提示指令。
  - `src/renderer/src/components/native-chat/translation/native-chat-translation-state.ts`：升级 `nativeChatTranslationError()`，统一剥离 Electron IPC 包装前缀（含嵌套 `Error:`）与任意 `*Error:` 类名前缀，空消息兜底友好中文提示。
- **回归测试**：`src/shared/tavro-tools/chat-translation-text.test.ts`、`src/main/tavro-tools/translation/chat-translation-service.test.ts`、`src/renderer/src/components/native-chat/translation/native-chat-translation-state.test.ts`、`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`。
- **重构注意事项**：
  - 面向无受保护代码块/链接的纯文本分段，严禁在 prompt 中提及 `[[KEEP_N]]` 占位符语法，也严禁在 `values.length === 0` 时抛出 `TranslationPlaceholderError`。
  - 所有经过 Electron `ipcMain.handle` 抛回渲染层的自定义 `Error` 子类（如 `TranslationPlaceholderError`、`TranslationTransportError`），渲染层错误清洗必须匹配通用 `[A-Za-z_$][\w$]*Error:` 而非写死 `Error:`。

---

### BUG-135：Claude 账号在侧栏与账号弹窗中始终没有额度

2026-12-29 修复。登录 Claude 并正常对话后，账号弹窗仍没有 5 小时和每周额度条，左下角图标也没有圆环。

- **根因**：Tavro 默认关闭 `/api/oauth/usage` 轮询，只读 CLI 的 `rate_limit_event`。CLI 2.1.358 在额度充足（`status: allowed`）时不带顶层 `utilization`，两个窗口的百分比都在 `rate_limit_info.unifiedWindows` 里。解析器只认顶层字段，因此每条读数都被静默丢弃，缓存文件也从未生成。
- **修复方案**：`src/main/rate-limits/providers/claude/claude-stream-json-rate-limit.ts` 从 `unifiedWindows` 读取 `five_hour` 与 `seven_day`，顶层字段存在时仍优先使用。
- **回归测试**：`src/main/rate-limits/providers/claude/claude-anti-ban-p0.test.ts` 使用从真实 CLI 抓取的事件结构。
- **重构注意事项**：不要为补额度重新默认开启 OAuth 轮询，也不要移除防护环境变量；升级 Claude CLI 后若额度再次消失，先抓一条真实事件核对字段。
