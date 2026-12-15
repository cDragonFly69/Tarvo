# 已排队消息托盘与像素伙伴下落

队列现在贴在输入框顶部，默认最多显示三行。折叠、删除或发送后，像素伙伴随托盘上沿落下，清空后站回输入框。

## 交互变化

点击标题可切换队首预览和滚动列表。序号在悬停或键盘聚焦时让出拖动手柄，队首显示“立即发送”，其余行保留独立发送图标。长消息可在弹层里查看全文。编辑、删除、重试、排序菜单和快捷键沿用原控制器。

未暂停时，仅在清空不会误删聊天记录区中等待的代理消息、且没有正在编辑或发送的消息时提供“清空”。暂停队列保留原有清空和继续操作。

## 验证

在 1280 × 900 像素无头 Chrome 中使用真实桌面组件和合成队列。730 像素宽的夹具中，托盘单侧内缩 8.56 像素，与输入框间距为零。另测 380 像素窄窗、附件、暂停、方向键排序、菜单移动和 Esc 关闭全文。未连接真实会话或发送模型请求，未打包或替换安装版。

| 队列状态 |    托盘高度 | 宠物移动       |
| -------- | ----------: | -------------- |
| 五至三条 | 130.84 像素 | 上沿不动       |
| 两条     |  96.84 像素 | 下落 34 像素   |
| 一条     |  62.84 像素 | 下落 34 像素   |
| 折叠     |  28.84 像素 | 落到标题上沿   |
| 清空     |      0 像素 | 落到输入框上沿 |

静止时，单宠、双宠和五宠画布的脚底与边线偏差均为 0 像素。减少动态效果时直接就位，关闭伙伴后舞台节点为零。连续移除时从当前画面位置继续下落，落地复用原引擎的 `roof-land`。

![浅色展开](assets/2026-12-15-queued-tray-and-pet-drop/tray-light.png)

![深色折叠](assets/2026-12-15-queued-tray-and-pet-drop/folded-dark.png)

另见[深色展开](assets/2026-12-15-queued-tray-and-pet-drop/tray-dark.png)与[清空后](assets/2026-12-15-queued-tray-and-pet-drop/empty-light.png)。Vitest 四个文件共 24 项通过，Web 类型检查、格式检查和改动文件 lint 均通过。

## 审查修复

在 `ac21628ef` 上复现编辑器被三行上限裁切、全文弹层失焦导致列表自动折叠的问题。新增两项回归测试，覆盖编辑前后限高切换、预览失焦、Esc 还焦以及预览中的消息出队。

离屏复核使用合成队列。共用测试会话时编辑切换超时，分开主输入框与编辑器的测试会话后，第二行的[内联编辑器](assets/2026-12-15-queued-tray-and-pet-drop/queue-edit.png)高 184.08 像素，列表上限为 308.57 像素，取消后恢复 102 像素。未验证真实宿主的保存链路。

追加第六条消息时，首次绘制前的滚动位置和可滚动距离均为 102 像素。[独立托盘](assets/2026-12-15-queued-tray-and-pet-drop/queue-rounded.png)的四角均为 14 像素，与输入框相连时底角为零。

复审补了一项短窗焦点测试。打开最后一条全文预览，再把会话区缩至 445 × 312 像素，列表仍展开。此时按 Esc，焦点先回到[可见的标题按钮](assets/2026-12-15-queued-tray-and-pet-drop/queue-escape.png)，列表随即自动折叠。空间充足或用 Enter 手动展开后，关闭预览仍回到原消息按钮。

提交前运行 `pnpm check:changed --base=HEAD --maxWorkers=2`，33 项中 21 项通过，12 项失败。失败涉及焦点读取、布局写入、路径、周期定时器、渲染期翻译、主进程阻塞 API、工作区读取、三项本地化检查、导入边界和 React Compiler 兼容性。复查输出未发现指向本次改动文件或队列翻译键的诊断，未改动这些无关模块。

## 复核

在本次提交上使用 Node 24、pnpm 12.18.0 和已安装的项目依赖，在仓库根目录运行以下命令。浏览器夹具可用本机 Chrome 或 Playwright Chromium。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm test src/renderer/src/components/native-chat/queue/NativeChatQueuedMessageList.test.tsx src/renderer/src/components/native-chat/composer/controls/native-chat-mascot-roof.test.ts src/renderer/src/components/native-chat/pane/dock/NativeChatDock.test.tsx src/renderer/src/components/native-chat/pane/dock/native-chat-dock-fit.test.ts --maxWorkers=2
timeout 900 npm run tc:web
git diff --name-only --diff-filter=ACMR HEAD^ HEAD -- src/renderer/src docs | rg '\.(tsx?|css|json|md)$' | xargs timeout 900 npx oxfmt --check
git diff --name-only --diff-filter=ACMR HEAD^ HEAD -- src/renderer/src | xargs timeout 900 npx oxlint
timeout 900 pnpm fixtures:shot native-chat/queue/NativeChatQueuedMessageList:queuedPet --theme both
timeout 900 pnpm fixtures:shot --stop
```

本次延续 [R97 像素伙伴需求](../requirements.md#r97-optical-chat-20261206)。参见 [OT 完成记录](../milestones/OT-desktop.md#queued-tray-and-pet-drop)、[队列组件](../../src/renderer/src/components/native-chat/queue/NativeChatQueuedMessageList.tsx)和[舞台定位](../../src/renderer/src/components/native-chat/composer/controls/native-chat-mascot-roof.ts)。
