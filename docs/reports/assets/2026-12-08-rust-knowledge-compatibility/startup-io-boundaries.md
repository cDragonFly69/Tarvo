# 六组同步 I/O 的执行边界

本记录对应协调聊天统一 gate 的 6/54 失败快照。它提供调用时机与剩余工作，不授予基线例外；本聊天本轮没有修改共享基线。

## 已实际迁移的运行时发现

`src/main/runtime/rpc/server/runtime-metadata.ts` 的同步读取入口已删除。两个生产调用者分别是 `src/main/tavrod/browser-providers/electron/electron-serve-browser-process.ts` 的启动轮询和 `src/main/tavrod/instance-lock/tavrod-stale-lock-reclaim.ts` 的异步 holder 检查，现在均 await 既有异步读取器。文件不存在时才读旧名称，损坏或权限失败不得复活旧 token。

仅测试使用的无条件清理入口已删除。关闭逻辑仍保留同步 pid/runtimeId 检查和删除，未把它改成先 await 读取再删除；该改法会扩大检查与删除之间的替换窗口。现有同步实现也不构成跨进程原子 CAS，本批不声称解决了这一既有问题。

元数据写入尚使用既有安全发布器。`writeSecureFileAsync` 在 POSIX 最后一步仍执行同步 rename，在 Windows 回到受限 ACL 同步创建。因此只换函数名不能称为消除阻塞；本轮没有作这种替换。

## 插件测试工具的真实运行位置

`src/shared/plugins/declarative/testing/tavro-testing.ts` 由 `config/scripts/plugin-build/declarative-runtime/build-plugin-declarative-runtime.mjs` 构建为独立 Node ESM。`src/cli/plugins/authoring/plugin-test-runner.ts` 的 `runPluginTests` 经 `runProcess` 启动 Node 或插件自己的 Vitest，并传入 `TAVRO_PLUGIN_TEST_ROOT`。公共 `mockHost` 返回同步对象，不能未经兼容设计改成 Promise。

本轮复用原 manifest 名称选择器，删除 exists/read/read 的重复检查，每个候选文件只读一次，复用同一 Buffer 作冲突比较与解析。只有 ENOENT 才继续找父目录；冲突、损坏 JSON、非对象 JSON 以及 I/O 错误显式失败，避免错误继承父插件能力。没有改门禁分类、增加豁免或更改公共 API。

## 必须先固定的 Electron 启动顺序

`src/main/index.ts` 的模块执行阶段同步调用 `runMainProcessPreflight`，返回成功才登记 `app.whenReady().then(...)`。`src/main/startup/main-process-preflight.ts` 的顺序是目录迁移、`configurePackagedUserDataPath`、环境与 canonical path 固定、macOS 加密身份、单实例锁与 profile admission、跨 profile 恢复，再设置 Chromium 网络开关。它不是 ready 后的普通初始化任务。

`ready-app-identity.ts` 中 `app.setPath('userData', ...)` 必须发生在环境、锁和浏览器 profile 初始化前；`mkdirSync` 为该路径提供实际目录。`configureReadyAppIdentity` 是另一个 ready 后入口，设置的是显示品牌，不能将二者合并。现有注释明确 macOS safeStorage 在 ready 前选择 Keychain service；在此前插入 await 会允许 Electron ready 先发生。

`migrate-product-data-directory.ts` 的生产调用仅来自上述 preflight、packaged path 选择，以及 CLI 模块启动阶段。它先拒绝双数据源，再移动目录并建立旧路径 alias，失败会回滚。把迁移挪到 ready 后会使 canonical userData、单实例锁或 Chromium 文件已经占用旧路径；这不是可局部替换的 fs/promises 调整。

`http1-compatibility-profile-state.ts` 由 `src/main/startup/configure-process.ts` 的 `configureElectronNetworkCompatibility` 使用。`disable-http2` 是进程级开关，必须先于首个 Electron session。读取还必须尊重 SQLite authority、保留的 export/backup 与当前 profile，不能在异步未完成时先采用默认值或旧 JSON。

以上三个文件本轮未改成异步，也未自行增加基线。目录迁移专项复现了大小写不敏感卷上 `Tavro` / `tavro` 被错误当作两份数据的问题，已用非零 inode 与 device 身份比较修复，并保留独立数据源拒绝。修前 16 项中 2 项失败，修后 16 项通过；这证明目录身份修复，不证明同步阻塞已经迁出。

安全的后续方向是在 Electron 启动前的既有启动器完成迁移/配置快照，并验证所有 packaged、dev、CLI、serve 和 updater 入口；或由协调者审核一次性启动例外。当前记录只证明现有同步调用时序，不声称异步架构在原则上不可能。

## 资料发现与异步复制

