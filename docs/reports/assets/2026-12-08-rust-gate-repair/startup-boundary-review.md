# 启动与恢复同步边界的集成审查

2026-12-08，协调聊天核对生产入口与独立审查后，仅保留下表中的具体同步边界。它们是检查器明示允许、需要说明理由的一次性启动或恢复用途，不代表同步 I/O 已清零，也不是对整个资料域的通用豁免。

## 入口与理由

`main-sync-fs` 统计函数调用位置，`main-blocking-helper` 统计传播后的引用；数字不代表一次启动的实际调用次数。基线增加和旧额度缩减分别保留在 `baseline-adjustments.json`，不能将两者相抵后称为全部只减不增。

| 边界                                        | fs 基线变化 | helper 基线变化 | 已核对的条件                                                                                                                |
| ------------------------------------------- | ----------- | --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| network-settings-store                      | 0→4         | 无              | main 模块顶层 preflight 创建 NetworkService；descriptor 读取先于 Chromium 网络开关，仅普通文件且至多 64 KiB；save 已异步    |
| HTTP/1 compatibility profile state          | 5→11        | 9→15            | configure-process 在 ready 前读取当前 profile、SQLite authority、export/backup 证据；避免恢复已失去权威的旧 JSON            |
| ready-app-identity                          | 0→1         | 0→1             | packaged userData 目录必须先于路径、锁和加密身份固定；显示名称另在 ready 后设置                                             |
| migrate-product-data-directory              | 0→22        | 0→9             | 仅 preflight、packaged 路径和 CLI 模块启动调用；目录身份、冲突拒绝、rename/alias/rollback 先于后续锁与存储                  |
| main-process-preflight / migration 转发入口 | 无          | 25→27 / 0→1     | 以上目录迁移的唯一启动传播链                                                                                                |
| profile-state-legacy-path-migration         | 0→5         | 0→8             | 计数来自 executeSyncStep 及同步读取/恢复适配；ready、tavrod 和普通 CLI 修改使用 runProfileMigration / executeAsyncStep      |
| profile-state-active-location               | 保持 2      | 0→2             | getActiveProfileStateLocation 仅解析索引和规范路径；新旧名称解析用于离线 CLI、启动失败恢复提示和已有 serve-selection worker |
| profile-state-recovery-command              | 保持 6      | 36→40           | 恢复列出旧名称 artifact；rollback 在迁移前验证 maintenance 所有者，生产 main 仅由专用恢复 preflight 进入                    |
| profile-state-startup-recovery-dialog       | 保持 1      | 3→4             | 一次失败启动的副本时间查询，之后展示恢复选择；不是正常运行期轮询或 RPC                                                      |

网络、用户目录与 HTTP/1 三条链另有知识聊天的[独立审查](../2026-12-08-rust-knowledge-compatibility/pre-ready-io-review.md)。协调者再次核对 `src/main/index.ts` 的顶层 preflight 和 `app.whenReady` 顺序、`configure-process.ts` 的唯一 HTTP/1 调用，以及目录迁移全仓调用者。同步文件大小有界不代表文件系统等待有界；旧 profile JSON 和目录枚举也未获得时间或大小上限。

## 异步迁移的限制

同步和异步执行器共享 `profile-state-migration-steps.ts` 的决策。异步执行器调用 fs/promises 的 stat/read/copy/mkdir/rm/link、异步持久写入，以及 `grantDirAclAsync`；Windows ACL 入口已改用 `loadWindowsSecurityAsync`。ready foundation、tavrod 初始化和 CLI 修改都会等待完成，不在主线程用 Promise 包装同步复制。

这一结论来自真实源码调用链、知识聊天的资料专项和全工作树导入图；`helper-pre-final.txt` 已确认迁移 helper 从遗漏 ACL 时的 9 降到 8，剩余引用全部对应同步适配。SSH 只在既有 worker 执行，未为原始扫描计数加额外行。已有 profile-index 的同步索引维护仍保留原额度，本批没有宣称消除整个启动域的历史阻塞。

全量源码由三个聊天共同修改，当前基线只承诺这些具体调用位置与用途。将来新增运行期调用必须重新通过审查，不能因位于同一文件而继承用途解释。本轮不修改检查器、不设置全局忽略，也不提高 SQL 或子进程同步门禁。
