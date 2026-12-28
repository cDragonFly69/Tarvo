# Tavro 1.4.250 聊天、侧栏和文件面板交付报告

## 一句话结论

新版已安装并通过本机签名检查，下次正常启动时生效。正在运行的 Tavro 保持原状，上一版也已保留。

## 做完了什么

**新建聊天。** 点铅笔就能输入，发出第一条消息前可在底部换助手。右键和更多菜单仍能打开高级选项。机器人自己的聊天受保护，远程电脑上选择的模型和思考等级单独记忆。

**侧栏与文件。** 首页和机器人页面保留多个额度环，普通聊天只显示当前助手。设置移入头像弹窗，独立齿轮已移除。右侧文件树有彩色图标，可以在同一搜索框切换文件名和内容。

**启动修复。** DeepSeek Harness 等助手启动前会解析外接工具的位置。遇到无法解析的命令、仅指向主目录的 `~` 或其他用户的主目录写法，会记录警告并跳过该项。

## 验证范围与遗留问题

指定的类型、格式、严格静态检查、定向测试、构建前后冒烟及安装签名均通过。额外的仓库增量门禁通过 40 项，仍有 14 项失败，未修改检查阈值。

失败涉及同步调用、外链、定时器、导入边界、React 编译器兼容性、测试收集和翻译等。注册文件只新传入了运行环境，原有的 18 处阻塞引用仍高于 17 处上限。翻译覆盖报告也包含这次新增的三个中文更新标题。完整检查名称见[结果摘录](assets/2026-12-28-wave70-chat-sidebar-files/verification.txt)。

四视图使用 happy-dom 挂载真实组件，检查错误边界、控制台、窗口错误和未处理的异步异常。没有启动已安装的应用做点击测试，也没有独立的浏览器 pageerror 采集。此次是本地开发签名，未公证、未推送。

## 证据

[定向测试与签名记录](assets/2026-12-28-wave70-chat-sidebar-files/verification.txt)保留了命令结果摘录。19 个文件共 126 项通过，构建前后均为 4/4，未捕获 ErrorBoundary、React #185 或窗口错误。原来写死单一版本的日志测试改为检查完整历史和显示顺序，旧版 50 条记录逐条一致。

构建版本为 `1.4.250-local.1798420289647.92d564480219`。构建、暂存和安装目录的 `app.asar` SHA-256 均为 `1f6cfa308b9a6e76214546d5e67cd1ef2d81cd22022442d54452f23d9c56e519`。

用 `ditto` 在同卷暂存，校验后复用仓库的 [exchange](assets/2026-11-30-tavro-install-cleanup/install.py) 调用 `renamex_np(RENAME_SWAP)`。上一版 1.4.249 在 `/Applications/.Tavro.app.old`，原有的 1.4.248 转存至 `/Applications/.Tavro.app.before-wave70-1.4.248`。

## 复核方法

在已安装本版的 macOS 电脑上执行以下只读命令，可核验签名、版本和文件摘要。

```sh
codesign --verify --deep --strict /Applications/Tavro.app
plutil -extract CFBundleShortVersionString raw /Applications/Tavro.app/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
plutil -extract CFBundleShortVersionString raw /Applications/.Tavro.app.old/Contents/Info.plist
```

## 参考

本次对应 [R97 与桌面完成记录](../milestones/OT-desktop.md#wave70) 和 [BUG-114 至 BUG-116](../bug-checklist.md)。原分支截图分别见[新建会话](2026-12-28-direct-new-chat.md)、[额度环](2026-12-27-sidebar-rings-context.md)、[头像菜单](2026-12-28-avatar-menu-merge.md)与[文件面板](2026-12-28-kettu-files-tree.md)。
