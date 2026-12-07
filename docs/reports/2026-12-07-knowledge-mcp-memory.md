# RUST-02 知识搜索加速与跨 Agent 记忆报告

日期：2026-12-07。范围：知识核心、只读 MCP 与显式文本记忆，需求 RUST-REQ-003/006/009–011。

## 1. 结论

知识重复搜索的退步已修复，本轮测得中位耗时比原版减少约两成。知识库及选定的跨 Agent 文本记忆可以通过标准 MCP 按需检索与读取；真实三家应用接入和完整桌面重构尚未验收。

## 2. 做完了什么

**重复搜索加速。** 初版每次重新读取、校验并解析候选卡片，而且把普通摘要字符逐个展开成 Unicode 转义。现在复用最近 60 张已解析卡片，按 SQLite 数据版本和本连接写入失效；普通文本走标准 JSON 编码，特殊 UTF-16 截断仍保留原结果。

**知识按需使用。** MCP 提供知识搜索和分页正文，先返回少量摘要，需要时再取正文。搜索仍限定最近 60 张卡片，返回全表卡片总数，不把这个范围冒充全库检索。SQLite 使用真正的只读连接，工具不提供保存或导入。

**跨 Agent 记忆读取。** Claude、Codex、Antigravity 等来源的选定 Markdown/文本可以共享给同一项目的客户端。原文保留原位置；搜索带来源与 SHA-256，正文按行分页，变更后拒绝旧版本读取。固定文件清单与路径校验防止请求扩展到未选择的文件。

接入入口为[配置说明](../knowledge-mcp.md)和[可填写的来源清单](../../examples/memory-sources.example.json)。代码均在平级的 `tavro-rust`，本轮没有写原 Tavro。

## 3. 尚未完成

**三个真实客户端接入。** 当前证据来自官方 SDK、真实 Rust 服务和合成记忆，不是实际 Claude/Codex/Antigravity 应用运行。要验收真实使用，需要确定共享项目、实际文件列表与目标客户端配置；本轮没有扫描或改动个人 profile。

**完整记忆和桌面迁移。** 本实现共享文本，不解码私有会话库、不恢复模型上下文。桌面 UI、Chromium、终端、账号、远程、移动端和安装包等迁移仍未实现；原计划继续由[迁移需求](../requirements.md)管理，不需要重新确认已有重构授权。

**其他性能退步。** 前轮报告中的保留全部用量事件和大量会话聚合未在本轮修改。Windows/Linux 尚无实机运行证据，完整应用的启动、交互与内存未测量。

## 4. 证据

同一合成数据库有 1,000 张卡片，每张正文 1 KiB；搜索保留原最近窗口语义。两版各运行七轮，交替执行，每轮先预热 20 次。搜索、读取各计时 1,000 次，保存计时 100 次；比较完整首末结果，保存还验证持久化正文、来源与历史。

| 操作          | 原版中位总耗时 | Rust 中位总耗时 | 耗时减少 |
| ------------- | -------------: | --------------: | -------: |
| 搜索 1,000 次 |      228.16 ms |       179.56 ms |    21.3% |
| 读取 1,000 次 |      183.67 ms |        77.14 ms |    58.0% |
| 保存 100 次   |       66.09 ms |        35.15 ms |    46.8% |

原始 42 个样本、范围与机器信息见[性能汇总](assets/2026-12-07-knowledge-mcp-memory/performance/knowledge-summary.json)及[测量环境](assets/2026-12-07-knowledge-mcp-memory/performance/environment-knowledge.json)。搜索服务峰值 RSS 中位数约 82.4 MB 对 11.0 MB；统计不含客户端，不代表整个 Tavro 的内存。

只修缓存时搜索仍为原版的 2.08 倍，证据单独保存在[中间阶段样本](assets/2026-12-07-knowledge-mcp-memory/performance-cache-only/knowledge-summary.json)。前轮 8.90 倍退步的[历史报告](2026-12-07-performance-comparison.md)未覆盖。最终相对收益来自本轮两版同时对比，不将不同轮次的绝对耗时当成严格因果比例。

代码验证共通过 22 项 Rust 测试、3 项 Node 协议测试、72 组用量与 26 项知识完整结果对照。官方 Node SDK 的真实 MCP 检查覆盖五工具调用、跨来源读取、项目/文件限制、外部更新、版本分页与进程退出；详见[统一检查记录](assets/2026-12-07-knowledge-mcp-memory/verification.json)、[Rust 输出](assets/2026-12-07-knowledge-mcp-memory/tests.log)和[MCP 运行记录](assets/2026-12-07-knowledge-mcp-memory/mcp-smoke.json)。

格式化、clippy、release 构建均通过。测试使用临时合成数据，每个后端测试进程硬超时 60 秒；验证与测量启动的子进程均关闭，合成数据库清理。没有桌面截图，因为本轮没有实现或启动桌面 UI。

## 6. 自己复核

下面是本机可复现命令，从项目根执行。已有 Rust 工具链、Node 24、原版只读基线和已安装 Node 依赖均显式指定；在其他机器上替换为对应路径。常规 Rust 运行不依赖原 Tavro，外部目录仅供对照和 SDK 验证。

```sh
cd /Users/dragonfly/codeproject/tavro-rust
CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo \
RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup \
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 python3 scripts/verify.py \
  --cargo /private/tmp/tavro-rust-toolchain/cargo/bin/cargo \
  --node /Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin/node \
  --dependencies /Users/dragonfly/codeproject/Tavro \
  --baseline /private/tmp/tavro-rust-source-baseline --offline \
  --output-dir target/review-verification

timeout 900 python3 scripts/compare-performance.py \
  --node /Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin/node \
  --phase knowledge --samples 7 --output-dir target/review-performance
```

复核输出写到新的目录，不覆盖本报告保存的证据。性能脚本使用 macOS `/usr/bin/time -l`，其他平台明确失败；本轮测量在允许读取 RSS 的环境执行。

## 7. 参考

需求与完成记录见 [RUST-02 阶段](../milestones/RUST-02.md)，实现决策见 [ADR-009/010](../decisions.md)，SDK 与源码来源见[来源登记](../source-provenance.md)。[交付核验](assets/2026-12-07-knowledge-mcp-memory/delivery-review.json)记录最终产物哈希、样本复算和链接检查。

本轮没有提交或推送；独立 `tavro-rust` 目录尚未初始化 Git。完整桌面替换继续明确标记为未完成。
