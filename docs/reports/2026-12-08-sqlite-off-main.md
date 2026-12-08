# RUST-03 SQLite 主线程隔离报告

日期：2026-12-08。范围：RUST-REQ-012、RUST-03 的 1.5 门禁修复，以及用量与工具的现有数据库边界。

## 1. 一句话结论

Antigravity 用量、CC Switch 配置和生图／翻译数据库的同步 SQL 已移出桌面主线程，真实 worker 的事务和关闭验证通过。整仓仍有其他文件的同步 I/O 问题，本批不代表全功能 Rust 重构或整仓验收完成。

## 2. 做完了什么

**用量扫描与账号配置。** Antigravity 的 journal、外部 SQLite／protobuf、增量状态与可重建缓存复用已有 usage worker；展示与开关仍由宿主管理。CC Switch 的列表、选择和绑定解析复用原只读 worker，保留请求身份、端点身份、官方账号与密钥边界。启动器删除冗余同步文件探测，文件缺失由 worker 启动错误明确传回。

**工具数据与并发。** 生图和翻译通过现有 WorkerThreadRequestQueue 异步访问原数据库。连接、schema、整批事务都在新 worker 内；仍使用原 SQLite wrapper、事务回滚、文件约束与系统密钥存储。每个客户端最多 64 个排队请求、64 MiB 待处理 SQL／参数，单次已派发操作期限 30 秒、空闲回收 60 秒，写入失败不自动重放。

**回执与退出。** 图片字节和任务回执同事务保存；并发旧配置编辑通过事务内条件更新拒绝冲突。重复生图提交只执行一次，删除等待活动任务结束后再移除数据。翻译的排队取消、配置顺序、并发开关与退出等待已补齐。工具关闭进入既有退出期限管理，先拒新请求，再取消并排空，失败仍报告。

本轮没有提高任何阻塞基线。原八个文件的 77 处 SQLite 增量在完整工作树导入图中均为零；worker-only 模块不再被生产主线程入口导入。额外删除启动器已经失效的 1 处同步 fs、6 处 helper 基线。源码及差分见[验证清单](assets/2026-12-08-sqlite-off-main/verification.json)。

## 3. 没做完什么

**Rust 用量迁移仍未完成。** Antigravity 这批是 Node worker 隔离，SQLite／protobuf／journal 尚未迁入 Rust，2.5c 保持待办。Claude 纯累计量的中位及尾延迟仍未验收，2.5b.2 继续未勾选；既有性能证据不被本批替代。

**完整门禁仍未完成。** 本批完整工作树的 main-blocking 五类检查通过；同步 fs 和 helper 检查仍报告其他配置、启动迁移与 WSL 等文件的问题，完整日志保留。协调聊天在继续修复并统一运行最终 gate；本聊天接续处理已分派的 Codex 配置四项，无需用户额外操作。

**性能与平台范围有限。** 锁等待探针只证明主线程继续响应，不是旧／新吞吐或整机内存基准。worker 增加独立堆和消息复制，图片哈希、部分 JSON 解析及最终用量展示仍在宿主；未宣称总 RSS、完整应用延迟改善。仅本机 macOS arm64 验证，Windows、Linux、远程主机和完整桌面操作尚未验收，也未替换安装包。

## 4. 证据

专项使用真实编译 worker、临时 SQLite 与合成数据，不访问真实用户数据库或外部模型接口。最终 10 文件、23 项通过，覆盖事务回滚、图片完整性、旧版本配置冲突、重复提交／删除、排队取消／退出、CC Switch 身份及只读性、Antigravity 缺失计量和缓存语义。

| 验证               | 结果与原始证据                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Node 24 专项       | [23 项通过](assets/2026-12-08-sqlite-off-main/tests-final.txt)，硬超时 60 秒                                                                                                   |
| Node 类型          | [通过](assets/2026-12-08-sqlite-off-main/typecheck-v3.txt)；更早的并行中间状态失败保留                                                                                         |
| 定向格式／lint     | [格式](assets/2026-12-08-sqlite-off-main/format-final.txt)、[lint](assets/2026-12-08-sqlite-off-main/lint-final.txt)                                                           |
| 完整 Electron 构建 | [通过](assets/2026-12-08-sqlite-off-main/build-final.txt)，包含 worker 的 plain-Node guard、preload 和 renderer boot graph；保留现有 node:crypto 浏览器外置警告                |
| 完整导入图         | [原八文件均无主线程 SQL](assets/2026-12-08-sqlite-off-main/import-graph.json)；[检查日志](assets/2026-12-08-sqlite-off-main/snapshot-checks.txt)包含全仓其他失败与待缩减旧基线 |
| 构建 worker 实测   | [原始结果](assets/2026-12-08-sqlite-off-main/lock-smoke-final.json)、[命令日志](assets/2026-12-08-sqlite-off-main/lock-smoke-final.txt)                                        |

