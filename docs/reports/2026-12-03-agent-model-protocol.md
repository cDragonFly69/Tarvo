# Claude 与 Codex 跨来源模型调用

## 结论

Claude 和 Codex 已能通过所选 API 来源进行跨协议模型调用，六种真实 CLI 组合通过本地端点验证，并于 2026-12-04 随新版桌面包安装、后台启动。第三方模型的实际能力与服务可用性仍取决于供应商，不能把协议兼容等同于所有模型、所有工具均可用。

## 做完了什么

来源目录现在供两个 Agent 共用，保留原始来源身份，官方订阅仍只用于对应客户端。模型目录按真实来源协议读取，模型 ID 和 API 来源不因客户端不同而错配。

修复 Claude 把 CC Switch 普通用户设置当成受管策略拒绝的问题。每次启动使用独立私有设置覆盖所选路由和模型，不改原配置，原 hooks 与权限保留；真正的管理员设置冲突仍明确拒绝。

API 调用经过只监听回环地址的受鉴权入口，CLI 只拿临时随机凭据，上游密钥由主进程持有。同协议转发保持原事件；跨协议转换 Messages、Responses 与 Chat Completions 的流、工具、命名空间、自定义工具、结果和思考状态。供应商签名与加密状态通过私有持久记录原样恢复，丢失记录明确失败。

默认工具集复测发现 Codex 自动附带 `web_search` 会使非 Responses 来源的整个请求失败。现在该来源启动时显式关闭 Codex 内置联网搜索，并在来源菜单说明；本地文件、终端和 MCP 工具保留。选择提供原生能力的 Responses 来源即可使用其支持的内置搜索。

## 验证边界

没有调用真实收费供应商，也没有验证每个供应商的认证和模型权限。六种组合均使用真实本机 CLI、生产来源解析和启动逻辑、独立合成服务，每条执行两轮真实工具调用。Claude 使用生产启动解析后直接运行 CLI；完整 SDK 会话连接由构建和现有测试覆盖，未做真实供应商 SDK 端到端测试。

跨协议不支持供应商专属服务端工具、音频/视频、结构化输出或依赖原服务端会话 ID 的请求；这些请求明确报错。内置搜索限制在菜单可见，不丢弃工具后假报成功。Windows、Linux、远程实机未验证。

## 证据

协议编解码、流终结、持久回放与回环鉴权共 27 项定向测试通过；来源与模型目录的 7 项测试通过。默认工具集矩阵如下，每项回执都包含真实工具结果、最终标记与清理记录。

| Agent  | 来源协议         | 回执                                                                                |
| ------ | ---------------- | ----------------------------------------------------------------------------------- |
| Claude | Messages         | [通过](assets/2026-12-03-agent-model-protocol/claude-anthropic-default.json)        |
| Claude | Responses        | [通过](assets/2026-12-03-agent-model-protocol/claude-responses-default.json)        |
| Claude | Chat Completions | [通过](assets/2026-12-03-agent-model-protocol/claude-chat-completions-default.json) |
| Codex  | Messages         | [通过](assets/2026-12-03-agent-model-protocol/codex-anthropic-default.json)         |
| Codex  | Responses        | [通过](assets/2026-12-03-agent-model-protocol/codex-responses-default.json)         |
| Codex  | Chat Completions | [通过](assets/2026-12-03-agent-model-protocol/codex-chat-completions-default.json)  |

默认搜索修复前的失败保存在[原始回执](assets/2026-12-03-agent-model-protocol/codex-chat-completions-default-before-fix.json)。本轮桌面构建和安装状态见[交付记录](2026-12-04-codex-quota-reserve.md)。

## 自己复核

在 CC Switch 配好 API 来源后，分别在 Claude、Codex 会话选择同一来源和支持工具调用的模型，发送文件读取任务。以下重现命令使用 Node 24、pnpm 12.18.0、本机 `/opt/homebrew/bin/codex`，只启动本地服务；`claude` 可用同样参数替换。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node docs/reports/assets/2026-12-03-agent-model-protocol/run-native.mjs codex chat-completions default
```

## 参考

需求为 [R97 跨模型调用](../requirements.md#r97-agent-model-protocol-20261203)，决策为 [ADR-079](../decisions.md#adr-079)，实现与许可见[源码来源](../source-provenance.md#agent-model-protocol-20261203)。核心代码在 `src/main/cc-switch/protocol/`、`cc-switch-protocol-bridge.ts` 与 `cc-switch-replay-store.ts`。
