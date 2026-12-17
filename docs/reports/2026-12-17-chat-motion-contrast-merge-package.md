# 聊天错误归入明细、进度对比度、排版动效合入与 macOS arm64 打包报告

日期：2026-12-17
范围：集成工作区 `cDragonFly69/rust-all-fixes-and-perf-integration` 合入两笔已审查的聊天增量，完成校验脚本与规范同步、活跃摘要字重修复、前台动效满帧恢复、全量门禁、四视图真实渲染冒烟与签名 macOS arm64 打包
结论：两笔增量已无冲突合入，三项收口细节全部完成，三端类型检查、格式与 lint、本地化校验、70 项定向测试、四视图冒烟、109 项 Rust 能力与排版计算样式断言全部通过；带三目标模板、`pg`/`mysql2` 与 NAS 云端配置的新签名应用保留在 `dist/mac-arm64/Tavro.app`，未覆盖 `/Applications/Tavro.app`，未执行 `git push`。

## 1. 一句话结论

聊天里工具失败只留在展开明细中，发送失败提示仍在；进度文字、活动摘要、预览和耗时有了分层对比度；默认正文为 15px 系统字体，编辑态活跃摘要为 500 字重，前台聚焦时扫光、思考星芒、工作脉动和宠物动效都恢复连续平滑，后台失焦或隐藏窗口仍会暂停。代码、测试、证据、新签名安装包和本报告都在本地集成分支，没有推送，也没有改动本机已安装的应用。

## 2. 做完了什么

**两笔已审查的聊天增量按顺序合入。** 提交 `74e8f8b1a` cherry-pick 自 `16dc1bb66`，把工具失败标记从摘要行移入展开明细并去掉正常摘要里的红标，同时把进度说明、工作摘要和命令预览向正文色混合以提升可读性。提交 `357a70cd7` cherry-pick 自 `bb14d058e`，把默认正文增至 15px / 24px，活动摘要与预览统一为 14px，命令为 13px，思考主行和预览改用细线星芒，并把活动扫光改为连续线性移动。两笔提交都与当前集成分支无冲突，已合入的环境检测能力没有重复合入。

**三项收口细节已经补齐。** 排版校验脚本 `config/scripts/component-fixtures/verify-chat-typography.mjs` 与规范文档 `docs/styleguide/native-chat.md` 已更新到 15px 默认正文、系统字体与分层文字颜色，不再断言旧 14px 与 SF Pro Text。`src/renderer/src/components/native-chat/tools/runs/WorkLog.tsx` 移除了写死的 `font-normal`，活跃摘要标签继承 500 字重，耗时仍保持 400 字重，普通摘要整行仍是 400 字重没有局部突兀加粗。这两项与动效修复一起落在本地提交 `aeb17229d`。

**前台动效恢复连续平滑，后台与减少动态效果仍完整保留。** `src/renderer/src/assets/main.css` 中的模型名跑马灯、努力等级呼吸、任务步进圆点、工作文字扫光、worker 与活动圆点波纹、Gemini 思考星芒脉冲全部去掉了 `steps(...)` 降帧，改为 `linear` 或 `ease-in-out`；`src/renderer/src/assets/text-shimmer.css` 移除了 `shimmer-steps-*` 工具类，翻译提示和侧栏过期评审文字恢复连续扫光。`src/renderer/src/vendor/obsidian-prism/dual-mascot-rig.js` 的栖息地呼吸改为 `ease-in-out`，`src/renderer/src/components/pet/PetOverlay.tsx` 的宠物上下浮动改为 `ease-in-out`，`src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.css` 恢复同伴角色平滑位移动画并在直接拖拽时关闭过渡。`html[data-window-inactive]` 的全局动画暂停与背景模糊关闭、`[data-ag-cs-win-blur]` 相关的宠物停驻、行离屏暂停、`prefers-reduced-motion: reduce` 位于动画规则之后生效的规则，以及 Wave 11 的内存、Utility 堆与 WebGL 上限优化代码全部保留未改。

