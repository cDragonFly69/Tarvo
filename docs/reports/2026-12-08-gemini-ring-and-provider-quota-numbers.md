# Gemini 额度圆环高清化、提供商数值化与双端自动编译触发报告

## 一句话结论

已完成。Gemini 额度圆环现在只反映自身的 5 小时与每周两层窗口，线条更粗且通过渐变与高精度几何渲染消除了细描边锯齿；打开模型选择器中的提供商列表时，各订阅账号右侧直接展示简洁的剩余百分比数值；版本已升级至 `1.4.216` 并推送标签至远端仓库，自动触发了 Windows 与 macOS 双端安装包的 GitHub Actions 编译。

## 做完了什么

本次围绕侧边栏圆环清晰度、模型提供商切换效率以及云端双端自动构建三项体验完成了同步改造。

- Gemini 额度圆环收敛为五小时与周两层并提升线条质感：在 `src/renderer/src/components/status-bar/usage/ProviderQuotaRing.tsx` 中，将 Antigravity 的圆环数据选择改为仅取 Gemini 分组的 5 小时（外环）与每周（内环）窗口，不再把 Claude/GPT 等其他模型桶混入圆环，其他模型仍完整保留在悬浮卡片中查看；同时将双环描边加粗至外环 `9.6`、内环 `8.4`（`120x120` 高倍采样画布）并引入按健康度区分的线性渐变与 `translateZ(0)` 合成层，减轻 macOS 细环锯齿。
- 打开模型提供商列表直接展示剩余额度数值：在 `src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.ts` 新增 `formatProviderSourceQuotaNumbers`，并在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx` 中将原先多行冗长的额度文字替换为右侧简洁的百分比数值（如 `73% / 40%`，按剩余健康度着色），悬停仍可查看完整窗口明细。
- 补齐云端 macOS 编译的 Rust 工具链并触发双端发布工作流：在 `.github/workflows/build-macos-installer.yml` 增加 `dtolnay/rust-toolchain@stable`（`aarch64-apple-darwin`）确保云端 `build:native` 可稳定构建 `tavro-rust`，并将 `package.json` 版本号更新为 `1.4.216`，推送 `tavro-main`、`main` 分支及 `v1.4.216` 标签至 `cDragonFly69/Tarvo`，自动触发 `Build Windows Installer`（`.exe`）与 `Build macOS Installer`（`.dmg` 与 `.zip`）。

## 没做完什么

以下两项受限于本机工具登录状态与当前在线会话边界，未在本轮直接执行。

- 未通过 `gh run watch` 实时追踪云端 Action 完成结果：本机 GitHub CLI（`gh`）尚未执行 `gh auth login`，无法读取 Actions 运行日志；代码与 `v1.4.216` 标签已通过 SSH 成功推送至 `cDragonFly69/Tarvo`，可在 GitHub 仓库的 Actions 页面直接查看双端编译进度与产物。

## 证据

静态检查、类型校验、13 项单元测试及暗/亮色组件渲染截图均已通过。单元测试证明 Gemini 圆环与提供商列表数值选择均排除 Claude/GPT 干扰，离屏组件截图证明圆环加粗渐变与提供商列表数值排版正常，不替代云端 Actions 最终编译结果。

- 静态与类型检查：4 个改动源码文件通过 `oxfmt`、`oxlint`（0 warnings / 0 errors）与 `oxlint-react-doctor`（0 warnings / 0 errors），`pnpm run tc:web` 全量前端类型检查零错误通过。
- 单元测试：`src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.test.ts`、`provider-field-quota-summary.test.ts` 与 `provider-source-categories.test.ts` 共 3 个测试文件 13 项用例全部通过。
- 组件渲染截图：

![侧边栏额度圆环暗色渲染](assets/2026-12-08-gemini-ring-and-provider-quota-numbers/status-bar__usage__ProviderQuotaRingRail--railVertical.dark.png)

![侧边栏额度圆环亮色渲染](assets/2026-12-08-gemini-ring-and-provider-quota-numbers/status-bar__usage__ProviderQuotaRingRail--railVertical.light.png)

![模型提供商列表剩余额度数值渲染](assets/2026-12-08-gemini-ring-and-provider-quota-numbers/native-chat__session__options__controls__NativeChatModelSources--withAccountQuotas.dark.png)

## 用户怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 执行以下命令，可复核最新远端分支、标签与本次新增的单元测试。

```bash
cd /Users/dragonfly/codeproject/Tavro
git ls-remote --tags --heads tarvo
./node_modules/.bin/vitest run --config config/vitest.config.ts src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.test.ts
```

如需在浏览器查看自动触发的 Windows `.exe` 与 macOS 安装包编译进度，可直接访问 `https://github.com/cDragonFly69/Tarvo/actions`。

## 参考

核心改动位于 `src/renderer/src/components/status-bar/usage/ProviderQuotaRing.tsx`、`src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.ts`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx`、`.github/workflows/build-macos-installer.yml` 与 `package.json`。
