# 第二十一批（Wave 21）左下角额度微胶囊合入、四视图渲染冒烟与 macOS 打包重装报告

日期：2026-12-21
范围：在集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 合入已通过独立只读审查的 `feat-sidebar-footer-quota-micro-pill`，补充 Wave 21 大白话更新日志，完成门禁、定向单测、构建前后四视图真实渲染冒烟、签名 macOS arm64 打包、原子覆盖安装与隔离启动验证
结论：分支已干净合入，Wave 20（`5f0fba5fe`）及之前全部改动完整保留；门禁、定向单测与构建前后四视图冒烟全部通过；新签名 arm64 应用已原子覆盖安装到 `/Applications/Tavro.app`，版本为 `1.4.217-local.1797858930341.4e219d9c03a2`，隔离 profile 启动存活 10 秒后优雅退出，用户当前主进程 PID 33885 未被触碰，未执行 `git push`。

## 1. 一句话结论

左下角额度卡片瘦身为和 Seraph 同行的 24px 圆环微胶囊这项改动已经合入、验证并覆盖安装，新版本可以正常启动。当前正在运行的旧版 Tavro 主进程没有被强杀，你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会在实际窗口里生效。

## 2. 做完了什么

**已审查分支已干净合入，既有改动完整保留。** 集成主分支以 `--no-ff` 合入 `7510ce52b`，生成合入提交 `de784841c44c42892053e4c19c485da7f501bdc5`，无冲突。随后在 `src/renderer/src/data/local-changelog.ts` 的「新增功能」顶部加入一条大白话说明「左下角额度微胶囊」，只描述圆环微胶囊、腾出左侧空间以及点击展开切换账号查看额度，不含 `WAVE xx`、`BUG-xxx`、commit SHA、`Lightbox` 等内部术语。该更新日志本地提交为 `4e219d9c03a22fdc02253c0e5ea10a386d7f7dc5`，即最终 HEAD 与打包所用源码提交；`5f0fba5fe` 与 `7510ce52b` 的祖先检查均返回 0。合入记录见[合并核对](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/merge-summary.txt)。

**静态门禁、定向测试与构建前冒烟全部通过。** `pnpm tc:node` 与 `pnpm tc:web` 均退出 0；9 个改动代码文件 `oxlint --deny-warnings` 退出 0、`oxfmt --check` 退出 0。定向 Vitest 共 6 个测试文件 40 项全部通过，包含 `SidebarAccountSwitcher.test.tsx`、`SidebarToolbar.layout.test.tsx`、`sidebar-account-system-default.test.tsx`、`StartupChangelogCard.test.tsx`、`startup-changelog-model.test.ts` 与 `workbench-render-smoke.test.tsx` 4/4。构建前四视图真实渲染冒烟覆盖 Bot 主聊天、文件夹工作区、普通项目会话与 TCode 模式，4/4 通过，零 `ErrorBoundary`、零 React `#185`、零未捕获 `pageerror`。输出见[类型检查 node](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/tc-node.txt)、[类型检查 web](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/tc-web.txt)、[lint](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/oxlint.txt)、[格式检查](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/oxfmt-check.txt)、[定向测试](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/tests-targeted.txt)与[构建前冒烟](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/smoke-pre.txt)。

**签名 arm64 应用已完成构建、包内校验与构建后冒烟。** 使用 Node 24.22.3、pnpm 12.18.0 执行 `pnpm run build:mac --dir --arm64 --publish never`，通过本地 HTTP 镜像提供本机缓存且 SHA-256 为 `d080c3b05a01bd16137f2c12ab9ebf083c577757fe846844ba325bafa8e8bdf4` 的官方 Electron 45.4.1 归档；首次构建因镜像缺少 `SHASUMS256.txt` 返回 404，补齐校验文件后第二次构建退出 0，产物版本为 `1.4.217-local.1797858930341.4e219d9c03a2`。构建产物 `codesign --verify --deep --strict` 退出 0，主程序、`tavro-rust`、Electron Framework 与终端宿主均为 arm64，`tavro-rust capabilities` 为 109/109，三目标模板与 `mysql2`/`pg` 均核对通过。`app.asar` SHA-256 为 `27817e7069708de6461a639ce9fb1f66eb183fb756f4df1b8c24696a6480234e`，包内包含微胶囊标记 `data-sidebar-quota-ring`、`data-sidebar-account-switcher`、`data-sidebar-bot-provider-icon`，大白话更新日志标记「新增功能」「问题修复」「界面更清爽」「更新提示更贴心」「左下角额度微胶囊」，以及云端地址 `https://auth.pipimoew.asia`、`https://relay.pipimoew.asia`，更新日志片段不含内部术语。对构建后的源码复跑四视图冒烟 4/4 全过，零 `ErrorBoundary`、零 React `#185`、零未捕获 `pageerror`。记录见[打包摘要](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/build-mac.txt)、[完整构建日志](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/build-mac-full.txt)、[构建产物校验](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/package-verification.txt)、[包内标记](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/asar-markers.txt)与[构建后冒烟](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/smoke-post.txt)。

