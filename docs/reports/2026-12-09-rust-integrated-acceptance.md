# Rust 重构整合验收与剩余修复

本批修复后的统一改动门禁已通过 54/54 项，CLI、Electron 构建及构建产物 smoke 均通过，RUST-03 的 1.5 已完成。此前门禁失败和知识大整数写回错误均已修复；用量完整链路、知识完整兼容及整个 Rust 重构仍未完成。

## 已完成的整合工作

本聊天此前交付 Pi 历史树迁移、损坏 UTF-8 的物理位置修复，以及启动命令、配置与工作区文件的异步改造。本批继续核对后续已合入的实现，使用 Node 24 从原始整合基线 `4a2272d478fb2c17203dcc7d359fdafb8f7e33ea` 检查当前 `84b70560d0f263d712d367447791b5cdd4e050de`，避免干净工作树下 `--base=HEAD` 变成空检查。

用户明确授权后，真实进程身份查询和本机回环测试成功运行。首轮 54 项检查中 51 项通过，全部选中单测与五套类型工程通过；剩余三项分别来自两处无必要的测试超时参数，以及网关同步文件探测引出的 fs/helper 两类诊断。原始失败见 [gate-first.txt](assets/2026-12-09-rust-integrated-acceptance/gate-first.txt)，源码、HEAD 与真实 Git 索引在检查期间均未改变。

修复后复验为 53/54，唯一剩余项是并行报告内 JSON 代码块的格式；只调整该代码块排版后，最终门禁覆盖 2,941 个变化路径，54 项全部通过，耗时 66.6 秒。五套类型工程、全部选中单测、导入边界与主线程阻塞等检查均通过，没有抬高基线或增加豁免。前后源码、HEAD 与真实索引一致；[中间失败](assets/2026-12-09-rust-integrated-acceptance/gate-before-format.txt)和[最终日志](assets/2026-12-09-rust-integrated-acceptance/gate-final.txt)都已保留。

网关已复用现有异步可执行文件检测，启动入口等待发现结果，保留覆盖路径、源码目录与 PATH 的优先级。目录和无执行权限的占位文件不能抢占可运行候选。10 个真实临时文件场景通过，其中 8 个与旧实现完整结果一致，另外 2 个验证无效候选被跳过；原认证文件专项 2 项也通过。详见[发现结果](assets/2026-12-09-rust-integrated-acceptance/gateway-discovery-results.json)。

用量聊天删除两处重复的 `30_000` 测试参数；仓库默认本来也是 30 秒，因此有效超时没有改变。该文件在 Node 24 的 60 秒进程上限下，2 项真实 worker 测试通过，规则检查零发现，其余测试主体逐字节未变。详见[定向补证](2026-12-09-usage-worker-test-timeout.md)。

知识聊天修复了真实数值兼容问题：超大八／十六进制整数逐位浮点累加提前丢掉低位，写回时可能少 4096。实现保留有效位与舍弃位信息后只舍入一次，修复前的失败仍留存。当前标准开发制品已通过 220 条专项记录，其中包括 100 组 YAML 双向写入；运行前后 98 个源码输入与二进制指纹一致。详见[知识补验](2026-12-09-rust-knowledge-semantics.md)。

当前 CLI 和完整 Electron 构建均退出 0，构建产物 smoke 校验通过 1,693 个依赖文件与 5 个命令。构建前后 37,075 个输入无漂移；开发 Rust 运行时 SHA-256 为 `ae91e50a837bd26a924b63b3ffe932148f42d999447f21fdf31222868b517544`，与知识补验的当前制品一致。见[构建结果](assets/2026-12-09-rust-integrated-acceptance/build-final-verification.json)。

## 新交付的验收范围

