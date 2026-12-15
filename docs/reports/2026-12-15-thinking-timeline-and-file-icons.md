# 模型思考过程与工具调用链 UI 美化报告

日期：2026-12-15
范围：原生聊天消息、工具调用运行态与共享文件语言图标
结论：已完成并通过类型检查、格式、lint 与定向单测，代码在本地分支提交，尚未 push 或打包。

## 1. 一句话结论

Claude、GPT 和 DeepSeek 共用思考时间轴与工具微标，通过小图标、细线和状态文字区分。Gemini 与 Antigravity 保留原样。完成后动效停止，工具摘要自动收拢，点开仍可查看每一步和文件语言图标。

## 2. 做完了什么

**过程旁白与最终回答形成层级。** 中间过程消息和思考行改用较小的次级字号与柔和文字色，左侧用细竖线和步骤节点串成时间轴；最终回答保持原字号和高对比度。主要落在 `src/renderer/src/components/native-chat/messages/rows/NativeChatAssistantMessageRow.tsx`、`src/renderer/src/components/native-chat/messages/reasoning/` 以及 `src/renderer/src/assets/main.css`。

**按提供商区分思考过程。** 运行时只有小图标、细线、节点和标题微光使用强调色。工具类别、文件语言图标和回答正文沿用原样。下表依次列出浅色与深色主题的强调色。

| 会话                | 图标及运行效果       | 强调色                | 运行中 / 完成        |
| ------------------- | -------------------- | --------------------- | -------------------- |
| Claude              | 八芒星柔和呼吸       | `#C15F3C` / `#E08A6B` | Thinking / Thought   |
| GPT、Codex          | 几何环慢旋           | `#18181B` / `#E4E4E7` | Working / Worked     |
| DeepSeek            | 鲸弧轻脉冲           | `#4D6BFE` / `#7B93FF` | Reasoning / Reasoned |
| Gemini、Antigravity | 原四角星芒与完成勾选 | 原配色                | 原有各行文案         |
| 其他                | 虚线圆环             | 中性灰                | 沿用通用文案         |

结构化聊天读取当前模型选项，终端聊天读取已上报的模型。Gemini 与 Antigravity 客户端固定沿用原样。其余会话优先识别消息记录的模型，结合提供商、会话模型和客户端归类。Claude CLI 调用 `deepseek-flash` 时显示 DeepSeek，只有网关别名时沿用会话分类。没有可识别的来源时显示中性灰。

**顶部汇总与完成收拢。** 步数、分类微标和耗时沿用原有计算。具体活动、停止提示、失败和中断标志优先显示。完成后动效停止，展开状态按运行标识记忆。开启减少动态效果时，运行中的图标、标题与节点也保持静止。

**按类别分色的工具微标与明细行。** 去掉了占满整行的灰框白条，改为无边框紧凑行并支持悬停底色；读取、编辑、命令、搜索/列目录按低饱和配色显示微图标和计数，失败次数以淡红胶囊展示。展开明细行展示操作微图标、动作标签、等宽路径或命令，以及右侧耗时、diff 增减和退出码徽标。相关实现位于 `src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx`、`src/renderer/src/components/native-chat/tools/runs/NativeChatToolRunCategoryChips.tsx` 和 `src/renderer/src/components/native-chat/tools/diffs/NativeChatDiffCard.tsx`。

**共享代码文件语言图标。** 在共享文件图标模块补齐了 TypeScript、JavaScript、Python、Go、Rust、Java、Kotlin、Swift、Ruby、PHP、C#、C/C++、SQL、Shell、JSON、YAML、TOML、Markdown、CSS、HTML、Vue 的解析与图标，未知扩展名回退到现有通用文件图标；Antigravity 文件图标组件改为复用同一套实现。解析在 `src/renderer/src/lib/file-icons/file-language.ts`，图标在 `src/renderer/src/components/icons/FileLanguageIcon.tsx`。