锁探针对临时连接设置 2 秒 busy timeout，主线程定时在 100 ms 后释放另一真实连接持有的写锁。释放前主线程仍处理 16 次心跳，65 笔接收写入完整落盘后 worker 退出；排队超限、64 MiB 数据超限、事务回滚、缺失扫描 worker 和关闭错误传播同时通过。生产数据库的 busy timeout 未修改，具体耗时只供复现，不设性能验收阈值。

初轮探针因生产 worker 不持有主进程生命期，独立脚本提前退出；已给探针增加明确的临时生命期并清理，失败日志保留。初始 lint／类型错误与修复日志同样保留，没有把失败覆写成成功。构建产物指纹、104 份初始源码、补充退出／基线源码与最终差分都在同名 assets；构建文件本身仍在可清理的 out 目录。

## 5. 统一门禁补充：固定 Antigravity 测试时间

本次统一门禁报告 `store.test.ts` 有两处 `test-no-wall-clock`，基线为零。两处事件完成时间现固定为 `2026-12-07T12:00:00.000Z`；报表显式使用截至 `2026-12-08T00:00:00.000Z` 的 24 小时窗口，日志过滤仅固定测试宿主的 `Date.now`，并在 `finally` 恢复。原测试验证聚合与重扫，没有验证 30 天日历边界；原统计期望均保留。

真实扫描 worker、SQLite 和定时器照常运行，没有启用假定时器。修改仅限该测试及本报告证据，生产代码、Rust、CLI/Cargo 和基线保持冻结。原八文件 SQLite 隔离的证据不被本次覆写，前后源码与差分另存于补充目录。

定向复验 **1 文件、2 项通过**，这是原 23 项中的两项，不重复累计。该文件 `^test-` 规则诊断为零，另确认夹具无 `Date.now()`、无参 `new Date()` 或 `useFakeTimers`；定向 lint、格式及差分空白检查通过。命令、结果和源码指纹见[补充验证清单](assets/2026-12-08-sqlite-off-main/antigravity-clock-followup/verification.json)，原始[测试日志](assets/2026-12-08-sqlite-off-main/antigravity-clock-followup/tests.txt)与[规则结果](assets/2026-12-08-sqlite-off-main/antigravity-clock-followup/rule-after.txt)均保留。

协调聊天已报告统一门禁的静态阻塞及五套类型通过，完整 gate 仍由其收尾；本次没有另跑 gate、类型、构建或性能基准。Claude 2.5b.2 与 Antigravity Rust 2.5c 继续未完成，没有新增吞吐或 RSS 结论。

## 6. 怎么自己复核

在仓库根使用 Node 24、pnpm 12.18.0 及现有依赖。使用本机工具链时先将 `.dravion/orca-toolchain/node_modules/.bin` 加入 PATH；命令仅生成临时夹具和构建产物。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm exec vitest run --config config/vitest.config.ts \
  src/main/tavro-tools/image-studio/image-api-store.test.ts \
  src/main/tavro-tools/image-studio/image-studio-store.test.ts \
  src/main/tavro-tools/image-studio/image-studio-accounts.test.ts \
  src/main/tavro-tools/translation/chat-translation-service.test.ts \
  src/main/antigravity-usage/store.test.ts \
  src/main/antigravity-usage/antigravity-usage-reader.test.ts \
  src/main/cc-switch/cc-switch-route-worker-client.test.ts \
  src/main/cc-switch/cc-switch-provider.test.ts \
  src/main/cc-switch/cc-switch-subscription.test.ts \
  src/main/usage/scan-worker/usage-scan-projection.test.ts --maxWorkers=2
timeout 900 pnpm tc:node
timeout 900 pnpm run build:electron-vite
timeout 60 node config/scripts/runtime-verification/tavro-tools/verify-sqlite-off-main.mjs
python3 docs/reports/assets/2026-12-08-sqlite-off-main/check-snapshot.py.txt
```

最后一条通过临时 Git index/object 目录纳入未跟踪源码，不修改真实暂存区；全仓其他问题未修完时会明确失败。脚本会刷新本报告检查证据，历史复核前可复制证据目录。

## 7. 参考

阶段完成记录见 [RUST-03](../milestones/RUST-03.md)，来源登记见 [source-provenance](../source-provenance.md)。主要实现位于 `src/main/antigravity-usage/`、`src/main/cc-switch/`、`src/main/tavro-tools/` 与现有 `src/main/usage/scan-worker/`。退出仅在 `src/main/startup/quit/main-process-quit.ts` 加入工具关闭。

改动保留在现有 tavro-main 工作区，未提交、推送或修改 Rust CLI/Cargo。其他聊天的 Pi、知识及网络／工作区改动均保留。
