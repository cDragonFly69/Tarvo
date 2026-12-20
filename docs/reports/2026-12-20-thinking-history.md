# Claude 和 Codex 思考图标

[R97 需求](../requirements.md#r97-thinking-history)覆盖实时、停止和历史记录。原来的停止与历史摘要会回退到通用星形，思考预览也会单独画星形。现在 Claude 显示无轨迹圆点，Codex 显示点阵球。停止和历史记录只渲染静态 SVG，不启动动画。DeepSeek 保留原样作为对照。

## 明暗主题

每列依次展示思考和预览、正在停止、已完成。标题已显示的首行不再出现在这两个模型的预览里。

![浅色对比](assets/2026-12-20-thinking-history/light.png)

![深色对比](assets/2026-12-20-thinking-history/dark.png)

## 验证

用无头 Chromium 渲染 `native-chat/NativeChatTypography:thinkingHistory`，宽 720 像素。Claude、Codex 各有两个静态图标，思考预览均无星形，标题和预览左边缘偏差小于 0.02 像素。点击两者的历史摘要均能展开。`thinking` 样例中两个模型各渲染 7 个阶段。

4 个测试文件共 38 项通过，Node 和 Web 类型检查、改动源码格式与 lint 通过。`pnpm check:changed --base=HEAD` 有 10 项未通过，涉及布局写入、定时器、渲染内翻译、工作区读取、主进程阻塞、本地化三项、导入边界和 React Compiler 兼容性。失败输出未指向本次改动文件。未打包或覆盖安装。