**不变量与回归覆盖通过。** `src/shared/product/tavro-cloud.json` 仍是 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`；`config/packaged-runtime-node-modules.cjs` 仍包含 `pg` 与 `mysql2`；深蓝无下划线文件链接、中性灰工具行、340ms 预览收起、Antigravity 经典路径、工具失败明细和发送失败提示均保留。改动涉及的 Zustand 与 `useSyncExternalStore` 读取仍是既有原始值或稳定引用选择器，没有新增返回新对象或新数组的选择器，不存在 React #185 风险。

**新签名 macOS arm64 应用已构建并完成包内校验。** 先按 `linux-x64-glibc`、`linux-arm64-glibc`、`darwin-arm64` 三目标构建 `tavrod-template`，再执行本地签名构建。产物为 `/Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration/dist/mac-arm64/Tavro.app`，版本号 `1.4.217-local.1797517751177.aeb17229d930`，构建源码提交 `aeb17229d930`。构建目录 `codesign --verify --deep --strict` 退出 0，主程序、`tavro-rust` 与终端宿主均为 arm64；包内 `tavro-rust capabilities` 输出 109 项且 109 项唯一，三目标模板全文件校验通过，`Contents/Resources/node_modules` 包含 `mysql2` 与 `pg`，`app.asar` 内云端配置为 `https://auth.pipimoew.asia` 与 `https://relay.pipimoew.asia`。

## 3. 没做完什么

**没有执行 `git push`，也没有覆盖 `/Applications/Tavro.app`。** 按任务红线，全部提交只留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，本机已安装应用保持原版本 `1.4.217-local.1797512620923.3a590e16f466`，`Info.plist` 校验值保持 `4b3d97514852e1c6e8e4de077baacff211877e754ac10ca7ba67af445a6372ef`，运行中的旧进程 PID 31668 未被强杀。需要你验收后自行决定是否安装和推送。

**没有在真实显示器上逐帧录屏测算前台帧率。** 前台动效的平滑性通过样式规则回归测试、选择器与顺序断言、计算样式夹具和真机打包产物中的样式文件确认，证明的是没有 `steps(...)` 降帧、关键帧连续且暂停与减少动态效果规则齐全；没有采集实体屏幕的帧时间。四视图冒烟和排版夹具均在测试或无头 Chromium 中运行，没有在打包后的 Electron 窗口内逐项点击聊天和宠物。

**没有改动 Rust 源码与 Wave 11 的内存上限策略。** 本轮只保留并核验既有 109 项 Rust 能力与既有内存、Utility 堆、WebGL 上限代码；没有新增性能基准数据。

## 4. 证据

### 合入与收口提交

两笔增量以无冲突 cherry-pick 合入，收口修复单独提交，均为本地提交。

```sh
74e8f8b1a fix(chat): keep tool errors in details and improve progress text contrast
357a70cd7 feat(chat): refine thinking glyphs, scale typography and smooth foreground shimmer
aeb17229d fix(chat): sync typography checks and restore smooth foreground motion
```

### 门禁与测试

Node、Web、CLI 三端 TypeScript 检查全部退出 0；30 个改动文本文件通过 `oxfmt --check`，21 个改动代码文件通过 `oxlint --deny-warnings`（0 错误 0 警告）；`en-runtime-required` 校验退出 0，覆盖 3167 条运行时英文条目并提示 214 条既有冗余条目。完整输出见 [三端类型检查](assets/2026-12-17-chat-motion-contrast-merge-package/typecheck.txt)、[格式与 lint](assets/2026-12-17-chat-motion-contrast-merge-package/format-lint.txt) 与 [本地化校验](assets/2026-12-17-chat-motion-contrast-merge-package/localization.txt)。

13 个针对性 Vitest 文件共 70 项全部通过，覆盖两笔增量的摘要、明细、活动预览与思考样式用例，以及动画预算、排版字体、Mascot 呼吸与同伴过渡、worker 波纹和文件链接相关用例。`tavro-rust` 的 release 二进制、darwin-arm64 预构建二进制与预构建产物三处均输出 109 项能力且 109 项唯一。完整输出见 [定向测试](assets/2026-12-17-chat-motion-contrast-merge-package/tests-targeted.txt) 与 [Rust 能力](assets/2026-12-17-chat-motion-contrast-merge-package/rust-capabilities.txt)。

