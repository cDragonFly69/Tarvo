# 生图工作台全账号接入与交互重构交付报告

本次交付完成了生图工作台（Image Studio）第一阶段与第二阶段的全部改动，统一了账号与 API 渠道接入，并将界面重构为双栏画廊与底部统一创作栏布局。所有改动已通过代码检查、类型检查、单元测试、本地打包签名及启动验证，新版本已安装至 `/Applications/Tavro.app`。

## 完成内容

生图工作台现在可以在同一入口调用本机所有账号和 API 渠道，不再局限于 Codex 账号或单一 OpenAI Images 协议。

- **全账号支持**：接入本机 Codex 多账号与 Antigravity 多账号，并保留多账号限额自动轮换能力；Antigravity 账号通过本机 `agy` 运行生图并透传参考图与画幅参数。
- **全 API 渠道与 5 种协议**：来源选择器直接列出所有已配置的 `cc-switch` 渠道和自定义 API 配置；传输层支持 `gpt-image`、`openai-compatible`、`gemini-generate`、`gemini-imagen` 和 `openai-chat-image` 五种协议，兼容 `b64_json` 与安全校验后的公网 HTTPS 图片下载链接。
- **双栏工作台与创作栏重构**：左侧为带缩略图、搜索和删除功能的历史批次栏，中间为自适应画廊画布，底部为统一创作栏；创作栏集成参考图上传/拖拽/粘贴（最多 4 张）、来源选择器、模型下拉、画幅比例（`1:1`、`16:9`、`9:16`、`4:3`、`3:2`）、高清开关、张数（1–12）和快捷键提交（`Cmd+Enter`）。
- **多批次后台排队与看图操作**：移除单批次并发阻塞，支持连续提交多组提示词自动排队执行；画廊卡片支持悬停操作和全屏 Lightbox 键盘浏览（`←`/`→`/`Esc`），可直接复制图片到剪贴板、在访达中显示、下载、复用提示词或将成图加入参考图继续微调。

## 关键文件

- 共享契约：[image-api-contract.ts](file:///Users/dragonfly/codeproject/Tavro/src/shared/tavro-tools/image-api-contract.ts)、[image-studio-contract.ts](file:///Users/dragonfly/codeproject/Tavro/src/shared/tavro-tools/image-studio-contract.ts)
- 主进程协议与执行：[image-api-protocol.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/image-studio/image-api-protocol.ts)、[image-api-transport.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/image-studio/image-api-transport.ts)、[antigravity-image-run.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/image-studio/antigravity-image-run.ts)、[image-studio-sources.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/image-studio/image-studio-sources.ts)、[image-studio.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/image-studio/image-studio.ts)、[image-studio-store.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/image-studio/image-studio-store.ts)
- IPC 与预加载桥：[tavro-tool-ipc.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/tavro-tool-ipc.ts)、[tavro-tools-bridge.ts](file:///Users/dragonfly/codeproject/Tavro/src/preload/api/tavro-tools-bridge.ts)
- 前端界面与草稿状态：[ImageStudioPage.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/tavro-tools/ImageStudioPage.tsx)、[ImageStudioComposer.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/tavro-tools/ImageStudioComposer.tsx)、[ImageStudioHistorySidebar.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/tavro-tools/ImageStudioHistorySidebar.tsx)、[ImageStudioSourcePicker.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/tavro-tools/ImageStudioSourcePicker.tsx)、[ImageStudioResults.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/tavro-tools/ImageStudioResults.tsx)、[ImageStudioLightbox.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/tavro-tools/ImageStudioLightbox.tsx)、[ImageApiSettings.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/tavro-tools/ImageApiSettings.tsx)、[image-studio-draft.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/tavro-tools/image-studio-draft.ts)

## 验证记录

以下检查均在最终代码上执行并通过：

- **Oxlint**：对全部 18 个新增及改动文件执行 `pnpm exec oxlint`，结果 `0 warnings, 0 errors`。
- **类型检查**：`pnpm tc:web` 与 `pnpm tc:node` 均以退出码 `0` 通过。
- **单元测试**：`src/main/tavro-tools/image-studio/*.test.ts` 共 5 个测试文件、23 项用例全部通过，保留了 SSRF 与响应大小上限安全约束。
- **打包签名与安装**：使用 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成 `dist/mac-arm64/Tavro.app` 签名，退出全部旧进程（`REMAINING=0`）后覆盖安装至 `/Applications/Tavro.app`，`codesign --verify --deep --strict` 通过，应用正常启动（PID 60519）。