本轮已删除 `getActiveProfileStateLocation` 的迁移调用。新 `resolveProfileStateReadLocation` 只读旧名称，返回新旧恢复证据路径；SSH 预检、hooks 读取和恢复时间查询已接入。恢复列表列出实际旧导出，复制只在显式修改入口执行。

`ensureActiveTavroProfile` 不再调用资料迁移；cloud auth、连接器、远程 relay、skills 与 artifact 请求只取得身份与规范路径，必要时仍创建/修复索引。`initializeActiveTavroProfile` 被 ready foundation、tavrod 启动及新资料离线修改 await，先异步完成内容迁移，再重新读取索引确认活动资料未切换。原来的冲突、authority 和恢复 artifact 判断保留。

恢复入口先验证真实维护所有者，再迁移旧文件名；规范 dataFile 的授权校验没有放宽。最终真实临时目录 62 项专项通过，修前“只查位置就增加四个文件”的失败有日志。没有引入成功布尔缓存，也没有将实现搬到扫描排除目录。

资料复制现已使用真正异步的 I/O，没有通过 writer worker 或修改 worker 排除配置绕过检查。同步和异步执行器共用 `profile-state-migration-steps.ts` 的决策树；同步适配器仍留在原模块，供显式恢复及旧源只读选择使用。网络 64 KiB 预读和另外三项 pre-ready 路径的独立审查见 [pre-ready-io-review.md](pre-ready-io-review.md)。

## 异步执行链核对

以下核对覆盖内容迁移期间的全部执行分支。真实文件的同步 API 拦截覆盖 macOS 正常迁移、根目录导入和临时文件清理；Windows 权限分支为源码核对，未冒充实机验证。

| 入口或步骤                     | 实际调用                                                            | 同步边界                                                                      |
| ------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `initializeActiveTavroProfile` | await `prepareLegacyProfileState`，返回后复读索引                   | 索引解析和提交仍同步，未宣称整个初始化无 I/O。                                |
| 文件名迁移及根资料导入         | `runProfileMigration` 驱动 generator，await `executeAsyncStep`      | 不调用 `runProfileMigrationSync` / `executeSyncStep`。                        |
| 存在、读取、复制、目录与清理   | `node:fs/promises` 的 stat/readFile/copyFile/mkdir/rm               | 不存在仅接受 ENOENT，其他失败抛出。                                           |
| authority、export、DB backup   | 已有 Async 读取入口，使用 lstat/readdir                             | 无同步默认参数或同步回退。                                                    |
| 不覆盖发布                     | async link，EEXIST 后异步读取双方字节                               | 不支持硬链接直接失败，不退化为覆盖目标。                                      |
| 完成标记                       | `writeFileDurable`，async open/write/fsync/rename/close             | 复用既有 Windows async rename 重试。                                          |
| Windows ACL 修复               | await `grantDirAclAsync`，其内部已 await `loadWindowsSecurityAsync` | 同步 realpath 回退已移除；原生模块 require/SID 冷加载仍存在，Windows 未实测。 |

协调者 helper-v3 捕获的是 ACL 调整前版本。最终计数中迁移文件 helper 9 降为 8，grantDirAclAsync 不再出现在 reaches；根资料导入 direct/helper 都是零。完整快照在 [profile-migration-async-counts-final.json](profile-migration-async-counts-final.json)，源码冻结记录在 [profile-migration-freeze.md](profile-migration-freeze.md)。

## 保留的同步恢复与只读路径

保留同步入口的理由需要逐项区分，不能据模块名称给正常 ready 后资料复制增加额度。本聊天未修改基线，以下供协调者审核具体调用时机。

`migrateLegacyProfileStateFileNames` 的唯一生产调用在 `rollbackProfileState`。桌面恢复由 `runMainProcessPreflight` 的 `runProfileStateRecoveryPreflight` 执行，持维护锁，在新 runtime 与网络兼容读取之前完成；CLI 的显式恢复复用同一同步核心。它不是普通 ready 初始化调用。

`resolveLegacyProfileStateSource` 的同步 stat/read 还供旧源只读选择及恢复列表使用。它不会复制任何资料；SSH 预检在现有 serve-selection worker 中执行，离线 CLI 读取也没有转移到 Electron 主循环。`profile-state-active-location.ts` 的索引读取仍同步，不以“只读”冒充“异步”。

`readProfileStateCopySavedTimes` 在 `src/main/index.ts` 的 ready 初始化失败 catch 中执行一次，为恢复选择展示保存时间。它发生在 ready 之后，不具有“必须早于 ready”的理由；当前复用同步只读核心属于单次恢复诊断边界，不能成为正常运行期、焦点或轮询读取的豁免理由。
