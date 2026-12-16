# R97 会话思考动画

## 结论

普通会话、Bot 主会话和子会话共用四种模型动画。无头 Chromium 在约一秒内为每种动画绘制了 120 次，离屏和减少动态效果时均停止连续绘制。

## 做完了什么

Gemini 与 Antigravity 显示星形转环，ChatGPT 与 Codex 显示扫光文字，Grok 显示像素点和渐次展开的彩球，Claude 与其他模型使用放射形动画。DeepSeek 保留自己的推理标题。群聊按成员回合识别模型。

通用状态每 3.6 秒随机换一句，中英文都有对应文案，具体工具活动和停止提示优先。SSE 仍由会话原有的折叠区呈现，Gemini 保留经典工具链，其他模型保留时间线与完成状态。未添加或修改外部状态选择器。

所有可见画布共享一个帧请求，按设备像素比绘制。时间增量上限为 50 毫秒，切后台、隐藏页面或离屏时取消订阅，恢复后从暂停处继续。减少动态效果时只绘制静态状态。

## 验证边界

改动文件通过 oxfmt 和 oxlint。仓库总检查仍有跨模块失败，涉及焦点、布局、定时器、翻译调用、主线程阻塞、工作区读取、React 编译兼容、导入边界及本地化覆盖、目录和提取。例如 GitHubCliSignIn.tsx 的焦点读取和 office-pdf-converter.ts 的子进程导入均在未改动文件中。此次没有改动这些模块或放宽基线。

按指定 HTML 移植局部绘制公式和关键帧，缩放到聊天行高。示例里的固定回答、模拟工具任务、演示卡片与播放控件没有搬进对话。实际文案、布局和状态时序来自 Tavro，未做整页逐像素比对。

验证使用组件和合成消息，未连接真实服务。绘制计数不能证明物理屏幕持续呈现 120 帧或整机 GPU 占用为零。

## 证据

三份 Vitest 文件共 35 项通过，覆盖模型路由、普通与 Bot 消息列表、SSE 模型切换、工具链、随机文案及停帧。Web 类型检查通过。

[无头复测脚本](assets/2026-12-16-xhs-120fps-ai-thinking-animations/measure.mjs) 统计四个 Canvas 的 clearRect 调用。视口为 1280 × 900，DPR 为 2，四个画布同时运行，每列数字均为单个画布的计数。

| 状态         | 采样毫秒 | 各画布绘制次数 |
| ------------ | -------: | -------------: |
| 可见         |   1001.3 |            120 |
| 减少动态效果 |   1008.6 |              0 |
| 恢复         |   1000.9 |            120 |
| 离屏         |   1007.3 |              0 |

下图来自实际活动行组件，两次截图独立运行。

![浅色四种思考动画](assets/2026-12-16-xhs-120fps-ai-thinking-animations/native-chat__messages__reasoning__NativeChatTurnActivityLine--providers.light.png)

![深色四种思考动画](assets/2026-12-16-xhs-120fps-ai-thinking-animations/native-chat__messages__reasoning__NativeChatTurnActivityLine--providers.dark.png)

## 复核

在仓库根目录使用 Node 24 和 pnpm 12.18.0。若本机 Playwright 缓存版本不同，可设置 TAVRO_FIXTURES_BROWSER 指向已有的 Chromium headless shell。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
p=src/renderer/src/components/native-chat/messages/reasoning
timeout 60 node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts $p/native-chat-thinking-style.test.tsx $p/NativeChatReasoningRow.performance.test.tsx $p/../../tools/runs/NativeChatToolRun.test.tsx --maxWorkers=2
npm run tc:web
pnpm fixtures:shot native-chat/messages/reasoning/NativeChatTurnActivityLine:providers --theme both --scale 2
pnpm fixtures:shot --stop
node docs/reports/assets/2026-12-16-xhs-120fps-ai-thinking-animations/measure.mjs
```

## 参考

对应 [OT 阶段记录](../milestones/OT-desktop.md) 和 [源码来源](../source-provenance.md)。[动画生命周期](../../src/renderer/src/components/native-chat/messages/reasoning/NativeChatThinkingMotion.tsx) 与 [绘制公式](../../src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-painter.ts) 分开维护。
