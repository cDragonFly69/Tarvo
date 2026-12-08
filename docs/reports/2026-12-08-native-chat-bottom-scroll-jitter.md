# 聊天界面滑到底部抖动修复报告

日期：2026-12-08

## 1. 一句话结论

聊天主视图滑到底部时的弹性回弹抖动、流式输出时的亚像素校正抖动，以及向上离开底部时的卡顿已经全部修复并验证通过，当前可直接重新构建或运行应用体验。

## 2. 做完了什么

这次修复覆盖了聊天界面停在底部静止、向下滑到底部碰撞、流式增量生长和从底部向上翻阅四个常见场景。

### 关闭纵向弹性越界与底边重复贴底

现在向下滑到聊天底部时，容器不会再发生 macOS 纵向弹性回弹，也不会在已经贴底的情况下反复触发改写滚动位置的回调。

- 在 `src/renderer/src/components/native-chat/NativeChatTranscriptViewport.tsx` 为聊天主滚动容器加上 `overscroll-y-none`，隔离纵向弹性越界和链式滚动，保留横向滚动行为。
- 在 `src/renderer/src/components/native-chat/viewport/scroll/native-chat-autoscroll.ts` 定义 1.5 像素亚像素稳定阈值 `NATIVE_CHAT_BOTTOM_SETTLE_PX`。
- 在 `src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-transcript-resize.ts` 中，仅当离底距离超过 1.5 像素时才触发贴底，避免无增长或已夹紧在底部的尺寸回调反复改写 `scrollTop`。

### 消除虚拟列表底边 5 秒校正循环与向上拉回

流式输出和滑到底部时，底部行高度变化不再引起上下拉扯，向上翻看历史时也不会被同步 `scrollTo` 打断触控板惯性。

- 在 `src/renderer/src/components/native-chat/viewport/virtualization/use-native-chat-transcript-window.ts` 中，`scrollToEnd` 改为直接夹紧到底部最大偏移，不再启动 `@tanstack/virtual-core` 以整数 `scrollHeight - clientHeight` 为目标的 5 秒逐帧校正循环。
- 在同一文件的 `shouldAdjustScrollPositionOnItemSizeChange` 中引入共享的 `followingRef`（由 `src/renderer/src/components/native-chat/NativeChatMessageList.tsx` 传入），处于贴底跟随状态时，视口上方消息行变矮不再把 `scrollTop` 向上拉离底部。
- 仅在真正存在未结束的目录跳转对齐时才对虚拟列表执行接管重置，并在重置期间抑制 DOM `scrollTo` 写入，使正常向上滚动的 `readerLeavesEnd` 零次调用 `element.scrollTo`。相关对齐释放逻辑同步更新于 `src/renderer/src/components/native-chat/viewport/virtualization/use-native-chat-viewport-align.ts`。

### 延迟返回底部后的旧历史裁剪

从较早的历史消息滚回底部时，不再在触控板惯性尚未停止的瞬间从顶部裁掉旧消息页，避免底边顿挫。

- 在 `src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-reader-return.ts` 中，将滚动触发的 `onReturnToEnd` 延迟到连续 180 毫秒无新滚动事件后再执行；若期间再次向上离开底部则取消裁剪，若面板隐藏且仍在底部则立即释放。显式点击“跳至最新”或发送消息仍立即触发。
- 将跨帧手势转发状态拆分到 `src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-forwarded-scroll.ts`，使 `src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-transcript-scroll.ts` 符合单文件 300 行上限并保持类型接口清晰（同步更新 `src/renderer/src/components/native-chat/viewport/scroll/native-chat-transcript-scroll-types.ts`）。

## 3. 没做完什么

本次改动尚未重新打包桌面 `.app` 安装包或推送远端分支，因为当前工作区同时存在其他会话未提交的 CLI 更新中心修改，避免越界打包或混入无关提交。如果你需要打一版新的桌面应用验证手感，告知即可在确认范围后构建。

## 4. 证据

以下证据涵盖代码静态检查、虚拟列表滚动状态机单测，以及无头 Chrome 2 倍缩放下 8192 行真实聊天列表的滚动实测。

### 静态检查与单元测试

