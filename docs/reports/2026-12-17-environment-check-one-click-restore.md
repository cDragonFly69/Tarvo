# 环境检测一键修复前自动备份与一键恢复原配置报告

日期：2026-12-17
范围：在独立分支 `cDragonFly69/feat-environment-check-one-click-restore` 上为 Muyu 1:1 环境检测补齐修复前原始配置备份、单项恢复与全部恢复能力，并完成后端与前端测试、双主题截图与本地提交
结论：环境检测现在会在任何可回滚修复写入前保存原始配置，修复后可逐项恢复或一键恢复全部；代码、测试与截图证据齐全，尚未推送也未打包安装。

## 1. 一句话结论

环境检测的「一键修复」现在会先把将被改动的系统时区、地区、系统语言与定位服务设置持久化备份，修改完成后每个被修复的检测项旁边都会出现「恢复原配置」按钮，底部操作栏也会出现带项数提示的「一键恢复全部」按钮。恢复会先校验备份目标再执行还原，恢复失败时保留快照并显示错误，用户可以重试。相关单测、组件测试、Node 与 Web 类型检查、格式与 lint 已通过，改动已提交到本地分支，尚未推送、打包或替换已安装应用。

## 2. 做完了什么

**已盘点 8 项检测中真正会写入系统的修复动作。** 一键修复只会改动四个检测项对应的系统设置：时区项在 macOS 通过 `osascript` 调用 `systemsetup -settimezone`，在 Windows 通过 `tzutil.exe /s`，在 Linux 通过 `timedatectl set-timezone`；位置一致性项的地区修复在 macOS 写入 `NSGlobalDomain` 的 `AppleLocale` 与 `Country`，在 Windows 写入 `HKCU\Control Panel\International\Geo` 的 `Name` 与 `Nation`，在 Linux 通过 `localectl set-locale LANG=…`；系统语言项在 macOS 写入 `NSGlobalDomain.AppleLanguages`，在 Linux 共用 `LANG`；定位服务项仅在 Windows 写入 `ConsentStore\location\Value`、在 Linux 写入 `org.gnome.system.location enabled`，macOS 仍为手动设置。代理 IP、IP 稳定性、DNS 泄漏与 AI 接口连通性四项只有检测和指引，不做自动写入，因此不会产生待恢复项。修复动作拆分到 `src/main/muyu/environment-check/environment-check-fix-platforms.ts` 与 `environment-check-fix-mutations.ts`，主流程仍在 `environment-check-fix.ts`。

**修复前自动保存原始配置，且重复修复不会覆盖最初快照。** 每次修复先按将执行的动作列出备份目标，读取修复前的存在性、原值、目标路径与脱敏摘要，然后通过临时文件加 `rename` 原子写入 `userData/muyu-environment-check-backups/fix-backups.json`，目录权限 `0700`、文件权限 `0600`。如果同一检测项已有快照，第二次点击一键修复会直接跳过读取与写入，保留用户最初的原始配置。相关实现位于 `src/main/muyu/environment-check/environment-check-backup-model.ts`、`environment-check-backup-store.ts`、`environment-check-backup-capture.ts` 与入口 `environment-check-backup.ts`。

**支持单项恢复与全部恢复，并带路径安全校验。** 新增 `backups` 与 `restore` 两个 IPC 方法和服务层编排；恢复时逐项检查快照目标是否在白名单中、路径是否包含 `..` 等穿越片段、时区与 locale 取值是否合法，避免执行任意命令或访问任意路径。原有设置存在时按原值精确写回，修复前不存在时删除或重置新增条目；成功后清除该项快照并重新检测该项，全部恢复成功后刷新完整报告；失败时保留快照并返回清晰错误信息。相关实现位于 `environment-check-backup-validation.ts`、`environment-check-backup-restore.ts`、`environment-check-restore-action.ts`、`environment-check-ipc.ts`、`environment-check-service.ts` 与 `src/preload/api/muyu-environment-check/environment-check-api.ts`。

