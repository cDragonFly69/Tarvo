# 聊天正文文件胶囊换行修复

对应 [R97](../requirements.md#r97-agent-environment-20261201) 的 Antigravity 原生对话界面，接续 [一阶段还原报告](2026-12-07-antigravity-chat-phase1.md)。用户截图里，回复正文中带语言图标的文件路径会单独占一行，像一张卡片，冒号和括号被挤到下一行，路径的字也看起来比旁边的行内代码大。本次只改胶囊的排版，图标、配色作用域和点击打开文件的行为都不变。

## 原因

问题出在 `antigravity-chat-tokens.css` 给胶囊设的 `display: inline-flex`。浏览器把 inline-flex 当作一个不可拆分的整体，长路径在当前行放不下时，整个胶囊被推到下一行，再在盒子内部折行。于是正文出现一个满宽的方块，后面的标点落到再下一行。

“字更大”经实测不是字号问题。渲染后五个代码片段的计算字号都是 12px，每字宽都是 7.38px。观感差异来自胶囊另加的 500 字重、更亮的前景色和更高的盒子。

修复过程中还发现第二个问题。链接自带 `word-break: break-all`，它会忽略图标后的不换行提示，“TS”图标可能单独留在行尾，和路径分开。

## 改动

改动集中在两个文件，另加一个复现用的截图夹具。

- [antigravity-chat-tokens.css](../../src/renderer/src/components/native-chat/antigravity/antigravity-chat-tokens.css)：胶囊改为普通行内元素，并用 `box-decoration-break: clone` 让折行后每段都保留边框和底色。字号、字重和颜色改为与普通行内代码一致。胶囊内恢复正常断行，路径文字用 `overflow-wrap: anywhere` 在需要时任意处断开。
- [NativeChatMarkdown.tsx](../../src/renderer/src/components/native-chat/markdown/NativeChatMarkdown.tsx)：图标后加一个零宽连接符（U+2060），保证图标不会与路径分到两行。
- [NativeChatAntigravityPhase1.fixture.tsx](../../src/renderer/src/components/native-chat/NativeChatAntigravityPhase1.fixture.tsx)：新增 `filePathsInProse` 夹具，用用户截图里的原句复现长路径落在句中的情形。

## 证据

截图由组件夹具工具在无头 Chromium 中以 640px 宽、2 倍缩放生成，可用 `node config/scripts/component-fixtures/fixtures-shot.mjs native-chat/NativeChatAntigravityPhase1 --theme both` 复现。

修复前，路径胶囊独占一行，冒号落到下一行：

![修复前](assets/2026-12-19-chat-file-pill-wrap/before-dark.png)

修复后，路径接在句中继续排，折行处两段都保留胶囊外观，图标始终贴着路径：

![修复后深色](assets/2026-12-19-chat-file-pill-wrap/after-dark.png)

![修复后浅色](assets/2026-12-19-chat-file-pill-wrap/after-light.png)

原有一阶段展示夹具同样正常，中文正文里的纯文本文件链接也随句换行：

![一阶段展示](assets/2026-12-19-chat-file-pill-wrap/phase1-light.png)

## 检查与未完成项

`check-changed --base=HEAD` 的类型检查、`:has()` 重绘范围和设计系统类名检查均通过。共享工作区里其他会话的未提交改动另有 12 项检查失败，失败输出中不涉及本次三个文件。本机 pnpm 12.18.0 的启动脚本无法执行，检查改用 Node 24 直接调用对应脚本。

本次没有在真实 Tavro 窗口中截图，验证基于组件夹具。上一轮诊断的回复翻译不显示问题尚未修复，需另行处理。
