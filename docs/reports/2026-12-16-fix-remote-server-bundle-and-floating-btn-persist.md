# 修复远端服务器「不包含该服务器」与悬浮布局按钮旧坐标残留报告

日期：2026-12-16
范围：SSH 远端服务器部署模板的本地打包链路与自动备料闭环，以及悬浮布局切换按钮的本地持久化迁移
结论：两个问题的根因都已定位并修复，本地模板自动备料与干跑组装已实测通过；本轮按要求未重新打包，也未改动已安装应用

## 1. 一句话结论

连接 SSH 主机时报「此 Tavro 构建不包含该服务器」，是因为本地 macOS 打包链路从未把远端服务器部署模板打进应用，而且打包时缺少模板只会警告不会失败；现在本地打包会按优先级自动使用模板源目录、已有模板、GitHub Actions 制品或本地预构建槽位组装校验通过的模板，严格发布仍要求全部 8 个目标，缺失或损坏时直接停止。悬浮布局按钮仍停在半空，是因为旧版本持久化在 `v2` 存储键里的坐标依然被读取，而之前的清理只覆盖了 `(24, 72)` 这一种半空位置；现在存储键升级到 `v3`，所有旧版坐标在启动时被丢弃并立即回到底部右下角。

## 2. 做完了什么

### 2.1 远端 SSH 连接报「不包含该服务器」

这条提示的精确来源是渲染层文案键 `auto.components.settings.sshHostServer.cause.artifactsUnavailable`，在 `src/renderer/src/ssh/ssh-host-server-status-copy.ts` 中对应主进程返回的原因 `artifacts_unavailable`。主进程的 `resolveHostServerOnConnect` 在检查 `deps.hasTemplate()` 为假时返回这个原因，而 `hasTavrodTemplate()` 检查的是应用资源目录下的 `tavrod-template` 模板目录和清单文件。只读检查本机已安装的 `1.4.217-local.1797420751571.609b9d18cf54` 后确认，`/Applications/Tavro.app/Contents/Resources/tavrod-template` 目录确实不存在。

根因在本地打包流程。`pnpm build:mac` 调用 `config/scripts/desktop-distribution/macos/build-mac-local.mjs`，该脚本只启动 `electron-builder`，既没有构建 `out/tavrod-template`，也没有设置 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1`。`electron-builder` 对缺失的 `extraResources` 源目录只会给出警告，所以本地打出来的应用看起来打包成功，实际缺少所有 SSH 主机需要的 `tavrod` 服务端模板，点击连接 Linux 主机时便直接判定为「构建不包含该服务器」。

模板的实际内容由 `build-tavrod-template.mjs`、`build-tavrod.mjs` 与 `tavrod-artifacts.ts` 决定。共享部分包含 `tavrod.js`、`tavrod-server.js`、`out/cli/index.js`、各类 worker 入口、电脑使用脚本和 `out/mobile-web` 页面资源；每个目标目录 `targets/<target>/` 包含 `.server-target`、`.runtime-node`、`@parcel/watcher/watcher.node`、`node-pty` 的 `pty.node` 与 `journal-file-lock`（macOS 另含 `spawn-helper`）、该平台架构的 `ripgrep`、`bin/tavro-provider-exec` 与 `bin/tavro-rust`，Windows 目标还包含 process-tree、security 与 CLI 启动器。模板本身不内嵌 Node 可执行文件，只写入 pinned Node 的 SHA-256 标记；桌面端部署时按这个标记提供匹配的 Linux Node 运行时。

现在 `local-tavrod-template-provisioning.mjs` 按固定优先级完成本地自动备料。第一优先是显式 `TAVRO_TAVROD_TEMPLATE_SOURCE`；第二优先是已有且校验通过的 `out/tavrod-template`；第三优先通过 `gh` 查找当前 git 远端仓库中最新的未过期 `tavrod-template` 制品，下载后逐文件校验并缓存到 `out/.tavrod-template-cache`；最后才在本机组装：缺少本机目标槽位时调用 `build-tavrod-prebuilds.mjs` 构建，缺少 `linux-x64-glibc` 或 `linux-arm64-glibc` 槽位时在固定摘要的 manylinux_2_28 容器中构建，然后调用 `build-tavrod-template.mjs --targets` 生成模板。本地默认目标是最低限度的 Linux 远端目标 `linux-x64-glibc`、`linux-arm64-glibc` 加当前主机目标，可以用 `TAVRO_LOCAL_TAVROD_TARGETS` 显式覆盖；发布通道（`TAVRO_MAC_RELEASE=1`）仍强制全部 8 个目标。本地子集验证会要求所有请求目标存在，并校验清单中全部目标的清单文件和 SHA-256；发布通道继续调用严格的全目标校验。

`build-mac-local.mjs` 与 `build-linux-local.mjs` 在启动 `electron-builder` 前调用上述准备函数，并强制传入 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1` 与本地校验目标列表。`package.json` 的 `build:unpack`、`build:win`、`build:mac:release` 已补齐 `TAVRO_REQUIRE_TAVROD_TEMPLATE=1`，并修正了 `build:tavrod-template` 中误写成 `build-tavro-template.mjs` 的脚本路径，以及 `build:tavrod-prebuilds` 中同类的 `build-tavro-prebuilds.mjs` 路径拼写。`packaged-tavrod-template.cjs` 的 `assertTavrodTemplateBuilt` 不再只检查清单存在，而是按发布严格全目标或本地显式子集调用校验器检查全部文件哈希；`verify-packaged-tavrod-template.cjs` 同时校验清单和文件必须是非空普通文件并拒绝符号链接。运行时 `hasTavrodTemplate` 与模板目录解析改用 `lstatSync`，要求清单是普通文件、非符号链接且大小大于 0。