**兼容性与性能保持。** 保留原有工具合并、增量折叠、虚拟窗口、审批与提问行、失败重试、点击打开文件等交互路径；新增的分类汇总为单次线性遍历并按块数组缓存，未在渲染热路径引入重复全量计算。新增文案已同步到中英文目录与英文运行期目录。

**独立审查 P2 加固。** 工具行改用完整文件路径时保留原本的 Read 行号范围后缀；运行从进行中转为结束时，如果存在 diff 定位或显式展开信号，就不强制覆盖已展开状态；折叠通过项时，活跃步骤节点按全量行中真正 running 的工具行匹配，而不是取可见行末行。相关实现位于 `src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx`、`src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.ts`、`src/renderer/src/components/native-chat/tools/runs/native-chat-tool-run-active-row.ts` 与 `src/renderer/src/components/native-chat/tools/runs/NativeChatToolRunMemberList.tsx`。

## 3. 范围与边界

任务要求的原生聊天渲染、文件语言图标、定向测试与报告均已完成。按任务红线，没有修改侧边栏、顶栏、Bot 面板结构、Rust 后端和 `/Applications/Tavro.app`；没有 push，也没有重新打包或覆盖本机安装版。

仓库增量检查仍有跨模块问题，涉及登录、启动布局、计时器、主进程阻塞调用、导入边界和本地化等。详见 [OT 完成记录](../milestones/OT-desktop.md#thinking-styles-20261215)。本次没有修改无关模块或放宽基线。

## 4. 证据

### 测试

本次复跑此前 64 项用例，另有 25 项提供商解析和渲染测试，共 14 个文件、89 项全部通过。覆盖 Claude CLI 转接、模型切换、未知来源、Gemini 外观、状态切换和耗时文案，也覆盖长工具链增量折叠、流式行复用与 16 毫秒合批。测试验证了这些行为约束，没有测量整机帧率。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 ./node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.test.tsx \
  src/shared/native-chat/tools/native-chat-tool-run-categories.test.ts \
  src/renderer/src/lib/file-icons/file-language.test.ts \
  src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/use-native-chat-work-run.performance.test.tsx \
  src/renderer/src/components/native-chat/messages/reasoning/NativeChatReasoningRow.performance.test.tsx \
  src/shared/native-chat/tools/native-chat-tool-fold.test.ts \
  src/shared/native-chat/tools/native-chat-tool-fold.performance.test.ts \
  src/shared/native-chat/transcript/folding/native-chat-fold-units.test.ts \
  src/shared/native-chat/transcript/folding/native-chat-turn-fold.test.ts \
  src/renderer/src/components/native-chat/conversation/slots/native-chat-transcript-streamed-slots.performance.test.ts \
  src/renderer/src/components/native-chat/conversation/projection/native-chat-message-list-reuse.test.ts \
  src/renderer/src/components/native-chat/conversation/projection/native-chat-projection-input-batch.test.ts
```

本次提供商样式的 Web 类型、格式与 lint 检查通过，lint 无警告、无错误。在该提交上可复核改动文件。

```sh
npm run tc:web
npx oxfmt --check $(git diff --name-only HEAD^ HEAD -- src/renderer/src)
npx oxlint --deny-warnings $(git diff --name-only HEAD^ HEAD -- 'src/renderer/src/*.ts' 'src/renderer/src/*.tsx')
```

### 截图

以下截图由组件 fixture 在无头浏览器中离屏渲染，用于验证浅色与深色主题下的视觉层级、时间轴、分类微标、收拢态和语言图标。截图只证明组件外观，不证明 Electron 真实面板内的点击流转；交互与状态切换由上面的组件测试和状态 hook 测试证明。

**提供商对照。** 左列为运行中，右列为已完成。无头 Chromium 在 1280 × 900 视口中渲染 760 像素宽的夹具。五类样式、两种主题、两种状态和两种动效偏好共 40 组，均通过动画与标题溢出检查。

![浅色主题的五种提供商时间轴](assets/2026-12-15-thinking-timeline-and-file-icons/provider-timelines-light.png)

![深色主题的五种提供商时间轴](assets/2026-12-15-thinking-timeline-and-file-icons/provider-timelines-dark.png)

重新渲染 Antigravity 原夹具，与下方两张语言图标基线图逐像素比较。浅深色的推理行与实时活动行共四个区域均为 0 像素差异。以下保留首次交付的完整时间轴与文件图标截图。

运行中、浅色主题：

![运行中的思考与工具调用时间轴](assets/2026-12-15-thinking-timeline-and-file-icons/working-turn-light.png)

运行中、深色主题：

![深色主题下的思考与工具调用时间轴](assets/2026-12-15-thinking-timeline-and-file-icons/working-turn-dark.png)

完成后自动收拢、浅色主题：

![完成后自动收拢的摘要行](assets/2026-12-15-thinking-timeline-and-file-icons/settled-collapsed-light.png)

工具明细与代码文件语言图标、浅色主题：

![带语言图标的工具明细](assets/2026-12-15-thinking-timeline-and-file-icons/language-icons-light.png)

工具明细与代码文件语言图标、深色主题：

![深色主题下的带语言图标工具明细](assets/2026-12-15-thinking-timeline-and-file-icons/language-icons-dark.png)

## 5. 怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/ui-thinking-timeline-polish` 下，先确认已安装依赖，再执行：

```sh
npm run tc:web
./node_modules/.bin/oxfmt --check \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx \
  src/renderer/src/lib/file-icons/file-language.ts
./node_modules/.bin/oxlint --deny-warnings \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.tsx \
  src/renderer/src/components/native-chat/tools/lines/NativeChatToolLine.tsx \
  src/renderer/src/lib/file-icons/file-language.ts
./node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2 \
  src/shared/native-chat/tools/native-chat-tool-run-categories.test.ts \
  src/renderer/src/lib/file-icons/file-language.test.ts \
  src/renderer/src/components/native-chat/tools/runs/use-native-chat-tool-run-disclosure.test.tsx \
  src/renderer/src/components/native-chat/tools/runs/NativeChatToolRun.test.tsx
```

如需重新查看视觉 fixture，可执行（时间轴与收拢态来自 `NativeChatProcessTimeline`，语言图标明细来自 `NativeChatAntigravityPhase1`）：

```sh
node config/scripts/component-fixtures/fixtures-shot.mjs \
  'native-chat/messages/rows/NativeChatProcessTimeline:*' --theme both
node config/scripts/component-fixtures/fixtures-shot.mjs \
  'native-chat/NativeChatAntigravityPhase1:*' --theme both
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

## 6. 参考

本次提供商分类的实现与验证可从以下入口复核。

- [OT 完成记录](../milestones/OT-desktop.md#thinking-styles-20261215)
- [提供商解析与状态文案](../../src/renderer/src/components/native-chat/messages/reasoning/native-chat-thinking-style.ts)
- [时间轴小图标](../../src/renderer/src/components/native-chat/messages/reasoning/NativeChatThinkingGlyph.tsx)
- 提供商参考草图（只读）为 `provider-thinking-styles-v1.html`。
- 设计草图（只读）：`/Users/dragonfly/Library/Application Support/Tavro/chat-scratch/9d8d22022419219c7d49f517401b9cef/gpt-thinking-ui-redesign-v2.html`
- 原生聊天样式约定：`docs/styleguide/native-chat.md` 与 `docs/STYLEGUIDE.md`
- 呈现规范：`docs/reporting.md`
- 核心改动文件：`src/renderer/src/components/native-chat/tools/runs/`、`src/renderer/src/components/native-chat/tools/lines/`、`src/renderer/src/components/native-chat/tools/diffs/NativeChatDiffCard.tsx`、`src/renderer/src/components/native-chat/messages/`、`src/renderer/src/lib/file-icons/file-language.ts`、`src/renderer/src/components/icons/FileLanguageIcon.tsx`、`src/renderer/src/assets/main.css`

本次改动已提交到当前工作区分支 `cDragonFly69/ui-thinking-timeline-polish`，未 push、未打包。
