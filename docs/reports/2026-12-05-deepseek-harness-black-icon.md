# 将 DeepSeek 蓝色图标替换为黑色 DeepSeek Harness 图标

## 1. 一句话结论

已完成。仓库源码与本机已安装的桌面应用中，DeepSeek Harness 智能体与原生聊天 DeepSeek 品牌的蓝色图标均已替换为黑色 DeepSeek Harness 图标，在深色与浅色主题下均显示清晰，新构建的应用已签名安装并启动运行。

## 2. 做完了什么

此次替换覆盖智能体图标、模型品牌图标与本地桌面包发布，用户在启动器、侧边栏、标签页、原生聊天模型选择器及移动端看到的 DeepSeek 图标保持一致。

- 替换共享智能体图标：从本机 `/Applications/DeepSeek Harness.app/Contents/Resources/icon.png`（1024x1024）经 LANCZOS 重采样并量化为 64x64 8-bit 调色板 PNG（1023 字节，满足移动端包体积预算），覆盖 `src/shared/agent-icons/dsh.png`。桌面端 `src/renderer/src/components/agent/icons/agent-favicon-assets.ts` 与移动端 `mobile/src/components/icons/mobile-agent-icon-assets.ts` 自动复用该文件。
- 同步原生聊天模型图标：修改 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelIcon.tsx`，将 `deepseek` 品牌图标由蓝色 `deepseek-color.svg` 改为复用 `src/shared/agent-icons/dsh.png?url`。
- 替换机器人品牌头像预设：按原尺寸 225x225 更新 `assets/brand/providers/deepseek.png` 为黑色 DeepSeek Harness 图标（源码已更新，将在下次打包时进入桌面端）。
- 重新构建并安装桌面应用：执行完整前端、Web 客户端、移动端包构建与 macOS 本地签名打包，将 `dist/mac-arm64/Tavro.app` 安装至 `/Applications/Tavro.app` 并启动。

## 3. 没做完什么

- `assets/brand/providers/deepseek.png` 是在打包 `/Applications/Tavro.app` 之后追加替换的，当前仅生效于仓库源码，下次重新打包时会一并带入桌面应用。

## 4. 证据

以下检查、打包校验与离屏组件截图证明源码类型、包体积预算、签名完整性以及深浅两套主题下的图标渲染均正常。

- 静态检查：`pnpm exec oxlint src/renderer/src/components/native-chat/session/options/controls/NativeChatModelIcon.tsx` 报 0 个警告、0 个错误；`pnpm tc:web` 退出码 0。
- 本地打包与签名：`dist/mac-arm64/Tavro.app` 构建版本为 `1.4.214-local.1796455995839.8e3e73da8efe`，使用 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名；安装至 `/Applications/Tavro.app` 后 `codesign --verify --deep --strict /Applications/Tavro.app` 退出码 0，并已通过 `open -a /Applications/Tavro.app` 正常启动。
- 深色主题启动器截图：

![深色主题 DeepSeek Harness 图标](assets/2026-12-05-deepseek-harness-black-icon/agent-launch-picker-dark.png)

- 浅色主题启动器截图：

![浅色主题 DeepSeek Harness 图标](assets/2026-12-05-deepseek-harness-black-icon/agent-launch-picker-light.png)

## 5. 用户怎么自己复核

在仓库根目录执行以下命令，可复现代码检查与深浅双主题组件截图（当前环境需禁用 pnpm 版本自动切换）。

```bash
npm_config_manage_package_manager_versions=false pnpm exec oxlint src/renderer/src/components/native-chat/session/options/controls/NativeChatModelIcon.tsx
npm_config_manage_package_manager_versions=false pnpm tc:web
npm_config_manage_package_manager_versions=false pnpm fixtures:shot agent/AgentLaunchPicker:dropdownDeepSeekHarness
npm_config_manage_package_manager_versions=false pnpm fixtures:shot --theme light agent/AgentLaunchPicker:dropdownDeepSeekHarness
```

## 6. 参考

- 共享图标文件：`src/shared/agent-icons/dsh.png`
- 桌面智能体图标映射：`src/renderer/src/components/agent/icons/agent-favicon-assets.ts`
- 原生聊天模型品牌图标：`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelIcon.tsx`
- 移动端智能体图标映射：`mobile/src/components/icons/mobile-agent-icon-assets.ts`
