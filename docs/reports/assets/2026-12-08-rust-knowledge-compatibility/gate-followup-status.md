# 统一门禁定向修复冻结

2026-12-08：本批分派的审计脚本、证据格式、类型断言和插件生成物检查范围已完成修复，源码和文档重新冻结。没有跑完整 gate、改 baseline 或共享里程碑，也没有修改其他聊天负责的 WorkBuddy 和沙箱单测。

## 已完成及验证结果

审计脚本修正 prefer-template 和未使用解构变量，实际输出成功。metadata 使用类型注解，迁移测试使用 hoisted 泛型声明；没有改变解析或数据兼容语义。相关两文件 10 项单测通过，普通 lint、casting 与 type-aware 定向检查退出 0。

四份嵌套 YAML 基线只作格式化。原始字节保存在 gate-followup-before，前后 SHA-256 与值比较见 [值等价记录](gate-followup-yaml-format.json)；浮点数用 Decimal 解析，全部 JSON 值相同。

插件生成物的三条诊断来自被捆绑的第三方代码。根 .oxlintrc 已排除这些精确生成物，secondary config 没有继承；直接写入 config 目录的 ignorePattern 无法匹配，父路径模式又被 oxlint 拒绝。修复是在 secondary 执行入口复用根配置已有规则，作为相对仓库根的 CLI ignore 参数，未增加全局忽略或降低手写规则。

已撤回 Zod 源码转换和构建器改动，生成 bundle 与本批前逐字一致。前后探针真实调用 oxlint：修前两类文件均报错，修后手写仍报错；移除根规则后 secondary 排除也取消。中间试验的源码留在 gate-followup-discarded-zod 下，后缀为 .txt；其日志不代表最终实现。

| 专项                     | 结果与证据                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| 相关不变量               | [2 文件 / 10 项通过](gate-followup-tests.txt)                                                                    |
| secondary 范围与类型感知 | [前后对照、手写仍检出、最终零诊断](gate-followup-secondary-scope-frozen.txt)                                     |
| 普通 lint                | [退出 0](gate-followup-scoped-lint-frozen.txt)                                                                   |
| YAML 格式                | [值不变](gate-followup-yaml-format.json)，原始字节已保存                                                         |
| 发布 ESM                 | [8 项实际加载](gate-followup-plugin-restored-smoke.txt)、[生成器一致性](gate-followup-plugin-restored-check.txt) |
| 资料审计                 | [脚本成功输出](gate-followup-audit-execution.txt)，不是完整 gate                                                 |

## 复核命令与未完成项

在仓库根使用项目 Node 24 工具链，所有后端专项硬超时 60 秒。范围探针使用临时合成文件，自己验证预期失败；最终退出 0 表示前后诊断与未降低手写规则均符合断言。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm test src/main/runtime/rpc/server/runtime-metadata.test.ts src/main/persistence/profile-state/legacy-json/profile-state-migration-publication.test.ts --maxWorkers=2
timeout 60 node docs/reports/assets/2026-12-08-rust-knowledge-compatibility/secondary-generated-scope-check.mjs
timeout 60 node docs/reports/assets/2026-12-08-rust-knowledge-compatibility/plugin-testing-manifest-check.mjs
timeout 60 node config/scripts/plugin-build/declarative-runtime/build-plugin-declarative-runtime.mjs --check
timeout 60 pnpm exec oxlint --deny-warnings config/scripts/preflight/changed-checks/check-changed-code-quality.mjs config/scripts/preflight/changed-checks/secondary-scan-directive-pattern.mjs docs/reports/assets/2026-12-08-rust-knowledge-compatibility/profile-discovery-audit.mjs docs/reports/assets/2026-12-08-rust-knowledge-compatibility/secondary-generated-scope-check.mjs src/main/runtime/rpc/server/runtime-metadata.ts src/main/persistence/profile-state/legacy-json/profile-state-migration-publication.test.ts
```

最新统一 gate 是修复前的 5/54 失败，同步 fs/SQLite/helper 和五套类型已通过；本轮定向结果不代替下一次统一 gate。未启动 Electron、替换安装包或访问真实资料，三平台与真实 MCP 验收仍未完成。最终指纹见 [verification.json](verification.json) 的 gateFollowup，历史快照不覆盖。
