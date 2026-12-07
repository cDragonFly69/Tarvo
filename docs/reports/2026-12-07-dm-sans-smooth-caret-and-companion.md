# Obsidian Prism 像素伙伴原版引擎、平滑光标与 DM Sans 字体接入报告

按用户 2026-12-07 授权声明，本次直接引入了 `obsidian-prism`（`RMvdesi/obsidian-prism@1.0.9-beta.6`）原版 `dual-mascot-rig.js` 与 `smooth-caret.js` 源码，结合 `DM Sans` 默认界面字体完成端到端接入，并清理旧构建产物后重新打包签名、安装及启动了新的 `/Applications/Tavro.app`。

## 改动摘要

全部核心能力已按原版逻辑接入 Tavro 聊天输入框，同时保留上游许可与声明文件。

- **原版双宠/四宠像素伙伴引擎**（`src/renderer/src/vendor/obsidian-prism/dual-mascot-rig.js`、`NativeChatComposerMascot.tsx`、`native-chat-composer-mascot.css`）：
  - 完整保留 4 种主宠（Clawd、Cat、Dragon、Whale）、3 只迷你蟹（Cowboy、Shades、Wizard）、11 种时段栖息道具（台灯、灯笼、蜡烛、篝火、水晶、星瓶、仙人掌、沙漏、咖啡、书堆、黑胶）、拖拽抛掷物理、叠罗汉、喂食、蝴蝶/激光互动、眨眼/打盹与全部动画剪辑。
  - 接入 Tavro 实时状态：随当前 Agent 自动切换阵营（`claude` / `openai` / `gemini` / `deepseek`），流式生成触发工作态与发送事件，输入文字触发执笔书写、点头、停顿扫视与 `?` / `!` 反应；出现提问卡片（`awaitingQuestion`）时自动持续触发歪头与像素 `?` 气泡；右键宠物舞台可在 `minis` → `quad-minis` → `crab` → `quad` 预设间循环切换并持久化。
- **原版高帧率平滑光标引擎**（`src/renderer/src/vendor/obsidian-prism/smooth-caret.js`、`NativeChatSmoothCaret.tsx`、`NativeChatPromptEditor.tsx`、`main.css`）：
  - 引入 Obsidian Prism 的 FastDOM `createSmoothCaretController`（仅扩展编辑器选择器以匹配 `[data-native-chat-prompt-editor="true"]`），保持原版 `55ms cubic-bezier(.22,1,.36,1)` 丝滑滑行、设备像素对齐、`1.05s` 闪烁与打字常亮，并在中文 IME 组合期间自动退让原生光标。
- **`DM Sans` 默认界面字体**（`src/renderer/src/assets/fonts/DMSans-Variable-*.woff2`、`DMSans-OFL.txt`、`main.css`、`mobile-page.css`、`app-font-family.ts`）：内置 Google Fonts 官方 `DM Sans` 可变字体并设为默认界面字体，中文自然回退系统苹方。
- **来源与许可登记**：已在 `docs/source-provenance.md` 登记用户授权与上游来源，并保留 `src/renderer/src/vendor/obsidian-prism/LICENSE` 与 `NOTICE`。

## 验证与安装证据

静态检查、类型校验、完整打包签名与安装校验均已通过。

- **静态检查**：`oxfmt`、`oxlint`（0 warnings / 0 errors）、`config/tsconfig.tc.web.json`（0 errors）全部通过。
- **安装包校验**：
  - 安装版本：`1.4.214-local.1796605283643.da337b1a0415`
  - `app.asar` SHA-256：`d24fa9d092294c207f8a0d94fa245060277bd052677062b020ff02a2962f60ec`
  - 代码签名：`codesign --verify --deep --strict /Applications/Tavro.app` 通过；构建前已清除旧 `dist/` 与 `out/`，安装后已清理临时 `dist/` 并启动新应用。
