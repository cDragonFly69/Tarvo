# “选择提供商”账号列表展示剩余额度

## 1. 一句话结论

已完成。原生聊天的“选择提供商”弹窗中，Codex、Claude 与 Antigravity 的客户端当前配置与订阅账号现已直接显示对应的剩余额度（例如 5 小时与每周剩余百分比，Antigravity 按 Gemini 与 Claude/GPT 分组展示），新版本已重新签名打包、安装至系统应用程序并启动运行。

## 2. 做完了什么

本次改动复用了应用内既有的实时额度存储与多账号额度缓存，不增加额外轮询负担，并在手动点击刷新按钮时同步刷新额度。

- 账号额度匹配与格式化：新增 `src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.ts`，根据 `RateLimitState` 匹配 Codex、Claude 当前账号与非激活托管账号（包含 `codex-system-default` / `claude-system-default` 键），以及 Antigravity 当前账号的官方模型分组额度；在临时刷新失败时保留后台缓存的有效窗口，不再隐藏已有额度；将已用比例换算为剩余百分比，输出与状态栏一致的紧凑文案（如 `5小时 34%  每周 38%`、`Gemini 5小时 37%  Gemini 每周 10%`、`Claude/GPT 5小时 0%  Claude/GPT 每周 0%`），API 密钥型供应商不显示订阅额度。
- 实时刷新与多账号支持：在 `src/main/rate-limits/service/service-account-refresh.ts` 中，手动刷新时会清除非激活账号防抖并同步刷新所有非激活 Claude 与 Codex 托管账号；在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.tsx` 中，打开弹窗即自动刷新非激活账号并在额度缺失、报错或超过 60 秒时触发全量刷新，点击右上角刷新按钮显示旋转状态；在 `src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts`、`NativeChatSessionOptionPopover.tsx` 与 `NativeChatProviderField.tsx` 中，修复 Antigravity 会话下 Codex 账号列表为空的问题，并在每次打开弹窗时重新拉取最新账号列表。
- 文案与组件样例：在 `src/renderer/src/i18n/locales/zh.json` 与 `src/renderer/src/i18n/locales/en.json` 中补充 `modelRoute.quotaFiveHour` 与 `modelRoute.quotaWeekly`，并在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.fixture.tsx` 中新增 `withAccountQuotas` 样例。
- 重新打包与安装：完成桌面端、Web 客户端与移动端包构建，经本地证书签名后覆盖安装至 `/Applications/Tavro.app` 并启动。

## 3. 没做完什么

- Antigravity 仅当前登录账号可展示实时额度：Tavro 的 `RateLimitState` 仅保存当前激活 Antigravity 账号的官方额度读数（历史多账号缓存已退役），因此未激活的备用 Antigravity 账号行暂不显示额度，切换至该账号并刷新后会显示。

## 4. 证据

以下单元测试、静态检查、打包校验与深浅双主题离屏截图验证了额度匹配逻辑、类型安全、安装签名完整性与弹窗视觉布局。单元测试证明剩余百分比换算、Antigravity 分组归类与托管账号匹配正确，离屏截图展示中文字体与对齐效果，不替代真实联网额度接口返回。

- 单元测试：`src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.test.ts` 共 4 项测试全部通过（耗时 6 ms），覆盖剩余百分比换算、Antigravity 分组、多账号与非激活系统默认账号键匹配，以及临时错误下保留缓存额度。
- 静态与类型检查：`oxlint` 检查 7 个改动文件报 0 个警告、0 个错误；`pnpm tc:node` 与 `pnpm tc:web` 均以退出码 0 通过。
- 安装包签名校验：使用 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名并安装至 `/Applications/Tavro.app`，`codesign --verify --deep --strict /Applications/Tavro.app` 退出码 0，应用已正常启动。
- 浅色主题“选择提供商”剩余额度截图：

![浅色主题选择提供商剩余额度](assets/2026-12-05-provider-picker-account-quota/provider-picker-quota-light.png)

- 深色主题“选择提供商”剩余额度截图：

![深色主题选择提供商剩余额度](assets/2026-12-05-provider-picker-account-quota/provider-picker-quota-dark.png)

## 5. 用户怎么自己复核

在仓库根目录执行以下命令，可复现单元测试、类型检查与深浅主题组件截图。

```bash
npm_config_manage_package_manager_versions=false pnpm test src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.test.ts --maxWorkers=2
npm_config_manage_package_manager_versions=false pnpm tc:web
npm_config_manage_package_manager_versions=false pnpm fixtures:shot native-chat/session/options/controls/NativeChatModelSources:withAccountQuotas
npm_config_manage_package_manager_versions=false pnpm fixtures:shot --theme light native-chat/session/options/controls/NativeChatModelSources:withAccountQuotas
codesign --verify --deep --strict /Applications/Tavro.app
```

也可以直接打开已安装的 Tavro，在原生聊天底部点开“提供商”弹窗，查看 Codex、Claude、Antigravity 账号下方的剩余额度显示，点击右上角刷新图标可同步更新额度。

## 6. 参考

- 额度解析与单测：`src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.ts`、`src/renderer/src/components/native-chat/session/options/controls/provider-source-account-quota.test.ts`
- 提供商列表组件：`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSourceList.tsx`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatModelSources.fixture.tsx`
- 中英文文案：`src/renderer/src/i18n/locales/zh.json`、`src/renderer/src/i18n/locales/en.json`
