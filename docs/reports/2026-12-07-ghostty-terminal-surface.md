# Tavro 集成终端 Ghostty 主体样式（方案 A）落地报告

按已批准的设计草图（方案 A · Ghostty 经典深色内嵌），本次升级了集成终端的容器质感、默认主题策略与右上角毛玻璃快捷切换胶囊，并清除了旧构建产物后重新打包签名、安装及启动了新的 `/Applications/Tavro.app`。

## 改动摘要

核心调整覆盖内嵌画布视觉层、默认深浅主题配置与终端内快捷主题切换器三个部分。

- **Ghostty 圆角内嵌画布与呼吸内边距**（`src/renderer/src/assets/terminal.css`）：非 Native Chat 的终端标签容器增加 `8px` 外围呼吸留白与 `12px` 圆角内嵌边框（深色画布配微高光与柔和投影，浅色画布配细灰描边），`.xterm` 内部增加 `12px 14px` 的 Ghostty 风格安全内边距，同时将右上角无框操作区升级为半透明毛玻璃胶囊（平时微淡，悬停高亮）。
- **Ghostty 默认深色与柔纸浅色策略**（`default-global-settings.ts`、`terminal-theme-selection.ts`）：默认将 `terminalUseSeparateLightTheme` 设为 `false`，在浅色外壳下也默认呈现 `Ghostty Default Style Dark` 深色画布；同时将浅色默认主题由纯白 `Builtin Tango Light` 升级为暖灰柔纸 `Catppuccin Latte`。
- **终端右上角 Ghostty 主题快捷胶囊**（`TerminalGhosttyThemeButton.tsx`、`TerminalPaneHeaderOverlay.tsx`）：在终端右上角毛玻璃胶囊内新增调色盘弹窗按钮，支持一键切换「深色 / 浅色」独立模式，并提供 8 款深色经典 Ghostty 主题（`Ghostty Default Style Dark`、`Tokyo Night`、`Catppuccin Mocha`、`Rose Pine`、`One Dark`、`Gruvbox Dark`、`Ayu Dark`、`Everforest Dark`）与 6 款浅色主题（`Catppuccin Latte`、`Rose Pine Dawn`、`Tokyo Night Light`、`GitHub Light`、`One Light`、`Solarized Light`）实时色卡预览与秒切。

## 验证与安装证据

- **静态检查**：`oxfmt`、`oxlint`（4 个文件，0 warnings / 0 errors）全部通过。
- **安装包校验**：
  - 安装版本：`1.4.214-local.1796606162890.a5430cad4806`
  - `app.asar` SHA-256：`53dc6b8c208b20e90cc391573dd42af8eeb6a99f99284ac28c86a4e0dff33d9f`
  - 代码签名：`codesign --verify --deep --strict /Applications/Tavro.app` 通过；构建前已清除旧 `dist/` 与 `out/`，安装后已清理临时 `dist/` 并启动新应用。