**审查加固已完成。** 修复了跨检测项共享底层目标会重复采集的问题：备份和恢复都按目标唯一键去重并只采用最早捕获的原始快照，后执行的修复不会再拿已修复值覆盖原值；macOS `AppleLanguages` 现在同时解析带引号和无引号数组元素；Windows 注册表、Linux gsettings 与 localectl 采集仅在明确匹配「不存在」输出时才记为缺失，权限不足、超时或工具缺失会直接报错中止修复；时区备份被标记为不存在时在恢复校验阶段拒绝；管理员授权取消或修复未生效时自动清理本次新增的残留备份且不影响此前已有备份；恢复进行中禁用一键修复按钮。回归测试位于 `src/main/muyu/environment-check/environment-check-backup-hardening.test.ts`，解析分离到 `environment-check-capture-parsing.ts`。

**前端提供逐项与全部恢复入口，状态与文案完整。** 有备份的检测项在操作区显示「恢复原配置」按钮，tooltip 显示备份时间与脱敏摘要；底部操作栏在有可恢复项时显示「一键恢复全部 (N)」，点击后先出现包含恢复项数和影响说明的二次确认条。恢复过程中按钮进入 loading 并禁用重复点击，完成后弹出 toast 并自动刷新列表。状态逻辑在 `use-muyu-environment-check.ts`，界面在 `MuyuEnvironmentCheckPanel.tsx`、`MuyuEnvironmentRestoreControls.tsx` 与 `MuyuEnvironmentCheckBanners.tsx`；新增 12 条文案已同步到全部 11 个语种 locale、`en-runtime-required.json`，并通过 runtime 与 protected-copy 校验。新增状态只存在局部 hook 内，返回值继续用 `useMemo` 稳定引用，没有新增返回新数组或新对象的 Zustand 或外置 store selector。

## 3. 没做完什么

**没有在真实 macOS 管理员授权提示或真实 Windows/Linux 系统上执行端到端恢复。** 本轮通过注入命令执行器的单元测试验证了备份、恢复与失败保留逻辑，以及通过无头 Chromium 验证了界面渲染，但没有实际改动本机系统时区或语言。因为这会改变本机全局系统设置并要求管理员授权，需要你在确认后自行在真实环境点击一键修复与恢复来验收。

**组合本地化校验脚本仍有 4 个与本功能无关的既有告警。** `verify-localization-catalog.mjs` 报告 4 处已有文案 key 被复用为不同 fallback 文本（`appRail.updates.availableHint`、`sidebar.cardSlot.needsYou`、`bots.chats.unread`、`t3Usage.openOverview`），这些文件和文案不在本次改动范围内，改动前分支即存在；本次新增的 12 条文案没有缺失、插值不匹配或多余 key。若要清掉这 4 条告警，需要单独调整对应界面的 key 与翻译，建议另开任务处理。

**没有推送、打包或替换 `/Applications/Tavro.app`。** 按任务要求只做了本地分支提交，安装包与真实应用窗口内的点击验收留待后续集成。

## 4. 证据

### 测试

环境检测关联的 6 个 Vitest 文件共 47 项全部通过，耗时约 0.9 秒。后端 `environment-check-backup.test.ts` 覆盖修复前自动备份、重复修复保留初始快照、存在的原值精确还原、原本不存在干净删除、磁盘持久化与权限 `0600`、恢复失败保留快照与重试、路径穿越和非白名单目标拒绝、备份采集失败时不执行任何写入；新增 `environment-check-backup-hardening.test.ts` 覆盖跨项共享目标去重与 restore-all 保留最初原值、历史重复快照去重、混合引号/无引号 `AppleLanguages` 解析、注册表/gsettings/localectl 缺失与权限或未知错误区分、时区不存在备份校验、取消与未生效修复的残留备份清理；前端 `MuyuEnvironmentCheckPanel.test.tsx` 覆盖单项恢复、恢复全部二次确认、loading 防重复点击、失败保留按钮提示与恢复中禁用一键修复按钮。完整输出见 [测试记录](assets/2026-12-17-environment-check-one-click-restore/tests.txt)。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-environment-check-one-click-restore
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/muyu/environment-check src/shared/muyu/environment-check \
  src/renderer/src/components/muyu-environment-check --maxWorkers=2
