# R97 · #329 Codex 状态球与各智能体的压缩动效

## 1. 结论

Codex 的九种状态已接入原生聊天。其他智能体在压缩上下文时各有独立动效。当前分支等待独立审查，尚未合入、推送或部署。

## 2. 改动

**运行时状态。** 原实现把点半径放大到官网的 1.25 倍，工具和活动行只传递状态。现在使用官网 MIT 版 SVG 绘制，恢复默认点径和 20px 行内尺寸，工具行与活动行都能传递变体。重连行使用 retrying，停止及历史行不启动 Codex 动画。

**压缩状态。** 活动标记 `Compacting the conversation` 对应「正在压缩上下文…」。Codex 使用默认向心扫掠，Antigravity 收拢星轨，Claude 收束橙色花瓣，Grok 对转双弧，DeepSeek Harness 汇聚蓝色波纹，通用样式使用虚线环。压缩优先于残留的思考文案。

**绘制与暂停。** 球体使用主题前景色和原生 SVG。离屏、隐藏、暂停或开启减少动态效果时撤销帧请求，卸载时清理观察器和监听器。其他智能体的压缩图形使用 CSS 动画与现有离屏观察器。没有按帧写入 React 或 Zustand。

## 3. 边界

截图使用隔离的 Electron 渲染器和合成输入，聊天页挂载真实 NativeChatMessageList。没有发送真实服务请求，未端到端触发手动或自动压缩，也没有在其他平台或外接屏幕上测帧。官网对照验证相同时刻的 SVG 属性，未逐像素比较不同操作系统的光栅化结果。

#328 负责静默回合和手动命令的活动标记。核对其工作区时没有同路径修改。联调关注其 use-native-chat-transcript-slots.ts 和 provider-frame-activity.ts 发出的活动文本，以及本分支 NativeChatTurnActivityLine.tsx 的消费。没有修改回合归属或历史可见性。未改 package.json，原有 npm 依赖仍保留。

## 4. 验证证据

[采样与测试摘要](assets/2026-12-28-thinking-orbs/verification.txt)记录了 23 种外观在 20 和 64 CSS 像素下的点数及差异。对官网 [orb.json](https://www.thinkingorbs.com/r/orb.json) 中的 orb-core.ts 与本地引擎分别挂载相同参数，从 0 到 13 秒每 100ms 推进一次虚拟帧时钟。比较整棵 SVG 的标签、坐标、半径、填充与透明度，6,026 组均一致。采样间隔只用于比对，产品逐帧绘制。

![同帧对照，每格左侧为官网、右侧为本地](assets/2026-12-28-thinking-orbs/compare.png)

默认分布是黄金角球面点阵，球半径为尺寸的 40%，倾角 20°。普通外观在两个尺寸下有 80 和 256 点，background 有 20 和 64 点，spiral 有 105 和 206 点，using 默认及 type 各有 1,000 点。基础半径为 `(size/64)^0.6 × 0.72 × √(4/density)`，绘制下限 0.45px，深度决定透明度。通用缓动为半余弦。

| 官网状态   | 运行阶段与变体                                         | 旋转或局部节奏                                   |
| ---------- | ------------------------------------------------------ | ------------------------------------------------ |
| idle       | 连接、启动，Idle 用 blink                              | 6.5s，眨眼版 13s                                 |
| working    | 命令和编辑，外部工具及回复用 gyro                      | 3s，陀螺摆动 5s                                  |
| reasoning  | 思考，计划和复核用 twins                               | 6.5s，每 220ms 移动亮点                          |
| searching  | 读文件、搜索，网页用 lighthouse                        | 13s                                              |
| background | 协作任务用 spiral                                      | 13s                                              |
| retrying   | 重试和重连，另有 surge                                 | 回弹 1.6s，surge 3.25s                           |
| compacting | 默认扫掠，另有 squeeze、fuse                           | 自转 10s，扫掠 2.8s，挤压 2.6s                   |
| waiting    | 等待和倒计时                                           | 13s                                              |
| using      | 浏览器默认指针及 tap、scroll、type、zoom、snap、record | 点击 1.4s，滚动 1.5s，缩放与快照 2.6s，录制 1.2s |

变体没有独立上游事件时仅在展示页提供。空闲和连接依赖活动行实际收到相应文本，未为已结束回合常驻动画。各帧方程在 [运动参数](../../src/renderer/src/components/native-chat/messages/reasoning/thinking-orbs-motion.ts)和[投影](../../src/renderer/src/components/native-chat/messages/reasoning/thinking-orbs-projection.ts)。

**实机截图。** Electron 45 使用隐藏窗口、隔离用户目录、1040 × 1600 视口和 DPR 2。Playwright CDP 捕获 0 个 pageerror、ErrorBoundary 或 React #185。前台和恢复后 SVG 连续变化，CSS 运行。离屏及减少动态效果下 SVG 不变，CSS 暂停。原图另存于 `/tmp/tavro-thinkingorbs-compact-anim/`，实例已关闭。

| 场景         | 浅色                                                                     | 深色                                                                    |
| ------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| 全部外观     | [浅色](assets/2026-12-28-thinking-orbs/codexAllOrbs-light.png)           | [深色](assets/2026-12-28-thinking-orbs/codexAllOrbs-dark.png)           |
| 压缩对比     | [浅色](assets/2026-12-28-thinking-orbs/agentCompactingCompare-light.png) | [深色](assets/2026-12-28-thinking-orbs/agentCompactingCompare-dark.png) |
| 聊天消息列表 | [浅色](assets/2026-12-28-thinking-orbs/compactingChats-light.png)        | [深色](assets/2026-12-28-thinking-orbs/compactingChats-dark.png)        |

**测试。** 定向 48/48 通过，含四视图 4/4。原生聊天目录、工作台和 provider-frame-activity 共 119 个文件，582 项通过，43 项失败。单独导出 c13ca4cf1 基线复跑失败文件，失败用例名称逐条相同，涉及问题卡、子代理面板、任务停止和 Shield。旧的重试行旋转样式测试已移除，新增 Codex 重试状态覆盖。

Node、Web 类型检查和变更源码 oxlint、oxfmt 通过。增量门禁通过 25/33，含变更质量、类型检查和直接相关单测。其余 8 项涉及外链、周期计时、翻译覆盖、翻译目录、翻译提取、测试收集、导入边界及 React Compiler 兼容性。输出未点名本次改动文件，完整输出在本机 `/tmp/329gatefinal`。未修改仓库级基线，未单独在原提交运行这 8 项。

## 5. 复核

在 Node 24 和 pnpm 12.18.0 下使用以下命令。完整测试输出留在本机 `/tmp/329final` 与 `/tmp/329baseout`，临时文件可能清理。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm test thinking-orbs-and-compacting.test.tsx native-chat-thinking-style.test.tsx NativeChatProviderFailureRow.test.tsx workbench-render-smoke.test.tsx --maxWorkers=2
timeout 900 pnpm test src/renderer/src/components/native-chat/ workbench-render-smoke.test.tsx provider-frame-activity --maxWorkers=2
timeout 900 pnpm check:changed --base=c13ca4cf1
```

## 6. 参考

本次属于 [OT 桌面阶段](../milestones/OT-desktop.md) 的局部动效调整。详见[源码登记](../source-provenance.md)、[许可](assets/2026-12-18-agent-orbs/Thinking-Orbs-LICENSE.txt)和[阶段映射](../../src/renderer/src/components/native-chat/messages/reasoning/native-chat-activity-phase.ts)。
