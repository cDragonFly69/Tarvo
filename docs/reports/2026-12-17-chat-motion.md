# 聊天排版与思考动效

沿用 [R97](../requirements.md#r97-agent-environment-20261201) 桌面聊天组件。默认正文从 14px 增至 15px，行高 24px，macOS 优先使用系统字体。保留用户指定的字体和字号。主行采用约 19px 的细线星芒，预览仅保留单颗星。活动摘要与预览为 14px，命令为 13px。

正文、进度说明、活动摘要、命令和耗时依次变浅。耗时独立显示，只有活动文字扫光。原先每 2.2 秒分 12 步移动的两层反向变换改为线性插值，继续使用 CSS 动画，无需逐帧更新 React。

![浅色聊天](assets/2026-12-17-chat-motion/native-chat__NativeChatTypography--showcase.light.png)

![深色聊天](assets/2026-12-17-chat-motion/native-chat__NativeChatTypography--showcase.dark.png)

## 验证

用组件夹具 native-chat/NativeChatTypography:showcase 在明暗主题各截一张图。另用 Playwright 在 1280 × 900 无头 Chromium 中按动画帧读取扫光层的计算变换，2.2 秒内记录到 256 个不同位置。该值反映采样变化，无法证明实体屏幕的显示帧率。

分别设置行离屏和窗口非活动标记，两层动画均暂停。模拟减少动态效果后两层动画均停用。验证结束已关闭浏览器和夹具服务。

工具运行、活动预览、消息队列与思考样式共 46 项针对性测试通过。增量检查共 39 项，其中类型检查、单测及改动代码质量通过。14 项失败涉及布局、主进程阻塞调用、定时器、渲染期翻译、仓库与工作区读取、国际化、导入边界和 React 编译器兼容性。输出未点名本次修改的源文件。未打包或替换安装版。
