# Rust 历史链路的损坏字节与恢复位置

日期：2026-12-08。范围：RUST-REQ-012、RUST-03 4.3a。

## 一句话结论

已修复损坏 UTF-8 导致历史恢复位置偏移的问题。Pi 经真实 Rust 子进程后保持原文件位置，Codex 普通和压缩历史按原始前缀边界读取；截断边界仍明确拒绝。这批是迁移边界修复，完整会话域重构尚未完成。

## 做完了什么

历史分行现在分别计算原始字节位置和解码后的大小限制。原来 9 个源字节在替换非法编码后被记成 14 个字节，导致后续 fallback 身份偏移、Codex 父历史前缀校验失败。修复复用原分行器与 StringDecoder，没有新增解码、存储或进程管理路径。

代码位于 `src/main/native-chat/transcript-streaming/transcript-stream-lines.ts`。CRLF、跨块多字节字符、字符串块中的代理对、末尾未完成记录、超限 compaction 替代内容仍沿用原行为；Rust Pi 的实际协议继续传递原始位置。

沿用已有 Pi 基准脚本，增加仅替换历史分行器的基线参数。两版使用同一个 Rust 运行时和同一个 collector，避免把此前 TypeScript 到 Rust 的收益计入本次修复。

## 没做完什么

journal 持久化、修订、索引、搜索和其余 provider 历史仍是 4.2 的待办。这次发现的问题发生在共享输入边界，先修正这一前提；没有声称新增了另一项 Rust 功能迁移。用户无需额外操作。

完整恢复、Windows/Linux、远程和移动端仍未验收，本批运行环境只有 macOS arm64 与合成输入。没有替换日常安装包，未提交或推送。用户无需额外操作，后续按剩余清单继续。

整仓门禁仍有 16/54 项失败，包括其他未提交改动的格式和规则诊断、旧链接、同步调用及 Gemini 回环监听 EPERM。负责门禁的聊天已获知日志位置并继续修复；本批没有改动这些代码来掩盖失败。

## 证据

修复前的失败清楚显示三条记录被计为 6、4、4 字节，而实际为 4、3、2 字节。修复后直接 Node 24 执行的 3 文件、24 项检查通过，包含真实 Rust Pi、固定旧生产输出、取消回收、Codex plain/zstd 前缀和截断拒绝；定向 lint 通过。

- [修复前失败](assets/2026-12-08-rust-history-byte-integrity/test-before.txt)
- [Node 24 专项](assets/2026-12-08-rust-history-byte-integrity/node-tests.txt)
- [定向 lint](assets/2026-12-08-rust-history-byte-integrity/lint.txt)
- [最终门禁](assets/2026-12-08-rust-history-byte-integrity/gate-final.txt)
- [原始基准及源码指纹](assets/2026-12-08-rust-history-byte-integrity/benchmark.json)
- [测量隔离核对](assets/2026-12-08-rust-history-byte-integrity/measurement-integrity.json)
- [验证清单](assets/2026-12-08-rust-history-byte-integrity/verification.json)

首轮门禁另发现本批测试的空数组类型推断及报告格式问题，已修复并保留[原始失败](assets/2026-12-08-rust-history-byte-integrity/gate.txt)。最终五套类型工程通过，选中单测 85 通过、1 项 Gemini 监听权限失败，本批文件没有新增诊断。该结果不等于整仓验收通过。

每个场景每版 8 轮，串行交替运行，48 个完整输出哈希一致。时间包含文件读取、Rust 临时树、分页选择、现有内容解码和完整输出哈希；不包含 journal 写入或桌面 UI。

| 场景                         | 修复前中位耗时 | 修复后中位耗时 |  修复前 / 后 p95 |
| ---------------------------- | -------------: | -------------: | ---------------: |
| 10 万消息及 2 万旁支         |       756.1 ms |       763.8 ms | 768.0 / 770.9 ms |
| 同量压缩历史                 |       436.2 ms |       434.4 ms | 456.5 / 462.4 ms |
| 2 万条 4 KiB 正文及 4 千旁支 |       692.8 ms |       691.1 ms | 714.1 / 774.5 ms |

三个中位耗时变化分别为增加 1.0%、减少 0.4%、减少 0.2%；大正文 p95 增加，不能声称性能普遍提高。本批优先修正恢复位置，保留测量波动。RSS 仅覆盖 Node 父进程，不能据此宣称全应用内存改善。

## 怎么自己复核

在仓库根使用已安装的 Node 24、pnpm 工具链与已有 Rust release 运行时。下面的独立二进制只用于本专项；整仓门禁不覆盖默认运行时，以免与其他正在重构的协议不匹配。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
export TAVRO_BACKGROUND_LAUNCH=1
export TAVRO_RUST_RUNTIME_PATH=/private/tmp/tavro-history-target/release/tavro-rust
timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/native-chat/transcript-streaming/transcript-stream-lines.test.ts src/main/native-chat/agent-session-journal/history-import/journal-pi-history.test.ts src/main/native-chat/agent-session-journal/history-import/journal-codex-history.test.ts --maxWorkers=2
PI_BENCH_ROUNDS=8 PI_BENCH_BASELINE_FRAMER="$PWD/docs/reports/assets/2026-12-08-rust-history-byte-integrity/baseline-sources/transcript-stream-lines.ts.txt" PI_BENCH_OUTPUT=/private/tmp/tavro-history-byte-integrity-recheck.json timeout 900 node config/scripts/performance/rust-runtime/pi-history-benchmark.mjs
env -u TAVRO_RUST_RUNTIME_PATH timeout 900 pnpm check:changed --base=HEAD --timeout=1
```

运行时若已清理，按 `native/tavro-rust/README.md` 构建；历史测量固定二进制及源码 SHA-256 见验证清单。新构建可验证正确性，但性能值不必与当时样本相同。

## 参考

完成记录位于 [RUST-03](../milestones/RUST-03.md)，需求为 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208)。之前的 Pi 树迁移和旧固定输出见 [4.1 交付](2026-12-08-rust-pi-history.md)。本批使用同仓已有实现，无外部源码或新依赖。
