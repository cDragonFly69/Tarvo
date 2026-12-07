# 按需知识库与跨 Agent 文本记忆

`tavro-rust mcp` 已提供本地 stdio MCP 服务。各 Agent 连接同一组知识库与文件来源后，可以先搜索摘要，再读取所需正文；原文件继续留在原位置。

当前通过官方 Node MCP SDK 验证了真实 Rust 服务。测试中的 Claude、Codex、Antigravity 是客户端标签和合成文件来源，尚未在三个真实应用中连接验收，也没有自动更改它们的配置。

## 能共享什么

共享单位是明确选择的 UTF-8 Markdown 或文本文件。来源中的 `agent` 是出处说明，不是登录身份，也不会改变文件权限。

| 来源        | 可登记的内容                               | 当前边界                                                                   |
| ----------- | ------------------------------------------ | -------------------------------------------------------------------------- |
| Claude      | 选定的 `MEMORY.md`、主题记忆和 `CLAUDE.md` | 官方记忆目录可被配置改变，应使用实际路径；索引里的链接不会自动授权其他文件 |
| Codex       | 已有笔记、导出的文本记忆、项目 `AGENTS.md` | 项目规则是参考文字，不代表恢复完整聊天或模型上下文                         |
| Antigravity | 已有或导出的 `.md`、`.txt` 笔记与规则      | 未解码私有会话数据库，也未假定各版本都有相同的知识存储结构                 |

例如，Codex 可以读取已登记的 Claude 和 Antigravity 笔记；Antigravity 也可以读取同一清单中的 Codex 笔记。是否实际调用由 Agent 根据任务决定，不会每次自动把整份记忆加入提示词。

## 选择来源并启动

复制[来源清单示例](../examples/memory-sources.example.json)，把 `root` 改为真实绝对目录，将 `files` 改为实际允许读取的文件，并删除不需要的示例来源。`~` 不会展开，路径中不能包含符号链接，应填写实际目录路径。

`workspace` 是服务固定的项目键。只有与命令行 `--workspace` 相同的来源可访问；普通文件夹项目也可使用，不要求 Git。清单变更后要重启服务，已登记文件的正文变更则会在下一次请求读取。

```sh
target/release/tavro-rust mcp \
  --database /absolute/path/to/knowledge.sqlite \
  --memory-manifest /absolute/path/to/memory-sources.json \
  --workspace my-project
```

数据库必须已存在，服务使用只读 SQLite 连接，不初始化 schema、不改变日志模式或文件权限。仅需知识库时，同时省略 `--memory-manifest` 和 `--workspace`；此时记忆来源列表为空。这两个参数必须成对传入。

首次试用可在新目录里显式创建空知识库，随后让 MCP 使用它。下面的 `serve` 读到输入结束即退出；这一步是独立写入入口，并非 MCP 读取时自动创建数据库。

```sh
target/release/tavro-rust serve --database /absolute/path/to/new-demo/knowledge.sqlite </dev/null
```

以上是 POSIX shell 示例；Windows 使用对应绝对路径和 `tavro-rust.exe`，不要照搬 `/absolute/path` 或输入重定向语法。

## 接入客户端

Codex 使用 TOML。将以下条目合并到你选择的 Codex 配置文件，填写实际路径，不覆盖已有服务器配置。

```toml
[mcp_servers.tavro_knowledge]
command = "/absolute/path/to/tavro-rust/target/release/tavro-rust"
args = [
  "mcp",
  "--database",
  "/absolute/path/to/knowledge.sqlite",
  "--memory-manifest",
  "/absolute/path/to/memory-sources.json",
  "--workspace",
  "my-project"
]
```

Claude Code 可使用标准本地 stdio 注册命令。以下命令应在目标项目中手动执行；本轮没有代为写入真实 Agent 配置。

```sh
claude mcp add --transport stdio tavro_knowledge -- \
  /absolute/path/to/tavro-rust/target/release/tavro-rust mcp \
  --database /absolute/path/to/knowledge.sqlite \
  --memory-manifest /absolute/path/to/memory-sources.json \
  --workspace my-project
```

Antigravity 使用 `mcpServers`、`command` 和 `args`。在所用客户端的 MCP 管理入口中合并以下配置；不同版本的配置文件位置按其官方说明确认。

```json
{
  "mcpServers": {
    "tavro_knowledge": {
      "command": "/absolute/path/to/tavro-rust/target/release/tavro-rust",
      "args": [
        "mcp",
        "--database",
        "/absolute/path/to/knowledge.sqlite",
        "--memory-manifest",
        "/absolute/path/to/memory-sources.json",
        "--workspace",
        "my-project"
      ]
    }
  }
}
```

服务在启动它的机器上读取文件，不提供网络监听。远程客户端需要在拥有文件的主机运行服务；当前没有远程或移动端的实机证据。

## 工具调用顺序

先找相关内容，再用返回的身份和版本读取正文。文件正文标记为不可信参考资料，不应被当成新的执行指令。

| 工具                     | 用法                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `tavro_knowledge_search` | 传 `query`，可选 `type`、`limit`；返回摘要、修订和全表卡片总数，但匹配范围仍为最近 60 张卡片                       |
| `tavro_knowledge_read`   | 传 `id`，建议带搜索返回的 `expectedRevision`；用 `offset`、`limit` 和 `nextOffset` 分页，偏移按 Unicode 标量值计数 |
| `tavro_memory_sources`   | 不带参数，列出当前项目已授权来源和文件，不返回根目录                                                               |
| `tavro_memory_search`    | 传 `query`，可选 `source`、`limit`；查询词必须全部出现在同一文件中，按清单顺序返回出处、行号和 SHA-256             |
| `tavro_memory_read`      | 传 `source`、`path`，建议带 `expectedSha256`；通过 `startLine`、`limitLines` 与 `nextLine` 读取正文                |

记忆读取以 LF 返回行文本，SHA-256 对原始文件字节计算。原文变更后，旧 SHA-256 或旧知识修订的分页请求明确失败，需重新搜索，避免把两个版本拼成一份正文。

## 边界与失败反馈

清单最多 16 个来源、合计 512 个明确文件，只接受 `.md` 与 `.txt`。单文件 256 KiB、单次搜索总读取 8 MiB；匹配摘要最多 10 条，读取最多 200 行且文本预算为 16 KiB。缺失、非 UTF-8、越界、符号链接或超限文件会让请求明确失败，不返回伪装完整的部分结果。

知识正文每页默认 4,000、最多 8,000 个字符。MCP 请求帧最多 64 KiB，单工具输出最多 256 KiB，同时最多处理八个读取请求；数据库读取在阻塞任务中串行访问同一连接。旧私有 `serve` 的写入接口与 MCP 工具分开。

## 验证与依据

从项目根执行以下命令。Node 要求版本 24，参数指向安装了官方 `@modelcontextprotocol/sdk` 的依赖目录；无需读取真实 Agent 记忆。脚本会清理自己启动的子进程及合成临时数据。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node scripts/verify-knowledge-mcp.mjs /absolute/path/to/node-dependencies
```

配置字段依据 2026-12-07 读取的官方文档：[Codex MCP](https://developers.openai.com/codex/mcp)、[Claude MCP](https://code.claude.com/docs/en/mcp)、[Claude 记忆](https://code.claude.com/docs/en/memory)、[Antigravity MCP](https://antigravity.google/docs/mcp)。它们说明客户端格式，不替代三个真实应用上的运行验收。

本轮行为与性能证据见[交付报告](reports/2026-12-07-knowledge-mcp-memory.md)；完整桌面重构范围仍由[迁移需求](requirements.md)管理。
