# 顶栏折叠按钮位置与标题间距微调报告

日期：2026-12-15
范围：侧边栏顶栏控件顺序、macOS 红绿灯占位间距、本地 macOS arm64 重新打包与覆盖安装
结论：两处像素级调整已完成并通过类型检查、格式检查、目标单测与签名校验，新版已原子替换安装到 `/Applications/Tavro.app`。

## 1. 一句话结论

顶栏左侧现在按「红绿灯占位、Tavro / TCode、模式滑块」排列，侧边栏折叠按钮移到右侧导航操作组，与后退、前进箭头并排。`Tavro` / `TCode` 与绿色放大按钮之间增加了 10px 呼吸间距，在 256px 最小侧栏宽度下 `TCode` 也能完整显示，不被省略号截断或被边界遮挡。新版应用已覆盖安装到 `/Applications/Tavro.app`，签名校验通过。

## 2. 做完了什么

**顶栏控件顺序调整完毕。** 折叠按钮从品牌标题与模式滑块之间移出，改为先出现在右侧操作组内、再依次排后退与前进箭头；左侧只保留红绿灯占位、品牌标题和 Tavro / TCode 模式滑块。落在 `src/renderer/src/app-shell/chrome/TitlebarLeftControls.tsx`。

**标题与红绿灯间距拉开。** `.titlebar-traffic-light-pad` 从 `74px` 增加到 `84px`，增加 10px 留白，使标题首字母不再贴近绿色放大圆点；全屏时仍使用原有的 `pl-2` 路径。为让 256px 最小侧栏容纳新增留白，精确指针下紧凑折叠按钮与前进/后退按钮统一为 22px，右侧组保留 2px 非浮动边距。落在 `src/renderer/src/assets/main.css`。

**本地应用包已重建并覆盖安装。** 重新构建了 Electron 主进程、预加载与渲染进程以及 Web 客户端投影，生成了签名 arm64 包 `1.4.217-local.1797321397366.d55778a8ff46`，先复制到 `/Applications/Tavro.app.new` 验签，再原子替换 `/Applications/Tavro.app` 并删除旧备份，同时清除了本工作区的 `dist/` 目录。

## 3. 没做完什么

**没有执行远端推送或重启正在运行的旧进程。** 任务要求不 push，因此本分支提交只保留在本地；磁盘上的 `/Applications/Tavro.app` 已是新版本，但当前仍在运行的旧进程需要退出并重新打开应用后才会加载新界面。

**`AppShellLeftColumn.test.tsx` 的 3 个既有失败未处理。** 该测试文件在干净 `HEAD` 上已有同样 3 个失败，与本次顶栏改动无关；本次只确认 `SidebarModeChrome.test.tsx` 通过。

## 4. 证据

### 测试与门禁

`npm run tc:web` 退出码 0 且零报错；修改文件 `oxfmt --check` 通过，`oxlint` 退出码 0（0 warning / 0 error）；`SidebarModeChrome.test.tsx` 1 个测试通过。

```sh
npm run tc:web
pnpm exec oxfmt --check src/renderer/src/app-shell/chrome/TitlebarLeftControls.tsx src/renderer/src/assets/main.css
pnpm exec oxlint src/renderer/src/app-shell/chrome/TitlebarLeftControls.tsx
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts --maxWorkers=2 src/renderer/src/app-shell/chrome/SidebarModeChrome.test.tsx
```

### 构建与安装校验

本地提交 `d55778a8ff4630bef125a7c085ed838d3fda20b4`。安装包版本 `1.4.217-local.1797321397366.d55778a8ff46`，`codesign --verify --deep --strict /Applications/Tavro.app` 通过。包内渲染资源已确认包含 `titlebar-traffic-light-pad{width:calc(84px / var(--ui-zoom-factor,1))` 与 22px 紧凑按钮规则。

```sh
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
test ! -e dist && echo DIST_ABSENT
```

### 截图

离屏组件夹具（无头 Chromium、scale 2）在 256px 侧栏宽度与折叠侧栏状态下的渲染结果。夹具不绘制 macOS 原生红绿灯，因此截图验证的是控件顺序、256px 下 `TCode` 完整显示与无边界溢出，不证明真实窗口中的红绿灯像素位置。

![256px 侧栏 TCode 状态](assets/2026-12-15-titlebar-toggle-and-traffic-light-spacing/titlebar-256-tcode.png)

![折叠侧栏浮动顶栏](assets/2026-12-15-titlebar-toggle-and-traffic-light-spacing/titlebar-collapsed.png)

## 5. 怎么自己复核

在仓库根目录 `/Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration` 下执行。需要重启应用时先退出当前 Tavro，再重新打开 `/Applications/Tavro.app`。

```sh
git log -1 --oneline
codesign --verify --deep --strict /Applications/Tavro.app
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" /Applications/Tavro.app/Contents/Info.plist
grep -o "titlebar-traffic-light-pad{[^}]*}" /Applications/Tavro.app/Contents/Resources/app.asar.unpacked/out/renderer/assets/client-CAb2o4n6.css
```

## 6. 参考

- 侧边栏模式滑块原始报告：`docs/reports/2026-12-15-sidebar-mode-slider-and-bot-activity.md`
- 呈现规范：`docs/reporting.md`
- 应用打包脚本：`config/scripts/desktop-distribution/macos/build-mac-local.mjs`

---

代码改动提交为 `d55778a8f`，本报告随后单独提交在本分支本地；未推送远端，未改动其它会话工作区。