本机干跑验证使用 `out/mobile-web` 与本机已校验的 `out/tavrod-prebuilds` 槽位（`darwin-arm64`、`linux-x64-glibc`、`linux-arm64-glibc`），实际执行 `node config/scripts/tavrod-distribution/template/local-tavrod-template-provisioning.mjs` 组装出 `out/tavrod-template`。产物包含 3 个目标、418 个共享文件与 174 MB 内容，清单记录 `linux-x64-glibc`、`linux-arm64-glibc` 与 `darwin-arm64`，逐个目标通过校验器检查；随后再次运行复用已有模板也通过，并用构建器保护函数对该模板复核通过。Linux 目标内的 `tavro-rust` 为静态链接的 x64/arm64 ELF，其他 Linux 原生文件通过 glibc 2.28 下限检查。

后续本地打包时，执行 `node config/scripts/desktop-distribution/macos/build-mac-local.mjs --publish never` 即可；有可用 gh 制品或满足预构建条件时脚本自动备齐模板，否则会明确失败并提示用 `TAVRO_TAVROD_TEMPLATE_SOURCE`、gh 制品或补齐预构建。安装后确认 `/Applications/Tavro.app/Contents/Resources/tavrod-template/tavrod-template.json` 存在，并运行下面的命令确认模板包含 Linux 远端目标。

```sh
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('/Applications/Tavro.app/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc'])"
ls /Applications/Tavro.app/Contents/Resources/tavrod-template/targets
```

### 2.2 悬浮布局按钮仍浮在半空

按钮本身的默认定位和渲染样式没有把人顶离角落。`FloatingTerminalToggleButton.tsx` 使用固定定位的包裹层，直接以 `left` 和 `top` 写入 `position`，按钮为 40 像素方形，默认锚定右下角时在 1280×900 视口下坐标为 `left: 1232px`、`top: 854px`，也就是距右边缘 8 像素、距下边缘 6 像素；唯一相关的位移样式是悬停时上移 2 像素的 `hover:-translate-y-0.5`，静止态不影响停靠位置。

真正的原因在持久化。旧构建一直使用 `tavro-floating-terminal-trigger-position-v2` 这个存储键，并且会把用户旧版默认值或历史拖拽结果保存成右／下锚点或其他绝对坐标。上一轮修复虽然把默认值改成了右下角，但只把 `(24, 72)` 附近这一种半空坐标识别为旧值，键名仍然是 `v2`；实机里旧版本保存的 `offsetY` 在 120 到 200 之间、顶边锚点或绝对 `left/top` 坐标都不在识别范围里，升级后仍会原样恢复。

