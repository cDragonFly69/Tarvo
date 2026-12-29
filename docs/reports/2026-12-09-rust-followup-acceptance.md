# Rust 后续修复与整合验收

日期：2026-12-09。需求：RUST-REQ-012；范围：RUST-03 的 2.6 用量状态、3.2 知识格式兼容，以及 Antigravity 外部库性能候选。

## 1. 当前结论

当前候选不可发布。北京时间 15:33 收到协调验收的 4.2a 阻塞：真实导入入口将旧版 1 条可见会话变为 Rust 0 条却报告成功，分页 ID 尾部 U+0085 也被改变。原大正文基准输出为空，不能证明可见正文等价。历史负责人在独立工作区修复；本聊天只保留现候选构建/门禁证据，等待新快照，不重复改写该域。

五家用量的真实 worker 状态验证、知识 YAML 日期与二进制兼容修复，以及 Antigravity 紧凑协议已合入当前工作树。首个冻结快照的标准 Rust 运行时、用量专项、真实 Codex MCP、CLI/Electron 构建和构建产物检查均通过；这些结果对应下列指纹，不能代替后续修改的验收。

门禁前检测到共享工作树新增 Codex 历史、Quick-Open 工作区模块及卡片 ID 修复，见[源码漂移记录](assets/2026-12-09-rust-followup-acceptance/post-build-source-drift.json)。本轮完整门禁尚未启动，待新增工作冻结后统一重建，不覆盖首个快照证据，也不移除其他执行者的改动。

随后收到实际 4.2a/5.1 执行者退出、整合者停写及协调器暂停共享合入的确认。以 `c95f383c13f08baebd43e36edb75440d90a56351` 建立独立候选，复制 807 份已冻结待提交文件，排除另一聊天尚在开发的 12 个界面/Bot 切换相关路径；依赖和 Rust 构建缓存为独立 APFS 文件副本。具体范围见[候选来源](assets/2026-12-09-rust-followup-acceptance/isolated-final/candidate-origin.json)，后续检查在该候选内进行。

完整重构尚未完成。Antigravity 的外部库仍有性能残差，本轮高负载样本不能作为稳定性能通过证据；五家旧新整链到界面、全应用进程树内存和三平台验收仍待完成，2.6、3.2、3.3 保持未勾选。

## 2. 本轮交付

三路复用已有实现继续修复。协调聊天扩展真实 worker 的完整状态与恢复检查，用量聊天压缩 Antigravity 外部库协议，知识聊天补齐旧格式的日期和二进制值写回。

| 范围             | 本批结果                                                                                                              | 专项报告                                                         |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 五家用量状态     | 完整返回值与持久源缓存；追加、Claude 修订、Codex 检查点、独立冷扫、工作区改名、损坏恢复、删除、迁移及失败不改 sidecar | [状态与增量补验](2026-12-09-usage-worker-state-coverage.md)      |
| Antigravity 协议 | compact-v1 保留完整结果与缓存字段；旧无版本输出继续支持；EOF 后发布，输出缓冲受 256 MiB 上限约束                      | [协议与性能补证](2026-12-09-antigravity-external-performance.md) |
| 知识 YAML        | 旧 Date/Buffer 的 JSON 写回语义，嵌套值、日期溢出和时区、二进制解码边界；267 条分类断言                               | [知识标签修复](2026-12-09-rust-knowledge-tag-json.md)            |

用量测试最初暴露 Bun 路由与 HOME 隔离问题，已改为 Node 路由并在生产模块加载前校验合成 HOME。Codex 夹具原来未达到 12 KiB 检查点门槛，现使用固定大输入验证真实恢复位置；nullable 类型诊断通过显式断言修复。失败和修复证据保留在专项目录，没有以豁免、抬高基线或静默回退制造通过。

## 3. 本轮验证

所有本机测试使用 Node v24.22.3、pnpm 12.18.0，测试进程硬超时 60 秒。标准制品位于 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 为 `2a597a8f32569b5d65c2498358f3470567d53037eaa80a5d377ffa8c9f413f17`，与本轮源码构建指纹一致。

| 检查                          | 结果                                                                  | 证据                                                                                       |
| ----------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 标准运行时 release 构建       | 通过，35.21 秒                                                        | [构建日志](assets/2026-12-09-rust-followup-acceptance/standard-runtime-build.txt)          |
| 五家真实 worker               | 1 文件 2 项；直接 Node 和默认 pnpm 入口均通过；420 个输入无漂移       | [专项验证](assets/2026-12-09-usage-worker-state-coverage/targeted-final-verification.json) |
| Codex MCP 真实客户端          | codex-cli 0.175.0；搜索 1 卡、Unicode 正文 2 页、旧 revision 拒绝通过 | [客户端结果](assets/2026-12-09-rust-followup-acceptance/codex-mcp-final.txt)               |
| CLI、Electron、构建产物 smoke | 均通过；1,693 个依赖文件、5 个命令；37,105 个构建输入无漂移           | [构建验证](assets/2026-12-09-rust-followup-acceptance/build-final-verification.json)       |
| 原始基线完整改动门禁          | 待本轮执行结果                                                        | 本轮独立证据目录                                                                           |

