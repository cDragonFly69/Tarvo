# 修复聊天内嵌可视化与图片预览无法点击放大/全屏查看

日期：2026-12-21

范围：修复 `::tavro-visual` 内嵌可视化缺少放大/全屏入口、可视化内 `<img>` 点击无法打开大图 Lightbox 的问题，并复核聊天普通 Markdown 图片与本地 `file://` 图片的点击预览链路。未推送、未打包、未改动 `/Applications/Tavro.app`。

## 结论

内嵌可视化卡片右上角新增「放大预览」按钮，点击打开应用内大尺寸模态预览层（Esc、点击背景或关闭按钮退出，内容区可滚动查看完整可视化）。可视化内受信任点击 `data:image/*` 或固定 CDN 来源的图片会通过 `postMessage` 通知宿主，直接打开原生 `PanZoomImageDialog` 大图 Lightbox；非法协议、非图片 payload、错误 channel 或非本帧来源的消息全部被拒绝。iframe 沙箱仍保持 `sandbox="allow-scripts"`，未放开同源或其它权限。

普通 Markdown 图片和本地 `file://` 图片链路排查后正常，已补充回归测试锁定，无需改动其实现。

## 改动摘要

- 新增 `src/shared/native-chat/visuals/native-chat-visual-bootstrap.ts`：从 `native-chat-visual-shell.ts` 拆出沙箱注入脚本（保持原行为并满足 300 行 lint 上限），新增受信任 `<img>` 点击识别与安全图片源过滤，发送 `tavro-visual-open-image` 消息。
- `src/shared/native-chat/visuals/native-chat-visual-shell.ts`：新增 `NATIVE_CHAT_VISUAL_OPEN_IMAGE_TYPE`、`isNativeChatVisualImageSrc` 与 `readNativeChatVisualFrameMessage` 图片消息解析。仅允许 `data:image/(png|jpeg|jpg|gif|webp|avif|bmp|svg+xml)`（非空 payload、无控制字符、≤16 MiB）与 `NATIVE_CHAT_VISUAL_CDN_ORIGINS` 内 `https:` 来源；拒绝 `javascript:`、`data:text/html`、`file:`、`http:`、`blob:`、未知域名、畸形与超长 URL。
- `src/shared/native-chat/visuals/native-chat-visual-height-governor.ts`：支持可选 `maxHeight`（默认仍为 2000px），供预览层加载完整长图内容。
- `src/renderer/src/components/native-chat/media/visuals/NativeChatVisualFrame.tsx`：改为接收父组件主题，新增 `reservedHeight`、`maxHeight`、`onImageOpen`，将 `open-image` 安全回调给宿主；删除重复主题观察。
- 新增 `src/renderer/src/components/native-chat/media/visuals/NativeChatVisualPreviewDialog.tsx`：复用 `NativeChatVisualFrame` 的 `surface="panel"` 大尺寸预览模态层，保留 `sandbox="allow-scripts"`，支持 Esc/背景/按钮关闭。
- `src/renderer/src/components/native-chat/media/visuals/NativeChatInlineVisual.tsx`：工具栏新增「放大预览」按钮，接入预览模态层与原生 `PanZoomImageDialog`；预览层内图片点击同样继续打开 Lightbox。
- `src/renderer/src/i18n/locales/*.json`（11 个语言）：新增 `components.native-chat.visualPreview` 与 `visualPreviewClose`。
- `docs/bug-checklist.md`：追加 BUG-062 防回归条目。

## 验证记录

- 新增 `src/shared/native-chat/visuals/native-chat-visual-shell.test.ts`，19 项通过：安全 `data:image`/固定 CDN 校验、非法 URL 拒绝、错误 channel 忽略，并在 happy-dom 中实际执行 bootstrap 脚本验证受信任图片点击会 `preventDefault` 并发送 `tavro-visual-open-image`，非图片与非法 src 不发送。
- 新增 `src/renderer/src/components/native-chat/media/visuals/NativeChatInlineVisual.test.tsx`，7 项通过：点击「Zoom preview」打开大预览层（校验 `sandbox="allow-scripts"`、标题与预览内容）并可用 Esc 关闭；iframe `postMessage` 图片点击打开原生 Lightbox 显示对应 `data:` 图片并可用 Esc 关闭；非法 URL、错误 channel 与非本帧 source 被忽略。
- 新增 `src/renderer/src/components/native-chat/media/images/NativeChatMarkdownImage.lightbox.test.tsx`，2 项通过：普通 Markdown `data:` 图片与本地 `file://` 图片点击均打开原生 Lightbox 并显示同一图片源。
- 定向复跑 `NativeChatInlineVisual.test.tsx`、`NativeChatMarkdownImage.lightbox.test.tsx`、`native-chat-visual-shell.test.ts`、`NativeChatImageGallery.test.tsx` 与 `src/renderer/src/app-shell/workbench-render-smoke.test.tsx`，共 5 个测试文件 44 项全部通过（其中 `workbench-render-smoke.test.tsx` 4/4）。
- `tc:web`（`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json`）退出 0。
- 全部改动代码文件 `oxlint --deny-warnings`、`oxlint --config config/oxlint-design-system.json --deny-warnings` 与 `oxfmt --check`（含 11 个语言 JSON）均通过。
- 遵循红线：未新增或修改任何返回新建数组/对象的 Zustand / `useSyncExternalStore` selector；未新增步进或降帧动效，预览层沿用 `Dialog` 既有平滑过渡与淡入/淡出动画。
- 环境说明：工作区 `pnpm` shim 报 `ENOEXEC`，直接使用底层 `node` 脚本与 `./node_modules/.bin/` 执行门禁；`node_modules` 及 `src/packages/process-host/dist` 为本地验证所需的 gitignore 产物，不纳入提交。

## 证据与边界

证据为上述测试与静态门禁输出；本次未启动 Electron 窗口或截图服务，未生成截图。未执行 `git push`，未打包，未覆盖安装 `/Applications/Tavro.app`；待独立只读审查通过后再统一合入、四视图冒烟与打包。
