# Bot 设置「API 提供商与模型」三栏弹窗挤压修复报告

日期：2026-12-21
范围：Bot 设置 → 智能体 → 「API 提供商与模型」三栏选择器弹窗及其复用组件
结论：已修复并通过本地门禁验证，当前位于隔离分支本地提交，尚未推送、未打包、未覆盖安装

## 1. 一句话结论

Bot 设置里的三栏选择器现在以桌面可用的宽度向左展开，厂商导航能完整显示 OpenAI、Claude、DeepSeek 等名称，账号卡片第一行只留账号名和类型标签，`PLUS` 等徽章与 `5h`/`7d` 额度圆环不再挤占账号名。左列、中列和弹窗宽度都有视口钳位，窄屏堆叠路径保持可用。尚未在真实 Electron 安装包中做肉眼验收，按任务约束留待独立只读审查后统一合入与打包。

## 2. 做完了什么

**弹窗向左展开且不溢出视口。** Bot 设置弹窗宽度从 760px 提升到 960px 上限，并保留 `calc(100vw - 24px)` 宽度与最大宽度钳位，右侧对齐触发按钮时向左自然展开。改动在 `src/renderer/src/components/bots/BotApiModelPicker.tsx`。

**左列完整显示厂商名称。** 厂商导航加宽到 104px，并去除按钮尺寸变体附带的图标侧额外内边距；厂商短名不再使用省略号截断。改动在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx`。

**中列账号行不再挤压名称。** 中列改为 `clamp(288px, 40vw, 420px)` 的自适应宽度，账号卡片首行只保留完整账号名和 `默认`/`订阅`/`中转` 类型标签；`PLUS` 等级徽章移到第二行状态与模型数区域，额度圆环固定在卡片右侧并垂直居中。改动在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx` 与 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx`。

**防回归记录与测试。** 在 `docs/bug-checklist.md` 末尾补充 BUG-062，记录现象、根因、修复、回归测试和重构注意事项。选择器布局测试更新了宽度与结构断言，并新增带 `PLUS` 徽章和双额度圆环的账号行用例。

## 3. 没做完什么

**未做真实安装包肉眼验收。** 任务禁止在当前分支推送、打包或覆盖 `/Applications/Tavro.app`，因此本轮只验证了组件测试、类型检查与静态检查，未打开真实 Electron 应用截图。需要独立只读审查通过并统一合入打包后，由主人在 Bot 设置中实际查看一次。

## 4. 证据

### 测试与门禁

在隔离工作树运行了相关验证，均在 2026-12-21 完成。定向选择器测试 7 项通过；控件目录全量 19 个测试文件 83 项通过；`workbench-render-smoke.test.tsx` 4 项通过；`tc:web` 退出码 0；改动文件 `oxlint --deny-warnings` 与 `oxfmt --check` 均退出码 0。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.layout.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.single-line.test.tsx \
  --maxWorkers=2

node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/session/options/controls --maxWorkers=2

node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2

node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs \
  --project=config/tsconfig.tc.web.json

node node_modules/oxlint/bin/oxlint --deny-warnings \
  src/renderer/src/components/bots/BotApiModelPicker.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.layout.test.tsx

node node_modules/oxfmt/bin/oxfmt --check \
  src/renderer/src/components/bots/BotApiModelPicker.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.layout.test.tsx
```

测试断言覆盖：弹窗与中列的响应式宽度类、左列 104px 宽度与厂商标签不截断、账号名保留 `min-w-0 flex-1 truncate` 与完整 `title`、徽章和额度圆环不在首行结构内。

## 5. 怎么自己复核

在工作树根目录准备依赖后，按上面的命令运行测试与检查即可。若需要直接查看组件夹具，可运行以下命令后手动检查弹窗布局：

```sh
node config/scripts/component-fixtures/fixtures-shot.mjs bots/BotApiModelPicker:catalogStress --theme both
```

## 6. 参考

- 样式规范：`docs/STYLEGUIDE.md`
- 呈现规范：`docs/reporting.md`
- 防回归记录：`docs/bug-checklist.md` 的 BUG-062
- 源码位置：`src/renderer/src/components/bots/BotApiModelPicker.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRouteSidebar.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx`

---

提交留在分支 `cDragonFly69/fix-bot-settings-provider-popover` 的本地提交，未推送，未打包，未改动 `/Applications/Tavro.app`。
