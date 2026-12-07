# Antigravity 原生对话一阶段 1:1 交互与界面还原

本次交付按 Antigravity Desktop App 的视觉层次与交互逻辑，在 Tavro 原生对话中完成了第一阶段还原。全部样式与交互分支均通过 `NativeChatAgentContext` 严格限定在 `agent === 'antigravity'` 会话内生效，Claude 与 Codex 会话的既有界面保持完全不变。

## 改动范围

我们在对话根容器注入了智能体上下文，并围绕第一阶段的四项核心交互逐一落盘：

- **作用域隔离**：新增 `src/renderer/src/components/native-chat/native-chat-agent-context.ts`，在 `NativeChatSurface.tsx` 上透传 `data-native-chat-agent` 属性与上下文，由 `NativeChatResolvedView.tsx` 与 `NativeChatStructuredSession.tsx` 传入当前智能体标识。
- **品牌语言图标与正文文件链接胶囊**：在 [AntigravityFileIcon.tsx](../../src/renderer/src/components/native-chat/antigravity/AntigravityFileIcon.tsx) 中实现 14×14 语言品牌 SVG 图标（`.tsx/.jsx` React 原子、`.md` `M↓`、`.css` `{}`、`.ts` `TS`、`.js` `JS`、`.json` `{·}`、`.html` `</>`、`.vue` `V`、`.py` Python、`.sh` `>_`），并在 [NativeChatMarkdown.tsx](../../src/renderer/src/components/native-chat/markdown/NativeChatMarkdown.tsx) 中将 Antigravity 会话内的文件链接自动渲染为带语言图标的圆角胶囊，同时保持普通行内代码为中性灰胶囊。
- **消息气泡与回合状态栏**：[NativeChatUserBubble.tsx](../../src/renderer/src/components/native-chat/messages/rows/NativeChatUserBubble.tsx) 与 [NativeChatUserMessageRow.tsx](../../src/renderer/src/components/native-chat/messages/rows/NativeChatUserMessageRow.tsx) 采用靠右冰蓝柔和 `rounded-2xl` 气泡；[NativeChatWorkingStatus.tsx](../../src/renderer/src/components/native-chat/conversation/turns/NativeChatWorkingStatus.tsx) 改为极简 `Worked for 1m ∨`（箭头在右，无横线与多余图标）。
- **思考行、任务卡片与动词优先文件胶囊**：[NativeChatReasoningRow.tsx](../../src/renderer/src/components/native-chat/messages/reasoning/NativeChatReasoningRow.tsx) 使用淡蓝紫四角星 `✦ 思考了 Ns >`；[NativeChatTaskList.tsx](../../src/renderer/src/components/native-chat/tools/tasks/NativeChatTaskList.tsx) 改为无顶栏纯白浮起 `rounded-2xl` 卡片与绿圈对勾 / 蓝紫粉渐变环中心点 / 灰圈中心点三种状态图标；[NativeChatToolLine.tsx](../../src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx) 与 [NativeChatDiffCard.tsx](../../src/renderer/src/components/native-chat/tools/diffs/NativeChatDiffCard.tsx) 改为「动词在前 + 内置品牌语言图标的柔和文件胶囊在后」。
- **思考折叠块与实时状态**：`NativeChatReasoningRow.tsx` 与 `NativeChatReasoningDisclosure.tsx` 在 Antigravity 会话下移除大脑图标，仅保留简洁的 `思考了 Ns` 与常显折叠箭头，展开后以左侧细竖线引导淡色思考正文；`NativeChatTurnActivityLine.tsx` 在执行期间启用柔和微光状态文案。
- **任务步骤清单卡片**：`NativeChatTaskList.tsx` 在 Antigravity 会话下为内联清单增加顶部标题栏、分数进度计数器（`已完成/总数`）与语义化绿色完成勾选图标。
- **工具调用行、Diff 与命令执行卡片**：`NativeChatToolRun.tsx` 改为无外框的安静折叠行并以左侧细竖线收纳子项；`NativeChatToolLine.tsx` 将命令调用渲染为带 `$` 提示符、退出码标签与可展开输出区的独立命令卡片；`NativeChatDiffCard.tsx` 优化行内边距并改为悬停显示复制按钮。
- **Antigravity 工具参数解析**：在 `src/shared/native-chat/tools/` 补齐 `read_file`、`edit_file`、`write_file`、`run_command`、`grep_search`、`find_by_name`、`list_dir`、`search_web` 分类及 PascalCase 参数键（`Path`、`CommandLine`、`StartLine`、`EndLine`）提取，读取文件自动展示 `文件名:起始行-结束行`，命令卡片直接展示命令行正文而非原始 JSON。
- **Fixture 兼容修复**：为 `NativeChatComposerMascot.tsx` 与 `NativeChatSmoothCaret.tsx` 补充 Vite 开发态全局对象回退解析，确保组件截图工具可在原生 ESM 下稳定渲染。

## 视觉验证

通过组件截图工具 `fixtures-shot.mjs` 以 2x 分辨率同时验证了浅色与深色两套主题下的完整对话回合渲染效果。

### 浅色主题

![Antigravity 一阶段浅色主题效果](./assets/2026-12-07-antigravity-chat-phase1/native-chat__NativeChatAntigravityPhase1--phase1.light.png)

### 深色主题

![Antigravity 一阶段深色主题效果](./assets/2026-12-07-antigravity-chat-phase1/native-chat__NativeChatAntigravityPhase1--phase1.dark.png)

## 验证与本地安装指纹

所有改动文件均已通过格式化、静态检查、打包构建与本机签名校验，并已替换安装到 `/Applications/Tavro.app` 启动运行：

- **代码格式化与检查**：`oxfmt --write` 与 `oxlint` 全部通过（0 warnings, 0 errors）；`tsc --noEmit -p config/tsconfig.tc.web.json` 在所有本次改动文件中 0 类型错误。
- **视觉截图验证**：`node config/scripts/component-fixtures/fixtures-shot.mjs "native-chat/NativeChatAntigravityPhase1:phase1" --theme both --scale 2` 生成 2 张高分截图并人工逐项核验。
- **安装包版本**：`1.4.214-local.1796614013000.ecdc53752371`
- **`app.asar` SHA-256**：`76b8d4033c3ac2a488c3ac4ee0b0f83779b24433b2bbbbc29194004f50dc96b7`
- **签名校验**：`codesign --verify --deep --strict /Applications/Tavro.app` 通过。
