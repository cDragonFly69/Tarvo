# R97 使用日志宽度与账号显示修复

日期：2026-12-07。范围：用量弹窗的使用日志页面及账号来源展示。

## 1. 一句话结论

使用日志已加宽，表头、模型名和数据保持单行，Google 账号也会显示。界面验证与生产构建通过；改动尚未替换安装版，整仓增量门禁仍有阻塞。

## 2. 做完了什么

日志弹窗的宽度上限从 1280px 增至 1536px，移除内部 1024px 内容限制。账号列完整显示，窄窗口只让表格横向滚动；会话 ID 保留省略和完整提示。其他用量标签页沿用原宽度。

记录有账号时直接显示。记录没有账号时，复用所选执行主机的 Antigravity 账号接口，显示“当前：邮箱”；当前账号不可用时显示“账号未记录”。点击“刷新用量”同步更新当前账号，读取失败明确提示并移除旧值。

来源名称与账号一起显示，不再把套餐名当作账号。当前来源按主机和提供方隔离，远程日志不会套用本机 CC Switch 名称。实现复用现有用量组件、账号客户端和主题控件，没有增加后端存储或第三方依赖。

## 3. 没做完什么

历史 Antigravity 记录的现有读取链路没有提供账号邮箱，因此无法可靠补回每条记录当时使用的 Google 账号。“当前”是登录身份参考，不代表历史归属；本轮没有采集或改写历史数据。用户无需补充凭据。

整仓门禁未通过，存在其他模块的类型、旧更新策略测试、导入边界和基线问题，部分关联测试受回环端口权限限制。触及的用量弹窗也有原先存在的设计规则诊断，核对 HEAD 后确认不是本轮新增样式。完整范围和结果见下方检查证据，不以构建成功表示可发布。

本轮未替换或重启日常安装版，未验证真实账号联网、远程实机及 Windows/Linux 原生窗口。这些不影响本次合成数据界面复验，但不能用截图证明真实历史账号归属。

## 4. 证据

真实生产组件使用合成记录与账号返回值进行验证，没有读取个人凭据或访问外部账号服务。脚本只监听本机回环地址，以无头 Chrome 检查三种视口和明暗主题，结束后关闭浏览器与服务。

六组布局检查全部通过：1668 × 900 下弹窗为 1536px、表格为 1486px；1100 × 820 与 390 × 844 下表格可横向滚动，页面自身无水平溢出。表头和所有单元格均为单行，行高 41px，账号不截断。

另两组交互检查通过：刷新后当前账号更新而已记录账号不变；账号读取失败时显示提示、移除旧当前账号、保留已记录账号。页面异常为零，清理结果为浏览器与服务均关闭。

- [完整交互断言与尺寸](assets/2026-12-07-usage-log-width-accounts/layout-results.json)
- [检查、构建与源码指纹摘要](assets/2026-12-07-usage-log-width-accounts/verification-summary.txt)
- [整仓门禁结果与本轮相关诊断](assets/2026-12-07-usage-log-width-accounts/changed-gate-summary.txt)

宽屏截图显示完整的来源、邮箱及模型名；以下邮箱均为合成示例。

![1536px 宽日志弹窗与账号显示](assets/2026-12-07-usage-log-width-accounts/usage-log-1668-light.png)

窄窗口通过表格横向滚动查看账号，表格数据仍保持单行；页面说明允许自然换行。

![窄窗口横向滚动至账号列](assets/2026-12-07-usage-log-width-accounts/usage-log-390-light.png)

深色主题与读取失败状态分别见[深色截图](assets/2026-12-07-usage-log-width-accounts/usage-log-1668-dark.png)和[失败提示截图](assets/2026-12-07-usage-log-width-accounts/account-read-failure.png)。

## 6. 怎么自己复核

需要 Node 24、pnpm 12.18.0、已安装的仓库依赖和 Google Chrome，并允许本机回环监听。下面命令运行真实组件复验，返回非零表示断言或页面发生错误；结果写回本报告证据目录。

```sh
cd /Users/dragonfly/codeproject/Tavro
TAVRO_BACKGROUND_LAUNCH=1 timeout 120 node docs/reports/assets/2026-12-07-usage-log-width-accounts/verify-layout.mjs
pnpm exec oxfmt --write docs/reports/assets/2026-12-07-usage-log-width-accounts/layout-results.json
```

生产构建命令为 `TAVRO_BACKGROUND_LAUNCH=1 timeout 180 pnpm run build:electron-vite`。增量门禁命令为 `TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2`，每个测试进程上限 60 秒。门禁涵盖工作区并发改动，不只本报告文件。

## 7. 参考

需求和阶段记录可追溯到 [R97 补充](../requirements.md#r97-usage-log-width-accounts-20261207)及 [OT 完成记录](../milestones/OT-desktop.md#usage-log-width-accounts-20261207)。本轮沿用[既有 T3 用量源码及许可](../source-provenance.md#t3-usage-source-parity-20261203)。

核心源码为 [UsageLogPane.tsx](../../src/renderer/src/components/stats/UsageLogPane.tsx)、[T3UsageModal.tsx](../../src/renderer/src/components/stats/t3-code/T3UsageModal.tsx)和 [WorkspacePageContainer.tsx](../../src/renderer/src/components/stats/t3-code/WorkspacePageContainer.tsx)。账号复用 [runtime-antigravity-accounts-client.ts](../../src/renderer/src/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client.ts)，历史数据限制可查 [store.ts](../../src/main/antigravity-usage/store.ts)与 [journal-usage-event.ts](../../src/main/antigravity-usage/journal-usage-event.ts)。

改动保留在 `tavro-main` 工作区，未提交或推送；其他会话已有改动保持原状。
