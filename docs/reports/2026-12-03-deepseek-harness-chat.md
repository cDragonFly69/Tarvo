# DeepSeek Harness 原生聊天接入

日期：2026-12-03。对应 R97 的 DeepSeek Harness 补充需求。

## 交付状态

Tavro 已接入官方 DeepSeek Harness，桌面构建与协议验证通过。2026-12-04 随整合包完成签名、安装并后台启动，安装版已包含新增入口；交付证据见[新版安装记录](2026-12-04-codex-quota-reserve.md#构建与安装记录)。

## 原因和改动

此前 `dsh` 只有社区 `dsh-tui` 的终端配置，没有注册官方 ACP 聊天服务。只有官方桌面版的机器无法把它作为 Tavro 原生聊天 Agent 使用。

新增启动描述调用 `dsh --profile acp`，复用既有 ACP 进程管理、消息、权限、模型配置和会话恢复。PATH 优先；macOS 同时识别系统与用户 Applications 目录中官方桌面包自带的 CLI。账号仍由官方 Harness 从执行主机的 `DSH_HOME` 读取。

模型刷新按需执行，使用临时存储目录，不给账号历史添加探测会话。Tavro 指令通过官方插件接口追加独立提示词段，保留用户已有 persona，指令中的 `{{...}}` 原样传递。插件没有加载成功时不会启动 ACP 服务。

新建智能体栏移除旧的 Claude/Codex/OpenCode 固定名单，复用现有主机菜单的可用聊天 Agent。终端模式继续使用社区 TUI；官方聊天不依赖它。没有新增第二套 Agent 运行时或模型列表。

## 限制与未完成项

早期签名打包两次因审核服务超时和并发限制未执行，[原审核回执](assets/2026-12-03-deepseek-harness-chat/package-execution.json)保留当时状态。该阻塞已于 2026-12-04 解除，新版 `1.4.214-local.1796355401221.8e3e73da8efe` 已安装；无需用户另行批准。

整仓增量门禁仍有格式、lint 和质量约束失败，不能报告全仓检查通过。早期更新器类型错误已在整合构建中修复，当前类型检查通过。重复枚举 Agent 常量的旧断言按仓库测试规则移除，保留了重新打开聊天时指令状态的行为测试；本轮复核脚本的格式与 lint 问题已经修正。

macOS 官方桌面包已实测；Windows、Linux 和远程执行主机沿用各自 PATH 与账号目录，未做跨平台实机验证。已有 DeepSeek 桌面历史的导入不在这次接入范围内，Tavro 创建的会话已验证可恢复。

官方 ACP 当前未提供交互式登录和询问表单通道；账号需先在官方 Harness 配置，不能把聊天接入解释为官方桌面所有交互功能均已复制。

## 验证证据

使用本机官方桌面包 **0.2.2-rc.5**，测试账号目录和工作目录均独立生成。模型响应来自本机合成 HTTP 服务，没有读取真实密钥、访问真实模型或生成模型费用。

- [协议验证回执](assets/2026-12-03-deepseek-harness-chat/live-verification.txt)：真实 CLI 检测、新建、消息回复、切换模型与思考档位、跨进程恢复、停止、权限拒绝、指令原文、原有 persona 保留，以及实际 Tavro 模型发现流程和临时历史隔离通过。
- [界面验证回执](assets/2026-12-03-deepseek-harness-chat/ui-verification.json)：1280 × 900 视口下，两处真实组件的明暗主题共 4 项检查通过，无页面错误或缺失资源。组件夹具不等同于安装版整窗验证。
- [构建输出](assets/2026-12-03-deepseek-harness-chat/build.txt)：main、preload、renderer 构建通过，preload 沙箱校验通过，renderer 启动图 452 个 chunk。
- [CLI](assets/2026-12-03-deepseek-harness-chat/build-cli.txt)、[Web](assets/2026-12-03-deepseek-harness-chat/build-web.txt) 与 [Mobile Web](assets/2026-12-03-deepseek-harness-chat/build-mobile.txt) 构建通过；[Electron 原生运行库](assets/2026-12-03-deepseek-harness-chat/electron-runtime.txt)和 [Skills CLI](assets/2026-12-03-deepseek-harness-chat/skills-cli.txt) 校验通过。CLI 开发用快捷链接因系统目录权限没有创建，不影响构建产物。
- [增量检查输出](assets/2026-12-03-deepseek-harness-chat/check-changed.txt)与[验证摘要](assets/2026-12-03-deepseek-harness-chat/verification.json)：记录定向检查与整仓门禁的实际状态。

![DeepSeek 聊天模型入口](assets/2026-12-03-deepseek-harness-chat/agent__AgentLaunchPicker--dropdownDeepSeekHarness.light.png)

![新建智能体栏](assets/2026-12-03-deepseek-harness-chat/worktree-creation__DraftAgentLaunchBar--deepSeekHarness.dark.png)

## 复核方法

前置条件是仓库依赖已安装、Node 24 / pnpm 12.18.0 可用，以及本机安装官方 Harness 0.2.2-rc.5 或更高版本。协议脚本使用 Tavro 真实进程包装器，需要已构建的 `native/provider-exec`，并需要允许本机回环端口。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
pnpm exec esbuild docs/reports/assets/2026-12-03-deepseek-harness-chat/verify-live.ts --bundle --packages=external --platform=node --format=cjs --tsconfig=config/tsconfig.node.json --outfile=.dravion/dsh-live-check.cjs
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node .dravion/dsh-live-check.cjs
TAVRO_BACKGROUND_LAUNCH=1 timeout 120 node docs/reports/assets/2026-12-03-deepseek-harness-chat/verify-ui.mjs
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1
```

测试脚本在结束时关闭自己创建的进程、浏览器和服务，删除隔离账号与测试目录。源码入口为 `src/main/dsh/dsh-acp-launch-spec.ts`、`src/main/dsh/dsh-acp-patches.ts`；阶段记录见 [OT 完成记录](../milestones/OT-desktop.md#deepseek-harness-chat-20261203)，参考来源见 [源码登记](../source-provenance.md#deepseek-harness-chat-20261203)。
