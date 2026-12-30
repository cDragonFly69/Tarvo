# 修复 Tavro 与 Orca 数据目录共存时无法启动

## 1. 一句话结论

已修复并重新安装签名版应用。现在机器上同时存在 Tavro 与 Orca 数据目录时，Tavro 桌面端与命令行都可以正常启动，双方数据目录互不覆盖、互不软链。

## 2. 做完了什么

本次修复解决了同一台机器安装并运行 Orca 后导致 Tavro 启动预检报错退出的问题。

此前 `migrateLegacyUserDataDirectory` 只要发现规范目录 `Tavro` 和旧目录 `orca`（或 `Dravion`）同时非空，就直接抛出错误并中止启动。当本机运行官方 Orca 后，它会在系统应用支持目录下创建独立的 `orca` 目录，而 Tavro 已在 `Tavro` 目录中保存着现有数据，于是每次启动 Tavro 都会触发该错误。

现在启动迁移逻辑改为优先检查规范目录：只要规范目录已存在且非空，就直接沿用规范目录返回，不再扫描、移动、合并或软链任何旧目录；只有规范目录尚不存在或为空目录时，才执行首次旧数据迁移，且在存在多个非空旧目录时仍然拒绝猜测并报错。改动同步落在 `src/shared/product/migrate-product-data-directory.ts`、两份对应单测以及两个工作树中，并基于当前集成工作树重新编译 CLI、桌面端并签名安装到 `/Applications/Tavro.app`。

## 3. 没做完什么

`check:changed` 共 31 项检查中有 1 项未通过，即 `localization catalogs`。失败项均为当前分支 `HEAD` 上既有缺失的机器人目录页、右侧网络栏与侧栏本地化键（位于 `BotsDirectoryPage.tsx` 及 `en-runtime-required.json`），与本次目录迁移改动无关，本次未顺带改动本地化目录文件。如要清零该检查，需在相应功能分支单独运行 `pnpm run sync:localization-catalog` 与 `pnpm run sync:localization-runtime-catalog`。

## 4. 证据

以下证据分别证明迁移单测不变量、代码质量门禁以及真实签名安装包在 `Tavro` 与 `orca` 双目录并存时的启动就绪状态。

- 单元测试与门禁：在集成工作树运行 3 份测试文件共 16 项单元测试全部通过，覆盖首次迁移、空目标目录迁移、目标已存在时与 `Dravion`/`orca` 目录和平共存、双旧目录冲突拒绝及幂等性。`pnpm check:changed --base=HEAD` 中 30/31 项通过，包括格式、`oxlint`、四套类型检查、`main-sync-fs-ratchet` 与 `main-blocking-helper-ratchet`（唯一失败为上述基线已有的 `localization catalogs`）。
- 签名安装与真实启动验证：新包以固定开发证书（Team `GLW4LC32UW`，版本 `1.4.265-local.1798615308657.75ae90b4c627`）原子替换至 `/Applications/Tavro.app`。在本机同时保留两个真实非空目录的前提下，以 `TAVRO_BACKGROUND_LAUNCH=1` 启动并通过 `node out/cli/index.js status --json` 探测，应用运行时状态为 `ready`、桌面窗口状态为 `available`、图状态为 `ready`，无迁移报错，且两个目录均为独立普通目录而非软链。记录见 [launch-verification.json](assets/2026-12-29-tavro-orca-coexistence-startup/launch-verification.json)。

## 5. 用户怎么自己复核

直接从“应用程序”打开 Tavro，或在集成工作树执行以下命令复核迁移测试与 CLI 状态。

```bash
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
pnpm test src/shared/product/migrate-product-data-directory.test.ts src/main/startup/profile-startup/migrate-legacy-user-data-directory.test.ts src/main/startup/profile-startup/ready-app-identity.test.ts --maxWorkers=2
node out/cli/index.js status --json
```

## 6. 参考

- 迁移核心实现：`src/shared/product/migrate-product-data-directory.ts`
- 迁移单元测试：`src/shared/product/migrate-product-data-directory.test.ts`、`src/main/startup/profile-startup/migrate-legacy-user-data-directory.test.ts`
- 打包身份入口：`src/main/startup/profile-startup/ready-app-identity.ts`、`src/main/startup/main-process-preflight.ts`、`src/cli/index.ts`
- 相关架构决策：`docs/decisions.md`（ADR-082）
