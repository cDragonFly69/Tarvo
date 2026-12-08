# Claude 跨文件聚合：传输回退优化与剩余限制

日期：2026-12-08。范围：RUST-03 2.5b.2；需求 RUST-REQ-012。

## 1. 一句话结论

Claude 跨文件合并的大幅性能回退已缩小到接近持平，保留事件与报表查询明显更快。变化 token 的最终纯累计量仍慢约 0.4%，且尾延迟没有达标，因此本批交付实现和兼容验证，性能验收继续未完成。

## 2. 做完了什么

**减少跨进程重复工作。** 原来把累计量编码为约 18.9 MB JSON，再在两端重复创建对象。现在使用字符串和位置引用、连续元数据掩码、精确数值与前值引用；Rust 复用解码存储和会话索引。结果直接传数值并一次校验，仍调用同一套会话、每日和小时聚合规则。

**保留进程边界与数据语义。** 输入仍按块写入并等待背压，空输入不启动子进程；输出上限、超时、取消和错误回收复用原生命周期。保留事件留在宿主，价格表、持久投影格式和排序规则不变。查询排序语言改由 Collator 获取，移除创建日期格式器的额外成本。

**补齐协议完整性。** 输入需要结束标记，截断在记录边界也不能返回部分成功；输出验证头、字符串引用、行数、有限数值、安全整数和末尾标记。大于 32 位的计数、中文和 emoji 跨块、孤立 UTF-16 拒绝、旧结果完整一致和输入对象不变均已验证。

## 3. 没做完什么

**性能验收仍未完成。** 固定 token 的候选版本测到近持平；扩展到每条 token 都变化后，最终源码中位耗时为 37.8 / 38.0 ms，纯累计量 p95 为 38.4 / 73.6 ms。此前隔离重测还有约 3.3% 中位回退，不能用挑选某轮结果声称普遍提速。2.5b.2、2.5b 和 2.5 不勾选；下一项仍是剩余编码与进程调用开销，不需要用户补权限或数据。

**其余用量域尚未迁移。** Antigravity 的 SQLite/protobuf/journal、Devin 与插件边界，以及目录发现、归属、缓存和 worker 仍在 RUST-03 待办。本批未修改这些 provider，也未修改会话或知识实现。

**完整应用验收尚未完成。** 本批只测内存中的跨文件投影和报表聚合，包含子进程启动、传输和解码；不含文件扫描、费用展示与 UI。只测 Node 父进程 RSS，不能代表 Node 加 Rust 总内存；Windows/Linux、远程和移动端没有实机证据。

整仓门禁本轮有 10/54 项失败：本批 JSON 证据格式已修并核对数据值不变；其他类型、规则、本地化与 Gemini 检查由协调聊天统一收尾。本次门禁单测阶段超时，不能计为通过；直接专项另有通过记录。

## 4. 证据

最终源码采用 10 万条事件、1 万会话、10 份文件投影，每个场景旧/新各 8 轮、交替顺序。三场景共 48 个完整输出 SHA-256 相同；输入中的五类 token 随事件变化。中位数取中间两项平均，变化百分比按未四舍五入数据计算。

| 场景         | 旧实现中位数 | 本批中位数 |   耗时变化 | Node 峰值 RSS 变化 |
| ------------ | -----------: | ---------: | ---------: | -----------------: |
| 纯累计量合并 |      37.8 ms |    38.0 ms |  增加 0.4% |          减少 2.1% |
| 保留事件合并 |     142.6 ms |    64.9 ms | 减少 54.5% |          减少 5.6% |
| 报表窗口聚合 |     170.2 ms |   126.2 ms | 减少 25.9% |          减少 0.9% |

这与上一批同类累计量 37.5 / 90.8 ms 的严重回退相比有明显改善，但属于不同轮次，不将两批百分比相加，也不是最初通用聚合“慢 59.3% / 10.5%”的重测。

原始样本、源码/运行时指纹见 [最终基准](assets/2026-12-08-claude-rollup-performance/benchmark-delivery.json)。[固定 token 候选基准](assets/2026-12-08-claude-rollup-performance/benchmark-final-v2.json)为 36.3 / 35.7 ms、136.6 / 61.9 ms、164.8 / 123.1 ms；它早于最后的协议头提前发送与编码总量边界调整，不能冒充最终源码的结果。

