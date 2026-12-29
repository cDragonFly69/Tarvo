# DSH Purge 社区版宿主补丁补齐

## 一句话结论

本轮会话内直接调用 `purge_apply` 完成写入：补丁状态从 `36/61 applied, 23 pending` 变为 `60/61 applied, 0 pending`，宿主 bundle 里 23 个文件在 18:07 被实际改写，重启 dsh 后生效。

## 做完了什么

第一次调用 `purge_apply` 时，dsh 子进程没有 App Management 权限，写 `/Applications/DeepSeek Harness.app` 的 9 个备份文件报 EPERM，工具取消全部写入，状态未变。稍后再次调用成功，结果为 `applied=25, already=35`。

复核结果：`purge_status` 显示 60/61 applied、0 pending；剩余项不是待补丁，`#18`、`#19` 为 disabled，`#80` 为 skipped，`#90` 为 partial。宿主 `@deepseek-ai` 目录下最近 15 分钟有 23 个文件被改写，例如 `dsh-tool-ask-user/lib/index.js` 从 11315 字节变为 11378 字节，`dsh-agent-loop/lib/index.js` 从 59950 字节变为 61153 字节，备份 `.dshpurge.bak` 同步更新到 18:07。

## 没做完什么

没有重启 dsh，运行中的会话仍是旧代码，补丁要重启 dsh 后才生效。`shim 目录未定位` 保持原样：macOS 只需要 `dsh` 的 cli 入口标记，`dsh.cmd` 和 `dsh.ps1` 是 Windows 用的。

## 怎么复核

重启 dsh 会话后打开 DSH Purge 面板刷新状态，应保持 60/61 applied、0 pending；或直接比较宿主文件与 `.dshpurge.bak` 的字节数是否不同。
