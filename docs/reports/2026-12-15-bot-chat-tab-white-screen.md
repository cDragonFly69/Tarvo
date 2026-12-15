# Bot 视图「聊天」标签白屏根因排查与懒加载恢复修复报告

日期：2026-12-15
分支：`cDragonFly69/rust-all-fixes-and-perf-integration`
结论：白屏来自覆盖安装后仍在运行的旧主进程持有失效的懒加载 chunk 映射，渲染器恢复时执行 `location.reload()` 留在空白页；已改为桌面端懒加载失败时通过 `window.api.app.relaunch()` 完整重启应用，并补齐回归测试与清单登记。

## 1. 一句话结论

本机日志证明白屏不是 `BotChatsPanel` 正常渲染路径崩溃，而是 15:56 新包覆盖 `/Applications/Tavro.app` 时 07:47 启动的旧主进程未退出，点击 Bot 顶部懒加载标签触发 `Failed to fetch dynamically imported module` 后，旧主进程无法加载新 asar 导致重载白屏。修复后桌面端 chunk 恢复优先走完整应用 relaunch，`tc:web`、格式、lint 与定向回归均通过。

## 2. 证据与根因

**异常证据来自旧主进程持久化轨迹。** `~/Library/Application Support/Tavro/logs/main.trace.ndjson` 记录旧进程（pid 11934，07:47:04 启动）在 15:58:26.699 产生 `lazy_chunk_reload` 面包屑，消息为 `Failed to fetch dynamically imported module: file:///Applications/Tavro.app/Contents/Resources/app.asar/out/renderer/assets/BotConnectorsPanel-DcfRpl1r.js`；15:58:41 起 `tavro-bots-db` 工作线程连续三次 `worker_thread_failed`（`MODULE_NOT_FOUND`）。该进程在 15:58:50 退出，新进程（pid 32120）于 15:59:04 启动。摘录保存在 [trace-evidence.json](assets/2026-12-15-bot-chat-tab-white-screen/trace-evidence.json)。

**排除当前源码的 Chat 面板渲染崩溃。** 15:56 覆盖安装的为新版本 `d55778a8f`，其 `app.asar.unpacked/out/renderer/assets` 中 `BotChatsPanel-DIIs8vMy.js` 及全部依赖 chunk 存在且与构建目录逐字节一致；`crash-reports.json` 最新记录仍停在 12 月 14 日，没有新的 React error boundary 记录。使用隔离 profile 启动已安装应用并通过 CDP 点击 `[data-activity-item-id="bot-chats"]`，聊天列表（含Home Chat、搜索框与新建聊天）正常渲染，控制台无异常；组件测试也在真实 `RightSidebar` 中依次点击主页、连接器、聊天、文件均稳定。

**旧进程恢复路径把失败放大成白屏。** 旧渲染器持有的 `index.html` 与 chunk 映射来自旧包哈希，覆盖后旧哈希文件被新包替换；`lazyWithRetry` 重试耗尽后调用 `requestLazyChunkRecoveryReload` 执行 `window.location.reload()`，而旧主进程无法从新 asar 提供匹配资源，重载导航停在空白页。修复前桌面端没有使用 preload 已提供的 `window.api.app.relaunch()` 来重启主进程加载新 asar。

## 3. 修复内容

**桌面端懒加载恢复改为完整应用重启。** 在 `src/renderer/src/app-shell/startup/lazy-chunk-recovery-reload.ts` 新增 `desktopRelaunch()` 与 `requestLazyChunkRecoveryRestart()`：非网页客户端遇到懒加载 chunk 失败时调用 `window.api.app.relaunch()`，沿用 preload 的重启准备（热退出备份、beforeunload checkpoint、主进程清理），再启动新进程加载磁盘上的新 asar；checkpoint 被拒绝时返回 `checkpoint-refused`，不强刷未保存内容。网页端与没有 relaunch 桥接的宿主继续走原 reload 路径。