**冒烟全部通过后才原子覆盖安装并完成隔离启动验证。** 使用 `ditto` 复制到 `/Applications/.Tavro.app.staging-wave21`，验签并核对 `app.asar` SHA-256 与源构建一致后，通过两次重命名替换 `/Applications/Tavro.app`，随后清理旧备份。安装后签名、版本、arm64、109/109 Rust 能力、三目标模板、`mysql2`/`pg` 与 `app.asar` SHA-256 复验一致。新包以临时 `--user-data-dir` 并设置 `TAVRO_BACKGROUND_LAUNCH=1` 启动，进程存活 10 秒后发送 `TERM` 优雅退出；隔离 profile 派生的终端 daemon 进程（PID 74524）随后补发 `TERM` 清理完毕，临时 profile 已删除。用户既有主进程 PID 33885 全程保持运行，未发送任何终止信号。记录见[安装过程](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/install.txt)、[安装后校验](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/installed-verification.txt)与[隔离配置启动](assets/2026-12-21-wave21-sidebar-footer-quota-micro-pill-install/installed-launch-isolated.txt)。

## 3. 没做完什么

**没有强制退出用户正在运行的 Tavro 主进程。** 安装时 PID 33885 仍在运行旧版本 `1.4.217-local.1797847675996.809e8f628687`；为避免中断当前会话，本次没有发送任何终止信号。你需要按 `Cmd + Q` 退出并重新打开 Tavro，新版本才会生效。

**没有在图形窗口里人工逐项点击四个视图。** 四视图冒烟使用仓库内真实组件渲染测试在构建前后各执行一次，包内验证通过签名、arm64、Rust 能力、三目标模板、包内标记与 `app.asar` SHA-256 完成，没有做图形窗口里的逐项点击验收，也没有对微胶囊悬停浮层的实际动画观感做截图验收。

**没有执行 `git push`。** 合入提交、本地更新日志、报告与证据均只提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`。

## 4. 证据

### 合入与门禁

合入提交为 `de784841c44c42892053e4c19c485da7f501bdc5`，补充更新日志的源码提交为 `4e219d9c03a22fdc02253c0e5ea10a386d7f7dc5`，即最终 HEAD 与打包所用提交。`tc:node` 与 `tc:web` 均退出 0，9 个改动代码文件 `oxlint --deny-warnings` 与 `oxfmt --check` 均退出 0；6 个定向测试文件 40 项全部通过，其中 `workbench-render-smoke.test.tsx` 4/4；四视图冒烟在构建前后各 4/4 通过。上述测试与冒烟属于进程内验证，不替代图形窗口人工点击。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
pnpm run tc:node
pnpm run tc:web
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
```

### 构建、安装与启动

最终安装版本为 `1.4.217-local.1797858930341.4e219d9c03a2`，构建目录与安装目录 `codesign --verify --deep --strict` 均退出 0，`app.asar` SHA-256 均为 `27817e7069708de6461a639ce9fb1f66eb183fb756f4df1b8c24696a6480234e`。隔离启动进程存活 10 秒后 `TERM` 优雅退出，派生 daemon 已清理，临时 profile 已删除，用户主进程 PID 33885 未被触碰。签名与包内标记校验证明安装包内容，隔离启动只证明进程能够启动并干净退出。

```sh
APP="/Applications/Tavro.app"
codesign --verify --deep --strict "$APP"
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist"
shasum -a 256 "$APP/Contents/Resources/app.asar"
"$APP/Contents/MacOS/tavro-rust" capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
node -e "const v=require('./config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs'); v.verifyTavrodTemplateTargets('$APP/Contents/Resources', ['linux-x64-glibc','linux-arm64-glibc','darwin-arm64'])"
```

## 5. 参考

- 上一批合入、冒烟与安装报告：`docs/reports/2026-12-21-wave20-plain-changelog-and-ui-declutter-install.md`
- 微胶囊分支报告：`docs/reports/2026-12-21-sidebar-footer-quota-micro-pill.md`
- 内置本地更新日志：`src/renderer/src/data/local-changelog.ts`
- 四视图冒烟测试：`src/renderer/src/app-shell/workbench-render-smoke.test.tsx`
- 呈现规范：`docs/reporting.md`

---

合入结果、报告与证据均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
