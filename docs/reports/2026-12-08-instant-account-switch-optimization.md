# 账号切换秒切响应优化报告

针对提供商菜单中切换账号需要等待 3–4 秒的问题，已完成前端乐观即时切换与主进程 macOS Keychain 冗余调用清理。当前点击账号后弹窗立即收起并刷新当前账号与额度状态，后台异步完成持久化与模型目录同步。

## 根因定位

造成 3–4 秒卡顿的原因来自主进程串行子进程开销与前端阻塞等待的叠加。

- **Keychain 子进程重复调用**：单次 Antigravity 切换在 [native-credential-backend.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/antigravity/native-credential-backend.ts) 与 [native-macos-credentials.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/antigravity/native-macos-credentials.ts) 中连续派生 7 次 `/usr/bin/security` 子进程；打开弹窗拉取列表时 [native-account-service.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/antigravity/native-account-service.ts) 在头像无变化时仍二次进入 `serialize(() => reconcile())`。
- **打开弹窗即清空模型缓存并排队**：[NativeChatSessionOptionPopover.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx) 每次打开提供商弹窗都会触发全量刷新，直接清空 Antigravity 模型快照并启动 `agy` CLI 刷新，导致用户随后的切换请求在队列后等待。
- **前端阻塞等待 RPC 返回**：[use-native-chat-model-browser.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts) 与 [use-antigravity-provider-sources.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-antigravity-provider-sources.ts) 串行等待 `selectAccount` / `control.select` 完成后才解除禁用状态，且乐观状态未同步更新 `currentAccount`。

## 优化内容

- **前端乐观秒切与防乱序**：[use-antigravity-provider-sources.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-antigravity-provider-sources.ts) 在点击瞬间同步更新 `selectedAccountId`、`activeAccountId` 与 `currentAccount`，并加入递增版本号确保连续快切时以最后一次为准、失败自动回滚；[use-native-chat-model-browser.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts) 立即关闭浏览态并在后台提交切换请求。
- **打开弹窗不清空模型目录**：[NativeChatSessionOptionPopover.tsx](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx) 打开提供商下拉时仅轻量刷新账号列表，只有显式点击刷新按钮时才强制重建模型目录。
- **削减主进程冗余 Keychain 与锁操作**：[native-credential-backend.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/antigravity/native-credential-backend.ts) 合并写入前的重复 `keyring.read()` 并复用 `keyring.write` 的内置回读校验；[native-account-service.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/antigravity/native-account-service.ts) 在头像资料无变化时跳过二次 `reconcile()`。

## 验证结果

- `oxfmt` 与 `oxlint`：全部 5 个修改文件 0 warnings / 0 errors。
- `pnpm run typecheck`：全项目类型检查通过。
- Vitest：3 个测试文件（19 个用例）全部通过，涵盖 [native-account-store.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/antigravity/native-account-store.test.ts)、[native-account-profiles.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/antigravity/native-account-profiles.test.ts) 与 [use-antigravity-provider-sources.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/renderer/src/components/native-chat/session/options/controls/use-antigravity-provider-sources.test.ts)。
