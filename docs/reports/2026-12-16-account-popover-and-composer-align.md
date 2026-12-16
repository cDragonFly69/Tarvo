# R97 账号切换与输入框对齐

## 1. 一句话结论

账号可以在同一页按提供商展开切换，明暗两种主题下，左侧箭头居中、两个输入框底边齐平，实测偏差均为 0 px。

## 2. 做完了什么

**左下角账号卡片。** 保留 28 px 头像和单行名称。箭头和双额度条共用居中行，百分比右对齐。进度条高 4.5 px，余量在 10% 以内用琥珀色，2% 以内用柔红色。

**切换账号。** 默认展开当前提供商，点击同一行可以收起。分组根据已配置账号和用量快照生成，不受状态栏隐藏项影响。展开其他分组不会改变当前账号。复用原有文案、图标、账号切换和刷新接口。

**底部对齐。** 中间微指标行和右侧状态栏共享 24 px 高度，上下各留 4 px。只有右侧底栏出现时才取消评论框原有的 12 px 外边距。触屏沿用 44 px 点击高度。

## 3. 验证范围

验证使用本地样例账号与真实渲染组件，未登录外部账号，未打包或替换已安装应用。未对真实服务的额度准确性做验证。

仓库增量检查未全绿。未改动的启动流程、GitHub 登录、定时器、主进程导入和本地化目录等仍有基线差异。本次未修改这些功能或放宽规则，未增删翻译键。

## 4. 证据

2026 年 12 月 17 日复核时，8 个 Vitest 文件共 64 项通过，耗时 16.95 秒。覆盖四个提供商的分组、切换目标、箭头与评论框结构、会话同步和无关状态写入时的订阅稳定性。分组在读取状态后计算，未在 Zustand selector 中创建派生数组。

项目 Web 检查、格式和 lint 均通过。直接使用基础 tsconfig.web.json 曾报 TS6307，项目正式命令使用包含跨目录依赖的 tsconfig.tc.web.json。截图脚本会检查页面异常和 React 更新循环警告。

[几何记录](assets/2026-12-16-account-popover-and-composer-align/geometry.json)来自 1320 × 760 无头 Chromium。箭头和双条中心 Y 均为 626.25 px，聊天与评论框底边 Y 均为 674 px。右栏从 350 px 缩至 300 px 后仍对齐，按钮高度未超出底栏。三个额度标签与倒计时均完整同排。

![浅色界面](assets/2026-12-16-account-popover-and-composer-align/light.png)

![深色界面](assets/2026-12-16-account-popover-and-composer-align/dark.png)

## 6. 如何复核

在装有 Node 24、pnpm 12.18.0、Chrome 和项目依赖的工作区根目录执行以下命令。截图脚本会关闭本次打开的浏览器和组件服务。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm tc:web
timeout 60 npx vitest run --config config/vitest.config.ts SidebarAccountSwitcher.test SidebarAccountPopoverCard.test active-session-provider-account-sync.test NativeChatComposerField.layout.test sidebar-account-weekly-quota.test NativeChatComposerWorkspace.test StatusBarSurface.test BotItemCommentCard.test --maxWorkers=2
timeout 180 node config/scripts/component-fixtures/verify-account-alignment.mjs
```

## 7. 参考

本次工作对应 [R97](../requirements.md) 和 [OT 桌面阶段](../milestones/OT-desktop.md)。可查阅[分组实现](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSwitchView.tsx)、[底栏样式](../../src/renderer/src/assets/main.css)和[复核脚本](../../config/scripts/component-fixtures/verify-account-alignment.mjs)。
