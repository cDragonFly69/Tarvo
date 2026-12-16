# 模型选择弹窗单行列表修复报告

日期：2026-12-16
分支：`cDragonFly69/fix-model-picker-single-line-rows`
范围：聊天底部模型选择弹窗及共享的 `ModelPickerItem` 模型列表项
结论：原始模型 ID 副标题已移除，每个模型行只显示单行名称、能力标签与选中标记，行高统一为 36px；相关测试、类型检查、格式、lint 与无头 Chromium 几何检查全部通过。仅本地提交，未推送、未打包、未触碰 `/Applications/Tavro.app`。

## 1. 一句话结论

模型选择弹窗里的模型行已全部压缩为单行：有独立显示名和没有独立显示名的模型高度一致，不再出现第二行灰色等宽模型 ID。原始模型 ID 仍保留在原生 `title` 悬浮提示中，按原始 ID 搜索依旧可以命中对应模型。

## 2. 做完了什么

**移除了模型名称下方的原始 ID 副标题。** `ModelPickerItem` 不再渲染 `[data-model-id]` 第二行，品牌浏览行与调色板行都只保留左侧图标、单行截断名称、右侧能力标签和选中标记；原始模型 ID 与显示名不同时挂到名称的 `title` 属性上，同时移除了已无用的 `subtitle` 参数。改动落在 `src/renderer/src/components/ui/model-picker.tsx` 与 `NativeChatModelCombobox.tsx`。

**统一了单行高度与窄宽截断。** 模型行改为垂直居中 `items-center`，名称使用 `min-w-0 flex-1 truncate` 单行省略，右侧能力徽标和选中标记保持 `shrink-0`，不会换行或挤压行高；CLI 更新提示行的模型名也改为单行截断。改动落在 `model-picker.tsx` 与 `NativeChatModelNeedsCliUpdateRow.tsx`。

**保持原始模型 ID 搜索并补齐验证。** 搜索过滤仍使用 `value` 与 `keywords` 中的原始模型 ID，输入 `gpt-5.6-terra` 仍能命中 `GPT-5.6 Terra`。新增了 Vitest 单行与搜索用例、包含同名/异名/超长名称的组件夹具，以及无头 Chromium 几何校验脚本 `config/scripts/component-fixtures/verify-model-picker-single-line.mjs`。本次未改动 Zustand 或 `useSyncExternalStore` selector。

## 3. 没做完什么

**没有推送、打包或替换系统应用。** 按任务要求只在当前隔离分支做本地提交，未执行 `git push`、打包或修改 `/Applications/Tavro.app`。

**没有在真实 Electron 窗口内做端到端点击。** 验证通过 Vitest 组件挂载、夹具截图与无头 Chromium DOM 几何测量完成，未启动完整桌面应用，因此不覆盖真实账号目录加载链路；本次改动仅涉及列表展示。

## 4. 证据

### 测试与门禁

4 个相关测试文件共 9 项用例通过；改动文件 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出码 0。`npm run tc:web` 因本机 pnpm shim 报 `ENOEXEC` 无法启动，改为直接运行类型检查 runner（`--project=config/tsconfig.tc.web.json`）退出码 0；同时直接执行 `tsc -p config/tsconfig.web.json --noEmit` 确认改动文件没有类型错误（该直跑方式存在与本改动无关的 `TS6307` 项目包含提示）。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.layout.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.single-line.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPickers.native-sync.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatPickerTrigger.test.tsx \
  --maxWorkers=2
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
./node_modules/.bin/oxfmt --check <改动文件>
./node_modules/.bin/oxlint --deny-warnings <改动文件>
```

### 几何检查

无头 Chromium 在 360px 窄视口下分别渲染浅色与深色夹具，4 行模型高度全部为 36px，最大偏差 0px（要求 ≤ 1px）；`[data-model-id]` 数量为 0；`GPT-5.6 Terra` 与 `gpt-5.6-sol` 的 `title` 分别为对应原始模型 ID；超长模型名发生省略且右侧能力标签未溢出、未重叠；输入 `gpt-5.6-terra` 后可见结果只剩 `GPT-5.6 Terra`。完整数据见 [geometry-check.json](assets/2026-12-16-fix-model-picker-single-line-rows/geometry-check.json)。

![浅色单行模型列表](assets/2026-12-16-fix-model-picker-single-line-rows/native-chat__session__options__controls__NativeChatModelReference--singleLineRows.light.png)

![深色单行模型列表](assets/2026-12-16-fix-model-picker-single-line-rows/native-chat__session__options__controls__NativeChatModelReference--singleLineRows.dark.png)

窄视口下长模型名截断且能力标签保持完整：

![浅色窄视口截断](assets/2026-12-16-fix-model-picker-single-line-rows/singleLineRows-narrow-light.png)

![深色窄视口截断](assets/2026-12-16-fix-model-picker-single-line-rows/singleLineRows-narrow-dark.png)

## 5. 怎么自己复核

在仓库根目录执行：

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.layout.test.tsx \
  src/renderer/src/components/native-chat/session/options/controls/NativeChatModelRoutePicker.single-line.test.tsx --maxWorkers=2
node config/scripts/component-fixtures/verify-model-picker-single-line.mjs
node config/scripts/component-fixtures/fixtures-shot.mjs \
  'native-chat/session/options/controls/NativeChatModelReference:singleLineRows' --theme both
```

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 组件夹具说明：`docs/agents-md-refs/component-fixtures.md`
- 证据目录：`docs/reports/assets/2026-12-16-fix-model-picker-single-line-rows/`
