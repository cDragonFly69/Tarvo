# Tavro Rust

这是 Tavro 按功能域迁移到 Rust 的独立项目。当前可运行的是用量聚合、知识库存储、Node 私有管道，以及按需读取知识和跨 Agent 文本记忆的 MCP 服务；完整桌面应用尚未迁移，本目录没有独立桌面 UI。

项目与原 Tavro 仓库平级，Rust 构建和运行不依赖原仓库。本目录保留来源清单、哈希和审计记录，不包含原 Tavro 源码树副本。只读对照基线放在项目外，见[来源说明](docs/source-provenance.md)。

## 当前能力

下面区分已实现的核心与仍在原应用中的完整功能，避免把 CLI 可运行误认为桌面替换完成。

| 模块              | 当前实现                                                                         | 尚未实现                                                                         |
| ----------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `tavro-usage`     | Codex、OpenCode、Muse 的已归属事件聚合；`retained`、`sessions`、`daily` 三种投影 | provider 原始日志解析、目录发现、归属、增量缓存、worker 和用量 UI；其他 provider |
| `tavro-knowledge` | SQLite 保存、搜索、读取、来源、修订与显式旧库导入                                | 桌面 IPC 注册、文件选择器、真实旧库迁移                                          |
| `tavro-rust`      | `capabilities`、`usage`、`serve`、`mcp` 命令；五个只读知识/记忆工具              | 窗口、渲染器、安装包、更新与完整应用生命周期                                     |
| Node 适配器       | 真正启动 Rust 子进程，通过 stdin/stdout 调用六个知识方法                         | Electron 接入、打包后可执行文件定位与应用退出绑定                                |

## 构建与运行

从本目录执行以下命令。需要 Rust 1.100 或更新的兼容工具链；Node 对照和管道验证使用 Node 24，来源核验使用 Python 3。示例中的 `timeout` 是 GNU timeout 命令。

```sh
timeout 900 cargo test --workspace --no-run --locked
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 cargo test --workspace --locked
timeout 900 cargo build --release --locked
target/release/tavro-rust capabilities
```

`capabilities` 明确返回 `desktopReplacementComplete: false`。Windows 的可执行文件名为 `tavro-rust.exe`；当前运行证据来自 macOS，没有 Windows/Linux 实机验证。

用量输入必须是已规范化、已确定项目和会话归属的 JSONL，不能直接传入 provider 原始日志。字段与处理边界见[架构文档](docs/architecture.md)。

```sh
target/release/tavro-rust usage \
  --input /absolute/path/synthetic-events.jsonl \
  --provider codex \
  --projection sessions \
  --now-ms 1796601600000 \
  --locale en-US
```

知识服务由 `serve --database /absolute/path/isolated/knowledge.sqlite` 启动，只使用父子进程管道，不监听网络端口。调用方通过[Node 适配器](adapters/node/rust-runtime.mjs)传入绝对路径，并在结束时等待 `close()`；可用现有脚本验证完整流程。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node scripts/verify-rpc.mjs
```

此脚本创建合成临时数据库，验证保存、CAS 冲突、来源、修订和重启读取，最后关闭子进程并删除临时数据，不访问真实用户 profile。

## 按需 MCP 与跨 Agent 记忆

`mcp` 使用官方 Rust SDK 和只读数据库连接，提供知识搜索/分页读取，以及已选定本地文本记忆的来源列表、搜索和按行读取。Claude、Codex、Antigravity 可连接同一来源清单互相查阅笔记；不恢复私有会话数据库，也不自动修改真实 Agent 配置。

直接从[接入说明](docs/knowledge-mcp.md)和[来源清单示例](examples/memory-sources.example.json)开始。官方 Node MCP 客户端与真实 Rust 子进程已验证，三家实际应用接入尚未验收。

## 对照与交付记录

已经保存的证据包括[72 组完整用量结果对照](docs/reports/assets/2026-12-07-rust-migration/usage-equivalence.json)、[26 项知识库跨语言对照](docs/reports/assets/2026-12-07-rust-migration/knowledge-equivalence.json)、[真实管道运行检查](docs/reports/assets/2026-12-07-rust-migration/rpc-smoke.json)和[来源基线哈希检查](docs/reports/assets/2026-12-07-rust-migration/source-integrity.json)。这些结果不覆盖 GUI、打包、真实账号、远程主机或移动端。

重跑新旧对照需要另外提供固定的只读源码基线，以及已安装原项目 Node 依赖的目录。它们仅用于验证，不是 Rust 构建或运行依赖；命令见[阶段记录](docs/milestones/RUST-01.md)。统一检查可执行 `python3 scripts/verify.py`，每个检查有硬超时并保存日志。

最新[搜索修复与 MCP 报告](docs/reports/2026-12-07-knowledge-mcp-memory.md)记录缓存与摘要编码优化。相同合成知识库、两版各七轮比较中，重复搜索、知识读取、保存的中位耗时分别减少 21.3%、58.0%、46.8%；搜索仍只覆盖最近 60 张卡片。

此前[十一场景报告](docs/reports/2026-12-07-performance-comparison.md)保留原始退步记录，其中知识重复搜索当时是原版的 8.90 倍。用量的保留全部事件与大量会话退步未在本轮修改，仍不满足全面性能目标。

多数场景的被测进程 RSS 降低，但保留全部事件和大量会话场景也出现内存退步。这些是核心与服务测量，不代表完整桌面提升。原先五轮单场景结果仍保存在[首轮交付报告](docs/reports/2026-12-07-rust-migration.md)，不作为整体收益结论。

阅读顺序为[需求](docs/requirements.md)、[架构](docs/architecture.md)、[决策](docs/decisions.md)、[来源](docs/source-provenance.md)和[RUST-01 阶段](docs/milestones/RUST-01.md)。[桌面接入文档](docs/migration/desktop-integration.md)记录尚未实施的接入约束。

知识加速与 MCP 的新增完成记录见 [RUST-02](docs/milestones/RUST-02.md)。

## 许可

保留根目录 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)，迁移来源和材料缺口见[来源说明](docs/source-provenance.md)。原 NOTICE 引用的 `LICENSE.orca` 未在本机可读源材料中找到，正式分发前仍需补齐；当前不声称完成全部依赖的许可证审计。
