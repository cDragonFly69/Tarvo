# R97 聊天发送、暂停与继续交互收尾

日期：2026-12-06。范围：指定聊天线程 01a24aa3-dbe8-7ab3-9109-1cdef5c95504 的聊天性能与暂停继续；工作分支 tavro-main，保留共享修改，未提交。

## 1. 一句话结论

发送投影优化与暂停继续状态衔接已核对，生产夹具交互验证通过。桌面实机与真实模型链路仍由主代理统一验收；当前结果不代表完全消除长任务。

## 2. 做完了什么

发送期间仅本地回显变化时，复用已记录消息和保留卡片，避免重新投影整段历史。沿用原线程成功对照：8192 行历史、100 次本地更新，历史行投影由 819200 次降为 0；中位耗时从 1.198 毫秒降至 0.020 毫秒，13 个正确性场景输出一致。这是本地投影测量，不是端到端延迟承诺。

暂停请求尚未确认时保持暂停中的按钮；继续请求已记录但新回合尚未开始时保持继续中。按钮复用延迟加载反馈，快速完成不闪转圈，减少动态效果时显示静态沙漏。继续操作保留草稿，拒绝可重试，未确认后由记录协调解除锁定。

本轮只修复证据构建脚本：Vite 转换可能改变引号，原脚本固定单引号匹配失败，现匹配成对引号且严格要求唯一命中，并确认缩小夹具范围的转换实际执行。没有新增业务修复，没有改光学液体瓶或共享文档。此前夹具类型错误对应的附件 previewUri 与提交 reason 字段当前已存在，未重复修改。

## 3. 没做完什么

按本次授权边界，未安装依赖、未全量构建、未跑整仓 gate、未启动 Electron。真实后端暂停确认、模型继续、桌面整体性能和完整 gate 需主代理统一验证，无需用户重复授权本轮夹具步骤。

浅色生产场景仍观察到 63 与 57 毫秒长任务，深色场景未观察到长任务。事件到下一帧回调的最大间隔分别为 68.9 与 33.4 毫秒；该指标不是屏幕实际呈现延迟，也没有被用作性能通过阈值。

## 4. 证据

本轮用 Node 24.22.3 在 60 秒硬超时内构建限定范围的生产夹具，约 4.94 秒完成。随后 8 组检查通过，无页面异常，浏览器和服务均已关闭。夹具使用真实编辑器、草稿存储、消息投影和虚拟列表；8192 行历史与每阶段 350 毫秒后端延迟为合成数据，不调用账号或模型。

生产检查涵盖浅深色发送期间输入、暂停确认间隙、继续保留草稿、流式更新期间输入、上翻阅读位置、按钮尺寸、快速继续不闪转圈、记录先于回合、拒绝、未确认后拒绝、接受与减少动态效果。

- [生产构建与源码哈希](assets/2026-12-06-chat-interaction/production-build.json)
- [生产交互结果及原始时序](assets/2026-12-06-chat-interaction/production-interaction-results.json)
- [既有投影性能与正确性对照](assets/2026-12-06-chat-interaction/projection-results.json)
- [Web 类型检查与定向 lint 通过记录](assets/2026-12-06-chat-interaction/final-checks.json)：均退出 0；[类型检查输出](assets/2026-12-06-chat-interaction/web-typecheck.txt)与[lint 输出](assets/2026-12-06-chat-interaction/targeted-lint.txt)为空表示没有诊断。

下面截图来自生产夹具，证明限定状态可渲染，不证明真实模型或 Electron 行为。

![浅色生产聊天夹具](assets/2026-12-06-chat-interaction/production-conversation-light.png)

![深色生产聊天夹具](assets/2026-12-06-chat-interaction/production-conversation-dark.png)

![减少动态效果的继续状态](assets/2026-12-06-chat-interaction/production-continue-reduced-motion.png)

旧 interaction-results.json 为既有开发验证；sandbox-result.json 保留早期 listen EPERM 失败记录，不作为本轮失败或生产证据。临时构建位于 .cache/fixtures/chat-interaction-production，清理后可按下节重建。

## 6. 怎么自己复核

前置条件是已安装仓库依赖、Node 24 与可被 Playwright 使用的 Chrome。本轮复用现有工具链，没有安装；在仓库根目录执行以下命令，每条均有 60 秒上限。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 node docs/reports/assets/2026-12-06-chat-interaction/build-fixtures.mjs
timeout 60 node docs/reports/assets/2026-12-06-chat-interaction/verify-conversation.mjs --production
timeout 60 node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
```

## 7. 参考

需求与阶段背景见 [R97 需求](../requirements.md)和[桌面阶段记录](../milestones/OT-desktop.md)。按本次明确范围，阶段与其他共享文档未修改；本报告承载本轮完成记录。

关键源码为 src/shared/agent-session/view/structured-agent-session-message-stream.ts、同目录 structured-agent-session-message-projection.ts，以及 src/renderer/src/components/native-chat/ 下的 composer/submit/use-native-chat-paused-continuation.ts、composer/controls/NativeChatComposerPrimaryButton.tsx 和 session/structured/writes/native-chat-structured-stop-controls.ts。