```

Node 与 Web 类型检查均退出 0，全部改动文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 均退出 0。`en-runtime-required` 校验与 protected-copy 校验退出 0；此前组合文案校验的 4 条既有复用告警本轮未改动。完整输出见 [类型检查](assets/2026-12-17-environment-check-one-click-restore/typecheck.txt)、[格式与 lint](assets/2026-12-17-environment-check-one-click-restore/format-lint.txt) 与 [本地化校验](assets/2026-12-17-environment-check-one-click-restore/localization.txt)。

```sh
npx tsc -p config/tsconfig.node.json --noEmit
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
npx oxfmt --check <改动文件>
npx oxlint --deny-warnings <改动代码文件>
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
node config/scripts/localization/catalog-validation/protected-copy-keys.mjs
```

### 截图

以下截图由组件 fixture 在无头 Chromium 中渲染真实 `MuyuEnvironmentCheckPanel` 组件得到，视口宽度 592px、2 倍像素密度，包含「全部检测通过且三项存在备份」与「点击恢复全部后展开二次确认」两种状态。截图只证明界面在明暗双主题下的布局、按钮与确认条渲染正常，不证明真实系统配置已被改动。

![已修复并出现逐项恢复按钮与恢复全部入口（浅色）](assets/2026-12-17-environment-check-one-click-restore/muyu-environment-check__MuyuEnvironmentCheckPanel--restoredWithBackups.light.png)

![已修复并出现逐项恢复按钮与恢复全部入口（深色）](assets/2026-12-17-environment-check-one-click-restore/muyu-environment-check__MuyuEnvironmentCheckPanel--restoredWithBackups.dark.png)

![一键恢复全部的二次确认状态（浅色）](assets/2026-12-17-environment-check-one-click-restore/muyu-environment-check__MuyuEnvironmentCheckPanel--restoreAllConfirm.light.png)

![一键恢复全部的二次确认状态（深色）](assets/2026-12-17-environment-check-one-click-restore/muyu-environment-check__MuyuEnvironmentCheckPanel--restoreAllConfirm.dark.png)

### 备份存储与恢复语义

快照写入 `join(userData, 'muyu-environment-check-backups')/fix-backups.json`，记录检测项 ID、每个目标的路径或配置键、修复前是否存在、原始值、备份时间与脱敏摘要；同一检测项已有快照时不重新读取也不覆盖。恢复前校验目标白名单、路径穿越片段与取值格式，成功后清除该项快照并重跑检测，失败时保留快照并把错误信息返回界面。

## 5. 需要你决定的问题

目前没有需要你决定的分叉；是否把该分支推送到远端与打包安装，等你确认后再做。

## 6. 怎么自己复核

在仓库根目录执行以下命令可复跑关联测试、类型检查与本地化校验。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/feat-environment-check-one-click-restore
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/muyu/environment-check src/shared/muyu/environment-check \
  src/renderer/src/components/muyu-environment-check --maxWorkers=2
npx tsc -p config/tsconfig.node.json --noEmit
npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs
node config/scripts/localization/catalog-validation/protected-copy-keys.mjs
TAVRO_BACKGROUND_LAUNCH=1 TAVRO_FIXTURES_BROWSER="/Users/dragonfly/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell" \
  node config/scripts/component-fixtures/fixtures-shot.mjs \
  'muyu-environment-check/MuyuEnvironmentCheckPanel:restoredWithBackups' \
  'muyu-environment-check/MuyuEnvironmentCheckPanel:restoreAllConfirm' \
  --theme both --scale 2 --out docs/reports/assets/2026-12-17-environment-check-one-click-restore
```

要验证真实恢复效果，可在应用里打开环境检测，点击一键修复后查看 `~/Library/Application Support/Tavro/muyu-environment-check-backups/fix-backups.json`，再点击「恢复原配置」或「一键恢复全部」确认系统设置回到修复前的值。

## 7. 参考

- 需求来源：用户在环境检测功能反馈中提出的「必须支持一键恢复之前的配置」
- 备份与恢复入口：`src/main/muyu/environment-check/environment-check-backup.ts`
- 测试：`src/main/muyu/environment-check/environment-check-backup.test.ts`、`src/main/muyu/environment-check/environment-check-backup-hardening.test.ts`、`src/renderer/src/components/muyu-environment-check/MuyuEnvironmentCheckPanel.test.tsx`
- 呈现规范：`docs/reporting.md`

---

全部代码、测试、截图与报告已本地提交在 `cDragonFly69/feat-environment-check-one-click-restore` 分支，未执行 `git push`、未打包、未修改 `/Applications/Tavro.app`。
