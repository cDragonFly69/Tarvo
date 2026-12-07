# 清理旧 Dravion 残留并统一仓库为 Tavro

## 1. 一句话结论

已完成。本机旧 Swift 仓库、11 个历史 worktree、11 个历史分支和 2 个临时应用包已全部清理，源码内部的 `dravion-tools` 与 `dravion-doubao-bridge` 命名已重构为 `tavro` 并通过桌面端与节点端类型检查，仓库目录已重命名为 `~/codeproject/Tavro`。

## 2. 做完了什么

本次清理和改名围绕「本机只保留唯一一份 Tavro 源码」展开，不丢失现有功能与本地数据。

- 清理旧源码、旧工作区与临时应用包：删除 `~/codeproject/Dravion-oss`（197 MB）、`~/codeproject/Dravion-wt/`（3.9 GB）、`.worktrees/`、`~/.codex/worktrees/openbot-capabilities/Dravion`、`~/WorkBuddy/Worktrees/Dravion/desktop-scheduler-visuals-335020cc`，以及 `/Applications/.Tavro-quota-recovery.app`（1.3 GB）和 `.dravion/previous-Tavro-*`（1.3 GB）；删除全部 11 个历史分支，仅保留 `main` 与 `tavro-main`（均指向最新提交 `8e3e73da8`）。
- 重构源码内部 `dravion` 命名：将 `src/main/dravion-tools/`、`src/renderer/src/components/dravion-tools/`、`src/shared/dravion-tools/`、`src/preload/api/dravion-tools-bridge.ts` 及对应 IPC 通道、Store 动作、i18n 键和测试文件统一重命名为 `tavro-tools` / `tavroTools` / `TavroTools`（共更新 63 个文件）；将 `dravion-doubao-bridge` 改名为 `tavro-doubao-bridge` 并重新编译生成 `native/doubao-macos/.build/release/tavro-doubao-bridge`；同步更新 `config/dravion-migration-sources.json` 中的路径清单。
- 重命名本机仓库目录：将 `/Users/dragonfly/codeproject/Dravion` 重命名为 `/Users/dragonfly/codeproject/Tavro`。

## 3. 没做完什么

以下三类引用属于兼容层或外部地址，为避免破坏钥匙串登录态、历史数据迁移与自动更新，本次刻意保留。

- macOS 钥匙串与旧目录兼容配置：`src/shared/product/product-identity.json` 中的 `macKeychainName: "Dravion"`、`legacyRuntimeDataDirectories: ["Dravion", "orca"]` 等字段未改，改动会导致已登录凭据失效并重复触发系统钥匙串弹窗。
- 本地保留目录 `.dravion/legacy-local-state/` 与 `.dravion/macos-signing-identity.json`：按仓库约定保留本地状态与签名证书配置。
- GitHub 远端地址 `cDragonFly69/Dravion`：当前 GitHub 远端仓库名未改，若直接修改自动更新配置会导致检查更新返回 404；待 GitHub 远端仓库同步改名后再一并更新。

## 4. 证据

以下校验在目录重命名前后依次通过，证明清理彻底、重构未引入类型或迁移清单回归。

- 磁盘与 Git 状态：`git worktree list` 仅剩唯一主工作区，`git branch -a` 仅剩 `main` 与 `tavro-main`，`~/codeproject/` 下不再存在 `Dravion`、`Dravion-oss` 或 `Dravion-wt`。
- 原生辅助程序重编：`node config/scripts/native-build/macos/build-doubao-macos.mjs` 退出码 0，产出 `native/doubao-macos/.build/release/tavro-doubao-bridge`（507672 字节）。
- 类型与清单校验：`pnpm tc:web` 与 `pnpm tc:node` 均退出码 0；`node config/scripts/preflight/migration/verify-dravion-migration.mjs` 的清单文件校验与 `[verify] typecheck` 均通过（仅在既有的未提交文件 `dsh-purge-gate.ts`、`claude-leak-health.ts`、`system-proxy-probe.ts` 的 `child_process` 边界检查处退出，与本次重构无关）。

## 5. 用户怎么自己复核

在重命名后的新目录 `/Users/dragonfly/codeproject/Tavro` 执行以下命令即可复核。

```bash
cd /Users/dragonfly/codeproject/Tavro
git worktree list
git branch -a
npm_config_manage_package_manager_versions=false pnpm tc:web
npm_config_manage_package_manager_versions=false pnpm tc:node
```

## 6. 参考

- 重构后的工具主进程目录：`src/main/tavro-tools/`
- 重构后的工具渲染层目录：`src/renderer/src/components/tavro-tools/`
- 重构后的工具共享契约目录：`src/shared/tavro-tools/`
- 重构后的预加载桥接：`src/preload/api/tavro-tools-bridge.ts`
- 重构后的豆包原生桥接：`native/doubao-macos/.build/release/tavro-doubao-bridge`
