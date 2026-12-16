# 修复远端服务器「不包含该服务器」与悬浮布局按钮旧坐标残留报告

日期：2026-12-16
范围：SSH 远端服务器部署模板的本地打包链路，以及悬浮布局切换按钮的本地持久化迁移
结论：两个问题的根因都已定位并修复在源码与打包脚本中，相关单元测试、类型检查和格式检查全部通过；本轮按要求未重新打包，也未改动已安装应用

## 1. 一句话结论

连接 SSH 主机时报「此 Tavro 构建不包含该服务器」，是因为本地 macOS 打包链路从未把远端服务器部署模板打进应用，而且打包时缺少模板只会警告不会失败；现在本地打包会先校验或要求提供完整模板，并在缺失或损坏时直接停止。悬浮布局按钮仍停在半空，是因为旧版本持久化在 `v2` 存储键里的坐标依然被读取，而之前的清理只覆盖了 `(24, 72)` 这一种半空位置；现在存储键升级到 `v3`，所有旧版坐标在启动时被丢弃并立即回到底部右下角。

## 2. 做完了什么

### 2.1 远端 SSH 连接报「不包含该服务器」

这条提示的精确来源是渲染层文案键 `auto.components.settings.sshHostServer.cause.artifactsUnavailable`，在 `src/renderer/src/ssh/ssh-host-server-status-copy.ts` 中对应主进程返回的原因 `artifacts_unavailable`。主进程的 `resolveHostServerOnConnect` 在检查 `deps.hasTemplate()` 为假时返回这个原因，而 `hasTavrodTemplate()` 检查的是应用资源目录下的 `tavrod-template` 模板目录。只读检查本机已安装的 `1.4.217-local.1797420751571.609b9d18cf54` 后确认，`/Applications/Tavro.app/Contents/Resources/tavrod-template` 目录确实不存在。

根因在本地打包流程。`pnpm build:mac` 调用 `config/scripts/desktop-distribution/macos/build-mac-local.mjs`，该脚本只启动 `electron-builder`，既没有构建 `out/tavrod-template`，也没有设置 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1`。`electron-builder` 对缺失的 `extraResources` 源目录只会给出警告，所以本地打出来的应用看起来打包成功，实际缺少所有 SSH 主机需要的 `tavrod` 服务端模板，点击连接 Linux 主机时便直接判定为「构建不包含该服务器」。

修复落在三处。第一，新增 `config/scripts/tavrod-distribution/template/local-tavrod-template-provisioning.mjs`，在打包前确保 `out/tavrod-template` 是一份通过现有校验器检查的完整模板：可以通过 `TAVRO_TAVROD_TEMPLATE_SOURCE` 指定已下载的模板目录，可以复用已有的合法模板，也可以在全部 node-pty 预构建槽位和 `out/mobile-web` 都齐备时调用 `build-tavrod-template.mjs` 自动构建；不符合条件时抛出带处理步骤的错误，不再静默继续。第二，`build-mac-local.mjs` 在启动 `electron-builder` 前调用上述准备函数，并强制传入 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1`；`build-linux-local.mjs`、`build:unpack`、`build:win` 与 `build:mac:release` 也接入同一保护。第三，`packaged-tavrod-template.cjs` 的 `assertTavrodTemplateBuilt` 在要求模板时不再只检查清单文件是否存在，而是调用 `verifyPackagedTavrodTemplate` 校验所有目标文件的哈希与清单完整性；运行时 `hasTavrodTemplate` 也改为必须看到模板清单文件，避免一个空目录被当成可用模板。

后续本地打包时应按以下顺序准备并确认产物。准备阶段把 CI 产出的完整 `tavrod-template` 制品解压到 `out/tavrod-template`，或者设置 `TAVRO_TAVROD_TEMPLATE_SOURCE` 指向解压目录；如果打包机具备全部预构建槽位，也可以直接让 `build-mac-local.mjs` 自动构建。打包阶段执行 `node config/scripts/desktop-distribution/macos/build-mac-local.mjs --publish never`，模板缺失或损坏会在这里明确失败。安装后确认 `/Applications/Tavro.app/Contents/Resources/tavrod-template/tavrod-template.json` 存在，并运行下面的校验命令确认清单包含 `linux-x64-glibc`、`linux-arm64-glibc`，以及模板自带的 `linux-x64-glibc217` 等目标。

```sh
node -e "require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs').verifyPackagedTavrodTemplate('/Applications/Tavro.app/Contents/Resources')"
ls /Applications/Tavro.app/Contents/Resources/tavrod-template/targets
```

### 2.2 悬浮布局按钮仍浮在半空

按钮本身的默认定位和渲染样式没有把人顶离角落。`FloatingTerminalToggleButton.tsx` 使用固定定位的包裹层，直接以 `left` 和 `top` 写入 `position`，按钮为 40 像素方形，默认锚定右下角时在 1280×900 视口下坐标为 `left: 1232px`、`top: 854px`，也就是距右边缘 8 像素、距下边缘 6 像素；唯一相关的位移样式是悬停时上移 2 像素的 `hover:-translate-y-0.5`，静止态不影响停靠位置。

