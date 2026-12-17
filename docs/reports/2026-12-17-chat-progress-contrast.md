# 聊天进度与发送失败提示

工作摘要过去根据失败工具数量绘制红色感叹号，即使命令重试成功、助手正常回复也会显示。现已移除摘要里的错误图标。运行中保留思考或工具图标，完成后显示耗时、工作量和展开箭头。展开明细仍标记失败命令，消息发送失败继续使用原有重试提示。

进度说明、工作摘要及命令预览将主题次要文字色向聊天正文色混合 35%，保持字体、字号、最终答复与消息操作按钮不变。以下截图来自 Playwright 无头浏览器的排版夹具，包含一次失败的搜索和后续正常命令。当前机器没有独立 Codex 客户端，按用户截图和指定的发送失败规则核对。

![浅色进度与明细](assets/2026-12-17-chat-progress-contrast/native-chat__NativeChatTypography--showcase.light.png)

![深色进度与明细](assets/2026-12-17-chat-progress-contrast/native-chat__NativeChatTypography--showcase.dark.png)

四个 Vitest 文件共 46 项通过，覆盖运行与完成摘要、展开错误明细、活动预览、思考样式及发送失败重试。使用 `fixtures-shot.mjs native-chat/NativeChatTypography:showcase --theme both --scale 1` 生成截图，结束后关闭夹具服务。
