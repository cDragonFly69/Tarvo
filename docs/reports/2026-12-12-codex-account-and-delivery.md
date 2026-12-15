# Codex 账号模型与消息投递

源码已修复模型菜单和项目上下文满额导致的投递中断，已安装的 Tavro 仍在运行原版本。

## 做完了什么

当前 Codex 官方账号打开聊天模型菜单、点击刷新或切换账号时，Tavro 会请求主机重新列出模型。菜单优先使用该会话的目录，排除仅用于显示历史选择的条目。未取得账号列表时，公共目录会标明仅供参考。第三方 API 保留供应商配置。

本机只读核对发现，主机目录已经列出 GPT-6.2 Astra，旧菜单仍读取公共目录。旧菜单还把选中项标成“最新”，现在标为“已选”。

截图对应的会话在 11:19、11:24 和 11:54 出现相同的投递错误。该项目已有 4,000 条共享上下文，新增摘要写入前校验失败。截图中三条消息在主机重启前均未得到确认，最终记为状态未知。更换模型无法解除容量限制。

现在按更新时间淘汰最旧的普通摘要，保护已排除、已人工确认和待回执引用的条目。若全部受保护，新摘要不进入共享列表。聊天原文不受影响。

## 验证范围

没有替换应用、改写现有项目数据或重发待处理消息。离屏菜单使用固定数据，未向真实账号发送付费请求。实际可选模型取决于 Codex 给当前会话的结果，菜单不会持续轮询。

## 证据

[离屏菜单](assets/2026-12-12-codex-account-and-delivery/native-chat__session__options__controls__NativeChatOfficialModelCatalog--codexAccount.dark.png)展示了按需查询返回的三个模型。公共目录夹具另有一项，未混入账号列表。

[持久化回归测试](../../src/main/project-context/project-context.test.ts)覆盖满额后新增摘要、重新打开存储、保留确认与排除记录以及准备消息。连同[项目上下文投递测试](../../src/main/project-context/project-context-delivery.test.ts)等六个文件，共 28 项通过。

增量检查覆盖工作区 957 个变更文件。类型检查与关联单测通过，42 项中 10 项失败。失败涉及既有 Rust 文档格式、ACP 代码规范、GitHub 登录与 SSH 控件、文件搜索、翻译目录和 Office 预览导入边界。未修改这些无关内容。

## 复核

在已安装依赖的仓库根目录，使用 Node 24 和 pnpm 12.18.0 执行以下命令。截图服务用完后关闭。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm test src/main/project-context/project-context.test.ts src/main/native-chat/agent-model-catalog/agent-model-catalog-{degraded-listing,persistence}.test.ts src/main/cc-switch/cc-switch-subscription.test.ts src/renderer/src/hooks/official-model-catalog-store.test.ts --maxWorkers=2
timeout 60 pnpm test src/main/project-context/project-context-delivery.test.ts --maxWorkers=2
timeout 900 pnpm check:changed --base=HEAD
pnpm fixtures:shot native-chat/session/options/controls/NativeChatOfficialModelCatalog:codexAccount
pnpm fixtures:shot --stop
```

## 参考

本次沿用 [OT 阶段](../milestones/OT-desktop.md) 的 [R97 项目上下文](../requirements.md#r97-project-context-20261129)、[项目存储](../../src/main/project-context/project-context-store.ts)和[现有 Codex 分页查询](../../src/main/codex/structured/catalog/codex-structured-model-catalog.ts)。协议见 [Codex App Server](https://developers.openai.com/codex/app-server/)。
