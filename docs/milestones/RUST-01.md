# RUST-01：独立核心与兼容基线

2026-12-07 的后续知识搜索修复、MCP 与跨 Agent 文本记忆已在 [RUST-02](RUST-02.md)留存完成记录；本页的初轮实现与性能结果保留为历史证据。

本阶段在独立 `tavro-rust` 目录建立可运行的用量与知识核心、Node 私有管道和可复现对照。记录日期为 2026-12-07；桌面 UI、全量迁移和分发不属于已完成结果。

需求追溯为 [RUST-REQ-001 至 RUST-REQ-008](../requirements.md)，历史来源包括原 R97、知识需求 R87 与 R97 后续用量要求。具体范围和取代关系见[来源说明](../source-provenance.md)。

## 完成记录

下表只记录已经存在的代码与证据。统一格式化、clippy、13 项 Rust 测试、release 构建均已通过；每次检查的命令、超时与日志见[统一验证记录](../reports/assets/2026-12-07-rust-migration/verification.json)，[报告](../reports/2026-12-07-rust-migration.md)解释其实际范围。

| 工作         | 已有结果                                                   | 证据或入口                                                                              |
| ------------ | ---------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 独立构建边界 | 三个 crate 的 Cargo workspace；没有原源码树副本            | 根 `Cargo.toml`、`Cargo.lock`                                                           |
| 来源固定     | 外部基线及 37,070 个文件哈希，无不匹配                     | [来源核验](../reports/assets/2026-12-07-rust-migration/source-integrity.json)           |
| 接口审计     | preload、RPC、IPC 和 Electron 依赖清单                     | [审计摘要](../migration/summary.json)、[审计发现](../migration/migration-findings.json) |
| 用量核心     | 三类 provider、三种投影；72 组完整结果一致                 | [用量对照](../reports/assets/2026-12-07-rust-migration/usage-equivalence.json)          |
| 知识核心     | 三表、来源、CAS、事务、查询与显式导入；26 项跨语言对照一致 | [知识对照](../reports/assets/2026-12-07-rust-migration/knowledge-equivalence.json)      |
| 真实管道     | 六组保存、冲突、读取、协议与重启检查通过；临时数据已清理   | [RPC 运行记录](../reports/assets/2026-12-07-rust-migration/rpc-smoke.json)              |
| 知识不变量   | macOS 临时数据库的 11 项测试通过                           | [知识 crate 验证记录](../../crates/tavro-knowledge/README.md)                           |
| 实施文档     | 需求、架构、决策、来源与未实施的桌面接入约束               | [文档入口](../../README.md)                                                             |

用量对照包含 0、1、127、2,048 条事件的两种变体，以及三类 provider 与三种投影，比较完整结果。知识对照包含查询、详情/来源/历史和双向写入读取，使用合成数据库及真实原生产代码。

这些检查未读取真实用户 profile，没有启动桌面 GUI，也没有证明其他 provider、远程、移动端或全量 RPC 兼容。来源哈希只证明基线与清单一致，不证明原仓库当前工作树仍与抓取时相同。

## 复现核心与管道检查

以下命令从项目根执行，使用 Rust 1.100 或更新的兼容工具链、Node 24 和 GNU timeout。所有业务数据使用临时合成输入，禁止把真实 profile 当默认测试目录。

```sh
timeout 900 cargo test --workspace --no-run --locked
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 cargo test --workspace --locked
timeout 900 cargo build --release --locked
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node scripts/verify-rpc.mjs
```

`verify-rpc.mjs` 读取 release 二进制，创建临时数据库，结束时关闭子进程并删除临时目录。Windows 可执行文件扩展名由 Node 脚本处理；这不代表已经在 Windows 实机验证。

## 复现新旧对照

对照需要两个显式外部路径：`TAVRO_COMPARE_DEPS` 是具有 `package.json` 和已安装依赖的原项目目录，`TAVRO_COMPARE_BASELINE` 是固定只读源码基线。脚本只把验证 bundle 写入本项目 `target/verification`，结果写入 `docs/reports/assets`。

```sh
TAVRO_COMPARE_DEPS=/absolute/path/to/installed-node-dependencies
TAVRO_COMPARE_BASELINE=/private/tmp/tavro-rust-source-baseline

TAVRO_BACKGROUND_LAUNCH=1 LC_ALL=en_US.UTF-8 LANG=en_US.UTF-8 \
  timeout 60 node scripts/compare-usage.mjs \
  "$TAVRO_COMPARE_DEPS" "$TAVRO_COMPARE_BASELINE"

TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node scripts/compare-knowledge.mjs \
  "$TAVRO_COMPARE_DEPS" "$TAVRO_COMPARE_BASELINE"

python3 scripts/verify-source.py --baseline "$TAVRO_COMPARE_BASELINE"
```

