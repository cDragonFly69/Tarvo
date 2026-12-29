# RUST-03 用量 worker 测试超时门禁补证

日期：2026-12-09。需求：RUST-REQ-012。范围：RUST-03 1.5 统一门禁中，2.6 用量 worker 测试的两条 `test-timeout-needs-reason`。

## 1. 一句话结论

用量 worker 测试的重复超时参数已移除，真实扫描、增量恢复和失败回收验证通过；本批问题已修复，完整整合验收仍由协调聊天统一完成。

## 2. 做完了什么

两个用例末尾的 `30_000` 与仓库配置的 `testTimeout: 30_000` 相同，属于重复设置。删除局部参数后沿用统一配置，有效测试超时不变；没有增加理由注释、规则豁免或 baseline。

变更仅涉及 `src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts` 的两个调用参数。原有真实 worker、真实 Rust 运行时、固定计数、Claude/Codex 增量与冷扫对照、损坏缓存恢复、缺失运行时拒绝和 dispose 断言均保留。

## 3. 没做完什么

按本轮分工，没有执行整仓 gate、生产构建或性能基准，也没有修改共享清单、Cargo、CLI 或三份已有用量报告。整合门禁以及历史性能证据的范围说明由协调聊天汇总，本报告不新增完成勾选。

本批验证仅为 macOS arm64、Node 24 下的两项真实 worker 测试。没有新增扫描到 UI 的耗时、进程树总 RSS、Windows/Linux、远程或移动端验收证据。

## 4. 证据

初始诊断来自 [统一门禁首轮日志](assets/2026-12-09-rust-integrated-acceptance/gate-first.txt)，该文件有两条超时规则发现，baseline 允许零条。修复后使用 Node `v24.22.3`，每个验证命令由 `timeout 60` 限制进程时间。

| 验证                         | 结果                                   | 证据                                                                                                                         |
| ---------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 真实 worker 定向测试         | 1 文件、2 项通过；进程报告耗时 1.02 秒 | [Node 日志](assets/2026-12-09-usage-worker-test-timeout/node-tests.txt)                                                      |
| 本文件全部 `^test-` AST 规则 | 0 条发现，显式断言通过                 | [规则日志](assets/2026-12-09-usage-worker-test-timeout/flaky-test-rules.txt)                                                 |
| oxfmt / oxlint               | 均退出 0                               | [格式](assets/2026-12-09-usage-worker-test-timeout/format.txt)、[lint](assets/2026-12-09-usage-worker-test-timeout/lint.txt) |

复用现有标准路径下的 Rust 二进制，测试前后 SHA-256 均为 `0fa69437cde9669e406f3fe622f18723ad3bde8db480111710a3fb9c333efd22`。本轮未重建运行时。源码前后指纹、配置指纹、命令参数和退出码保存在 [verification.json](assets/2026-12-09-usage-worker-test-timeout/verification.json)。

## 6. 怎么自己复核

在仓库根使用已安装的 Node 24 工具链和现有 Rust 运行时执行。定向规则检查复用仓内扫描器，只扫描本测试文件。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
export TAVRO_BACKGROUND_LAUNCH=1
export TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/.build/darwin-arm64/tavro-rust"
timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts --maxWorkers=2
timeout 60 node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { scanAstGrep } from './config/scripts/static-analysis/structural-scan/ast-grep-scan.mjs'
const matches = scanAstGrep(process.cwd(), {
  filter: '^test-',
  paths: ['src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts']
})
console.log(JSON.stringify(matches, null, 2))
assert.equal(matches.length, 0)
JS
timeout 60 node_modules/.bin/oxfmt --check src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts
timeout 60 node_modules/.bin/oxlint src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts
```

## 7. 参考

本次为 [RUST-03](../milestones/RUST-03.md) 的整合验收修复，关联 [域 2 原报告](2026-12-09-rust-usage-domain2-closure.md)。源码见 [真实 worker 测试](../../src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts)，统一超时见 [Vitest 配置](../../config/vitest.config.ts)。共享里程碑完成记录由协调聊天追加。

本批未提交、推送或替换安装包；其他聊天的并行改动保持原状。
