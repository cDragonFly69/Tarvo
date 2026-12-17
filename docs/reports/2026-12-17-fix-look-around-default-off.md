# Bot 巡视默认关闭与额度提示修复报告

日期：2026-12-17
范围：Bot「巡视（Look around）」默认值、调度器行为、设置页提示文案、回归测试与 BUG-053 登记
结论：巡视现在默认关闭，只有用户手动开启后才会按计划运行；相关校验已通过，改动已在本地分支提交。

## 1. 一句话结论

新建 Bot 和从未保存过巡视设置的既有 Claude/Codex Bot 现在都默认不巡视，后台不会再自动起会话消耗额度。用户在 Bot 设置的开关里显式开启后，巡视仍按既有频率与工作日设置运行，并且开关附近会先看到默认关闭与后台额度消耗的提示。相关单测、类型检查、格式、lint 与英文运行时目录校验已经通过，改动留在了本地分支。

## 2. 做完了什么

**默认关闭成为唯一缺省。** 新建 Bot 以及没有 `lookAround` 字段的既有 Bot 现在都读取到关闭状态，调度器 tick 不会为它们读取会话或启动巡视，Up next、Look now 与设置页也按关闭展示。用户显式打开开关后，巡视仍按原计划运行；`patchLookAround` 在从关到开时记录当前时间作为 `since`，因此不会补跑开启之前的槽位。改动在 `src/shared/bots/bot-look-around.ts` 与 `src/shared/bot-types.ts`。

**设置页说明默认状态和额度消耗。** 在 `src/renderer/src/components/settings/bots/BotLookAroundSection.tsx` 的巡视开关下方新增一行常驻提示，说明巡视默认关闭，开启后会按计划在后台运行并消耗对应 Agent 套餐额度。英文与全部 11 个桌面语种目录都补齐了 `settings.bots.lookAround.optInHint`，并执行了 `en-runtime-required.json` 的同步与校验命令。

**回归测试与缺陷登记。** 新增共享默认值与 `since` 测试、调度器 opt-in 测试，以及设置页开关和提示渲染测试；在 `docs/bug-checklist.md` 中登记 BUG-053，记录根因、修复、回归测试和上游合入防回退注意事项。本次没有改动任何 Zustand 或 `useSyncExternalStore` selector，沿用既有稳定快照，没有新增 `React #185` 风险。

## 3. 没做完什么

**真实应用窗口的截图验收没有做。** 任务要求不打包、不修改 `/Applications/Tavro.app`，本次只用组件单测验证了开关和提示文案的渲染，没有启动 Electron 窗口或截图。需要目视确认时，可以在开发模式打开 Bot 设置页的 Look around 页面查看，或后续补充组件夹具截图。

## 4. 证据

### 测试

新增的 3 个 Vitest 测试文件共 6 项全部通过，耗时 5.42 秒。共享测试覆盖默认关闭与显式开启记录 `since`；主进程测试覆盖缺省 Bot 不触发调度以及显式开启 Bot 在到期槽位正常启动；渲染测试覆盖默认关闭的开关与提示文案，以及显式开启后提示仍然显示。日志在 `docs/reports/assets/2026-12-17-fix-look-around-default-off/vitest.txt`。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/shared/bots/bot-look-around.test.ts \
  src/main/bots/bot-look-around-runner.test.ts \
  src/renderer/src/components/settings/bots/BotLookAroundSection.test.tsx
```

### 类型检查、格式与 lint

Node 类型检查（`config/tsconfig.node.json`）与 Web 类型检查（`config/tsconfig.tc.web.json`）退出码均为 0，日志分别在 `docs/reports/assets/2026-12-17-fix-look-around-default-off/typecheck-node.txt` 与 `docs/reports/assets/2026-12-17-fix-look-around-default-off/typecheck-web.txt`。6 个改动源文件与 11 个桌面语种 JSON 通过 `oxfmt --check`，6 个改动源文件通过 `oxlint --deny-warnings`，日志在 `docs/reports/assets/2026-12-17-fix-look-around-default-off/format-lint.txt`。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node_modules/.bin/oxfmt --check ...
node_modules/.bin/oxlint --deny-warnings ...
```

### 文案目录

运行时英文目录校验通过，`en-runtime-required.json` 覆盖 `en.json` 的 3094/26340 项，日志在 `docs/reports/assets/2026-12-17-fix-look-around-default-off/localization-runtime.txt`。同步命令已执行；新提示键在源码中的默认值与 `en.json` 文本一致，生成器不需要把它额外保留在启动包中，因此该文件本身没有差异。11 个桌面语种目录均包含带 `{{agent}}` 插值的 `optInHint`，检查记录在 `docs/reports/assets/2026-12-17-fix-look-around-default-off/localization-locales.txt`。全量 `verify-localization-catalog.mjs` 仍报告与本改动无关的既有复用键告警（`appRail.updates.availableHint`、`sidebar.cardSlot.needsYou`、`bots.chats.unread`、`t3Usage.openOverview`）。

## 5. 怎么自己复核

在仓库根目录执行，需要 Node 24 与已安装的依赖。

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/shared/bots/bot-look-around.test.ts \
  src/main/bots/bot-look-around-runner.test.ts \
  src/renderer/src/components/settings/bots/BotLookAroundSection.test.tsx
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
node_modules/.bin/oxfmt --check src/shared/bots/bot-look-around.ts src/shared/bot-types.ts src/renderer/src/components/settings/bots/BotLookAroundSection.tsx src/shared/bots/bot-look-around.test.ts src/main/bots/bot-look-around-runner.test.ts src/renderer/src/components/settings/bots/BotLookAroundSection.test.tsx
node_modules/.bin/oxlint --deny-warnings src/shared/bots/bot-look-around.ts src/shared/bot-types.ts src/renderer/src/components/settings/bots/BotLookAroundSection.tsx src/shared/bots/bot-look-around.test.ts src/main/bots/bot-look-around-runner.test.ts src/renderer/src/components/settings/bots/BotLookAroundSection.test.tsx
```

## 6. 参考

- 缺陷登记：`docs/bug-checklist.md` 的 BUG-053
- 核心改动：`src/shared/bots/bot-look-around.ts`、`src/shared/bot-types.ts`、`src/renderer/src/components/settings/bots/BotLookAroundSection.tsx`
- 语种目录：`src/renderer/src/i18n/locales/*.json`、`src/renderer/src/i18n/en-runtime-required.json`
- 回归测试：`src/shared/bots/bot-look-around.test.ts`、`src/main/bots/bot-look-around-runner.test.ts`、`src/renderer/src/components/settings/bots/BotLookAroundSection.test.tsx`
- 呈现规范：`docs/reporting.md`

---

改动已在独立分支 `cDragonFly69/fix-look-around-default-off` 本地提交，未推送、未打包，未修改 `/Applications/Tavro.app`。