Claude 的新基准支持 2.5b.2 的性能结论：固定和变化 token 各 48 个留存样本，场景内旧新完整哈希相同。变化 token 纯累计量中位耗时为 38.288792/35.7293955 ms，减少约 6.7%；这代表该合成场景的改进。固定 token 报表场景仍有尾延迟异常，p95 增加约 42.8%，原样本保留。基准对应的宿主源码指纹与当前文件一致，但本批没有对最新集成二进制重新测量性能。留存样本的重新计算与哈希核对见[复核数据](assets/2026-12-09-rust-integrated-acceptance/performance-sample-review.json)。

Antigravity 的 Rust 功能迁移有固定输出对照，但外部数据库两场景中位耗时仍分别增加约 24.7% 和 10.2%。journal 场景改善不能抵消其他场景的回退；性能优化仍是待办。两份实现说明及原始样本分别见 [Claude 报告](2026-12-09-claude-rollup-perf-closure.md)和 [Antigravity 报告](2026-12-09-antigravity-rust-usage.md)。

域 2 的端到端证据止于扫描 worker，未到 UI。五 provider 冷扫有固定结果；同一测试中的热缓存与增量完整对照主要覆盖 Claude/Codex，Antigravity 未传入外部数据库。基准哈希也未包含全部错误、检查点和缓存状态。冷扫与热缓存、增量之间的收益来自当前实现的缓存，不能当作旧 TS 与 Rust 的整链性能对比。

域 2 的原性能样本使用 Node 26，缺少当时宿主源码、夹具和 bundle 的完整指纹。本轮 Node 24 门禁补充功能验证，不能改变原性能样本的工具链或补造历史指纹。原基准与增量门禁保留，见[域 2 报告](2026-12-09-rust-usage-domain2-closure.md)。

内存口径同样需要区分。Claude 独立 Rust 子进程的 3 轮最大 RSS 与另一批 Node 历史峰值不能证明同时运行的父子进程树总峰值。Rust 子进程只测了纯累计量，不能套用于保留事件场景；全应用 RSS 仍未验收。8 个样本的 nearest-rank p95 等于该组最大值，只作为样本描述。

## 未完成的工作

用量 2.6 和知识 3.2 保持未勾选。知识的 220 条记录包含 6 组路径主动收紧、3 组 YAML 主动拒绝及 6 组只检查宿主拒绝的 Unicode 输入，不能表述为全部双向等价。主动拒绝旧版可接受输入仍属于兼容差异，完整平台语义未完成实机验证。

3.3 的真实客户端及 Windows/Linux、远程和移动端验证，4.2 的其余 journal／历史／索引／搜索，4.3 的完整恢复，以及第 5–10 域仍未完成。没有替换日常安装包，也没有整应用速度或内存全面改善的结论。

## 复核方式与证据

检查使用仓库约定的 Node 24 工具链、合成数据与临时 Git 索引；每个测试进程保持 60 秒硬超时。运行脚本会记录基线、源码指纹、前后 HEAD 与索引指纹，发现漂移则拒绝通过。

```sh
TAVRO_GATE_EVIDENCE_DIRECTORY=docs/reports/assets/2026-12-09-rust-integrated-acceptance \
TAVRO_GATE_EVIDENCE_PREFIX=gate-review \
python3 docs/reports/assets/2026-12-08-rust-gate-repair/run-candidate-gate.py.txt \
  pnpm check:changed --base=4a2272d478fb2c17203dcc7d359fdafb8f7e33ea --timeout=1
```

原始失败、定向验证、构建与最终结果保存在同名 assets 目录。[验证清单](assets/2026-12-09-rust-integrated-acceptance/verification.json)关联当前运行时、全部构建输入、门禁选中的源码指纹及未提交源码快照；[证据指纹](assets/2026-12-09-rust-integrated-acceptance/artifact-sha256.json)用于校验留存文件。构建及门禁结束后仅更新报告和里程碑结果，源码不再修改。

本批使用现有分支，没有提交、推送或替换日常安装包。并行协议桥接源码属于其他聊天，本聊天仅纳入整合检查并修正其报告格式。任务清单见 [RUST-03](../milestones/RUST-03.md)，本聊天此前交付见[12 月 8 日修复报告](2026-12-08-rust-gate-repair.md)。
