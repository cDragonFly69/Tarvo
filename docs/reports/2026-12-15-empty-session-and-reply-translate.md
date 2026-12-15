# OT 新建会话与回复翻译

## 1. 一句话结论

新建会话的快捷操作和活动热图在窄窗也能看全，桌面本地会话可用「译」切换整条回复，关闭自动翻译时也能单独使用。

## 2. 做完了什么

**新建会话。** 点阵集中在标题附近，目录和分支分开显示。四个快捷操作放在热图前，空间紧张时收起说明。热图按可用宽度分配 36 列，沿用明暗主题颜色，去掉持续闪动和多层模糊。

**阅读回复。** 「译」紧挨复制按钮。等待时保留原文，成功后用同一 Markdown 组件显示译文，再次点击可切回。失败时显示原因并可重试。仅手动请求可以独立于自动翻译开关，原文、复制内容和全局设置保持不变。

## 3. 验证边界

仓库增量检查 42 项通过 26 项。其余 16 项涉及其他模块的同步调用、导入边界、本地化等，失败输出未列出本次改动的源码或新增翻译键。详见 [OT 完成记录](../milestones/OT-desktop.md#empty-session-and-reply-translate-20261215)。

沿用桌面翻译服务的英文转简中规则和 32,000 字符上限，只处理本机已保存、完整且成功的主会话回复。纯代码或已是中文的回复会提示无需翻译。远程会话和子智能体面板沿用已有访问边界。

只读核对 Muyu 2.1.14 的样式和切换行为，独立实现了相同的时间曲线和扫光几何。入口按任务使用「译」字和 Tavro 操作栏的点击尺寸。未运行两款应用逐帧比对，不能证明像素完全一致。未调用付费模型，真实译文质量和服务延迟未验收。

## 4. 证据

以下是无头 Chromium 中真实组件的截图。使用合成会话和本地翻译响应，未读取用户聊天记录。

| 场景         | 浅色                                                                             | 深色                                                                            |
| ------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 空会话       | [宽窗](assets/2026-12-15-empty-session-and-reply-translate/empty-light.png)      | [宽窗](assets/2026-12-15-empty-session-and-reply-translate/empty-dark.png)      |
| 360 像素窄窗 | [窄窗](assets/2026-12-15-empty-session-and-reply-translate/narrow-light.png)     | [窄窗](assets/2026-12-15-empty-session-and-reply-translate/narrow-dark.png)     |
| 原文         | [原文](assets/2026-12-15-empty-session-and-reply-translate/original-light.png)   | [原文](assets/2026-12-15-empty-session-and-reply-translate/original-dark.png)   |
| 450 毫秒中点 | [扫光](assets/2026-12-15-empty-session-and-reply-translate/wipe-light.png)       | [扫光](assets/2026-12-15-empty-session-and-reply-translate/wipe-dark.png)       |
| 译文         | [译文](assets/2026-12-15-empty-session-and-reply-translate/translated-light.png) | [译文](assets/2026-12-15-empty-session-and-reply-translate/translated-dark.png) |

[失败重试截图](assets/2026-12-15-empty-session-and-reply-translate/retry.png)和[复核脚本](assets/2026-12-15-empty-session-and-reply-translate/verify.mjs)覆盖加载、失败、重试、快速反向切换、键盘操作、减少动态效果与自动翻译。翻译专项 13 条测试、网页与主进程类型检查、格式和静态检查通过。

## 5. 如何复核

在仓库根目录使用 Node 24、pnpm 12.18.0、已安装的依赖和 Chrome。脚本在退出时关闭无头浏览器和本地预览服务。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm test src/main/tavro-tools/translation --maxWorkers=2
timeout 900 node docs/reports/assets/2026-12-15-empty-session-and-reply-translate/verify.mjs
```

## 6. 参考

[OT 完成记录](../milestones/OT-desktop.md#empty-session-and-reply-translate-20261215)列出实测数值和复核范围。实现见[空会话](../../src/renderer/src/components/native-chat/host-access/NativeChatEmptyState.tsx)、[回复操作](../../src/renderer/src/components/native-chat/translation/NativeChatReplyTranslation.tsx)和[切换动画](../../src/renderer/src/components/native-chat/translation/NativeChatTranslationWipe.tsx)。
