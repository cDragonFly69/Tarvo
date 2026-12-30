# 把 Tavro 和 Orca 分开

## 1. 一句话结论

Tavro 不再使用 Orca 的目录、变量、链接和系统身份，再装 Orca 不会写进 Tavro 的数据。新版已装到 `/Applications/Tavro.app`，重启后生效。

## 2. 为什么会互相影响

Tavro 是从 Orca 的源码改来的。改名时为了不丢旧数据，代码把 Orca 的名字当成 Tavro 自己的旧名字，这在电脑上没有真正的 Orca 时没有问题。

- `~/.orca` 被做成指向 `~/.tavro` 的链接，Orca 一运行就写进 Tavro 的目录，双方的钩子脚本同名，会互相覆盖。
- Tavro 启动时把 Orca 的数据目录当作待迁移的旧数据，两边都有内容就报错退出。
- Tavro 读取 `ORCA_*` 变量，命令行还会读 Orca 的运行记录，可能连到 Orca。
- 两个应用都登记 `orca://` 链接；“操作电脑”辅助程序用同一个系统标识，一方获得授权可能让另一方失效。
- 卸载或停用服务时，Tavro 会把 Orca 的服务当成自己的。

## 3. 做完了什么

以上各处都改为只认 Tavro 自己的名字，取舍记录在 [ADR-085](../decisions.md#adr-085)。旧链接只有在确实指向 Tavro 目录时才删除，真实的 Orca 目录不会被碰。另一个会话留下的启动修复（见[原报告](2026-12-29-tavro-orca-coexistence-startup.md)）一并提交，不会再丢。

本机也做了清理：

- Orca 的数据、缓存和偏好设置移到废纸篓的 `Orca-20261230`。数据目录是 12 月 29 日 22:11 到 22:13 运行时产生的，其中没有会话。
- `~/.claude/settings.json`、当前 Claude 账号的 `settings.json` 和 `~/.codex/hooks.json` 只删了 Orca 的钩子，Tavro 和 Muyu 的保留。原文件旁有 `.bak-20261230-orca` 备份。
- 删除了空的 `~/orca` 目录和 `~/.orca` 链接。

## 4. 没做完什么

- 重启后“操作电脑”功能需要重新授予一次辅助功能和屏幕录制权限，因为辅助程序换了系统标识。
- 钥匙串里的 `orca Safe Storage` 必须保留，它是 Tavro 解密账号信息的钥匙。Orca 只会读取，不会改写。改名要重新加密全部账号数据，这次没有做。
- 两个应用同时运行时仍会争用手机连接的 6768 端口，后启动的一方改用备用端口。
- 设置里仅供开发用的 Hourly、Daily、Adhoc 更新渠道仍指向 Orca 的发布仓库；正式更新来自 Tavro 自己的仓库。
- 没有安装真正的 Orca 复测，用模拟的 Orca 目录和写入代替。Windows 和 Linux 没有实测。辅助程序的 Swift 单测因本机没有 Xcode 未运行，只验证了编译结果。

## 5. 证据

`check:changed` 全部通过；相关单元测试覆盖删除旧链接、不碰真实目录、忽略 Orca 变量和不处理 Orca 服务。新旧两个安装包的对比见 [before-after.txt](assets/2026-12-30-tavro-orca-separation/before-after.txt)。

## 6. 用户怎么自己复核

重启 Tavro 后在终端运行下面的命令，应提示文件不存在；之后安装 Orca，它会建立自己的 `~/.orca`。

```bash
ls -ld ~/.orca
```
