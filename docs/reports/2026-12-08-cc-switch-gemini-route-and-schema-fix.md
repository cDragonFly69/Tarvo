# CC Switch 路由切换不可用与 Gemini 工具 Schema 协议修复报告

本次修复针对切换到 CC Switch 配置（特别是 `CC Switch · Gemini` 下的 `gemini-4-neon`）后新会话报「无法确认聊天连接」、模型来源报 `This chat is unavailable on the local Tavro host.` 以及实发消息触发上游 HTTP 400 的问题。代码修改、本机 `codex` CLI 实测与自动化回归测试均已完成。

## 根因分析

这次故障由四个叠加问题共同触发，前端新建会话校验失败导致主进程未落盘会话，进而放大了前端竞态和真实对话时的协议不兼容。

- **新建路由会话参数不匹配**：[NativeChatSessionOptionPopover.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx) 传入默认的 `pendingEffort`（`medium`）启动新会话，但 [open-model-route-chat.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/lib/agent-session/launch/open-model-route-chat.ts) 把 `effort ?? route?.effort` 写入 `sessionOptions`，导致 API 提供商无推理档位时出现 `options.effort = "medium"` 而 `ccSwitchRoute.effort = undefined`。主进程 [structured-agent-session-create-route.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/runtime/rpc/methods/structured-sessions/creation/structured-agent-session-create-route.ts) 判定 `route.effort !== options?.effort` 拒绝建表，前端遂显示「无法确认聊天连接」。
- **会话尚未创建完成就拉取路由状态**：[use-native-chat-cc-switch.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-cc-switch.ts) 在标签页挂载时立即调用 `ccSwitch.selection(sessionId)`，且未订阅启动状态变更，导致在 `agentSession.create` 完成前或失败后持续残留 `This chat is unavailable on the local Tavro host.`。
- **空白会话原地切换提供商失效**：[use-native-chat-model-browser.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts) 在当前会话尚无 `currentModel` 时直接跳过 `control.select(...)`，使空白会话点选 CC Switch 提供商无法落地。
- **Gemini 工具声明协议转换触发上游 400**：本机 `codex` CLI v0.174.0 发送约 400 KB 的内置及 MCP 工具声明时，[model-gemini-request.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/protocol/model-gemini-request.ts) 未展开 `$defs`/`definitions` 中的局部 `$ref`，也未过滤整型字段上的数字型 `enum` 与非 v1beta 字段，被上游 Gemini 接口以 HTTP 400 拒绝。

## 修复内容

围绕创建一致性、状态同步与协议清洗做了五处联动修复。

- **对齐创建参数与路由约束**：[open-model-route-chat.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/lib/agent-session/launch/open-model-route-chat.ts) 仅在 `route` 存在时采用 `route.effort`；[structured-agent-session-launch-create-message.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/lib/agent-session/launch/structured-agent-session-launch-create-message.ts) 在存在 `ccSwitchRoute` 时强制同步 `options`、`firstMessage.selection` 与 `optionsMode: 'replace-model-selection'`。
- **传递有效推理档位并修复原地切换**：[NativeChatSessionOptionPopover.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx) 与 [use-native-chat-model-browser.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts) 将 `requestedEffort` 透传给 `routeFor` 做合法性裁剪，并允许 `currentModel` 为空时从目标提供商默认模型完成原地切换。
- **订阅会话启动生命周期消除竞态报错**：[use-native-chat-cc-switch.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-cc-switch.ts) 在 `pending` 阶段使用启动路由作为乐观态，待启动发布后立即刷新 `ccSwitch.selection`，避免误报本地宿主不可用。
- **完善 Gemini 工具 Schema 清洗器**：抽离 [model-gemini-schema.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/protocol/model-gemini-schema.ts) 并在 [model-gemini-request.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/protocol/model-gemini-request.ts) 中调用，递归展开局部 `$ref` 并防范环引用，将可空联合类型折叠为 `nullable: true`，合并 `allOf`/`oneOf`，移除非字符串枚举和不被 Gemini v1beta `Schema` 支持的关键字。

## 实测与回归验证

除静态检查与单元测试外，本机使用真实 `~/.cc-switch/cc-switch.db` 中的 `gemini-4-neon` 与 `codex` CLI v0.174.0 走 `CcSwitchProtocolBridge` 实际完成了一轮对话验证。

- **本机真机实测**：`codex exec` 携带完整工具声明（401,365 字节请求体）通过本地桥接请求 `https://ps.air-outer.com/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse`，上游返回 `200 text/event-stream`，Codex 正常输出 `PONG` 并触发 `Stop` 钩子。验证完成后已清理临时探针脚本。
- **新增回归测试**：[model-gemini-protocol.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/cc-switch/protocol/model-gemini-protocol.test.ts) 新增 `$defs`/`$ref` 环引用、可空联合与非字符串 `enum` 清洗测试；[open-model-route-chat.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/lib/agent-session/launch/open-model-route-chat.test.ts) 覆盖路由无 `effort` 及带 `effort` 两种启动路径与后端 `resolveStructuredAgentSessionCreateRoute` 联动校验。
- **质量门禁**：`oxfmt`、`oxlint`（0 warnings / 0 errors）、`pnpm run typecheck` 全项目类型检查及 4 组 Vitest 测试套件（9 个用例）全部通过。
