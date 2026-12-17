# 输入框底部微指标行修复报告

日期：2026-12-17
范围：输入框底部微指标行（设备名、文件夹/分支项及对应单测与夹具）
结论：改动与加固已完成并在本地分支提交，未推送、未打包；相关测试、类型检查、格式、lint 与运行时文案目录校验均通过。

## 1. 一句话结论

宽屏下设备名称现在会完整显示，只有窗口很窄时才截断并保留完整提示。Git 工作区与普通文件夹都只显示一个简洁名称，悬浮时通过唯一的 Tooltip 看到完整路径，Git 工作区还会看到分支名，不再出现原生 `title` 与 Tooltip 的双提示。右侧缓存、速率和上下文指标以及整行紧凑高度样式保持原样。

## 2. 做完了什么

**设备名称自适应完整显示。** 去掉了主机名容器上 160px 的固定宽度上限和窄屏隐藏，改由可用空间决定宽度。宽窗里 `DragonFly的MacBook Pro` 完整显示，300px 窄夹具下才截断，`title` 与提示仍保留完整名称。修改在 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`。

**文件夹名与分支名合并为单个名称。** 该行不再同时渲染文件夹按钮和分支按钮或分支选择器。Git 工作区与普通文件夹都显示文件夹名，悬浮时由 Radix Tooltip 显示完整路径，Git 工作区同时显示分支名，普通文件夹只显示路径；按钮不再设置原生 `title`，避免双弹窗。点击这个名称在路径存在时复制路径，没有路径的 detached commit 会复制提交哈希而不是显示文案。修改在 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`。

**清理失效代码与文案。** 删除了不再被引用的 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerBranchPicker.tsx`，移除了微指标行已不消费的 `isWorking` 属性及其在 `src/renderer/src/components/native-chat/composer/NativeChatComposerPane.tsx` 中的传参。11 个桌面语种目录都删掉了不再引用的 `copyIdentity` 与 `turnWorking` 键，并以生成器同步了 `src/renderer/src/i18n/en-runtime-required.json`。

**测试与组件夹具。** 更新了 `src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx`，覆盖宽屏设备名无固定截断上限、Git 工作区只渲染一个名称且不渲染分支按钮、悬浮 Tooltip 包含路径与分支名、无原生 title、普通文件夹仅显示文件夹名和路径、无路径 detached commit 复制提交哈希。更新了同目录的 `NativeChatComposerWorkspace.fixture.tsx`，新增 `DragonFly的MacBook Pro` 的 Git、文件夹和窄窗夹具，并新增无头几何验证脚本 `config/scripts/component-fixtures/verify-composer-footer-metrics-strip.mjs`。

## 3. 没做完什么

**真实 Electron 窗口人工验收。** 本次按要求不启动应用、不打包、不修改 `/Applications/Tavro.app`，因此只用单元测试和无头 Chromium 夹具验证了渲染与几何。需要人工确认时，可在后续启动开发版应用查看。

**该行的分支切换下拉入口已随合并移除。** 原 Git 工作区的分支控件带有切换分支下拉，现在单名称项点击仍复制路径，分支名仅在悬浮提示中显示。如果希望保留切换分支能力，需要确认是否把单名称项改成菜单触发器。

## 4. 证据

### 测试

相关 Vitest 共 2 个测试文件、8 项全部通过，耗时 4.27 秒，覆盖微指标行单名称、设备名自适应、悬浮 Tooltip、普通文件夹、无路径 detached commit 复制提交哈希、上下文圆环、紧凑行类和复制路径。日志保存在 `docs/reports/assets/2026-12-17-fix-composer-footer-metrics-strip/vitest.txt`。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.layout.test.tsx
```

项目 Web 类型检查退出码为 0，日志保存在 `docs/reports/assets/2026-12-17-fix-composer-footer-metrics-strip/typecheck.txt`。5 个改动源文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`，日志保存在 `docs/reports/assets/2026-12-17-fix-composer-footer-metrics-strip/format-lint.txt`。英文运行时必需目录校验通过，`en-runtime-required.json` 覆盖 `en.json` 3088 项并已同步，日志保存在 `docs/reports/assets/2026-12-17-fix-composer-footer-metrics-strip/localization-runtime.txt`。本机 `pnpm` 包装脚本报 ENOEXEC，因此类型检查直接使用仓库的 Node 入口。全量本地化目录检查仍报既有复用键文案告警，与本次删除的键无关。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs \
  --project=config/tsconfig.tc.web.json
```

### 无头几何断言与截图

在 1320×760 无头 Chromium 中渲染真实生产组件夹具，浅色和深色各验证 Git 工作区、普通文件夹与 300px 窄窗三次。常规宽度下 `DragonFly的MacBook Pro` 的 `scrollWidth` 与 `clientWidth` 均为 142，无省略号；窄窗下 `scrollWidth` 142、`clientWidth` 113，发生截断且 `title` 仍为完整名称。Git 工作区只渲染 1 个名称控件，控件没有原生 `title`，`main` 不作为独立文字渲染，保持悬浮的 Tooltip 文本包含 `/preview/Tavro` 与 `main`。微指标行仍使用 `workspace-bottom-row`，上下内边距为 0，行高与最小高度一致；夹具默认字号缩放下该规则计算为 25.7px。

几何记录在 `docs/reports/assets/2026-12-17-fix-composer-footer-metrics-strip/geometry.json`，复验脚本为 `config/scripts/component-fixtures/verify-composer-footer-metrics-strip.mjs`。截图来自组件夹具离屏渲染，只证明这些夹具状态下的外观与几何，不代表完整 Electron 应用的所有状态。

![浅色 Git 工作区](assets/2026-12-17-fix-composer-footer-metrics-strip/light.png)

![深色 Git 工作区](assets/2026-12-17-fix-composer-footer-metrics-strip/dark.png)

![浅色悬浮提示](assets/2026-12-17-fix-composer-footer-metrics-strip/light-hover.png)

![深色悬浮提示](assets/2026-12-17-fix-composer-footer-metrics-strip/dark-hover.png)

## 5. 怎么自己复核

在仓库根目录执行，需要 Node 24 和可用依赖。以下命令会启动并关闭本地组件夹具服务和无头 Chrome。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx \
  src/renderer/src/components/native-chat/composer/editor/NativeChatComposerField.layout.test.tsx
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs \
  --project=config/tsconfig.tc.web.json
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
node config/scripts/component-fixtures/verify-composer-footer-metrics-strip.mjs
```

## 6. 参考

- 修改文件：`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.tsx`、`src/renderer/src/components/native-chat/composer/NativeChatComposerPane.tsx`、`src/renderer/src/i18n/locales/*.json`、`src/renderer/src/i18n/en-runtime-required.json`
- 删除文件：`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerBranchPicker.tsx`
- 单测：`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.test.tsx`
- 夹具：`src/renderer/src/components/native-chat/composer/controls/NativeChatComposerWorkspace.fixture.tsx`
- 几何复验脚本：`config/scripts/component-fixtures/verify-composer-footer-metrics-strip.mjs`
- 呈现规范：`docs/reporting.md`

---

改动已在隔离分支本地提交，未推送、未打包，未修改 `/Applications/Tavro.app`。