MCP 检查使用临时 HOME/CODEX_HOME、合成知识库与操作系统禁网，模型轮次为 0；客户端和子进程退出后清理。它证明当前标准运行时的真实 Codex app-server 到 MCP stdio 链路，不代表全部真实账号桌面或其他客户端验收。

前批 1.5 的 54/54、2,941 路径结果仍在[原整合报告](2026-12-09-rust-integrated-acceptance.md)及独立目录，本轮不覆盖、不借用为当前结果。共享仓库后来新增的界面与验收提交一并纳入当前构建和最终门禁；本聊天未提交或推送。

## 4. Antigravity 性能样本

协调聊天运行三场景、每版各 8 轮，共 48 个样本，完整输出和缓存状态哈希全部一致。66 份当前源码与测量脚本指纹匹配；脚本还记录运行时、夹具与 bundle 指纹并校验采样前后稳定。百分比按未舍入样本计算。

| 场景               | 旧 TypeScript 中位 | Rust 候选中位 | 中位变化 |         p95 旧 / 新 |
| ------------------ | -----------------: | ------------: | -------: | ------------------: |
| 20 库、1 万步      |           43.46 ms |      45.02 ms |  慢 3.6% |    49.29 / 49.55 ms |
| 5 千步、4 KiB 噪声 |           62.10 ms |      55.34 ms | 快 10.9% |   185.60 / 84.51 ms |
| journal 1 万轮次   |          518.16 ms |     419.60 ms | 快 19.0% | 995.97 / 1223.01 ms |

这轮 14 核机器的 1 分钟 load 从 34.33 升到 50.77，时间离散明显。首次协调暂停消息因自动审批服务并发断流未送达，随后补发成功；不能声称这轮拥有明确的独占采样窗口。功能哈希通过，性能继续未验收，不把另一轮历史中位数直接相减当成本轮优化收益。

用量聊天稍早的独立 48 样本也全部哈希一致；20 库中位慢 11.9%，噪声场景快 4.6%，journal 快 5.7%，其 load 为 30.01–30.54。该轮[原始数据](assets/2026-12-09-antigravity-external-performance/benchmark-final-ts.json)同样保留，不能只选较有利的一轮。两轮时间窗口没有重叠，但均未取得低负载的稳定验收条件。

8 个样本的 nearest-rank p95 等于最大值，只描述这组记录。RSS 仅包含父进程，不能推断父子同时总峰值。原始结果见[样本](assets/2026-12-09-rust-followup-acceptance/antigravity-benchmark-final.json)、[逐样本记录](assets/2026-12-09-rust-followup-acceptance/antigravity-benchmark-final.json.samples.ndjson)与[独立复核](assets/2026-12-09-rust-followup-acceptance/antigravity-benchmark-audit.json)。

候选制品 SHA-256 为 `bd11f1e551b304abcf45359206cde047878fc0e751d6be55234b81667dc27224`。标准运行时随后统一重建，哈希不同；本报告不将临时候选性能数字写成标准二进制的重新测量结果。

协调轮 JSON 格式化后的 SHA 从 `c0bc17c01d57b1fa6bca66d6e3521aecde051c15b4447c4594dcbd38e3b6cf3d` 变为 `b79b75227b44d6a93caa8b2349de8ceadf2cdf24dc53011b172e481af6b245df`。按原缩进精确还原得到原 SHA，48 样本与 NDJSON 逐项一致；[格式转换补证](assets/2026-12-09-rust-followup-acceptance/antigravity-benchmark-format-followup.json)及原字节保留，不回写用量聊天已封存的 verification。

## 5. 仍未完成

本批补齐五家用量状态和外部 SQLite 功能验证，仍没有旧 TypeScript 与 Rust 的完整扫描到 UI 对照，也没有全应用进程树 RSS。Antigravity 外部库的稳定性能与尾延迟尚未达标，待低干扰窗口和继续优化。

知识格式还有 `!!set`、`!!omap`、`!!pairs`、日期/二进制对象键及孤立 UTF-16 等拒绝边界。267 条记录包含等价、共同拒绝及主动拒绝，不能写成 267 条全部双向兼容。Windows/Linux、远程、移动、完整桌面及其他真实客户端仍待各自验收。

另两路新并入的 Codex 历史与 Quick-Open 源码须纳入后续构建和门禁，原专项分别见[历史报告](2026-12-09-rust-session-history-42.md)与[文件工作区报告](2026-12-09-rust-domain5-workspace-files.md)。前者记录旧式大正文慢 33.3%，后者记录 2 千文件小目录慢 86.39%，且后者原工具链为 Node 26；这些限制不能被本轮 Node 24 功能门禁替换。

第 4 域的 journal 主体和其余 provider 历史迁移、完整恢复，以及第 5 域其余子项和第 6–10 域仍按[总清单](../milestones/RUST-03.md)继续。独立的 renderer 合成 preload 截图和 TS journal 恢复测试不等于它们已经迁入 Rust。本批未替换日常安装包。
