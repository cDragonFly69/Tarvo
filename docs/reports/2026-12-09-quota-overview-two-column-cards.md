# 额度弹窗两列卡片与进度条布局报告

日期：2026-12-09
范围：额度详情弹窗「总览」双模型两列卡片（方案 A）与单模型池 / 单模型分页两列进度条卡（方案 C1）
结论：两套布局均已落地并通过无头组件夹具与前端静态检查，可直接验收使用。

## 1. 一句话结论

额度详情弹窗现在根据模型池数量采用两套紧凑两列布局：多模型池「总览」按模型分两列卡片并支持点击卡片直达对应分页；单模型池（如 Codex、Claude）以及多模型池的单个模型分页去掉冗余表头，改为左右两列进度条卡。两种布局在 340px 以下窄屏都会自动回退为单列堆叠。改动已通过前端格式化、静态规则、类型检查与多组视觉夹具核验，未引入新的阻断问题。

## 2. 做完了什么

**双模型总览按模型分两列卡片展示。** 当提供商包含两个及以上模型分组（例如 Gemini 与 Claude / GPT）且当前处于「总览」分页时，各个模型分组以独立卡片并排成两列，卡片内部保留各自的时间窗口、状态提示、剩余百分比与独立圆环；每张卡片可直接点击切换到对应模型分页。改动放在 `src/renderer/src/components/status-bar/usage/ProviderQuotaMetricRows.tsx`。

**单模型池与单模型分页改为无标题栏两列进度条卡。** Codex、Claude 等单模型池账号，以及 Antigravity 切换到单个模型分页后，不再显示冗余的「额度 / 剩余」整行标题，而是直接以左右两列进度条卡并排展示 5 小时与每周窗口；进度条复用主题语义色（绿色、琥珀色、≤10% 红色虚线、0% 空槽配红底边框），并保留完整重置倒计时文案。改动同样放在 `src/renderer/src/components/status-bar/usage/ProviderQuotaMetricRows.tsx`。

**紧凑文案与窄屏自适应。** 双模型总览卡内部使用紧凑重置时长（悬停保留完整文案），单模型进度条卡显示完整重置倒计时，避免中英文低额度、已耗尽和重置时间在标准 400px 弹窗宽度下换行或截断；外层均通过容器查询在窄于 340px 时自动回退为单列。

## 3. 没做完什么

**未执行完整桌面端实时弹窗点击录制。** 本次仅对离屏无头组件夹具完成了浅色、深色、英文、重置未知、窄屏和单模型池七组渲染核验，没有启动完整 Electron 应用录制真实弹窗交互，原因是本次改动仅涉及纯展示组件布局与分页切换回调。如需实机确认点击卡片切换分页，可在运行中的 Tavro 左侧栏点击对应提供商的额度环直接操作。

## 4. 证据

### 测试

本次仅改动 `src/renderer/src/components/status-bar/usage/ProviderQuotaMetricRows.tsx`，单文件格式化、`oxlint`（0 警告 0 错误）与 `pnpm tc:web` 全部通过；变更门禁 `pnpm check:changed --base=HEAD` 中与本次改动相关的前端静态检查、4 套 `typecheck`、单元测试、设计系统检查、导入边界与 React Compiler 兼容性检查均通过（失败项均属于并行会话未清理的其他文件，未触碰）。

```sh
env npm_config_manage_package_manager_versions=false pnpm exec oxfmt --write src/renderer/src/components/status-bar/usage/ProviderQuotaMetricRows.tsx
env npm_config_manage_package_manager_versions=false pnpm exec oxlint src/renderer/src/components/status-bar/usage/ProviderQuotaMetricRows.tsx
env npm_config_manage_package_manager_versions=false pnpm tc:web
```

### 构建

