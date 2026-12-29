# OT 右侧栏标签与网络波形实机报告

2026-12-29，范围为 [R97](../requirements.md) 桌面右侧栏，基线为 `3564f1e50`。

## 1. 一句话结论

右侧栏在常规宽度能看全标签，窄栏优先显示当前项，实机网络波形连续滚动。专项验证通过，仓库综合检查仍有失败项。

## 2. 做完了什么

**标签更易辨认。** 顶栏使用 14 px 图标、28 px 高度、细分隔线和 200 ms 的选中卡片过渡。保留 Bot 主页、连接器等上下文入口和自定义排序。空间不足时，次要标签只显示图标并提供悬停提示。文件与变更工具栏同步调整。

**网络状态可直接核对。** 面板整理了代理状态、三列指标、IP 显隐与复制、归属和服务延迟。泄漏检测接入已有 Shield 探测，支持刷新，失败与不可用分别提示。系统 DNS 探测只支持 macOS，其他平台只给出部分检测结果。

**波形随刷新率移动。** 只读检查本机 Muyu 2.2.4 的 app.asar，渲染代码使用 SVG 折线与 Web Animations，每秒左移 8 px。Tavro 保留这一速度、17 px 基线、14 px 峰高、左侧渐隐和端点插值，用一个 requestAnimationFrame 驱动所有可见行。

原来的五秒数据桶会让峰值跳动。现在按整秒聚合，按流量对数确定峰高，等当前秒结束再显示完整脉冲。每帧只更新位移。页面隐藏、面板收起、没有可见活动行或卸载时停止调度。

## 3. 没做完什么

`pnpm check:changed --base=HEAD` 通过 28/42 项，改动代码质量及关联单测通过。其余检查涉及主进程和守护进程阻塞调用、同步文件与进程操作、外链、定时器、全表订阅、Zod、翻译、测试收集、导入边界与 React Compiler。

失败输出包括未改动的 `active-quota-providers.ts`、`grok-accounts/login-session.ts`、未被收集的 `install-macos-app-safely.test.mjs` 和缺失的 `chatTranslation` 英文键。输出未指向本次修改的 TS 或 TSX 文件。修复这些问题需要另行处理对应模块，本次无需用户操作。

验证环境为 macOS。实机点击覆盖普通工作区五项，Bot 入口由组件测试覆盖。Tavro 按自身入口数量和主题调整间距与颜色，没有做跨应用逐像素差分。

## 4. 证据

隐藏 Electron 的视口为 1440 × 900，使用临时用户目录、基础密码存储和模拟钥匙串，保留原 HOME。逐项点击文件、会话、变更、检查和网络，切换 IP 显隐、刷新检测、打开设置、收起再展开。pageerror、ErrorBoundary 和 React #185 均为零。

[帧间位移记录](assets/2026-12-29-muyu-right-sidebar-network/motion.json) 来自逐帧读取 SVG 屏幕变换矩阵，扣除每次换桶时的 8 px 坐标重置。真实流量下 120/120 帧左移，平均 100.01 Hz，最大帧间隔 11.1 ms，速度 8.00 px/s。固定样例下为 100 Hz。这里测量的是渲染回调与实际 SVG 位移。

以下是 CDP 截取的两倍分辨率画面。网络截图在真实流量测量后使用隔离进程内的示例 IP 与服务快照，泄漏结果来自实际探测。文件截图使用临时仓库。四张均已目视检查，未见遮挡、重叠或标签换行。

| 亮色网络，360 px                                                                 | 暗色网络，360 px                                                                |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| ![亮色](assets/2026-12-29-muyu-right-sidebar-network/01-light-network-panel.png) | ![暗色](assets/2026-12-29-muyu-right-sidebar-network/02-dark-network-panel.png) |
| 窄栏网络，300 px                                                                 | 文件，350 px                                                                    |
| ![窄栏](assets/2026-12-29-muyu-right-sidebar-network/03-light-tabs-narrow.png)   | ![文件](assets/2026-12-29-muyu-right-sidebar-network/04-light-other-tab.png)    |

19 个测试文件共 143 项通过，耗时 23.8 秒，含四视图冒烟 4/4。原命令中的冒烟文件已移到 `app-shell`。Node 和 Web 类型检查、29 个 TS/TSX 文件严格 lint、32 个源码及样式和语言文件格式检查均通过。Electron 构建成功，构建器提示浏览器端外置了既有模块的 `node:crypto`。

临时复核脚本和完整输出保存在本机 `/tmp/tavro-muyu-right-sidebar-network/` 的 `verify.mjs`、`verify-final.txt`、`tests4.txt`、`build-final.txt` 和 `gate-final.txt`，随临时目录清理。

## 6. 用户怎么自己复核

在装好依赖和原生模块的工作区，使用 Node 24 和 pnpm 12.18.0。在本次提交上可运行以下命令。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
R=src/renderer/src/components/right-sidebar
timeout 60 pnpm exec vitest run --config config/vitest.config.ts "$R/activity-bar" "$R/network" \
  src/main/security/network-monitor/__tests__/network-monitor.test.ts \
  src/renderer/src/store/slices/ui/activity-bar-persistence.test.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx \
  src/renderer/src/components/bots/BotChatsPanel.test.tsx --maxWorkers=2
timeout 900 pnpm tc:node && timeout 900 pnpm tc:web
timeout 900 pnpm exec oxlint --deny-warnings $(git diff --name-only 3564f1e50 HEAD -- '*.ts' '*.tsx')
timeout 900 pnpm exec oxfmt --check $(git diff --name-only 3564f1e50 HEAD -- src)
timeout 900 pnpm build:electron-vite
timeout 900 pnpm check:changed --base=3564f1e50
```

## 7. 参考

本次记录见 [OT 桌面阶段](../milestones/OT-desktop.md)。可查阅[顶栏布局](../../src/renderer/src/components/right-sidebar/activity-bar/activity-bar-overflow.ts)、[流量聚合](../../src/main/security/network-monitor/network-activity.ts)和[波形调度](../../src/renderer/src/components/right-sidebar/network/monitor/NetworkActivitySparkline.tsx)。
