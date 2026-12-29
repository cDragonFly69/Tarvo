# 侧栏重启提示与额度圆环报告

日期：2026-12-29
范围：左侧栏底部的更新提示、账号行和额度圆环
结论：经用户确认，已合入集成分支并安装（4414b4e6c），重启后生效

## 1. 一句话结论

浮动卡片和蓝色按钮合并成一行更新提示，只在有更新时出现，点击后先确认再重启。额度圆环移到设置图标旁边。

## 2. 做完了什么

**更新提示只有一个位置。** 有可用更新、下载中、更新失败和等待重启，都显示在账号行上方。没有更新时这一行消失。改动在 `src/renderer/src/components/sidebar/chrome/SidebarUpdateRow.tsx`。

**重启前先确认。** 确认框显示正在运行的对话数量。首版沿用项目面板的统计，会漏掉不在项目列表里的对话，已改为直接统计全部对话。

**圆环移到设置图标左侧。** 多个账号时并排显示，最多 3 个，其余收成 +N。

## 3. 没做完什么

**还没有在安装后的应用里看过。** 新代码已确认在安装包内，旧卡片代码已不在。截图来自真实组件的独立渲染，没有触发过真正的重启。

**只统计 Tavro 能看到的对话。** 超过 30 分钟没有动静的终端对话不计入，所以没有对话时只写“没有检测到”，不保证绝对安全。

## 4. 证据

每张图左侧为浅色，右侧为深色：[平时](assets/2026-12-29-sidebar-restart-row/idle.png)、[多个账号](assets/2026-12-29-sidebar-restart-row/idleSeveralAccounts.png)、[下载中](assets/2026-12-29-sidebar-restart-row/downloading.png)、[等待重启](assets/2026-12-29-sidebar-restart-row/ready.png)、[有对话在运行](assets/2026-12-29-sidebar-restart-row/confirmWhileRunning.png)、[没有对话在运行](assets/2026-12-29-sidebar-restart-row/confirmWhenIdle.png)。

## 6. 怎么自己复核

```sh
pnpm fixtures:shot sidebar/chrome/SidebarUpdateRow --theme both
```

## 7. 参考

关联 [R97](../requirements.md#sidebar-restart-row)。