已完成本地 Apple Silicon（arm64）签名版 `Tavro.app` 打包（因本机 CommandLineTools 不含 `x86_64` Swift 兼容库，Swift 辅助程序使用 `--single-arch` 构建，随后以 `build-mac-local.mjs --arm64 --dir` 组装签名）。打包内嵌校验与深度签名校验全部通过，未覆盖当前运行中的 `/Applications/Tavro.app`。

- 产物路径：`dist/mac-arm64/Tavro.app`
- 本地版本号：`1.4.217-local.1796814623264.aaed6020df10`
- 签名证书：`Apple Development: 8615085084938 (AMS33SRKPH)`，`codesign --verify --deep --strict dist/mac-arm64/Tavro.app` 退出码 0
- 内置校验：`verify-packaged-daemon-entry`（含 arm64 PTY 终端宿主）、`verify-packaged-plugin-resources`（2 个插件）、`verify-packaged-serve-payload`（75 个资源）、`verify-packaged-mobile-web-bundle`（221 个资源）均返回 OK
- 内置 Rust 运行时：`dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust`，SHA-256 为 `472bc6000c52ebc3e28d5218b8c6a2307e3cb92dd8eb808dd7c75b55197c9826`

### 截图

以下截图由无头组件夹具 `pnpm fixtures:shot` 在 Chromium 中实时渲染并复制到仓库目录。它们证明了组件在标准 400px 弹窗宽度、320px 窄屏宽度、中英文文案、深浅色主题、重置时间未知、双模型总览与单模型池 C1 进度条卡下的真实排版与截断情况；它们不证明 Electron 窗口定位、实时 IPC 刷新或悬停弹出动画。

![单模型池两列进度条卡（深色）](assets/2026-12-09-quota-overview-two-column-cards/single-account-dark.png)

![单模型池两列进度条卡（浅色）](assets/2026-12-09-quota-overview-two-column-cards/single-account-light.png)

![总览双模型两列布局（浅色）](assets/2026-12-09-quota-overview-two-column-cards/overview-light.png)

![总览双模型两列布局（深色）](assets/2026-12-09-quota-overview-two-column-cards/overview-dark.png)

![总览双模型两列布局（英文深色）](assets/2026-12-09-quota-overview-two-column-cards/english-dark.png)

![重置时间未知与已耗尽状态（深色）](assets/2026-12-09-quota-overview-two-column-cards/reset-unknown-dark.png)

![320px 窄屏自动回退单列（深色）](assets/2026-12-09-quota-overview-two-column-cards/narrow-dark.png)

## 6. 怎么自己复核

在仓库根目录执行以下命令重新生成夹具截图，检查输出目录 `.cache/fixtures/` 下的 PNG 图片，并核对单文件检查结果。

```sh
env npm_config_manage_package_manager_versions=false pnpm fixtures:shot status-bar/usage/ProviderQuotaPopoverCard:singleAccount --theme both
env npm_config_manage_package_manager_versions=false pnpm fixtures:shot status-bar/usage/ProviderQuotaPopoverCard:overview --theme both
env npm_config_manage_package_manager_versions=false pnpm fixtures:shot status-bar/usage/ProviderQuotaPopoverCard:english status-bar/usage/ProviderQuotaPopoverCard:narrow status-bar/usage/ProviderQuotaPopoverCard:resetUnknown
env npm_config_manage_package_manager_versions=false pnpm exec oxlint src/renderer/src/components/status-bar/usage/ProviderQuotaMetricRows.tsx
```

## 7. 参考

- 核心改动文件：`src/renderer/src/components/status-bar/usage/ProviderQuotaMetricRows.tsx`
- 组件夹具文件：`src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.fixture.tsx`
- 呈现规范：`docs/reporting.md`

---

当前改动留在工作区分支 `tavro-main` 未提交，仅修改 `src/renderer/src/components/status-bar/usage/ProviderQuotaMetricRows.tsx` 并更新本报告与 `docs/reports/assets/2026-12-09-quota-overview-two-column-cards/` 下七张截图。
