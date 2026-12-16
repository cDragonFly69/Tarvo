# 第二批 9 项分支合入、全套门禁与 macOS arm64 重装报告

2026-12-16，基于 `8d209a5f1`，在分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上按任务顺序使用 `--no-ff` 合入了第二批全部 9 个已审查分支，补充一次集成修复提交 `8a66e1896`。合并后的代码通过全部类型、格式、lint 与 Vitest 门禁，已打包并原子替换 `/Applications/Tavro.app`，构建产物已清理，未执行 `git push`。

## 1. 合入与冲突处理

9 个分支全部按低冲突优先顺序合入成功，形成 9 个合并提交，其中 `docs/bug-checklist.md`、`TitlebarLeftControls.tsx` 与 composer 的 5 个文件需要人工解决冲突。其余跨分支改动由 Git 自动合并，合并后逐项核对了任务列出的功能保留红线。

- `cDragonFly69/fix-quota-protection-1pct`：合并提交 `a44e70248`，无冲突。
- `cDragonFly69/fix-sse-jitter-and-bot-settings-model`：合并提交 `a764ad6b5`。`docs/bug-checklist.md` 统一顺延为 `BUG-040`（Codex 额度保护）、`BUG-041`（Bot 设置模型弹窗与同步）、`BUG-042`（SSE 滚动抖动），编号连续且无重号。
- `cDragonFly69/ui-account-switcher-exhausted-sort`：合并提交 `1dae9f2d9`，无冲突。周额度耗尽沉底、红色标识与 1%–5% 淡黄提示均保留在 `SidebarAccountSwitchView.tsx` 与 `SidebarAccountPopoverParts.tsx`，账号行直开订阅视图、设置行系统菜单与更新按钮最右由后续合并保留。
- `cDragonFly69/ui-subsession-unified-header`：合并提交 `8bc38506c`，无冲突。
- `cDragonFly69/ui-network-pane-width-and-statusbar-align`：合并提交 `712a7869f`，无冲突。
- `cDragonFly69/ui-polish-4-fixes-header-sidebar-context`：合并提交 `1e89af238`，无冲突。账号弹层拆分与更新按钮移位、共享品牌滑块、上下文圆环下移和去竖线均保留。
- `cDragonFly69/ui-windows-titlebar-layout`：合并提交 `b2a894fe3`。`TitlebarLeftControls.tsx` 冲突解决为保留 macOS 分支脱离 `SidebarModeSlider`/`SidebarBrandTitle` 后的结构，同时加入 Windows 专用品牌栏与 34px 标题栏/44px 操作栏分支。
- `cDragonFly69/sketch-composer-and-bottom-bar`：合并提交 `b06e195e4`。`NativeChatComposerPane.tsx` 同时保留 edit/launch 模式的 `ring` 通道与普通模式的 `contextUsage`；`NativeChatComposerWorkspace.tsx` 融合紧凑 4px/26px/6px 底栏、行内 compact 圆环与独立的上下文页脚；`NativeChatComposerActions.tsx` 保留右侧模型/权限/翻译开闭两态布局；`NativeChatContextUsageRing.tsx` 合并 compact 与非 compact 两种样式；对应测试同时保留两套断言。
- `cDragonFly69/fix-font-gemini-and-worker-mentions`：合并提交 `006ba7c73`，无冲突。

集成修复提交 `8a66e1896` 补齐了合并后遗漏的上下文类型导入，调整周额度视图测试以匹配拆分后的账号弹层（直接渲染账号视图，不再点击旧开关），并修复两处报告证据脚本的格式与 lint 问题。

## 2. 门禁结果

以下命令均在最终代码提交 `8a66e1896` 上执行并通过。

| 检查 | 结果 |
| --- | --- |
| Web / Node / CLI 三端 TypeScript 类型检查 | 三端均退出 0，零报错 |
| 本批 165 个变更文件的 `oxfmt --check` | 通过，全部格式正确 |
| 本批 155 个变更代码文件的 `oxlint --deny-warnings` | 退出 0，0 warning / 0 error |
| 本批 30 个变更 Vitest 测试文件 | 30 个文件、157 项测试全部通过 |
| 关联既有 Vitest 回归（17 个文件） | 17 个文件、124 项测试全部通过 |
| Rust Release 二进制核验 | `native/tavro-rust/.build/darwin-arm64/tavro-rust` 存在且可执行，`capabilities` 输出 109 项且全部唯一；本批无 Rust 改动，无需重编 |

完整门禁记录见 [gates.txt](assets/2026-12-16-wave2-9-branches-merge/gates.txt)。

## 3. 打包、安装与清理

按仓库标准流程重建工作区包、CLI、Electron 主进程与渲染进程、Web 客户端投影和移动 Web 包，再用 `build-mac-local.mjs --publish never` 生成开发签名包，版本号为 `1.4.217-local.1797400331431.8a66e189628b`。`codesign --verify --deep --strict` 在构建目录与安装目录均通过，主二进制 `Tavro` 与 `tavro-rust` 均为 arm64 Mach-O，包内 `tavro-rust capabilities` 输出 109 项。

新包先通过 `ditto` 复制到 `/Applications/Tavro.app.new` 并复核版本、签名与二进制完整性，再通过两次 `mv` 原子切换到 `/Applications/Tavro.app`，随后删除旧备份。`dist/` 及其中生成的 `.dmg`、`.zip`、blockmap 与未压缩 `.app` 已全部删除，磁盘上只保留 `/Applications/Tavro.app` 一份 Tavro 应用包。当前运行中的旧 Tavro 进程未被强制退出，重启应用后新版本生效；工作区 `git status` 干净，未执行推送。

完整版本、签名与安装记录见 [package-verification.txt](assets/2026-12-16-wave2-9-branches-merge/package-verification.txt)。

## 4. 复核方式

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration` 下可执行以下命令复核关键结果。

```sh
export npm_config_manage_package_manager_versions=false
export pnpm_config_manage_package_manager_versions=false
export PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false

node config/scripts/workspace-package-build/build-workspace-packages.mjs
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.cli.json

codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
/Applications/Tavro.app/Contents/MacOS/tavro-rust capabilities | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);console.log(j.implemented.length,new Set(j.implemented).size)})'
```

本批 30 个变更测试文件清单可由 `git diff --name-only --diff-filter=AM 8d209a5f1..8a66e1896 | grep -E '\.(test|spec)\.(ts|tsx)$'` 取得，交给 `node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2` 执行。

## 5. 参考

- 上一轮 24 分支集成报告：`docs/reports/2026-12-16-all-fixes-perf-integration-merge.md`
- 第二波分项报告：`docs/reports/2026-12-16-fix-quota-protection-1pct.md`、`docs/reports/2026-12-16-sse-jitter-and-bot-settings-model-sync.md`、`docs/reports/2026-12-16-account-switcher-exhausted-sort.md`、`docs/reports/2026-12-16-subsession-unified-header.md`、`docs/reports/2026-12-16-network-pane-width-and-statusbar-align.md`、`docs/reports/2026-12-16-ui-polish-4-fixes.md`、`docs/reports/2026-12-16-windows-titlebar-layout.md`、`docs/reports/2026-12-16-composer-and-bottom-bar-implementation.md`、`docs/reports/2026-12-16-restore-font-gemini-and-worker-mention-dedup.md`
- 呈现规范：`docs/reporting.md`
