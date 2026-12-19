# DSH Purge 在封包宿主上不再误报「宿主不是 DeepSeek Harness」

## 一句话结论

已修好。DeepSeek Harness 官方桌面版以 app.asar 封包运行时，DSH Purge 的状态刷新、应用清洗和回滚还原不再被误判成「宿主不是 DeepSeek Harness」；源码与回归用例已通过，安装包尚未重打。

## 做完了什么

问题出在主进程判断宿主是否还在时的文件检查方式。Electron 会给 `fs` 加 asar 补丁，导致对 `Resources/app.asar` 这个文件本身执行 `access` 时返回 ENOENT；旧代码只靠这次检查确认封包存在，于是把真正的 DeepSeek Harness 判成「不是 Harness」。

现在改为先看解包目录 `Resources/app`，不存在时读取 `Resources/` 的目录项确认 `app.asar` 仍在。这套判断同时用于宿主探测、封包状态判断和破甲前的最后一道校验，普通 Node 进程与 Electron 主进程都能得到同样的结果。改动在 `src/main/dsh-purge/dsh-purge-gate.ts`。

顺手修了错误信息被当成正常状态渲染的问题。以前失败文案「宿主不是 DeepSeek Harness。」会被解析成一行「宿主：DeepSeek Harness。」，看起来自相矛盾；现在成功输出才做字段解析，失败直接显示原始错误。改动在 `src/renderer/src/components/native-chat/composer/controls/DshPurgeChip.tsx`。

## 没做完什么

没有重启或重新打包安装 `/Applications/Tavro.app`。用户桌面正在运行的 Tavro 仍是修改前的构建，需要按仓库流程重新构建安装后界面才会生效。共享工作树里还有其他会话的未提交改动，本次没有提交或推送任何文件。

## 证据

单元测试 3 个文件 30 项全部通过，其中新增的 `src/main/dsh-purge/dsh-purge-gate-electron-asar.test.ts` 模拟了 Electron 下 `access('*.asar')` 报 ENOENT 的行为，回退修复即会失败，见 [checks.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/checks.txt)。`oxlint --deny-warnings`、`oxfmt --check`、Node 与 Web 类型检查均通过。

真实 Electron 主进程探针确认：`access(app.asar)` 失败，而 `readdir(Resources)` 能看到 `app.asar`；旧判定拒绝宿主，新判定接受，见 [electron-asar-probe.txt](assets/2026-12-19-dsh-purge-host-gate-electron-asar/electron-asar-probe.txt)。另外用 Electron run-as-node 实跑 dsh-purge `--status` 返回码 0，输出识别为 desktop 宿主并提示封包待解包。源码差异见 [changes.diff](assets/2026-12-19-dsh-purge-host-gate-electron-asar/changes.diff)。

这些证据只证明判定逻辑和插件状态命令可用；没有对 `/Applications/DeepSeek Harness.app` 执行解包或打补丁。

## 用户怎么自己复核

在仓库根目录运行：

```bash
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/dsh-purge/dsh-purge-gate.test.ts \
  src/main/dsh-purge/dsh-purge-gate-electron-asar.test.ts \
  src/main/dsh-purge/dsh-purge-provision.test.ts --maxWorkers=2
```

重新打包安装 Tavro 后，在 DeepSeek Harness 会话的输入框打开 DSH Purge，点「刷新状态」，应看到宿主为 `desktop`，而不是「宿主不是 DeepSeek Harness」。

## 参考

源码位置：`src/main/dsh-purge/dsh-purge-gate.ts`、`src/renderer/src/components/native-chat/composer/controls/DshPurgeChip.tsx`。相关记录见 `docs/reports/2026-12-05-dsh-purge-desktop-host.md`。
