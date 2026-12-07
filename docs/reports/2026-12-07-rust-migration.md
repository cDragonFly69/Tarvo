# Tavro Rust 独立目录与首批核心迁移报告

日期：2026-12-07。范围：独立目录整理、知识核心、三类用量聚合和验证工具。

## 1. 一句话结论

Rust 项目已独立放置，首批知识与用量核心能够运行并通过对照检查。完整桌面重构尚未完成，现在不能替换日常使用的 Tavro。已测工作负载的聚合用时和峰值内存均有改善，尚无整个应用的性能结论。

## 2. 做完了什么

源码统一放在与原 Tavro 平级的目录。本轮没有修改原 Tavro 文件，也没有覆盖原仓库正在发生的其他改动；新项目没有原 Tavro 源码树副本或依赖原仓库的 Cargo 路径。旧临时项目目录已移走，外部基线只供验证，见[目录核验](assets/2026-12-07-rust-migration/project-layout.json)。

知识核心支持搜索、保存、读取、来源、修订和显式导入旧库。保留 SQLite 格式、修订冲突检查、事务回滚、来源校验与脱敏；已验证新旧实现对同一份合成数据库双向读写。

用量核心支持 Codex、OpenCode、Muse 的规范化事件，提供 retained、sessions、daily 三种投影。输入逐行读取，累计过程使用固定结构和分组索引，避免每条事件反复创建 JSON 对象。

Node 适配器通过私有管道调用真实 Rust 子进程。异常结果会拒绝未完成请求，大响应按片段拼接，关闭超时会强制回收自己启动的子进程；没有自动重试写操作或 TypeScript 回退。

## 3. 没做完什么

完整桌面界面、窗口、Chromium 浏览器、Code、PTY、Git/工作区、模型会话、Bots、自动化、账号、远程主机、移动端和云端仍未迁移。当前源码只实现上述核心，尚无把它们接到新桌面宿主的代码；这不是权限等待，也不需要用户重新授权同一项重构。

用量的原始日志扫描、项目归属、增量缓存、worker 和其他 provider 还没有实现。当前命令只能接收规范化事件，因此不能当作原用量功能的完整替代；仍需继续迁移这些生产路径并对照验证。

知识库还未穷尽 YAML 特殊标签、JavaScript 特殊数值、孤立 UTF-16 输入及 Windows 文件语义。当前运行证据来自 macOS，未完成 Linux/Windows、真实用户数据迁移和 GUI 验证。

原 NOTICE 引用的 LICENSE.orca 未在本机来源材料中找到。已保留现有声明并记录缺口，未伪造许可证，也没有发布或分发安装包。现阶段不需要用户操作；正式分发前必须补齐对应材料。

## 4. 证据

统一检查入口为 scripts/verify.py，完整命令、超时、结果和日志均保存在[验证记录](assets/2026-12-07-rust-migration/verification.json)。修改 Node 适配器后只重跑受影响的管道检查，Rust 检查没有无意义地重复。

| 检查               | 实际结果                        | 证明范围                                 |
| ------------------ | ------------------------------- | ---------------------------------------- |
| Rust 格式与 clippy | 通过，warnings 作为错误         | 三个 crate 的格式及静态检查              |
| Rust 不变量测试    | 13 项通过，测试阶段硬超时 60 秒 | 事务、CAS、来源、导入、脱敏、解析边界    |
| 发布构建           | 通过                            | 当前 macOS 的 CLI 二进制                 |
| 用量新旧对照       | 72 组完整输出一致               | 三类 provider、三种投影及输入变体        |
| 知识新旧对照       | 26 项一致                       | 查询、来源/历史、双向读写可见性          |
| 真实 Rust 管道     | 6 组检查通过                    | 保存、冲突、UTF-16、协议错误、重启持久化 |
| 管道状态机         | 3 项通过                        | 异常拒绝、跨块 UTF-8、停止响应进程回收   |
| 外部来源核验       | 37,070 个文件无哈希差异         | 外部基线与已记录清单一致                 |

可直接查看[测试日志](assets/2026-12-07-rust-migration/tests.log)、[协议测试日志](assets/2026-12-07-rust-migration/protocol-tests.log)、[用量对照](assets/2026-12-07-rust-migration/usage-equivalence.json)和[知识对照](assets/2026-12-07-rust-migration/knowledge-equivalence.json)。来源核验不证明原工作树没有并发改动，也不证明这些文件已迁移。

### 性能实测

同一台 macOS arm64 机器使用 Node 24.22.3、Rust release 构建，输入 100,000 条合成事件，100 个会话。先核对完整输出，再交替运行各 5 次；测量含进程启动、JSONL 解析、聚合及 JSON 输出，文件系统缓存已预热。

| 实现                             |  用时中位数 | 峰值 RSS 中位数 |
| -------------------------------- | ----------: | --------------: |
| 原 TypeScript 生产函数 / Node 24 | 167.06 毫秒 |       62.44 MiB |
| 当前 Rust 实现                   | 137.62 毫秒 |        9.98 MiB |

在这一工作负载中，Rust 用时降低约 17.6%，峰值 RSS 降低约 84.0%。样本量为每种实现 5 次，不能据此推断 GUI、整体启动、真实日志扫描或所有输入规模的收益。

首版 Rust 曾耗时 555.56 毫秒，比当时的原实现更慢；定位为逐事件对象构造与复制后做了结构调整。保留[首版原始结果](assets/2026-12-07-rust-migration/usage-performance-initial.json)及[优化后结果](assets/2026-12-07-rust-migration/usage-performance.json)，没有删除不利数据。

最初内存测量曾被 sandbox 的 sysctl 限制阻止，历史错误保存在 performance-measurement-blocker.json；随后授权执行成功，当前并不存在待处理的测量权限阻塞。没有启动桌面 GUI，因而没有界面截图或 Electron 验证结论。

## 5. 自己复核

从本项目根执行。前置条件是 Rust 1.100 或更新的兼容工具链、Node 24、Python 3；首次构建需要下载 Cargo.lock 指定依赖，离线缓存齐备时可加 --offline。构建与运行不需要原 Tavro。

```sh
python3 scripts/verify.py --cargo cargo --node node
./target/release/tavro-rust capabilities
```

对照原实现时，额外提供已安装 Node 依赖的目录和外部只读基线。本机基线当前在 /private/tmp/tavro-rust-source-baseline；临时目录被清理后，此项检查会明确失败，不能以变化中的源码假装原基线。

```sh
python3 scripts/verify.py \
  --dependencies /Users/dragonfly/codeproject/Tavro \
  --baseline /private/tmp/tavro-rust-source-baseline

python3 scripts/benchmark-usage.py \
  --node /absolute/path/to/node24
```

性能脚本仅支持 macOS 的 /usr/bin/time -l，并要求对照脚本已生成 production baseline bundle。Windows 二进制名带 .exe；本报告没有 Windows 实机通过记录。

## 6. 参考

需求与未完成范围见[需求文档](../requirements.md)，阶段完成记录见[RUST-01](../milestones/RUST-01.md)。[架构](../architecture.md)、[决策](../decisions.md)、[来源](../source-provenance.md)和[桌面接入约束](../migration/desktop-integration.md)说明实现与下一步的边界。

本轮未提交、推送或改动原 Tavro 仓库，也未发布安装包。编译中间产物位于 target，允许后续清理；人可读报告与关键验证证据独立保存在 docs/reports。
