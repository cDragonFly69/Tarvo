# 用量扫描 worker 的状态与增量补验

日期：2026-12-09。需求：RUST-REQ-012；范围：RUST-03 的 2.6。

## 1. 结论

五类用量数据的扫描结果、增量恢复和持久缓存已有真实 worker 对照，覆盖追加、修订、工作区改名、缓存损坏及删除。完整产品的旧新链路、界面延迟和总内存仍未验收，本项继续保持未完成。

## 2. 做完了什么

原有检查只对 Claude、Codex 的部分增量结果做比较，本批改为比较五家的完整返回对象和持久源记录。对 Claude、Codex，合成日志超过生产检查点门槛；Claude 还包含同一消息的 token 修订，避免把全文件重读误当成已覆盖检查点恢复。

| 场景       | 核对内容                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------- |
| 冷扫与热扫 | 完整会话、每日聚合、投影 basis 和源缓存；热扫与冷扫全等                                                             |
| 追加与修订 | Claude 最大 token 修订、Codex 累计差分、Muse occurrence、OpenCode 累计更新、Antigravity journal 修订与外部 protobuf |
| 独立冷扫   | 新 sidecar 与独立 Antigravity 缓存目录，完整返回值和持久源记录均与增量结果一致                                      |
| 工作区改名 | 四家工作区归属和显示名更新；与独立重扫全等                                                                          |
| 损坏后恢复 | 五家缓存损坏并重启 worker，Codex 加入损坏日志行；保留原统计并重建源缓存                                             |
| 删除源数据 | 五家返回结果及持久缓存均清空，不保留旧记录                                                                          |
| 失败与迁移 | 旧 inline cache 完整拆分；缺失 Rust 运行时报指定错误，已有 sidecar 字节不变；已关闭客户端拒绝新扫描                 |

Claude、Codex 的检查点比较包含字节边界、摘要、上下文或 token 最大值。Muse 和 OpenCode 检查持久所有权字段；Antigravity 同时比较 journal 与外部库结果、原始持久缓存，并固定费用未知为 null。四家的源记录通过生产读取器解码后全等比较，不将压缩文件字节顺序当作语义。

本批同时修复测试运行环境：抽出 SQLite 夹具后，将夹具登记到已有 Node 路由。父测试进程和 worker 同时设置合成 HOME / USERPROFILE，加载生产扫描器前先校验 homedir；失败立即停止。只在独立 worker 固定 Date.now，真实线程、SQLite、子进程和定时器照常运行，退出时回收 worker 并恢复环境。

## 3. 没做完什么

当前比较的是同一 Rust 实现的冷扫、增量和恢复，不是旧 TypeScript 与 Rust 的全部整链对照。五家完整扫描到界面、远程／移动、Windows／Linux 和同时父子进程树 RSS 也未测；这些需要后续专门夹具、客户端和目标平台，本批不会据此勾选整个 2.6。继续本机验证无需用户额外操作。

Antigravity 外部库性能优化由另一个已有聊天负责，最终结果独立记录。本报告只证明本批固定输入的功能和持久状态，不据临时运行时联调推断性能改善。

## 4. 证据

本批保留失败与修复过程。第一次运行误分配到 Bun 且父 HOME 隔离被移除，扫描返回非夹具记录，已立即删除证据日志中的本机使用信息，只保留[无敏感诊断](assets/2026-12-09-usage-worker-state-coverage/node-tests-first.txt)；临时缓存由 finally 删除。该轮不计验收，后续入口守卫在任何扫描前显式检查隔离。

随后发现 Codex 输入仅 563 字节，低于 12 KiB 检查点门槛，导致[检查点期望失败](assets/2026-12-09-usage-worker-state-coverage/node-tests-second.txt)。扩大固定夹具后，五家状态检查通过。默认入口和父进程 HOME 问题分别由[第一轮默认入口](assets/2026-12-09-usage-worker-state-coverage/default-tests-first.txt)与[第二轮隔离失败](assets/2026-12-09-usage-worker-state-coverage/default-tests-second.txt)记录，错误未静默绕过。

最终标准运行时已重建，Node v24.22.3 下直接 Node 与默认 pnpm 入口均通过同一文件的 2 项真实 worker 测试；重复运行不累计为 4 项。格式、lint、测试规则与差分检查也通过，420 个输入、HEAD 和运行时前后一致，见[最终验证清单](assets/2026-12-09-usage-worker-state-coverage/targeted-final-verification.json)。

本轮标准运行时 SHA-256 为 `2a597a8f32569b5d65c2498358f3470567d53037eaa80a5d377ffa8c9f413f17`。最后一次类型检查发现外部事件的 `totalTokens` 可空，固定夹具现在先显式拒绝 null 再数值排序，保留 `[14, 49]` 的原固定期望；[原类型诊断](assets/2026-12-09-usage-worker-state-coverage/typecheck-first.txt)未覆盖。

CLI/Electron 构建和统一门禁由[本轮整合报告](2026-12-09-rust-followup-acceptance.md)单列；前批统一 54/54 仍保存在原报告，未覆盖旧证据。

## 5. 自己复核

在仓库根目录使用 Node 24、pnpm 12.18.0，先按标准脚本构建与当前源码一致的 Rust 运行时，再执行已留存的验证脚本。每个测试进程硬超时 60 秒；证据前缀必须未使用，脚本会保存输入源码与运行时指纹并拒绝中途漂移。

```sh
python3 docs/reports/assets/2026-12-09-usage-worker-state-coverage/verify-targeted.py.txt \
  --runtime native/tavro-rust/.build/darwin-arm64/tavro-rust \
  --prefix local-recheck
```

macOS arm64 路径是本轮实际目标；其他平台需要各自标准制品，本报告不声称已完成它们的实机验证。

## 6. 参考

本批延续[全功能重构清单](../milestones/RUST-03.md)第 2.6 项和[前批整合验收](2026-12-09-rust-integrated-acceptance.md)。源码位于 `src/main/usage/scan-worker/usage-scan-worker-e2e.test.ts`、同目录 `usage-scan-worker-fixture.ts` 及 `config/scripts/test-runtime/sqlite-admission/vitest-sqlite-runtime-scan.mjs`。

仍在 tavro-main 分支；未提交、推送或替换日常安装包。
