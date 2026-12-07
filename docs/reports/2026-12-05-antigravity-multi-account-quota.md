# Antigravity 非当前账号额度刷新修复

日期：2026-12-05。范围：R97 原生账号与额度，OT 桌面阶段。

## 1. 一句话结论

两个已保存账号现在都能独立查询额度，查询不会切换当前登录。源码修复、真实双账号验证和桌面构建已完成，正在运行的安装版尚未替换。

## 2. 做完了什么

原来的额度服务只查询当前账号，另一个账号仅在曾被选中过时才可能有缓存。手动刷新没有补查它；界面收到刷新中状态后，也仍按时间戳为零显示“尚未更新”。这两处共同造成截图中的现象。

**所有已保存账号参与刷新。** 非当前账号接入原有 Antigravity 刷新周期，自动查询按 60 秒节流，手动刷新可立即重试。各账号独立发布结果，一个账号失败不会阻止其他账号更新。没有新增轮询器、RPC 或额度数据库。

**查询保持账号隔离。** 复用官方 agy 的只读 `/usage`、现有加密账号库及凭据文件权限实现。每次查询使用独立临时目录与强制文件凭据模式，清除其他认证选择器，结束后删除临时明文。CLI 刷新后的令牌只在身份、原凭据和账号选择仍一致时更新对应的加密快照，不覆盖系统当前登录。

**状态能说明实际进度。** 首次查询显示“正在刷新…”，成功显示额度和更新时间，失败显示已有的错误分类。账号切换或取消后，旧请求不能再把结果写进活动状态或账号缓存。

## 3. 验证边界

本轮没有打包替换、重启日常应用、提交或推送。安装版需要包含这次修改的新构建才能显示修复效果；仓库中的生产构建已经通过。

独立账号查询要求 agy 1.5.24 或更新版本，因为该版本的隔离行为已通过真实验证。更旧版本明确提示更新，避免误读当前账号。macOS 已实测；Linux、Windows 和远端主机没有实机验证，仍沿用执行主机服务及既有跨平台权限、进程接口。

全仓检查仍未通过。最终门禁覆盖共享工作区 1,189 个变动文件，49 项中 22 项通过、27 项失败；四个类型检查项目通过。失败包括其他改动的格式、静态规则、翻译和导入边界，以及系统环境测试在沙箱中无法确认进程身份导致的 16 项失败。最终门禁没有报告本轮修改文件的新诊断。

## 4. 证据

针对性测试共 4 个文件、30 项通过，最终运行 615 毫秒，设置了 60 秒硬超时和最多 2 个 worker。测试覆盖独立凭据与刷新令牌保存、切换和删除竞态、取消清理、身份不匹配拒绝、旧 CLI 阻止查询，以及按账号缓存和错误隔离。

[测试记录](assets/2026-12-05-antigravity-multi-account-quota/targeted-tests.txt)、[完整验证摘要](assets/2026-12-05-antigravity-multi-account-quota/verification.json)和[源码哈希](assets/2026-12-05-antigravity-multi-account-quota/source-manifest.json)均已保存。所属文件的格式、lint 和差异空白检查通过。

真实 agy 1.5.24 查询中，非当前账号在 8.76 秒内返回四条额度，当前账号在 6.89 秒内返回四条额度。查询前后选中账号和系统登录凭据逐字一致，临时目录全部清理。真实账号库只读，验证中的令牌更新留在内存，回执不含邮箱、账号 ID 或凭据。

[真实双账号回执](assets/2026-12-05-antigravity-multi-account-quota/live-smoke.json)和[可重放脚本](assets/2026-12-05-antigravity-multi-account-quota/live-smoke.ts)证明查询与隔离行为，不代表已替换安装版。生产 main、preload、renderer 构建分别用时 5.21 秒、82 毫秒和 15.06 秒，preload 契约和 renderer 启动图检查通过。[构建记录](assets/2026-12-05-antigravity-multi-account-quota/desktop-build.txt) · [最终门禁](assets/2026-12-05-antigravity-multi-account-quota/changed-checks-final.txt)

以下截图使用合成账号和固定额度，证明实际组件能呈现成功、刷新中与失败。组件内容尺寸为 480 × 760 CSS 像素，三种状态均验证了深浅主题，共六张截图；无头浏览器和 fixture 服务已关闭。这些图不是用户账号的实机截图。

![两个账号均显示额度](assets/2026-12-05-antigravity-multi-account-quota/screenshots/status-bar__usage__ProviderQuotaRingRail--antigravityAccountsUpdated.dark.png)

![首次查询显示正在刷新](assets/2026-12-05-antigravity-multi-account-quota/screenshots/status-bar__usage__ProviderQuotaRingRail--antigravityAccountsLoading.light.png)

![单个账号查询失败显示原因](assets/2026-12-05-antigravity-multi-account-quota/screenshots/status-bar__usage__ProviderQuotaRingRail--antigravityAccountsFailed.dark.png)

## 5. 怎么自己复核

在本仓库使用 Node 24.22.3、pnpm 12.18.0 和已安装依赖。下面的命令重跑账号隔离与缓存测试，不需要真实凭据，也不会发送模型请求。

```sh
cd /Users/dragonfly/codeproject/Tavro
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
export PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm test \
  src/main/rate-limits/providers/antigravity/antigravity-saved-account-usage.test.ts \
  src/main/rate-limits/providers/antigravity/antigravity-usage-fetcher.test.ts \
  src/main/rate-limits/service/service-antigravity-account-race.test.ts \
  src/main/antigravity/native-account-store.test.ts --maxWorkers=2
```

使用包含本次修改的应用构建后，打开 Antigravity 额度浮卡并点击“刷新使用数据”。两个账号各自显示额度或明确错误，首次读取时显示刷新中；当前使用标记不应移动。

## 6. 参考

完成记录见 [OT 桌面阶段](../milestones/OT-desktop.md#antigravity-multi-account-quota-20261205)。修改集中于现有账号、额度服务和浮卡状态显示，保留工作区原有未提交改动。

- [账号额度接入](../../src/main/providers/accounts/provider-antigravity-usage.ts)
- [独立账号查询](../../src/main/rate-limits/providers/antigravity/antigravity-saved-account-usage.ts)
- [刷新与缓存服务](../../src/main/rate-limits/service/service-antigravity-usage.ts)
- [账号凭据一致性检查](../../src/main/antigravity/native-account-service.ts)
- [浮卡状态呈现](../../src/renderer/src/components/status-bar/usage/provider-usage-panel.tsx)

复用检索覆盖本仓库、本机的 Pulse 和 OpenMausBot 源码，并检索 GitHub 中的 CLI 用量和账号隔离实现。本轮沿用已登记的 Pulse 额度解析与 Tavro 原生账号、凭据和进程代码，没有新增外部源码或许可证。