一次变化 token 测量中，系统 load 从约 5.8 升到 28.3，旧/新保留事件同时出现大幅抖动。[受扰原始样本](assets/2026-12-08-claude-rollup-performance/benchmark-varied-v2.json)完整保留；后续在另两路暂停检查后完成[隔离重测](assets/2026-12-08-claude-rollup-performance/benchmark-varied-isolated.json)和上述最终测量。最终 load 约 7.37 / 6.81，仍不声称是专用性能实验机。

分段测量与被撤回尝试均保存在同名 assets。初始热态 JSON 编码约 45–54 ms，输入 18,872,318 字节；压缩后的候选输入约 1.20 MB。分段脚本有意串行隔离阶段，不能把各段耗时当作生产流水线总延迟。大小块、固定宽整数、小整数 token 和位置复制优化未形成稳定收益，已撤回；编译未结束误用旧协议的两次失败也保留，未计为基准结果。

兼容验证使用上一批冻结的 14 组合并与 4 组查询期望，未重写 expected。本批 15 项 Rust 测试通过，15 文件/47 项直接 Node 检查通过，包含 Pi 对共享生命周期的回归；最后协议头调整后的 2 文件/6 项复验通过，不重复累计为新测试。clippy `-D warnings`、标准 macOS arm64 开发运行时构建、定向 lint 和差分反向校验通过。

协调聊天随后统一重建了包含知识改动的运行时，Claude 编解码、跨文件聚合与 Pi 历史的 [3 文件/12 项联调](assets/2026-12-08-claude-rollup-performance/runtime-integration-final.txt)通过，不重复累计为新测试。此次运行时 SHA-256 为 `f22147b59c0b4583dcdae92dec9541f2f1271aa716a00b194f36cf35d3c0d3ba`；性能表仍对应 `60d4e3ab9a2dce57b3df65f7b92c403f5aee63c4428d589bb423fac91f811ba2`，未将联调冒充性能重测。

可追溯入口为 [验证清单](assets/2026-12-08-claude-rollup-performance/verification.json)、[Node 专项](assets/2026-12-08-claude-rollup-performance/node-tests-final-v2.txt)、[Rust 专项](assets/2026-12-08-claude-rollup-performance/rust-tests-final.txt)、[门禁原始结果](assets/2026-12-08-claude-rollup-performance/gate-initial.txt)与[本批源码差分](assets/2026-12-08-claude-rollup-performance/source-changes.patch)。33 份相关源码及修改前来源单独留存，运行时指纹随各次基准记录；并行知识构建改变二进制指纹的事实没有掩盖。

## 6. 怎么自己复核

从仓库根执行，需 Node 24、pnpm 12.18.0、已安装的 Rust 工具链和 GNU timeout。本机工具链在以下位置；其他机器替换 PATH、CARGO_HOME、RUSTUP_HOME 即可。测试使用合成数据，不读取真实用量。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 node config/scripts/native-build/build-rust-runtime.mjs
timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --offline --locked -p tavro-usage
timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/claude-usage/claude-merge-codec.test.ts src/main/claude-usage/claude-rust-rollups.test.ts src/main/usage/rollups/rust-usage-lifecycle.test.ts --maxWorkers=2
timeout 900 node config/scripts/performance/rust-runtime/claude-rollup-benchmark.mjs --records 100000 --sessions 10000 --pairs 8 --varied-tokens --runtime native/tavro-rust/.build/darwin-arm64/tavro-rust --output /private/tmp/claude-rollup-recheck.json
```

去掉 `--varied-tokens` 可复测原固定 token 场景；诊断可指定 `--cpu-profile-dir /private/tmp/claude-rollup-cpu`。CPU 采样会增加开销，其结果不能作为正式基准。完整命令和退出码见验证清单。

## 7. 参考

本批沿用 [RUST-03](../milestones/RUST-03.md)、[架构说明](../architecture.md)和[源码来源](../source-provenance.md)。私有协议字段与资源限制见 [Rust README](../../native/tavro-rust/README.md)；上一批功能接入和 90.8 ms 回退保留在[跨文件聚合报告](2026-12-08-claude-rust-rollups.md)。

代码留在现有 `tavro-main` 共享工作区，没有提交、推送或替换日常安装包。CLI 与共享进程入口编辑已结束，Pi 内容保留；整仓门禁由协调聊天统一复验。
