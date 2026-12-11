# PPTX / PPT 内置预览与高保真 PDF 模式报告

## 问题背景

在编辑器标签页中打开 `.pptx` 演示文稿时，应用只显示“二进制文件——无法显示”与“用默认应用打开”按钮。排查确认，[EditorEditFileSurface.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/panel/EditorEditFileSurface.tsx) 此前仅对图片、PDF 和音视频提供了内置查看器，未接入演示文稿预览器；若本机未安装 PowerPoint / Keynote / LibreOffice，用户连默认应用也无法打开。

## 改动内容

按方案 C 实现了“零外部依赖的内置 `.pptx` 幻灯片预览 + 可选本机 LibreOffice 高保真 PDF 切换”的渐进增强方案。

- **纯前端 `.pptx` 解析与渲染**：新增 [pptx-types.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/pptx/pptx-types.ts)、[pptx-color.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/pptx/pptx-color.ts)、[pptx-xml-elements.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/pptx/pptx-xml-elements.ts)、[pptx-xml-parser.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/pptx/pptx-xml-parser.ts) 与 [PptxSlideCanvas.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/pptx/PptxSlideCanvas.tsx)。基于仓库已有的 `fflate` 解压 `.pptx`，解析幻灯片尺寸（EMU 转 pt）、主题色与亮度/透明度修饰、背景色/背景图、形状与组合图形（`p:grpSp` 坐标映射）、段落/字号/粗斜体/项目符号、表格与嵌入图片（`ppt/media/*`，卸载时统一 `URL.revokeObjectURL`），支持本地与远程主机文件。
- **交互工具栏与高保真 PDF 切换**：新增 [PptxViewer.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/pptx/PptxViewer.tsx) 与 [PptxToolbar.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/pptx/PptxToolbar.tsx)，提供左侧缩略图导航、上下翻页与键盘快捷键（左右方向键 / PageUp / PageDown）、缩放控制与“用默认应用打开”按钮。当本机检测到 LibreOffice 时自动显示“内置预览 / 高保真 PDF”切换器，将转换后的 PDF 直接交给现有 `PdfViewer` 渲染；打开旧版 `.ppt` 时若检测到 LibreOffice 会自动转 PDF 预览。
- **本机 LibreOffice 转换通道**：新增 [office-pdf-converter.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/browser/document-preview/office-pdf-converter.ts)，跨 macOS / Linux / Windows 自动探测 `soffice`，使用无头模式转临时 PDF（45 秒超时、50 MB 上限、按 `mtime + size` 缓存并在完成后清理临时目录），通过 [doc-preview-scheme.ts](file:///Users/dragonfly/codeproject/Tavro/src/shared/document-preview/doc-preview-scheme.ts)、[doc-preview-grant-ipc.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/ipc/doc-preview-grant-ipc.ts)、[doc-preview-api.ts](file:///Users/dragonfly/codeproject/Tavro/src/preload/api/document-preview/doc-preview-api.ts) 与 [doc-preview-bridge.ts](file:///Users/dragonfly/codeproject/Tavro/src/preload/api/document-preview/doc-preview-bridge.ts) 安全暴露给受信任的渲染进程。
- **编辑器表面接入**：在 [editor-lazy-views.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/editor-lazy-views.ts) 注册懒加载的 `PptxViewer`，拆分 [EditorBinaryFileSurface.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/panel/EditorBinaryFileSurface.tsx) 并在 [EditorEditFileSurface.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/editor/panel/EditorEditFileSurface.tsx) 中将 `.pptx` / `.ppt` 路由到 `PptxViewer`。

## 验证结果

所有格式化、静态检查、前后端类型检查与单元测试均已通过。

- `pnpm exec oxfmt --write`（16 files）：通过。
- `pnpm exec oxlint`（16 files）：通过（0 warnings, 0 errors）。
- `pnpm tc:node`：通过（0 errors）。
- `pnpm tc:web`：通过（0 errors）。
- `pnpm test --maxWorkers=2 src/renderer/src/components/editor/pptx/pptx-xml-parser.test.ts`：通过（1 test file, 1 test passed，验证真实 `fflate` 压缩的 `.pptx` 包中画布尺寸、主题色、圆角形状文本、嵌入 PNG 图片与表格解析）。
