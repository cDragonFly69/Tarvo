# 第二十四批 Tavro Shield 二期、Skill 统计、单会话用量胶囊与多供应商额度修复集成交付报告

日期：2026-12-22
范围：合入 5 项已过审分支（`df33d80af`、`6312d9769`、`c114b0526`、`bb403d9e9`、`533746806`）、大白话本地更新日志、静态门禁、定向单测、构建前后四视图真实渲染冒烟、签名 arm64 打包与安全暂存安装验证
结论：5 个分支已按顺序 `--no-ff` 合入 `cDragonFly69/rust-all-fixes-and-perf-integration`，静态门禁、12 组定向单测（77/77）及构建前后四视图真实渲染冒烟（4/4）全部通过；签名 arm64 应用已打包并通过校验，因宿主机存在运行中的 `/Applications/Tavro.app` 主进程（PID `22588`），已按安全规则暂存至 `/Users/dragonfly/Applications/Tavro-Staging.app` 并在隔离 profile 下完成 10 秒存活与优雅退出验证，未执行 `git push`。

## 1. 一句话结论

本轮将 Tavro Shield 二期前后端、Skill 使用统计与吃灰排查、单会话用量胶囊与自定义模型单价、以及左下角多供应商额度修复完整合入集成分支，并修复了合入冲突、CLI `nodenext` 动态导入扩展名与安装脚本 `.framework` 软链拷贝问题，完成签名 arm64 打包与安全暂存验证。

## 2. 做完了什么

**五项已过审分支已按顺序 `--no-ff` 合入。** 合入提交依次为 `72bd01980`（`df33d80af`，Shield 二期后端）、`4544f5800`（`6312d9769`，Shield 二期前端）、`abb582598`（`c114b0526`，Skill 统计面板）、`aaaab51af`（`bb403d9e9`，单会话用量胶囊与自定义单价）与 `22a1d0adc`（`533746806`，左下角多供应商额度修复）。合入时保留了 `T3UsageModalHeader.tsx` 与 `ModelPricingDialogTrigger` 双入口，`T3UsageModal.tsx` 同时保留「总览」「消耗明细」「Skill 统计」与「自定义模型单价」；补充了 `SessionUsageCapsulePopover.tsx` 与 `ModelPricingEditor.tsx` 的 `scrollbar-sleek` 样式；确认 `docs/bug-checklist.md` 中 `BUG-068` 与 `BUG-069` 唯一保留；核对 `shield-bridge.ts` 完整实现 `ShieldApi`。

**补充了大白话本地更新日志与打包修复提交。** 在 `src/renderer/src/data/local-changelog.ts` 顶部新增 `release-1.4.217-shield-skills-usage-quota` 条目（`d1b8c3946`），仅保留「新增功能」与「问题修复」两组，全程使用普通用户可读的大白话。打包验证中发现并修复了两个问题：`028c4e844` 为 `src/main/security/shield/shield-session-launch.ts` 的动态导入补齐 `.js` 扩展名以通过 CLI `nodenext` 编译；`a51efc8eb` 为 `scripts/install-macos-app-safely.mjs` 的 `fs.cp` 增加 `verbatimSymlinks: true`，避免拷贝 macOS `Electron Framework.framework` 时破坏内部符号链接导致签名失效。

## 3. 没做完什么

**尚未直接覆盖 `/Applications/Tavro.app`。** 宿主机当前运行着用户主进程 PID `22588`（`/Applications/Tavro.app/Contents/MacOS/Tavro`），按规则严禁触碰或杀掉运行中主进程，因此 `scripts/install-macos-app-safely.mjs` 将新版签名包安全暂存至 `/Users/dragonfly/Applications/Tavro-Staging.app`（`staged-awaiting-exit`）。用户退出当前 Tavro 主进程后，执行 `node scripts/install-macos-app-safely.mjs --apply-staged` 即可完成原子切换。

**没有公证发布与远程推送。** 本地使用开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名与严格校验，未做 Apple 公证，也未执行 `git push`。

## 4. 证据

### 静态门禁、定向单测与构建前冒烟

因宿主机 `pnpm` 切换 `12.18.0` 触发 `ENOEXEC`，按约定使用本地 `node` 与 `./node_modules/.bin/` 执行：`tc:node` 与 `tc:web` 均退出 0；87 个变更文件 `oxfmt --check` 退出 0；`oxlint --deny-warnings` 0 warnings，仅 4 个既有 >300 行大文件（`acp-structured-acquire.ts`、`register-core-handlers.ts`、`antigravity-chat-sign-in.ts`、`codex-app-server-session.ts`）触发 `max-lines` ratchet；12 组定向 Vitest 单测（77/77）及 `scripts/install-macos-app-safely.test.mjs`（6/6）全部通过；构建前四视图真实渲染冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。

- [Node 类型检查](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/tc-web.txt)
- [lint](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/oxlint.txt)
- [格式检查](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/oxfmt-check.txt)
- [定向单测](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/tests-targeted.txt)
- [构建前冒烟](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/smoke-pre.txt)

### 签名 arm64 打包、构建后冒烟与安全暂存验证

使用 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 构建通用 Swift helper，并使用本机缓存的官方 Electron 45.4.1 arm64 分发包离线打包。产物 `dist/mac-arm64/Tavro.app` 与暂存包 `/Users/dragonfly/Applications/Tavro-Staging.app` 均通过 `codesign --verify --deep --strict`；主程序、`tavro-rust` 与 `Electron Framework` 均为 `arm64`；`tavro-rust capabilities` 为 `109 implemented, 109 unique`；三目标 `tavrod-template`（`darwin-arm64`、`linux-arm64-glibc`、`linux-x64-glibc`）与云端地址（`auth.pipimoew.asia`、`relay.pipimoew.asia`）均核验通过；`app.asar` SHA-256 为 `14fdb9112f8e42f0eb7fe64fe207de1308e9644c808505e9a96081748608b454`，包内 8 项 Wave 24 标记全绿。构建后四视图冒烟 `workbench-render-smoke.test.tsx` 4/4 通过。暂存包在隔离 profile `/tmp/tavro-wave24-profile.XEYxRa` 下启动（PID `55646`），存活 10 秒后优雅 TERM 退出，派生进程 `55788` 与临时目录已清理，原主进程 `22588` 未受任何影响。

- [资源与原生构建日志](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/build-mac-full.txt)
- [离线 Electron 打包日志](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/build-mac-mirror.txt)
- [产物校验](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/package-verification.txt)
- [包内标记核验](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/asar-markers.txt)
- [构建后冒烟](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/smoke-post.txt)
- [暂存与隔离启动记录](assets/2026-12-22-wave24-shield-p2-skills-usage-quota-install/install.txt)

## 5. 怎么自己复核

退出当前运行中的 Tavro 后，可执行以下命令完成原子切换并复核：

```sh
node scripts/install-macos-app-safely.mjs --apply-staged
codesign --verify --deep --strict /Applications/Tavro.app
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

本轮提交保留在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
