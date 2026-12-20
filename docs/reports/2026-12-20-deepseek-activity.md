# DeepSeek 活动摘要和工具预览

DeepSeek 会在工作时显示蓝色三瓣动画与耗时，完成后可以展开分析记录。Codex 实时预览中的命令和文件也可以直接点开。

## 完成范围

实时预览原先只输出图标和文字。现在它和完整工作记录共用工具行，点击命令展开原文和已有输出，点击文件名交给会话打开。没有详情的记录不会凭空生成输出。

DeepSeek 的历史耗时来自记录，工作中使用共享时钟。失败和中断保留原有提示，开启减少动态效果时停止旋转。

## 验证范围

本次在组件环境验证了文件路径传递，未在真实会话打开编辑器。增量检查通过 21 项，包括格式、lint、类型和关联测试。另有 11 项未通过，与上一版记录一致，涉及布局、行数、定时器、本地化、工作区读取、阻塞调用、导入边界和 React Compiler 等检查。

## 证据

无头 Chrome 使用 900 × 900 视口。点击命令后核对完整命令，再次点击收起。临时链接处理器收到了对应文件路径。两种主题下，DeepSeek 动画周期均为 2.5 秒，开启减少动态效果后动画名为 none，历史和分析均可折叠。

![运行中的命令和文件](assets/2026-12-20-deepseek-activity/preview-light.png)

![DeepSeek 思考与历史](assets/2026-12-20-deepseek-activity/light.png)

深色对照见[工具预览](assets/2026-12-20-deepseek-activity/preview-dark.png)与[活动摘要](assets/2026-12-20-deepseek-activity/dark.png)。

## 复核

使用 Node 24 和 pnpm 12.18.0 安装锁定依赖后，运行 `TAVRO_BACKGROUND_LAUNCH=1 pnpm fixtures:shot native-chat/NativeChatTypography:deepSeekActivity`。在有文件打开权限的聊天中，点击实时预览的文件名和命令，分别核对编辑器路径和命令全文。

## 参考

本次对应 [R97](../requirements.md) 和 [OT 桌面阶段](../milestones/OT-desktop.md)。实现见 [DeepSeekActivity](../../src/renderer/src/components/native-chat/messages/reasoning/DeepSeekActivity.tsx) 与 [NativeChatActivityPreview](../../src/renderer/src/components/native-chat/tools/runs/NativeChatActivityPreview.tsx)，复用来源见[来源登记](../source-provenance.md)。
