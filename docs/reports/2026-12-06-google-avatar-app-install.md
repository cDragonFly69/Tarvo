# 头像链路与安装版本复核

## 一句话结论

源码中的账号头像与供应商品牌分工已正确接通，无需补丁；历史头像包确已安装，但当前应用已换成另一版本，旧包验证不能代表当前安装包。

## 做完了什么

本次续接指定的两个原线程，只读核查源码、原验证和安装记录，保留 tavro-main 的全部共享修改。没有修改设置齿轮，没有重新安装、构建、运行整仓门禁或启动 Electron。

WorkOS 的 `profilePictureUrl` 在账号服务映射为 `avatarUrl`，由账号库保存并经 session 响应返回。桌面 `profile-cloud-client` 校验头像地址，账号服务将头像变化计入状态通知，渲染层认证状态供侧栏 `AppRailAccountMenu` 读取，最终由 `TavroProfileAvatar` 显示。

侧栏已有登录账号头像槽位，未登录时仍为齿轮，菜单内 Settings 条目仍使用齿轮并打开设置。本次保持这个既有结构。显示名称不会被推测为 GitHub 用户名；无有效图片时显示首字母。能否取得某个 GitHub 用户的照片取决于 WorkOS 实际返回的资料，本次没有执行真实 GitHub 登录。

Google／Antigravity 与 GPT／Codex 的外圈中心统一调用 `ProviderIcon`，分别显示 Gemini 与 OpenAI 品牌。悬浮卡片的账号行调用 `TavroProfileAvatar`；Google 数据由当前／已保存账号的 `avatarUrl` 提供。Codex 生产账号映射目前不提供头像 URL，因此显示首字母；此前 GPT 悬浮照片验证使用合成注入资料，不能表述为已获取真实 GPT 头像。

## 没做完什么

当前安装包的头像功能未重新运行验收。用户明确将统一构建交由主代理，并禁止本轮启动 Electron；主代理完成统一构建后，应记录最终包哈希并验收真实侧栏及 Google／GPT 悬浮场景，无需用户在本轮重复授权。

本轮没有修改共享 requirements 或 milestones。历史账号专项测试、品牌悬浮场景及门禁结果沿用原记录，不重复执行，也不宣称整体门禁通过。

## 证据

原安装任务在 UTC 09:57:12 完成，退出码 0，替换成功且未打开应用；旧进程退出，需要另行重开。证据为 [install.txt](assets/2026-12-06-google-avatar-app-install/install.txt)、[install.result.json](assets/2026-12-06-google-avatar-app-install/install.result.json) 和 [installation.json](assets/2026-12-06-google-avatar-app-install/installation.json)。

本次 UTC 11:22:02 读取实际 Info.plist 并计算 app.asar SHA-256，结果见 [installed-recheck.json](assets/2026-12-06-google-avatar-app-install/installed-recheck.json)。两个快照不同，不能再称当前安装版就是原头像候选包。

| 项目             | 原头像安装记录                                                   | 本次实际安装包                                                   |
| ---------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| 版本             | 1.4.214-local.1796550460151.da337b1a0415                         | 1.4.214-local.1796554605602.da337b1a0415                         |
| app.asar SHA-256 | d961cd033bde8944fa9968986e776bb3a8b458e6c9b262f112ffd765b34f7cc9 | 406625a9ecde9bbcb411701ba66548a491779a9964e54def7b6ab78fa361bb2d |

历史 [package-result.json](assets/2026-12-06-google-avatar-app-install/package-result.json) 记录 arm64、签名及冻结产物一致性；[packaged-smoke.json](assets/2026-12-06-google-avatar-app-install/packaged-smoke.json) 记录隔离 profile、零可见窗口、renderer 加载成功、无页面异常、进程退出及临时资料删除。这只证明历史候选包启动成功，不证明当前安装版或完整登录交互。首次签名信任环境失败及后续成功核验说明见 [verification-attempts.json](assets/2026-12-06-google-avatar-app-install/verification-attempts.json)。

原 Google 接入的 67 项定向测试和真实 userinfo 图片 HTTP 200 见 [接入报告](2026-12-06-google-account-avatar.md)。外圈品牌与内层照片的八个深浅主题、横纵悬浮场景见 [原始回执](assets/2026-12-06-quota-provider-icons/hover-results.json) 和 [品牌报告](2026-12-06-quota-provider-icons.md)，使用合成图片，未在本轮重跑。

## 用户怎么自己复核

以下命令只读安装包，无需启动应用。在 macOS 仓库根执行；输出应与最近复核快照比较，若主代理之后更新安装包，应以新快照为准。

```sh
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' /Applications/Tavro.app/Contents/Info.plist
shasum -a 256 /Applications/Tavro.app/Contents/Resources/app.asar
```

## 参考

链路位置为 `cloud/apps/auth/src/authkit.mjs`、`session-store.mjs`、`app.mjs`，以及 `src/main/tavro-profiles/cloud-auth/profile-cloud-client.ts`、`src/main/tavro-profiles/tavro-account-service.ts`、`src/renderer/src/store/slices/tavro-profiles/` 和 `src/renderer/src/components/app-rail/AppRailAccountMenu.tsx`。

展示位置为 `src/renderer/src/components/tavro-profiles/TavroProfileAvatar.tsx` 与 `src/renderer/src/components/status-bar/usage/` 内的 `ProviderQuotaRing.tsx`、`ProviderQuotaPopoverCard.tsx`、`provider-quota-ring-accounts.ts`、`provider-usage-panel.tsx`。历史完成记录位于 [OT 阶段](../milestones/OT-desktop.md) 的 Google 头像及供应商品牌补充段落。
