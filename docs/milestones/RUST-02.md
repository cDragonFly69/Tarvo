# RUST-02：知识加速、MCP 与跨 Agent 文本记忆

本阶段接续 RUST-01 的核心迁移，完成 2026-12-07 用户追加的重复搜索修复、知识按需 MCP 和跨 Agent 本地记忆读取。需求为 RUST-REQ-003、006、008–011，决定见 RUST-ADR-009/010。

## 范围与验收

沿用原存储、查询与 JavaScript 输出契约，复用官方 MCP SDK 和现有有界文件读取。外部记忆以固定项目键、显式目录和文件清单授权；不新建记忆数据库、不扫描真实 profile。桌面宿主与三个真实客户端接入不属于已完成证据。

| 验收项               | 实现与结果                                                                                                             | 原始证据                                                                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 缓存有效且不隐藏变更 | 缓存命中可在拒绝 SQL 卡片读取时成功；外部写入后刷新失败必须报错；并发提交后下一次查询更新；读事务保证窗口与 total 一致 | [Rust 测试输出](../reports/assets/2026-12-07-knowledge-mcp-memory/tests.log)                                                                                                                         |
| 真正只读数据库       | 缺失数据库不创建目录；修改请求失败；已有正文、日志模式和数据库字节保留                                                 | 同上 `read_only_store_neither_creates_nor_changes_database_contents_or_mode`                                                                                                                         |
| 原契约与 Unicode     | 26 项新旧结果对照，覆盖查询类型、排序、UTF-16 截断、来源/历史与双向提交可见性；普通 Unicode 标准编码                   | [知识对照](../reports/assets/2026-12-07-knowledge-mcp-memory/knowledge-equivalence.json)                                                                                                             |
| 标准 MCP             | 官方 Node SDK 与真实 Rust stdio 服务初始化、列举并调用五个只读工具，知识修订分页和记忆哈希校验通过                     | [MCP 检查](../reports/assets/2026-12-07-knowledge-mcp-memory/mcp-smoke.json)                                                                                                                         |
| 跨来源与授权         | 三个合成来源、三个带 Agent 标签的 SDK 客户端；未授权项目/路径、参数越权与写工具拒绝，正文变更可见；子进程关闭          | 同上，以及 Rust 文件范围/记忆不变量测试                                                                                                                                                              |
| 性能复测             | 42 个最终样本；每版每项 7 轮；测量期间生产源码和二进制哈希不变                                                         | [环境及哈希](../reports/assets/2026-12-07-knowledge-mcp-memory/performance/environment-knowledge.json)、[汇总](../reports/assets/2026-12-07-knowledge-mcp-memory/performance/knowledge-summary.json) |
| 完整构建与已有核心   | format、clippy、22 项 Rust、3 项 Node、release、72 组用量、26 项知识、RPC、MCP 与来源基线核验通过                      | [统一检查](../reports/assets/2026-12-07-knowledge-mcp-memory/verification.json)                                                                                                                      |

## 完成记录

2026-12-07 从前一聊天中断的代码继续。首次测试发现路径拒绝的错误信息与既有导入契约不一致，已修复；只读 MCP 原先用可写连接启动，已改为只读打开。移除知识 crate 不再使用的 Unicode 路径归一化依赖，授权使用实际路径和文件身份。

搜索第一轮只修缓存后仍为原版的 2.08 倍。继续修正摘要逐字符转义开销后，在相同数据和协议下，最终搜索中位总耗时 179.556168 ms 对 228.160750 ms（1,000 次），减少 21.3028%；读取减少 57.9997%，保存减少 46.8188%。保留全部原始样本及中间测量，不覆盖历史退步结论。

统一验证实际命令为报告中的 `timeout 900 python3 scripts/verify.py`，本轮输出目录为 `docs/reports/assets/2026-12-07-knowledge-mcp-memory`。最后一次编码修改后重跑 format、clippy、compile-tests、tests、release、knowledge-equivalence、mcp；未受影响的协议与用量验证沿用同轮已通过结果。

性能命令为 `timeout 900 python3 scripts/compare-performance.py --node /Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin/node --phase knowledge --samples 7 --output-dir docs/reports/assets/2026-12-07-knowledge-mcp-memory/performance`，退出码 0。单个子进程硬超时 60 秒，输入均为合成数据，结束后清理种子库及子进程。

## 尚未验收

真实 Claude/Codex/Antigravity 应用配置、真实记忆来源、私有会话格式、Windows/Linux、远程及移动端未运行。完整桌面、安装包与其他用量性能退步仍按原计划推进；当前成果不代表完成整个 Rust 重构。

用户入口是[接入文档](../knowledge-mcp.md)与[本轮报告](../reports/2026-12-07-knowledge-mcp-memory.md)。报告的复核命令将结果写入新目录，已有交付证据持续保留。
