# 提供商切换账号 3–4 秒延迟优化交付报告

## 一句话结论

已完成提供商与侧边栏额度圆环切换账号的响应速度优化，并通过静态检查、Web 与 Node 双端类型检查以及账号切换相关单元测试。界面在点击账号后即时关闭弹层并乐观更新当前账号显示，后端消除了 Antigravity 切换路径上 1.5 秒级同步冷启动等待与前端冗余全量重拉。

## 根因与改动内容

排查发现每次在提供商列表切换账号耗时 3–4 秒来自三条叠加的串行等待，本次改动分别进行了非阻塞化与去重处理。

- **消除 Antigravity 切换后的同步 `agy` 冷启动阻塞（约 1.5 秒）**：在 `src/main/runtime/rpc/methods/accounts/antigravity-accounts.ts` 的 `accounts.antigravitySelect` 中，原先在 `forgetAgyLogin` 刚清空登录缓存后立刻 `await withAntigravityChatBackend`，导致每次切换都同步拉起 `agy` 检查并阻塞最多 1,500ms。现改为在 `service.selectAccount` 完成凭据写入与校验后立即返回最新 `state`，并由 `readAgySignInInBackground` 在后台异步预热。
- **消除切换完成后冗余的全量 `antigravityList` 联网刷新（约 1.5–2 秒）**：在 `src/renderer/src/components/native-chat/session/options/controls/use-antigravity-provider-sources.ts` 中拆分账号列表与模型目录两条刷新通道。`selectAccount` 改为先乐观更新选中账号（失败回滚），拿到 `Select` 返回的最新账号状态后仅异步刷新模型目录，不再重复触发包含联网 profile 刷新和后端探测的 `antigravityList`。
- **弹层点击即关闭与 Codex / Claude 乐观切换**：在 `src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx` 中将关闭提供商弹层提前到点击即执行，不再等待后端停空闲子进程完成；在 `use-native-chat-cc-switch.ts` 为 `select` 补齐乐观状态更新（失败自动回滚）并移除非原生切换后多余的二次 `ccSwitch:selection` 串行 IPC；在 `ProviderQuotaRingRail.tsx` 同步为侧边栏额度圆环的 Antigravity 切换补齐乐观选中状态。

## 没做完什么

以下两项留待后续统一操作，不阻塞本次代码验证。

- 本次修改留在当前工作区未提交、未重新打包桌面应用；重新构建并重启本地桌面应用后即可在真机上体验瞬时切换效果。
- 单元测试覆盖了后端非阻塞返回与会话切换契约，不替代真机打包后连续切换真实多账号的主观体感验证。

## 验证与证据

6 个改动文件全部通过格式化、静态检查、双端类型校验与相关单元测试。

- 静态与格式检查：`oxfmt` 与 `oxlint` 对全部 6 个文件零警告零错误通过。
- 类型检查：`pnpm tc:web` 与 `pnpm tc:node` 零错误通过。
- 单元测试：`antigravity-accounts.test.ts`（6/6 通过，包含显式验证 `accounts.antigravitySelect` 在启动环境尚未返回时即立刻完成，不阻塞主路径）、`cc-switch-session-change.test.ts` 与 `cc-switch-model-selection-history.test.ts` 全部通过。

## 怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 执行以下命令，可复现本次全部自动化验证。

```sh
NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm test \
  src/main/runtime/rpc/methods/accounts/antigravity-accounts.test.ts \
  src/main/cc-switch/cc-switch-session-change.test.ts \
  src/main/cc-switch/cc-switch-model-selection-history.test.ts --maxWorkers=2

NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm tc:web && \
NPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS=false pnpm tc:node
```

## 参考

核心改动位于 `src/main/runtime/rpc/methods/accounts/antigravity-accounts.ts`、`src/renderer/src/components/native-chat/session/options/controls/use-antigravity-provider-sources.ts`、`src/renderer/src/components/native-chat/session/options/controls/use-native-chat-cc-switch.ts`、`src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx` 与 `src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.tsx`。
