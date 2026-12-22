# 修复点击「立即重启」重开 Tavro 后顶部误报「应用文件已更新」横幅

本次修复解决了 Wave 23 引入的运行时 `app.asar` 完整性守卫在打包态重启后立即误报「检测到 Tavro 应用文件已更新」的问题。根因在于主进程通过 Electron 补丁后的 `node:fs` 读取 `app.asar` 状态，触发虚拟 ASAR 文件夹统计与 `NaN` 指纹比对假阳性。

## 根因分析

打包态 Electron 会拦截 `node:fs` 对 `*.asar` 路径的 `stat` 请求，返回虚拟目录的 `Stats` 对象而非磁盘真实文件元数据。

- `src/main/app-bundle/app-asar-integrity.ts` 原先直接导入 `node:fs` 的 `promises.stat` 读取 `app.asar` 指纹，在打包运行期读到虚拟 ASAR 目录元数据，其中非有限数值经 `Number(...)` 转为 `NaN` 后，在首次 `browser-window-focus` 时因 `NaN !== NaN` 立即将 `bundleUpdated` 置为 `true`。
- `appAsarFingerprintChanged` 与 `readAppAsarFingerprint` 缺少有限数值校验，`installAppAsarIntegrityGuard` 的节流时间戳初值为 `0` 且卸载清理未重置 `disposed` 与 `bundleUpdated` 状态。

## 修复内容

- 在 [asar-transparent-fs.ts](../../src/main/filesystem/asar-transparent-fs.ts) 新增异步 `statOriginal`，通过 `original-fs` 的 `promises.stat`（纯 Node 测试环境回退 `node:fs`）读取真实磁盘 `app.asar` 元数据，不新增任何主线程同步 fs 调用。
- 在 [app-asar-integrity.ts](../../src/main/app-bundle/app-asar-integrity.ts) 改用 `statOriginal`（支持测试注入 `stat`），新增 `isValidAppAsarFingerprint` 校验 `ino`、`mtimeMs`、`size` 为有限数值，确保基准指纹未建立或为非有限值时不触发变更通知，并在卸载时标记 `disposed` 与复位状态。
- 在 [app-asar-integrity.test.ts](../../src/main/app-bundle/app-asar-integrity.test.ts) 补充回归测试，覆盖 `NaN` 虚拟指纹、`statOriginal` 默认调用与非有限值拒绝、冷启动焦点及异步基准竞态零误报、基准读取失败零误报以及真实磁盘指纹变更触发通知。
- 在 [bug-checklist.md](../bug-checklist.md) 追加 `BUG-069` 条目。

## 门禁与验证结果

全部定向测试、类型检查、Lint 与格式校验均在最终改动后通过，未执行 `git push` 或修改 `/Applications/Tavro.app`。

- `app-asar-integrity.test.ts`：7/7 通过
- `AppBundleUpdatedBanner.test.tsx`：2/2 通过
- `workbench-render-smoke.test.tsx`：4/4 通过
- `tc:node`（`config/tsconfig.node.json`）与 `tc:web`（`config/tsconfig.tc.web.json`）：退出 0
- `oxlint --deny-warnings` 与 `oxfmt --check`（改动源码与测试文件）：退出 0
