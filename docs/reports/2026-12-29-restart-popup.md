# 重启提示改为弹窗报告

日期：2026-12-29
范围：左侧栏底部的更新提示和额度圆环
结论：已按用户要求实现并通过检查，与性能改进一起安装

## 1. 一句话结论

侧栏不再有“重启更新”按钮。本机装好新版后直接弹窗询问，点“稍后”就收起。

## 2. 做完了什么

**有新版直接弹窗。** 弹窗显示有几个对话正在运行。它不抢输入焦点，点别处不会消失，同一次启动里只主动弹一次。逻辑在 `src/renderer/src/components/sidebar/chrome/use-app-bundle-restart-prompt.ts`。

**点“稍后”之后仍能重启。** 设置菜单里会出现“重启更新”。

**命令行工具的更新不再占用侧栏。** 数量显示在设置菜单的“检查更新”里。正式版更新沿用原有弹窗。

**名字不再被挤短。** 账号超过 3 个时，只显示 2 个圆环加一个数字。

## 3. 没做完什么

**没有在安装后的应用里触发过弹窗。** 截图来自真实组件的独立渲染，要等下一次安装新版时才会真正出现。

## 4. 证据

每张图左侧为浅色，右侧为深色：[平时](assets/2026-12-29-restart-popup/idle.png)、[有对话在运行](assets/2026-12-29-restart-popup/popupWhileRunning.png)、[没有对话在运行](assets/2026-12-29-restart-popup/popupWhenIdle.png)、[点稍后之后](assets/2026-12-29-restart-popup/afterLater.png)、[设置菜单入口](assets/2026-12-29-restart-popup/menuAfterLater.png)。

## 6. 怎么自己复核

```sh
pnpm fixtures:shot sidebar/chrome/SidebarRestartPrompt --theme both
```

## 7. 参考

关联 [R97](../requirements.md#sidebar-restart-row)，取代[上一版设计](2026-12-29-sidebar-restart-row.md)。
