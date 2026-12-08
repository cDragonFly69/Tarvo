# R97 左下角额度环弹层落地

日期：2026-12-08。范围：用户确认的额度环弹层草图，对应 R97 与 OT 桌面阶段。

## 1. 一句话结论

已将确认的设计接入现有额度环弹层。可以按账号查看总览与模型池额度，并通过独立按钮调用原有换号流程；本次交付为源码和真实组件验证，尚未更新已安装的应用。

## 2. 做完了什么

弹层按真实数据生成“总览”“Gemini”“Claude / GPT”导航，其中 Claude / GPT 是一个共同模型池。单模型池省略导航；额度行显示窗口、倒计时、剩余百分比及小圆环，4% 显示“低额度”，0% 显示“已耗尽”。使用现有状态色、字体与基础控件，并将特殊外观收拢到显式可选变体。

账号菜单只切换查看对象，顶部区分“当前使用”和“仅查看此账号”。底部显示备用账号及各模型池最紧窗口，换号继续调用现有服务，等待回执时禁用按钮。可查看但不可切换的账号不会出现换号按钮；失败缓存保留提示且不作为推荐账号。

保留刷新和管理提供商入口。首次读取不伪造百分比或报错，未知重置时间保持未知。支持明暗主题、窄视口、键盘导航与关闭；悬停预览结束保留原焦点，主动打开并关闭后按原生控件规则归还焦点。

## 3. 验证边界

组件使用合成额度、邮箱与回执，证明渲染、交互和回调边界；未登录或实际切换用户账号，不代表真实提供方服务成功。既有本机、远程及 WSL 账号调用路径未重写。

没有构建或替换安装版，因此当前已运行的发行版不会因源码改动自动更新。需要从此工作区构建的应用才能使用本次实现。本轮未提交或推送。

全仓库门禁未通过，最终 42 项中 17 项通过、25 项失败，耗时 63.1 秒。包括模型选择器 `use-antigravity-provider-sources.ts:177` 的 `currentAccount.identityKnown` 类型缺失，以及已有静态规则、迁移、本地化和旧报告格式问题。相关单元测试通过，本轮文件的定向格式、lint 和设计系统检查通过。

上述类型错误来自任务期间变更的模型选择器文件，本轮未写入该目录。全仓库变绿需对应工作区改动修复后重跑门禁；未将这些问题纳入本次额度弹层修改，也不宣称完整构建已通过。

## 4. 证据

真实组件在无头 Chrome 中完成 39 项断言，涵盖模型池、账号查看与显式切换、等待与失败回执、只读账号、账号移除、键盘与悬停焦点、窄屏、未知值、缓存错误、中英文。另捕获九种状态的明暗截图共 18 张，页面错误为零。桌面交互视口为 900 × 960，窄视口为 360 × 900；截图夹具另覆盖 320 像素容器。

[交互回执](assets/2026-12-08-quota-ring-popover/interaction-results.json) · [截图回执](assets/2026-12-08-quota-ring-popover/render-results.json) · [验证脚本](assets/2026-12-08-quota-ring-popover/verify-popover.mjs)

浅色总览直接渲染生产组件；截图中邮箱与额度为合成数据。

![浅色额度弹层](assets/2026-12-08-quota-ring-popover/status-bar__usage__ProviderQuotaPopoverCard--overview.light.png)

深色总览使用相同组件和数据。

![深色额度弹层](assets/2026-12-08-quota-ring-popover/status-bar__usage__ProviderQuotaPopoverCard--overview.dark.png)

窄视口中弹层保持在可视区域内，底部操作可通过滚动到达。

![窄视口中的实际弹层](assets/2026-12-08-quota-ring-popover/popover-narrow.light.png)

定向静态检查回执见 [static-checks.json](assets/2026-12-08-quota-ring-popover/static-checks.json)，最终全仓库门禁输出在 [check-changed.log](assets/2026-12-08-quota-ring-popover/check-changed.log)。本轮相对开始状态的代码差异见 [implementation.diff](assets/2026-12-08-quota-ring-popover/implementation.diff)，交付文件哈希见 [source-scope.json](assets/2026-12-08-quota-ring-popover/source-scope.json)。

工作区有其他未提交工作。本轮未写入聊天模型选择器目录；范围快照记录到该目录有文件在任务期间发生变化，已保留，没有将其回退或计入本轮实现。所有本次启动的无头浏览器与夹具服务均已关闭。

## 5. 怎么自己复核

前提为仓库依赖已安装、Node 24、pnpm 12.18.0 与系统 Chrome 可用。以下脚本启动无头夹具、执行断言、重建截图，并在结束时关闭自己启动的服务；不会操作真实账号。

```sh
cd /Users/dragonfly/codeproject/Tavro
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node docs/reports/assets/2026-12-08-quota-ring-popover/verify-popover.mjs
pnpm exec oxfmt --write docs/reports/assets/2026-12-08-quota-ring-popover/interaction-results.json docs/reports/assets/2026-12-08-quota-ring-popover/render-results.json
```

仓库增量检查使用前台超时，每个步骤最多一分钟；它包含同一工作区中其他未提交改动。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2
```

本机 pnpm 启动器原有 ENOEXEC 问题，本轮使用已缓存的 Node 24.22.3 与 pnpm 12.18.0 JavaScript 入口运行，不改全局安装。组件验证脚本只需直接使用 Node，不依赖该临时启动器。

## 6. 参考

需求见 [R97 额度环弹层](../requirements.md#r97-quota-ring-popover-20261208)，阶段记录见 [OT 桌面](../milestones/OT-desktop.md#2026-12-08-额度环弹层二级导航完成记录)，复用来源见 [source-provenance](../source-provenance.md#2026-12-08-额度环弹层二级导航)。

核心组件为 [ProviderQuotaPopoverCard](../../src/renderer/src/components/status-bar/usage/ProviderQuotaPopoverCard.tsx)、[ProviderQuotaMetricRows](../../src/renderer/src/components/status-bar/usage/ProviderQuotaMetricRows.tsx)、[ProviderQuotaAccountControls](../../src/renderer/src/components/status-bar/usage/ProviderQuotaAccountControls.tsx) 与 [ProviderQuotaRingItem](../../src/renderer/src/components/status-bar/usage/ProviderQuotaRingItem.tsx)。旧网格组件已由紧凑行替代，未保留并行界面实现。
