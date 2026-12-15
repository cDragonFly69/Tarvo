# 右下角 Toast 提示框调整

## 一句话结论

短提示更紧凑，关闭按钮移到了卡片右上角。明暗主题下，提示都能避开底栏，展开后可以分别操作。

## 做完了什么

“项目已添加过了 / Kernex”从 416px 收到 260px，长提示和多条堆叠最多占 360px。标题为 13px 中等字重，副标题为 12px，四种状态用不同的图形和语义颜色区分。关闭按钮在悬停或键盘聚焦时显示底色。

底部状态栏实际高 45px，触控模式为 48px。原来的 40px 偏移会让卡片压住底栏。没有其他通知卡片时，Toast 改为距底部 52px，分别留出 7px 和 4px。已有通知堆栈时沿用其动态高度，安全区仍然生效。

## 仓库检查的限制

相对基线 `e992b8b500` 执行 `pnpm check:changed --base=HEAD --maxWorkers=2`，31 项中 19 项通过、12 项失败。失败涉及现有的主进程调用、导入边界、工作区读写、定时器、React 编译及本地化等检查。相关代码超出此次 Toast 调整范围，未修改。

## 证据

以下是无头 Chrome 渲染的真实 Toaster。横线代表按组件高度模拟的底栏上沿，截图不包含完整 Electron 窗口。四条同时可见仅用于展示所有状态，应用默认条数保持不变。

| 调整前                                                                                           | 调整后                                                                                     |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| ![原有左上角关闭按钮与底栏重叠](assets/2026-12-15-toast-notification-ui-polish/before-light.png) | ![卡内关闭按钮与底部间隙](assets/2026-12-15-toast-notification-ui-polish/single-light.png) |

| 浅色展开                                                                           | 深色展开                                                                          |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| ![浅色四种提示](assets/2026-12-15-toast-notification-ui-polish/expanded-light.png) | ![深色四种提示](assets/2026-12-15-toast-notification-ui-polish/expanded-dark.png) |

另见[深色单条](assets/2026-12-15-toast-notification-ui-polish/single-dark.png)、[折叠堆栈](assets/2026-12-15-toast-notification-ui-polish/stack-dark.png)和[375px 触控视口](assets/2026-12-15-toast-notification-ui-polish/touch-dark.png)。

4 个 fixture 在两种主题下共 8 次渲染通过，包括弹窗草稿和焦点保护。Playwright 在 1280、375、320px 宽视口验证了键盘关闭、悬停展开及“撤销”“查看”各自关闭对应提示。展开后卡片相隔 14px，未出现内容溢出。操作使用示例回调，不执行实际业务。

Web 类型检查和格式检查通过，静态检查为 0 警告、0 错误。

## 怎么自己复核

在已安装依赖的仓库根目录使用 Node 24、pnpm 12.18.0 及无头 Chromium。截图命令使用 1280 × 900 视口和 2 倍像素密度。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 npm run tc:web
timeout 900 npx oxfmt --check src/renderer/src/components/ui/sonner.tsx src/renderer/src/components/ui/sonner.fixture.tsx src/renderer/src/assets/main.css
timeout 900 npx oxlint --deny-warnings src/renderer/src/components/ui/sonner.tsx src/renderer/src/components/ui/sonner.fixture.tsx src/renderer/src/assets/main.css
timeout 900 pnpm fixtures:shot ui/sonner --theme both --scale 2
timeout 900 pnpm fixtures:shot --stop
```

## 参考

沿用 [OT 桌面阶段](../milestones/OT-desktop.md) 的全局 [Toaster](../../src/renderer/src/components/ui/sonner.tsx) 和[通知样式](../../src/renderer/src/assets/main.css)。[渲染场景](../../src/renderer/src/components/ui/sonner.fixture.tsx)与[底栏高度来源](../../src/renderer/src/components/status-bar/StatusBarSurface.tsx)可供复核。