**懒加载重试接入新恢复入口。** `src/renderer/src/app-shell/startup/lazy-with-retry.ts:193` 将 `requestLazyChunkRecoveryReload(window)` 替换为 `requestLazyChunkRecoveryRestart(window)`，保留重试、守卫与面包屑上报。

**独立审查加固跨进程重启守卫。** 在 `lazy-chunk-recovery-reload.ts` 增加基于 `localStorage` 的 60 秒冷却窗口时间戳（`tavro:lazy-chunk-relaunch-at`），重启后新进程若在窗口内或发现时间戳在未来（系统时钟回拨）则拒绝自动重启；`localStorage` 读取/写入抛错或时间戳损坏时 fail-closed 拒绝重启。`requestLazyChunkRecoveryRestart` 在 `never-landed` 与拒绝路径派发 `TAVRO_APP_RESTART_ABORTED_EVENT` 清理重启锁，relaunch 失败时释放冷却时间戳。

**回归测试与 Bug 清单登记。** 新增 `src/renderer/src/app-shell/startup/lazy-with-retry.test.ts` 覆盖桌面端 chunk 失败走 relaunch、checkpoint 拒绝、重试后再重启、跨进程冷却拒绝、时钟回拨拒绝、冷却过期放行、`localStorage` 读取/写入失败拒绝、`request-failed`、`never-landed` 清理重启锁与 Web/无 bridge 兜底路径，并在每个用例间清空存储与模块状态；新增 `src/renderer/src/components/bots/BotChatsPanel.test.tsx` 覆盖真实 `BotChatsPanel` 渲染展开工作者以及真实 `RightSidebar` 四个 Bot 标签循环切换。清单登记为 `docs/bug-checklist.md` 的 BUG-024。

## 4. 验证结果

| 检查 | 结果 |
| --- | --- |
| `npm run tc:web` | 通过，零报错 |
| 改动/新增 4 个 TS/TSX 文件 `oxfmt --check` | 通过 |
| 改动/新增 4 个 TS/TSX 文件 `oxlint` | 通过，0 warning / 0 error |
| 定向 Vitest（9 个文件：新增 2 个 + 相关 Bot/NativeChat 投影 7 个） | 通过，37 passed / 0 failed |
| 新增回归单测（2 个文件） | 通过，12 passed / 0 failed |
| 隔离安装包 CDP 点击 Bot「聊天」标签 | 正常渲染聊天列表与搜索框，无 pageerror/console error |

## 5. 怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration` 下执行：

```sh
npm run tc:web
./node_modules/.bin/oxfmt --check \
  src/renderer/src/app-shell/startup/lazy-chunk-recovery-reload.ts \
  src/renderer/src/app-shell/startup/lazy-with-retry.ts \
  src/renderer/src/app-shell/startup/lazy-with-retry.test.ts \
  src/renderer/src/components/bots/BotChatsPanel.test.tsx
./node_modules/.bin/oxlint \
  src/renderer/src/app-shell/startup/lazy-chunk-recovery-reload.ts \
  src/renderer/src/app-shell/startup/lazy-with-retry.ts \
  src/renderer/src/app-shell/startup/lazy-with-retry.test.ts \
  src/renderer/src/components/bots/BotChatsPanel.test.tsx
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/app-shell/startup/lazy-with-retry.test.ts \
  src/renderer/src/components/bots/BotChatsPanel.test.tsx
```

另可检查本机日志中的旧进程证据：

```sh
rg -n "lazy_chunk_reload|worker_thread_failed" \
  "$HOME/Library/Application Support/Tavro/logs/main.trace.ndjson"
```

## 6. 限制与提醒

本次未 push、未重新打包、未覆盖 `/Applications/Tavro.app`，等独立审查通过后与相关修复一并合入再统一重打安装。后续覆盖安装流程应先退出正在运行的旧应用，避免旧主进程继续持有已被替换的 asar 与 unpacked 资源。

代码与清单提交：`18c0be0465e7e6c76a0c4b9e55df02abdd86bf17`（在初版 `c72ec2e99` 上完成独立审查加固）。
