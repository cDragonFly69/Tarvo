# 新建会话与空白草稿切换工具

## 结论

本机桌面已经可以一键打开原生会话，发送前切换工具能保留原标签和草稿，下一次新建会沿用最近的选择。

## 做完了什么

左键点击项目铅笔会直接在主目录打开会话，输入框自动聚焦并按现有上限预热。Cmd+N 使用当前工作区。没有可用目标时仍能进入原创建流程，Linear 问题详情继续保留关联创建入口。

底部模型菜单可选原生工具和模型。主进程检查发送记录、会话内容与历史句柄，停止旧预热，确认释放进程后才更新会话和标签。发过消息的会话跨工具时仍走安全新建流程，原历史保留。

右键铅笔和项目更多菜单提供相同的指定工具入口。工具列表沿用主机检测和禁用设置，Git 项目还可以新建隔离工作树。中英文提示同步更新。删除各语言目录中两条废弃的工作树提示后，重新生成的 `en-runtime-required.json` 与原提交一致。

## 验证范围

本次实机覆盖 macOS 本机原生会话。远程主机不使用本机账号切换接口。未向外部模型发送消息，已有历史的保护通过记录层测试验证。未推送、未修改版本、未部署安装包。

## 证据

用 Playwright 在 1440 × 950 的隐藏 Electron 窗口中加入空白 Git 项目 Demo，按顺序点击项目铅笔、模型胶囊、会话工具、Antigravity 和右键铅笔。切换前后只有一个标签，会话 ID 均为 `0d9ffed8-0fda-4822-9e5f-6c83ac9372fc`。未发送文字保留，页面异常为零。

![左键新建后进入 Codex 空白会话](assets/2026-12-28-direct-new-chat/01-direct-new-chat.png)

![原地切换到 Antigravity，输入框保留草稿](assets/2026-12-28-direct-new-chat/02-inline-cli-switched.png)

![右键菜单中可选指定工具和隔离工作树](assets/2026-12-28-direct-new-chat/03-right-click-advanced-menu.png)

实机两处高级菜单均展示相同的六个可用工具。Cmd+N 成功打开第二个 Antigravity 会话。另一次点击切到 DeepSeek Harness，选择 DeepSeek V4 Pro 后再新建，读取隔离库确认两条记录都带提供商绑定、同一模型和 high 思考等级。读取模型列表时曾出现一次提供商配置变化提示，未阻止选择或继承。

[项目入口测试](../../src/renderer/src/components/sidebar/worktree-list/rows/project-direct-chat.test.tsx)、[会话记录测试](../../src/main/runtime/agent-session/records/switch-draft-record.test.ts)、客户端和主进程预热、模型和提供商选择与[四视图冒烟](../../src/renderer/src/app-shell/workbench-render-smoke.test.tsx)共 25 项通过。四个视图均未触发 ErrorBoundary 或 React #185。Node 和 Web 类型检查、严格 lint、格式检查、英文运行时目录同步及 Electron 构建通过。

额外运行 `pnpm check:changed --base=HEAD --maxWorkers=2` 时，单元测试和布局检查通过，仓库级检查仍有 14 项失败。检查覆盖了基线提交 `047ee6d7a` 已有的同步文件访问、进程启动、外部链接、样式及翻译目录问题。例如 `rust-mobile-remote-bridge.ts` 的同步调用与 `web-shield-api.ts` 的未翻译文本均在本次改动之外。注册文件报告的 18 个阻塞调用均在原提交中，所引用的文件也未改动。未放宽基线或跳过提交钩子。

## 复核方法

使用 Node 24、pnpm 12.18.0 和已按锁文件安装依赖的工作区。以下命令复现实验中的自动检查。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm exec vitest run --config config/vitest.config.ts --maxWorkers=2 project-direct-chat.test.tsx switch-draft-record.test.ts structured-agent-session-prewarm.test.ts use-native-chat-composer-prewarm.test.tsx native-chat-option-bot-launch-sync.test.ts provider-source-account-presentation.test.ts workbench-render-smoke.test.tsx
timeout 900 pnpm tc:node
timeout 900 pnpm tc:web
timeout 900 pnpm sync:localization-runtime-catalog
VITE_EXPOSE_STORE=true timeout 900 pnpm build:electron-vite
```

实机使用独立临时目录和 `--user-data-dir`、`--password-store=basic`、`--use-mock-keychain`，保持 HOME 不变。首次启动发现开发版覆盖目录参数，在添加项目前退出。复测把 `TAVRO_DEV_USER_DATA_PATH` 指向同一目录，断言实际 userData 路径通过才开始点击。隐藏窗口的入场动画会暂停，右键截图用 Playwright 完成动画后采集。

## 参考

需求对应 [R97](../requirements.md)，已记入[桌面里程碑](../milestones/OT-desktop.md)和[防回归清单 BUG-115](../bug-checklist.md)。实现入口为[项目启动](../../src/renderer/src/lib/workspace/creation/project-direct-session-launch.ts)、[底部选择器](../../src/renderer/src/components/native-chat/session/options/controls/NativeChatToolPicker.tsx)和[主进程切换](../../src/main/cc-switch/switch-draft-chat.ts)。