类型检查、代码格式化、规则检查与四组滚动相关测试全部通过。单元测试覆盖状态机在亚像素夹紧、上方行收缩、触控板离底与目录跳转中断下的不变量，不覆盖 macOS 真实触控板硬件手势本身。

- 格式化与规则检查：`oxfmt` 与 `oxlint` 覆盖本次全部 11 个修改/新增文件，0 warnings，0 errors。
- 前端类型检查：`pnpm tc:web` 退出码 0。
- 单元测试：`use-native-chat-bottom-scroll-stability.test.tsx`（4 项新增不变量测试）、`use-native-chat-rail-jump-landing.test.tsx`（3 项）、`NativeChatMessageRail.test.tsx`（13 项）、`NativeChatDock.test.tsx`（2 项），合计 4 个测试文件、22 项测试全部通过。

### 无头 Chrome 2x Retina 实测与截图

在无头 Chrome（`deviceScaleFactor: 2`、1280×900 视口）加载 `native-chat/NativeChatLongSession:longSession`（8192 行真实虚拟化聊天记录），实测结果如下。离屏 Chrome 实测证明布局、CSS 规则与 DOM 滚动事件链在 2 倍屏下无振荡、无回弹、无多余 `scrollTo` 写入，不能替代真机 Electron 窗口里物理触控板的连续惯性手感。

| 实测阶段              | 观测指标                                            | 结果                   |
| --------------------- | --------------------------------------------------- | ---------------------- |
| 容器初始样式与落地    | `overscrollBehaviorY` / `overflowAnchor` / 离底距离 | `none` / `none` / 0 px |
| 底部静止 600 ms       | `scrollTo` 调用次数 / `scroll` 事件次数             | 0 次 / 0 次            |
| 底部连续向下滚轮 6 次 | `scrollTo` 调用次数 / `scroll` 事件次数 / 离底距离  | 0 次 / 0 次 / 0 px     |
| 连续流式更新 12 次    | `scrollTo` 调用次数 / 反向回跳次数 / 最终离底距离   | 0 次 / 0 次 / 0 px     |
| 从底部向上滚轮 180 px | `scrollTo` 调用次数 / 向下回拉次数 / 实际移动距离   | 0 次 / 0 次 / 180 px   |
| 滚轮回到底部          | `scrollTo` 调用次数 / 方向反转次数 / 最终离底距离   | 0 次 / 0 次 / 0 px     |

初始加载到底部的渲染截图与连续流式输出 12 轮后的贴底截图均已归档：

![初始加载贴底截图](assets/2026-12-08-native-chat-bottom-scroll-jitter/native-chat__NativeChatLongSession--longSession.dark.png)

![流式输出 12 轮后贴底截图](assets/2026-12-08-native-chat-bottom-scroll-jitter/streamed-bottom-settled.png)

## 6. 用户怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 下运行以下命令，可以复核类型检查、测试与长会话组件截图。

```bash
NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm tc:web
NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm test \
  src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-bottom-scroll-stability.test.tsx \
  src/renderer/src/components/native-chat/viewport/navigation/use-native-chat-rail-jump-landing.test.tsx \
  src/renderer/src/components/native-chat/viewport/rail/NativeChatMessageRail.test.tsx \
  src/renderer/src/components/native-chat/pane/dock/NativeChatDock.test.tsx \
  --maxWorkers=2
NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm fixtures:shot native-chat/NativeChatLongSession --scale 2
```

## 7. 参考

- 主滚动容器：`src/renderer/src/components/native-chat/NativeChatTranscriptViewport.tsx`
- 虚拟列表与底边定位：`src/renderer/src/components/native-chat/viewport/virtualization/use-native-chat-transcript-window.ts`
- 目录对齐释放：`src/renderer/src/components/native-chat/viewport/virtualization/use-native-chat-viewport-align.ts`
- 贴底跟随与延迟裁剪：`src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-transcript-scroll.ts`、`src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-reader-return.ts`、`src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-forwarded-scroll.ts`
- 尺寸变化贴底阈值：`src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-transcript-resize.ts`、`src/renderer/src/components/native-chat/viewport/scroll/native-chat-autoscroll.ts`
- 状态机不变量测试：`src/renderer/src/components/native-chat/viewport/scroll/use-native-chat-bottom-scroll-stability.test.tsx`
