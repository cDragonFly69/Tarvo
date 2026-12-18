# Claude 与 Codex 思考动效

按 [R97 选型更新](../requirements.md#r97-thinking-icons)，Claude 的 Orbit 只显示三个运动圆点，去掉轨迹线和固定中心点。Codex 选用 Thinking Orbs 的 reasoning 模式，在旋转点阵球上点亮相邻节点。两者在本地渲染，沿用聊天主题色，运行时不请求图标网站。

![真实组件录制，浅色](assets/2026-12-18-agent-orbs/preview.gif)

![深色静帧](assets/2026-12-18-agent-orbs/dark.png)

## 实现与验证

按 Agent 运行时身份选择图标，沿用原来的状态文案和文字扫光。实时状态行、流式推理标题和含思考内容的运行摘要共用选择逻辑。已完成记录保持静态，普通工具和其他 Agent 保留原样。详见[来源与许可](../source-provenance.md)。

运行组件夹具 `native-chat/NativeChatTypography:thinking`，宽度 360px，明暗主题各以 2 倍像素比截图。首次出现 Vite 依赖缓存过期，重跑两张均成功。动图来自无头 Chrome 中组件的 122 张连续截图，按 28 帧每秒编码，仅用于预览。

分别采样轨道旋转矩阵和点阵坐标。正常时两者均变化，模拟减少动态效果后均静止，恢复后继续运动，模拟文档隐藏后均暂停。验证后关闭浏览器和夹具服务。未测试安装版的物理屏幕刷新率。

思考样式、运行摘要和活动预览共 32 项针对性测试通过。