用量脚本固定 `now`，locale 取自运行环境；上面的环境设置对应已保存证据的 `en-US`。脚本比较完整 JSON，包含正常和异常时间变体。知识脚本让新旧实现读写同一份合成 SQLite，验证提交可见性，不能据此授权桌面生产环境同时保留两套知识服务。

原源码基线、Node 依赖和 release 二进制缺失时检查会失败，不会自动切换到其他来源。新项目常规 Rust 构建与运行不需要这两个外部对照路径。

## 未完成项与下一阶段边界

桌面接入仍是[设计与审计记录](../migration/desktop-integration.md)，尚无独立 UI、新应用身份、安装包或真实宿主验证。完整迁移必须保留 Chromium 浏览器、Code、PTY、会话 journal、账号、Bots、自动化、远程与移动能力，按域提供证据。

用量原始扫描、归属、增量缓存、worker 和其他 provider 尚未实现；知识库部分 YAML/Unicode/数值与 Windows 边界仍需验证。许可材料缺口及来源限制继续保留，不因核心可运行而关闭。

性能脚本只覆盖限定 CLI 工作负载，包含启动、解析、聚合和输出，不覆盖桌面、渲染器、真实原始日志扫描或 IPC。10 万条事件、每种实现 5 次的中位数为 TypeScript 167.064666 毫秒、Rust 137.616958 毫秒；峰值 RSS 为 65,470,464 字节和 10,469,376 字节。原始样本见[性能记录](../reports/assets/2026-12-07-rust-migration/usage-performance.json)。

最终复核还修正了适配器异常解码后遗失 pending 请求、分片响应重复复制及子进程不响应时无法退出的问题。3 项真实合成子进程协议检查已通过，随后重新运行真实 Rust 管道检查；记录见[协议日志](../reports/assets/2026-12-07-rust-migration/protocol-tests.log)。

## 2026-12-07：扩展性能对比完成记录

本轮对应 RUST-REQ-006 与 RUST-REQ-008，完成 8 个用量场景和 3 个知识操作的测量，每种实现每项 7 轮，共 154 个计时样本。生产源码、适配器和被测二进制保持固定；本轮没有把发现的退步修改后再混入结果。

实际执行入口为 `scripts/compare-performance.py --node /Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin/node --phase usage --samples 7`，以及同入口的 `--phase knowledge --samples 7`。两个命令均以 `timeout 900 python3` 运行并退出 0，单个后端进程硬超时 60 秒；正式 RSS 统计在获准的沙箱外执行。

| 验证项目       | 结果                                                              | 持久证据                                                                                                                                                                                                                                                                  |
| -------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 用量完整 JSON  | 8 个场景均一致，比较进程退出后计时                                | [用量汇总](../reports/assets/2026-12-07-performance-comparison/usage-summary.json)及同目录各场景 JSON                                                                                                                                                                     |
| 知识真实管道   | 42 个正式样本完整首末结果一致；保存核对正文、来源、修订和历史     | [搜索](../reports/assets/2026-12-07-performance-comparison/knowledge-search.json)、[读取](../reports/assets/2026-12-07-performance-comparison/knowledge-read.json)、[保存](../reports/assets/2026-12-07-performance-comparison/knowledge-save.json)                       |
| 测量脚本冒烟   | 两版三操作各 2 个计时请求均通过                                   | [六组冒烟](../reports/assets/2026-12-07-performance-comparison/knowledge-harness-smoke.json)                                                                                                                                                                              |
| 来源与固定版本 | 22 个被测原模块与基线/清单一致；22 项生产文件与产物哈希跨阶段不变 | [源码对应](../reports/assets/2026-12-07-performance-comparison/source-alignment.json)、[用量环境](../reports/assets/2026-12-07-performance-comparison/environment-usage.json)、[知识环境](../reports/assets/2026-12-07-performance-comparison/environment-knowledge.json) |
| 最终核验       | 154 个样本与汇总一致；五个测量脚本语法通过；知识种子库已清理      | [核验结果](../reports/assets/2026-12-07-performance-comparison/verification.json)                                                                                                                                                                                         |

10 万事件会话聚合的耗时减少为 Codex 15.5%、OpenCode 31.1%、Muse 41.0%。知识读取和保存分别减少 55.3%、51.3%；保留全部事件增加 59.3%、1 万会话聚合增加 10.5%、重复知识搜索为原来的 8.90 倍。详细中位数、RSS、波动与限制见[本轮报告](../reports/2026-12-07-performance-comparison.md)与[知识汇总](../reports/assets/2026-12-07-performance-comparison/knowledge-summary.json)。

这些结果不关闭完整迁移或全面性能目标。百万事件场景只观察到 3.9% 中位数改善且存在明显慢样本，未声称统计显著；原知识 recent/data_version 缓存始终开启。完整桌面和其他平台仍没有本轮实测证据，先前五轮单场景结果保留为历史记录。