修复方式是把存储键升级为 `tavro-floating-terminal-trigger-position-v3`，并丢弃所有旧版持久化坐标。`readPersistedFloatingTerminalTriggerPosition` 在读取时直接清理 `v2` 和 `v1` 键，只解析 `v3` 键；写入和重置时也会清掉旧键。原先只匹配窄范围的 `isLegacyMidAirPosition` 已删除，不再需要靠猜测坐标范围来迁移。升级后的实机会无条件落位到默认锚点 `anchorX: right, anchorY: bottom, offsetX: 8, offsetY: 6`，之后用户再次拖拽保存的 `v3` 坐标仍会保留。

## 3. 没做完什么

本轮按要求没有执行打包，也没有覆盖或修改 `/Applications/Tavro.app`，因此新安装包尚未重新生成。已安装应用内的真实 SSH 连接与新悬浮按钮位置的实机复验，需要在重新打包并安装后进行。

本机执行干跑时，Docker 拉取 manylinux 镜像速度过慢未在任务窗口内完成，因此 Linux 槽位的实测准备使用主机交叉编译并经过 glibc 2.28 下限检查的二进制，再交给本地组装脚本完成 `out/tavrod-template`。Docker manylinux 容器路径已由单元测试验证命令组装、Pinned Node 下载调用与失败提示，但未在本机完成一次真实容器构建。

本轮运行了定向测试、Node 与 Web 类型检查以及改动文件格式和 lint，没有运行完整仓库测试套件和发布门禁。

## 4. 证据

定向 Vitest 共运行 5 个文件、38 项用例，全部通过。覆盖内容包括：多个旧版半空坐标从 `v2` 存储键读取后被丢弃并立即渲染到底部右下角、`v3` 拖拽坐标保留、本地目标子集解析、模板源目录复制与子集校验、缺少目标被拒绝、主机槽位与 manylinux 容器槽位构建路径、gh 制品拉取与缓存复用、制品缺少目标时跳过旧制品、预构建不全时拒绝打包，以及打包构建器对严格全量、本地子集、空清单与符号链接清单的处理。Web 与 Node 类型检查退出码为 0；`oxfmt --check` 检查 13 个改动文件通过，`oxlint --deny-warnings` 检查 12 个改动文件通过（不检查 `package.json`）。完整命令输出见[验证记录](assets/2026-12-16-fix-remote-server-bundle-and-floating-btn-persist/verification.txt)。

本机干跑记录见[本地模板组装验证](assets/2026-12-16-fix-remote-server-bundle-and-floating-btn-persist/local-template-dry-run.txt)，其中包含首次组装、二次复用、目标子集校验、构建器保护复核、生成清单与 ELF 架构检查以及预构建槽位校验结果。只读检查安装包得到的环境证据和代码定位结果见[根因证据](assets/2026-12-16-fix-remote-server-bundle-and-floating-btn-persist/root-cause-evidence.txt)。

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

复核本地模板备料时，先确认 `out/tavrod-template/tavrod-template.json` 不存在，再执行 `node config/scripts/tavrod-distribution/template/local-tavrod-template-provisioning.mjs`：脚本会按环境依次尝试模板源目录、已有模板、gh 制品和本地预构建组装；本工作区已保留本次干跑生成的 `out/tavrod-template`，再次执行会打印复用日志并退出 0。复核目标子集完整性可执行 `node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('out', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"`。

## 6. 参考

- 主进程连接分支：`src/main/ssh/host-server/ssh-host-server-on-connect.ts`
- 模板可用性检查：`src/main/tavrod/artifact-slots/tavrod-artifact-materializer.ts`
- 状态文案映射：`src/renderer/src/ssh/ssh-host-server-status-copy.ts`
- 本地打包入口：`config/scripts/desktop-distribution/macos/build-mac-local.mjs`
- 模板自动备料与校验：`config/scripts/tavrod-distribution/template/local-tavrod-template-provisioning.mjs`、`config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs`
- 模板内容定义：`src/shared/remote-runtime/tavrod-distribution/tavrod-artifacts.ts`、`config/scripts/tavrod-distribution/template/build-tavrod-template.mjs`
- 悬浮按钮位置与持久化：`src/renderer/src/components/floating-terminal/trigger/floating-terminal-trigger-position.ts`
- 悬浮按钮组件：`src/renderer/src/components/floating-terminal/trigger/FloatingTerminalToggleButton.tsx`
- 上一轮悬浮按钮停靠报告：`docs/reports/2026-12-16-floating-layout-btn-bottom-right.md`
- Bug 清单：`docs/bug-checklist.md`（BUG-049）