真正的原因在持久化。旧构建一直使用 `tavro-floating-terminal-trigger-position-v2` 这个存储键，并且会把用户旧版默认值或历史拖拽结果保存成右／下锚点或其他绝对坐标。上一轮修复虽然把默认值改成了右下角，但只把 `(24, 72)` 附近这一种半空坐标识别为旧值，键名仍然是 `v2`；实机里旧版本保存的 `offsetY` 在 120 到 200 之间、顶边锚点或绝对 `left/top` 坐标都不在识别范围里，升级后仍会原样恢复。

修复方式是把存储键升级为 `tavro-floating-terminal-trigger-position-v3`，并丢弃所有旧版持久化坐标。`readPersistedFloatingTerminalTriggerPosition` 在读取时直接清理 `v2` 和 `v1` 键，只解析 `v3` 键；写入和重置时也会清掉旧键。原先只匹配窄范围的 `isLegacyMidAirPosition` 已删除，不再需要靠猜测坐标范围来迁移。升级后的实机会无条件落位到默认锚点 `anchorX: right, anchorY: bottom, offsetX: 8, offsetY: 6`，之后用户再次拖拽保存的 `v3` 坐标仍会保留。

## 3. 没做完什么

本轮按要求没有执行打包，也没有覆盖或修改 `/Applications/Tavro.app`，因此新安装包尚未重新生成。下一次打包前需要先准备完整的 `tavrod-template` 制品，否则新的打包保护会按预期中止并提示补齐模板；准备步骤和安装后确认命令已写在本报告 2.1 节。

本轮只运行了定向测试、Node 与 Web 类型检查以及改动文件的格式和 lint，没有运行完整仓库测试套件和发布门禁。已安装应用内的真实 SSH 连接与新悬浮按钮位置的实机复验，需要在重新打包并安装后进行。

## 4. 证据

定向 Vitest 共运行 5 个文件、30 项用例，全部通过。覆盖的内容包括：多个旧版半空坐标从 `v2` 存储键读取后被丢弃并立即渲染到底部右下角、`v3` 拖拽坐标保留、模板缺失或目标不全时打包准备失败、通过模板源目录复制并校验完整模板、打包构建器对损坏模板的拒绝，以及打包环境强制携带 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1`。Web 与 Node 类型检查退出码为 0，12 个改动文件通过 `oxfmt --check` 并通过 `oxlint --deny-warnings`。完整命令输出见[验证记录](assets/2026-12-16-fix-remote-server-bundle-and-floating-btn-persist/verification.txt)。

只读检查安装包得到的环境证据和代码定位结果见[根因证据](assets/2026-12-16-fix-remote-server-bundle-and-floating-btn-persist/root-cause-evidence.txt)，其中记录了已安装版本、`Resources/tavrod-template` 缺失、文案键与主进程分支位置，以及新的 `v3` 存储键和边距常量。

## 5. 怎么自己复核

在隔离工作区根目录使用 Node 24 执行以下命令，可以复跑本轮测试与静态检查。

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 \
  src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.test.ts \
  src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.test.tsx \
  config/scripts/tavrod-distribution/template/local-tavrod-template-provisioning.test.mjs \
  config/scripts/desktop-distribution/macos/build-mac-local.test.mjs \
  src/main/tavrod/artifact-slots/tavrod-artifact-materializer.test.ts
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
```

复核本地打包保护时，先确认 `out/tavrod-template/tavrod-template.json` 不存在或把它移走，再执行 `node config/scripts/tavrod-distribution/template/local-tavrod-template-provisioning.mjs`，应当看到包含 `Refusing to package without the tavrod server template` 的失败提示；把完整模板放到 `out/tavrod-template` 或通过 `TAVRO_TAVROD_TEMPLATE_SOURCE` 提供后，同一命令应完成校验并退出 0。

## 6. 参考

- 主进程连接分支：`src/main/ssh/host-server/ssh-host-server-on-connect.ts`
- 模板可用性检查：`src/main/tavrod/artifact-slots/tavrod-artifact-materializer.ts`
- 状态文案映射：`src/renderer/src/ssh/ssh-host-server-status-copy.ts`
- 本地打包入口：`config/scripts/desktop-distribution/macos/build-mac-local.mjs`
- 模板准备与校验：`config/scripts/tavrod-distribution/template/local-tavrod-template-provisioning.mjs`、`config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs`
- 悬浮按钮位置与持久化：`src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.ts`
- 悬浮按钮组件：`src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.tsx`
- 上一轮悬浮按钮停靠报告：`docs/reports/2026-12-16-floating-layout-btn-bottom-right.md`
- Bug 清单：`docs/bug-checklist.md`（BUG-049）