四视图真实渲染冒烟 4 项全部通过，覆盖 Bot 主聊天、文件夹工作区聊天、普通项目会话和 TCode 模式。每项都在 `RecoverableRenderErrorBoundary` 内渲染真实组件，断言错误边界未回退、控制台错误为空、窗口错误与未处理 Promise 拒绝为空，未出现 React #185。输出见 [四视图烟雾](assets/2026-12-17-chat-motion-contrast-merge-package/smoke.txt)。

无头 Chromium 排版夹具在明暗双主题下逐项断言通过：正文 15px / 24px / 500、字距 `-0.165px`、系统字体栈与 `optimizelegibility`，行内代码 13.2px / 17.82px 无边框且不撑高 24px 行框，活动摘要 14px / 22.75px / 500（耗时 400），预览 14px / 22.75px，命令 13px / 22.75px，预览区最大高度 76.25px，正文、摘要与预览对比度逐级递减，思考摘要为 14px / 22.75px / 500 / `-0.07px`，Antigravity 经典路径保留且不渲染融合预览。完整指标见 [排版夹具实测](assets/2026-12-17-chat-motion-contrast-merge-package/typography-fixture.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1 --reporter=verbose
TAVRO_FIXTURES_BROWSER="/Users/dragonfly/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell" \
  TAVRO_BACKGROUND_LAUNCH=1 node config/scripts/component-fixtures/verify-chat-typography.mjs
```

### 截图

同一组示例夹具在 760 CSS 像素宽、2 倍像素密度下重新渲染，包含 15px 中英文混排正文、行内代码、500 字重活跃摘要及 400 字重耗时、三行实时预览和展开明细。

![浅色聊天排版与活跃摘要](assets/2026-12-17-chat-motion-contrast-merge-package/native-chat__NativeChatTypography--showcase.light.png)

![深色聊天排版与活跃摘要](assets/2026-12-17-chat-motion-contrast-merge-package/native-chat__NativeChatTypography--showcase.dark.png)

### 构建与打包校验

新包版本为 `1.4.217-local.1797517751177.aeb17229d930`，产物路径为 `/Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration/dist/mac-arm64/Tavro.app`。构建目录与包内校验均通过，三目标模板、`pg`/`mysql2` 与云端地址齐全；`/Applications/Tavro.app` 的 `Info.plist` 哈希、版本与旧进程均保持不变。完整记录见 [打包与包内校验](assets/2026-12-17-chat-motion-contrast-merge-package/package-verification.txt)、[模板构建记录](assets/2026-12-17-chat-motion-contrast-merge-package/build-template.txt) 与 [打包日志](assets/2026-12-17-chat-motion-contrast-merge-package/build-mac.txt)。

```sh
APP="$PWD/dist/mac-arm64/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
ls "$APP/Contents/Resources/node_modules/mysql2/package.json" "$APP/Contents/Resources/node_modules/pg/package.json"
node -e "const asar=require('@electron/asar'); const j=JSON.parse(asar.extractFile('$APP/Contents/Resources/app.asar','out/shared/product/tavro-cloud.json').toString('utf8')); console.log(j.authOrigin,j.relayOrigin)"
```

## 5. 参考

- 两笔增量交付报告：`docs/reports/2026-12-17-chat-progress-contrast.md`、`docs/reports/2026-12-17-chat-motion.md`
- 排版规范：`docs/styleguide/native-chat.md`
- 排版计算样式脚本：`config/scripts/component-fixtures/verify-chat-typography.mjs`
- 动画规则与测试：`src/renderer/src/assets/main.css`、`src/renderer/src/assets/idle-animation-budget.test.ts`、`src/renderer/src/components/native-chat/composer/controls/native-chat-composer-mascot.test.ts`
- 四视图烟雾测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 打包运行时模块清单：`config/packaged-runtime-node-modules.cjs`
- 上一批合入报告：`docs/reports/2026-12-17-wave13-4-branches-install.md`
- 呈现规范：`docs/reporting.md`

---

全部代码、测试、证据、打包产物与本报告已在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 提交，未执行 `git push`，未修改 `/Applications/Tavro.app`。
