# RUST-03 Codex 配置主线程隔离报告

日期：2026-12-08。范围：RUST-REQ-012、RUST-03 的 1.5 门禁修复，接续 SQLite 隔离后的四项 Codex helper 增量。

## 1. 一句话结论

Codex 的配置镜像、设置回写和启动保护已通过已有工作线程执行，专项与构建通过。全功能 Rust 重构和整仓最终验收仍未完成。

## 2. 做完了什么

启动、额度读取、账号配置同步、保留终端和历史恢复现在等待配置准备完成。普通设置双向同步、账号 OAuth 配置、旧终端单向刷新和 daemon 路径保护继续使用原算法；没有另建配置权威、新增 worker 或依赖。

配置操作复用 Codex trust worker 和原请求队列。runtime 配置锁先于 system 配置锁取得，跨线程继续传递文件观察结果；CAS、原子发布及最多三次并发重试仍在同步保护范围内执行。worker 故障先等待线程退出，配置恢复也失败时明确拒绝继续准备，不回到主线程运行镜像。

新增异步等待后重新核对账号选择，避免旧准备结果继续用于已切换的账号。WSL 仍走原 guest helper；暂时不可读的账号不会被当作不存在，账号归属校验保留。

完整工作树导入图证明，三个配置核心模块已离开主线程可达图。账号归属模块的 helper 引用从 6 回到原基线 5，新异步入口为 0；同批复核的 Antigravity store、usage worker 启动器也没有同步 fs/helper 增量。删除本批失效的 63 处 helper 和 4 处同步 fs 基线，没有提高阈值。

## 3. 没做完什么

整仓 gate 由协调聊天统一执行，本批只完成分派调用链的专项验证。其他聊天的配置、启动与门禁修改需要一起纳入最终快照；本批不替它们宣称通过，也不勾选 1.5。无需用户额外操作。

这次是运行边界修复，配置算法仍为 TypeScript。Claude 纯累计量中位数接近持平、尾延迟仍回退，2.5b.2 不勾选；Antigravity 的 SQLite／protobuf／journal 尚未迁入 Rust，2.5c 不勾选。原性能证据继续有效，本批没有重测或覆盖。

未做完整桌面启动、真实账号、Windows/Linux 或远程主机实机验收。保留原主线程账号归属读取、资源同步和 Off 状态下的本地 hook 清理，本批不代表所有 Codex 同步 I/O 消失。队列沿用已有 60 秒请求期限、60 秒空闲回收和失败退出规则。

只验证主线程隔离与数据不变量，没有测吞吐、总 RSS 或完整应用耗时。工作线程有独立堆和消息传输开销，心跳探针不能代表整体提速；没有替换安装包、提交或推送。

## 4. 证据

所有文件和标记都是临时合成数据。旧实现对照使用冻结的 35 份实际编入控制程序的源码，其余公共依赖与当前构建共用；覆盖来源及完整文件内容都随结果保存。没有读取用户账号或发出模型请求。

| 检查                                       | 结果                                  | 证据                                                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 账号归属、OAuth、不可读边界、WSL、路径保护 | 7 文件、35 项通过                     | [专项日志](assets/2026-12-08-codex-config-off-main/tests-initial.txt)                                                                                                                                 |
| trust 归属与外部并发写入                   | 1 文件、10 项通过                     | [补充日志](assets/2026-12-08-codex-config-off-main/trust-tests.txt)                                                                                                                                   |
| Node 类型、定向格式与 lint                 | 通过                                  | [类型](assets/2026-12-08-codex-config-off-main/typecheck-final.txt)、[格式](assets/2026-12-08-codex-config-off-main/format-final.txt)、[lint](assets/2026-12-08-codex-config-off-main/lint-final.txt) |
| Electron main、preload、renderer 构建      | 通过，含 plain-Node worker guard      | [构建日志](assets/2026-12-08-codex-config-off-main/build-final.txt)                                                                                                                                   |
| helper 与真实导入边界                      | 通过；仅缩减失效基线                  | [导入图](assets/2026-12-08-codex-config-off-main/import-graph.json)、[基线核对](assets/2026-12-08-codex-config-off-main/baseline-reductions.json)                                                     |
| 生产构建 worker                            | 5 场景、11 份完整文件快照与旧实现一致 | [完整结果](assets/2026-12-08-codex-config-off-main/worker-smoke-final-v2.json)、[日志](assets/2026-12-08-codex-config-off-main/worker-smoke-final-v2.txt)                                             |

真实线程探针在一次真实读取之后暂停 worker，主线程写入外部编辑，40 ms 后释放；暂停期间处理 7 次心跳。并发重试保留外部编辑，并使旧观察结果失效。稳定观察结果回传、嵌套配置锁、缺失 worker 的拒绝／退出／文件不变均通过，本次启动的 worker 全部回收。

生产 worker 入口 SHA-256 为 `7b8ce303f5cadf1504f7b4ccc9981e929466503d30a97885c361597a7e5d6852`；入口及 22 份相对依赖块的指纹在完整结果中。构建目录可以清理，永久源码、控制结果、失败日志和指纹保存在本报告 assets 中。

首轮探针对旧实现的 TOML 空格格式预期不正确，已修正合成输入并保留失败；脚本初次 lint 的大括号与字符串格式问题也保留。首次构建 worker 采样的心跳计数含启动时间，最终采样在读取屏障后清零，前一份结果未覆盖。构建保留既有 node:crypto 浏览器外置警告。

## 6. 用户怎么自己复核

在仓库根使用 Node 24、pnpm 12.18.0 和现有依赖。探针只创建临时配置；省略其最后一个参数可从当前源码独立编译 worker。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm build:electron-vite
timeout 60 node config/scripts/runtime-verification/codex-account/verify-config-worker.mjs \
  /private/tmp/tavro-codex-config-recheck.json out/main/codex-project-trust-worker-entry.js
timeout 900 pnpm tc:node
timeout 900 python3 docs/reports/assets/2026-12-08-codex-config-off-main/check-snapshot.py.txt
```

最后一条通过临时 Git index/object 目录读取完整工作树，不修改真实暂存区；只检查本批声明的边界，不替代整仓 gate。该脚本会刷新静态证据，历史复核前可复制证据目录。详细命令、退出码和源码差分见[验证清单](assets/2026-12-08-codex-config-off-main/verification.json)。

## 7. 参考

范围与剩余项见 [RUST-03](../milestones/RUST-03.md)。生产异步入口位于 [codex-config-mirror-off-main.ts](../../src/main/codex/configuration/settings/codex-config-mirror-off-main.ts)，复用的 worker 操作位于 [codex-hook-pass-worker.ts](../../src/main/codex/hooks/installation/codex-hook-pass-worker.ts)。前批交付见 [SQLite 隔离报告](2026-12-08-sqlite-off-main.md)，用量性能限制见 [Claude 报告](2026-12-08-claude-rollup-performance.md)。
