# 子会话顶部栏融合优化报告

日期：2026-12-16
范围：Bot 工作者子会话顶部三条横栏融合为单行 40px 顶栏，兼顾浅色/深色与宽窄窗口
结论：已完成并通过组件夹具与无头浏览器布局验证，尚未做完整 Electron 应用内真实会话复核。

## 1. 一句话结论

进入 Bot 工作者子会话时，通用工具栏、自动关闭倒计时和返回主聊天条已融合为文档流内单行 40px 顶栏，首条任务消息不再被遮挡。顶栏在浅色与深色主题下都有克制层次：左侧淡蓝返回胶囊与低对比提示，中右部淡色生命周期胶囊，右侧竖线与工具图标组。普通非子会话聊天页保持原有工具栏行为。

## 2. 做完了什么

**子会话三层横栏合为一层。** 工作者子会话不再渲染独立的自动关闭横幅和返回条，顶栏位于文档流的 40px 高度内，返回按钮、子会话提示、生命周期胶囊、分隔线和原有工具图标都在同一行。融合后的组件在 `src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.tsx`，子会话识别与旧条抑制逻辑在 `src/renderer/src/components/bots/dispatches/BotStage.tsx`，接通位置在 `src/renderer/src/components/native-chat/NativeChatStructuredSession.tsx` 和 `src/renderer/src/components/native-chat/pane/actions/NativeChatPaneHeader.tsx`。

**层次分明的淡彩与三档状态。** 顶栏底色沿用现有语义 token：极淡冷蓝渐变叠在微弱灰底上，深色使用低饱和透亮面；返回胶囊使用淡蓝边框、浅蓝底和专用可读蓝字，倒计时状态是淡琥珀胶囊，运行中是淡翠绿呼吸点，点击「保持打开」后切为淡紫「已保持打开」胶囊（不再借用思考色 token），其文字与底色均通过新声明的 subsession 语义 token 保持浅色主题 >= 4.5:1、深色同样清晰。状态文案复用既有自动关闭复制逻辑，保持打开与返回回调保留，包括带事项详情时的详情入口；窄窗下隐藏提示与详情图标，并把工具按钮压缩到 28px，所有字号使用标准 `text-2xs`/`text-xs`，焦点环统一为标准不透明 `ring-ring`。生命周期状态为空时不渲染孤立分隔线。样式在 `src/renderer/src/components/bots/dispatches/bot-subsession-header.css`、`src/renderer/src/assets/main.css` 与 `src/renderer/src/components/terminal-pane/worker-lifetime/worker-auto-close-banner.tsx`，新增中英文文案在 `src/renderer/src/i18n/locales/zh.json` 和 `en.json`。

**普通聊天页不受影响。** 非子会话仍走原 `.pane-title-bar` 工具栏，以及原有的自动关闭横幅和 Bot 首页派发条；仅当识别为 Bot 子会话且不是 Bot 主聊天时，才换成融合顶栏并隐藏独立横幅与返回条。新增夹具在 `src/renderer/src/components/bots/dispatches/BotSubsessionHeader.fixture.tsx`，单测在 `src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx`。

## 3. 没做完什么

**未在完整 Electron 应用中拍真实会话截图。** 本次验证来自组件夹具加无头 Chromium，证明组件结构、尺寸、文本、主题 token 与布局约束；真实应用里的 Bot 派发数据和完整窗口环境需要打开一个工作者子会话做最终目视复核，这需要用户在本机应用内操作，当前隔离工作区没有运行完整应用会话。

**全量 `check:changed` 门禁仍有既有失败。** 当前分支上该门禁报告 12 项与本改动无关的失败，涉及其它目录的既有问题（例如本地化提取与目录校验、导入边界、部分 ratchet）；本任务改动文件的格式、oxlint、Web 类型检查和设计系统 lint 均通过，相关 Vitest 14 项全部通过。

## 4. 证据

### 测试

