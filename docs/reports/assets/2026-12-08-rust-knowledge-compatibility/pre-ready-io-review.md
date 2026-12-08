# 网络与资料启动同步边界独立审查

审查日期为 2026-12-08。结论：`network-settings-store.ts` 当前四处同步文件调用可以按检查器明示的一次性 pre-ready 例外留证；不应在现有入口机械插入 `await`。本次只是独立审查，不修改或批准扩大共享基线，也不把网络设置读取的例外扩展到整个资料迁移模块。

## 网络设置读取

生产调用链只有一处：`src/main/index.ts:164` 在模块顶层同步运行 `runMainProcessPreflight`；`src/main/startup/main-process-preflight.ts:281` 在资料路径、单实例锁和 runtime admission 确定后调用 `configureManagedNetworkDesktop`。`src/main/network/managed/network-desktop.ts:55` 创建 `NetworkService`，后者构造时调用 `NetworkSettingsStore.loadBeforeReady`。

同一同步调用栈随后根据读取结果设置 `disable-quic`、`host-resolver-rules`，并在 `web-contents-created` 时配置 WebRTC UDP 策略。只有 preflight 成功，`src/main/index.ts:211` 才登记 `app.whenReady` 的后续初始化。把读取改成 await、先采用默认配置，或只延迟登记 ready 回调，均不能保证这些进程开关仍先于 Electron 自身 ready。

实际读取的生命周期依据来自本地已安装的 Electron 45.4.1 官方包：`electron.d.ts` 的 ready 声明说明，ready 要到主进程第一个 event-loop tick 运行结束后才触发；需要早于 ready 的 API 必须在顶层同步调用。[包版本、摘录及 SHA-256](electron-ready-package-evidence.json)已保存，与本仓库 preflight 的代码顺序一致。

此前写成“已直接读取官方网页”不准确：在线抓取没有返回可用正文。以下 URL 仅保留为参考入口，本审查不以未取得的网页内容作为证据，也不声称已经逐项在线核验每个 Chromium 开关。

```text
https://www.electronjs.org/docs/latest/api/app#event-ready
https://www.electronjs.org/docs/latest/api/command-line-switches
```

读取范围可核对：`src/main/network/managed/network-settings-store.ts:13` 上限为 65,536 字节；open 使用只读与 NONBLOCK，随后在同一个 descriptor 上 fstat，拒绝非普通文件和超限文件。缓冲区最多 65,537 字节，只调用一次 read，读入量与观察长度不一致时报错；finally 关闭 descriptor。仅 ENOENT 使用初始默认值，损坏、权限和 schema 失败会使 preflight 失败。

运行期 `snapshot` 只复制内存。`save` 使用 fs/promises 的 mkdir/write/rename/rm，冲突检查与 saving 标记发生在首个 await 前。全仓调用搜索表明，生产源码没有在 RPC、焦点、计时器或重复 start 中重新调用 loadBeforeReady；其余 new NetworkService 调用属于临时目录测试。

这证明调用时序和字节上限，不证明磁盘等待有硬时间上限，也不证明相同长度的外部原地改写可被识别。受管保存通过临时文件 rename 发布；64 KiB 不能当作跨进程原子快照或性能验收。当前没有启动 Electron、打开可见窗口或访问真实网络设置。

## 本聊天其余启动路径

以下三项具有当前架构下的 pre-ready 顺序依据。只有这些具体入口可作为一次性启动例外审阅，不能推导出同模块所有未来调用都应豁免。

| 文件                                                                          | 调用时机与必须先完成的条件                                                                                                                                            | 审查意见                                                                           |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `src/main/startup/profile-startup/ready-app-identity.ts`                      | `configurePackagedUserDataPath` 在 canonical userData、单实例锁、session 和加密身份固定前创建并设置真实目录；ready 后的显示名称是另一入口。                           | 当前 1 处 mkdir 可保留同步。                                                       |
| `src/shared/product/migrate-product-data-directory.ts`                        | preflight、packaged path 选择及 CLI 模块初始化先拒绝双数据源，再 rename/alias/rollback；路径选定后才允许后续锁和存储使用。                                            | 当前启动迁移可保留同步；不宣称目录枚举耗时有上限。                                 |
| `src/main/startup/network-compatibility/http1-compatibility-profile-state.ts` | `src/main/startup/configure-process.ts` 在 ready 前选定 `disable-http2`；需要当前 profile、SQLite family/authority、export/backup 证据，不能恢复丢失权威后的旧 JSON。 | 当前兼容读取应保持顺序；旧 JSON 读取没有 64 KiB 上限，不能套用网络设置的规模结论。 |

要彻底移出这些同步步骤，需要在 Electron 启动前完成路径迁移和可信配置快照，并覆盖 packaged/dev/CLI/serve/updater 的入口。仅将函数改成 async 不具备这一保证。

## 资料迁移不适用整模块例外

本轮已经消除 `getActiveProfileStateLocation` 的复制副作用；运行期 `ensureActiveTavroProfile` 也不再迁移 JSON、backup、export。它仍会读取索引，在索引缺失或仅 backup 可用时建立/修复索引；不能宣称它已完全无 I/O。

`initializeActiveTavroProfile` 只由 ready foundation、tavrod 启动及新资料的离线 CLI 修改 await。已有资料的 CLI 修改 await 文件名迁移，显式恢复仍在维护锁内执行同步核心；恢复入口在任何复制前验证真实维护所有者。预检和恢复列表只读旧名称文件，不创建迁移副本；最终 62 项专项通过。

ready foundation 与 tavrod 初始化已有 async 能力，本轮已经把内容复制、原子不覆盖发布和完成标记改为异步操作。Windows ACL 使用已有异步加载入口，间接 realpathSync 已消除；Windows 原生模块冷加载和 ACL 实机行为尚未验证。整个迁移模块仍不能登记为 pre-ready 例外，恢复同步核心也不能成为给 ready 后复制增加额度的理由。

## 证据与当前差异

协调者的 `sync-fs-audit.txt` / `helper-audit.txt` 捕获了本聊天编辑中的版本：active-location 的直接同步调用当时为 3，目前已去掉 exists 预检，恢复为原上限 2；临时拆出的 recovery-exports 文件已经删去，逻辑保留在现有 recovery-command 中并通过 max-lines。共享 baseline 没有改动。

最新命令、最终计数、源码指纹与限制登记在同目录的 [profile-migration-freeze.md](profile-migration-freeze.md) 及主报告，早期 profile-discovery 快照继续保留。新只读入口仍有 helper 计数超限，不能将本批修复当作全仓门禁通过。定向脚本不重新计算完整 event-loop/worker 归属；SSH 探测行只是原始计数，生产入口在现有 serve-selection worker，不把它误报为新增主线程调用。
