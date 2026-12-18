# Claude 与 Codex 分阶段思考动效

按 [R97 选型更新](../requirements.md#r97-thinking-icons)，Claude 与 Codex 的实时活动图标现在会随执行阶段自动切换，不再只显示单一思考形态。两者都在本地渲染，沿用聊天主题前景色，运行时不请求外部网站。

![七个真实阶段的实时录制，浅色](assets/2026-12-18-agent-orbs/preview.gif)

![七个真实阶段的深色静帧](assets/2026-12-18-agent-orbs/dark.png)

## 阶段映射

Tavro 从实时状态行（`NativeChatTurnActivityLine`）和运行中工具摘要（`NativeChatToolRun`）解析当前阶段，驱动 Codex 与 Claude 同步切换对应动效。已完成的历史记录与停止态保持静态，Antigravity 与其他 Agent 保留原样。

| 阶段         | Tavro 触发来源                         | Codex（Thinking Orbs `state`） | Claude（三点动效变体） |
| ------------ | -------------------------------------- | ------------------------------ | ---------------------- |
| `reasoning`  | 思考、更新计划、复核结果/改动          | `reasoning`（相邻节点联动）    | 三倾斜椭圆轨道三点     |
| `searching`  | 网页搜索、代码/文件检索、列目录        | `searching`（球面扫描灯）      | 渐变拖尾三点扫掠       |
| `working`    | 执行命令、编辑文件、外部工具、撰写回复 | `working`（赤道运转光环）      | 紧凑三点等距公转       |
| `using`      | 驱动 Tavro 浏览器命令                  | `using`（球面交互点按）        | 三角三点轮流向心点按   |
| `background` | 协作代理、子代理任务                   | `background`（后台慢轨环绕）   | 交错低速双倾斜轨道     |
| `compacting` | 压缩对话上下文                         | `compacting`（向心收拢）       | 三点径向向心压缩       |
| `waiting`    | 等待中、`Waiting for …`                | `waiting`（平缓等待呼吸）      | 水平三点顺序脉冲       |

## 实现与验证

阶段映射收口在 `native-chat-activity-phase.ts`，实时状态行、流式推理标题与工具运行摘要共用 `ThinkingIcon`。Codex 直接复用 `@yogesharc/thinking-orbs@0.1.2` 的 7 个官方状态，Claude 继续以纯本地 SVG 与 CSS 实现三点无轨迹动效。详见[来源与许可](../source-provenance.md)。

验证覆盖三项：

- 针对性单测：`native-chat-thinking-style.test.tsx`、`NativeChatToolRun.test.tsx` 与 `native-chat-activity-preview.test.tsx` 共 34 项通过。
- 静态检查：`pnpm tc:web`、改动文件 `oxfmt` 与 `oxlint` 全部通过，0 警告 0 错误。
- 无头 Chrome 实测：运行 `native-chat/NativeChatTypography:thinking`（宽度 520px，2 倍像素比），采样全部 7 个阶段的轨道变换与点阵坐标。正常状态下 Claude 与 Codex 全部 7 组均持续变化，开启 `prefers-reduced-motion: reduce` 后全部静止，恢复偏好后全部继续运动，页面与控制台 0 错误。动图由 72 帧连续截图按 20fps 合成，验证后已关闭浏览器和夹具服务。未测试安装版物理屏幕刷新率。
