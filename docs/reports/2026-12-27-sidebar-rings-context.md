# 左下角额度环按会话收放

## 结论

Bot 和首页可以同时查看各路额度，进入普通聊天或智能体终端后，左下角只保留当前智能体。

## 使用变化

切换标签、终端分屏或在空白会话中切换智能体时，额度环跟随当前智能体。点击后，弹窗先显示并高亮当前智能体，其他已配置账号仍可查看和切换。

DeepSeek Harness 按量计费，显示中性环和计费方式。其他没有可用额度读数的单一会话也保留品牌入口，不借用其他账号的读数。

## 验证证据

在 macOS 隐藏的 Electron 窗口中，以 1440×900 视口和 300px 侧栏渲染当前构建。通过测试 store 注入群聊、普通会话和固定额度读数，截图验证真实组件布局，不涉及在线扣费或真实账号切换。

Bot 群聊同时显示 OpenCode Go、Claude、Codex 和 Grok。

![Bot 群聊四环](assets/2026-12-27-sidebar-rings-context/01-bot-multi-rings.png)

普通 Codex 会话只显示 Codex。点击后实测弹窗保留四组，只有首组 Codex 高亮。

![Codex 会话单环](assets/2026-12-27-sidebar-rings-context/02-single-session-one-ring.png)

五个环的边界均在容器内，外环 24×24px，图标 14×14px，两个方向中心差均为 0px。未捕获 pageerror、ErrorBoundary 或 React #185。测试进程沿用原 HOME，使用独立的 `--user-data-dir`，开发版的 `TAVRO_DEV_USER_DATA_PATH` 指向同一目录，并传入 `--password-store=basic --use-mock-keychain`。

五个测试文件共 51 项通过，包含四视图冒烟 4/4。场景测试在相同草稿 ID 下更换智能体，覆盖 Codex、Antigravity、Grok、Claude、OpenCode 终端和 DeepSeek Harness，也检查无关 store 写入没有触发额外渲染。

## 仓库检查范围

指定门禁通过。额外的 `pnpm check:changed --base=HEAD` 仍报告本次改动范围外的直接打开外链、重复定时器、本地化覆盖与目录及提取、测试文件收集、进程导入边界和 React 编译器兼容性问题。这些检查涉及 Shield、更新日志、安装脚本等已有文件，本次未调整其行为或检查基线。

## 复核

在已安装依赖的仓库根目录使用 Node 24 和 pnpm 12.18.0 运行以下命令。手动对比时，在配置多个账号后依次打开 Bot 群聊和普通 Codex 会话，点击单环核对账号分组。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm test SidebarAccountSwitcher.test.tsx SidebarAccountSwitcher.ring-geometry.test.tsx sidebar-account-system-default.test.tsx active-session-provider-account-sync.test.ts workbench-render-smoke.test.tsx --maxWorkers=2
timeout 900 pnpm tc:web
timeout 900 pnpm tc:node
timeout 900 env VITE_EXPOSE_STORE=true pnpm run build:electron-vite
```

## 参考

参见[桌面阶段记录](../milestones/OT-desktop.md)、[场景判断](../../src/renderer/src/components/sidebar/chrome/use-sidebar-quota-agent.ts)和[额度环入口](../../src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx)。