相关 Vitest 4 个文件共 15 项全部通过，其中新增 6 项覆盖融合顶栏渲染、旧横幅抑制、保持打开、返回主聊天与详情入口、状态为空隐藏分隔线、普通非子会话工具栏保持原样。Web 类型检查退出码 0，改动文件 `oxfmt --check` 通过、`oxlint --deny-warnings` 通过，新增文件设计系统 lint 退出码 0。完整命令和输出摘要见 `docs/reports/assets/2026-12-16-subsession-unified-header/verification.txt`。

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx \
  src/renderer/src/components/terminal-pane/worker-lifetime/worker-auto-close-banner.test.tsx \
  src/renderer/src/components/bots/dispatches/bot-dispatches-interaction.test.tsx \
  src/renderer/src/components/bots/dispatches/bot-dispatch-copy.test.ts --maxWorkers=2
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json --checkers=4
```

### 无头浏览器布局断言

组件夹具在 1280px、560px、480px 和浅色/深色、关闭倒计时/运行中/保持打开状态下生成了 14 张截图，夹具内断言全部通过。实测顶栏高度均为 40px，顶栏底边与首条消息顶边重合（均为 57px，即 0 遮挡），返回按钮、提示、胶囊、分隔线与 5 个工具图标均未重叠，场景和顶栏均无横向溢出。渲染后的文字对比度实测显示，浅色主题返回胶囊 5.58:1、已保持打开胶囊 5.77:1，深色主题两者分别为 5.77:1 与 6.40:1，均高于 4.5:1。逐项测量数据在 `docs/reports/assets/2026-12-16-subsession-unified-header/layout-measurements.json` 和 `contrast-check.json`。

浅色宽窗 1280px：

![浅色宽窗倒计时状态](assets/2026-12-16-subsession-unified-header/bots__dispatches__BotSubsessionHeader--wideClosing.light.png)

深色宽窗 1280px：

![深色宽窗倒计时状态](assets/2026-12-16-subsession-unified-header/bots__dispatches__BotSubsessionHeader--wideClosing.dark.png)

浅色窄窗 480px：

![浅色窄窗 480px 倒计时状态](assets/2026-12-16-subsession-unified-header/bots__dispatches__BotSubsessionHeader--narrow480Closing.light.png)

深色窄窗 480px 运行中：

![深色窄窗 480px 运行中状态](assets/2026-12-16-subsession-unified-header/bots__dispatches__BotSubsessionHeader--narrow480Running.dark.png)

深色宽窗保持打开：

![深色宽窗已保持打开状态](assets/2026-12-16-subsession-unified-header/bots__dispatches__BotSubsessionHeader--wideKept.dark.png)

其余截图位于 `docs/reports/assets/2026-12-16-subsession-unified-header/`，覆盖 560px、480px 与三种状态的其余明暗组合。

## 6. 怎么自己复核

先确保使用仓库工具链的 Node 24 与 pnpm 12.18.0，并在本工作树安装依赖和构建工作区包，然后执行：

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/workspace-package-build/build-workspace-packages.mjs
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.test.tsx \
  src/renderer/src/components/terminal-pane/worker-lifetime/worker-auto-close-banner.test.tsx \
  src/renderer/src/components/bots/dispatches/bot-dispatches-interaction.test.tsx \
  src/renderer/src/components/bots/dispatches/bot-dispatch-copy.test.ts --maxWorkers=2
node config/scripts/component-fixtures/fixtures-shot.mjs 'bots/dispatches/BotSubsessionHeader:*' \
  --theme both --out docs/reports/assets/2026-12-16-subsession-unified-header
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

## 7. 参考

- 呈现规范：`docs/reporting.md`
- 设计规范与色彩 token：`docs/STYLEGUIDE.md`、`src/renderer/src/assets/main.css`
- 相关实现：`src/renderer/src/components/bots/dispatches/BotSubsessionUnifiedHeader.tsx`、`src/renderer/src/components/bots/dispatches/BotStage.tsx`、`src/renderer/src/components/native-chat/pane/actions/NativeChatPaneHeader.tsx`
