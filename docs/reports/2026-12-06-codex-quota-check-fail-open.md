# Codex 额度校验改为非阻塞放行报告

日期：2026-12-06
范围：Codex 发送闸门、额度保护刷新与手动额度同步
结论：已完成代码修改并通过相关单元测试、格式、Lint 和类型检查，发送消息不再因额度检查失败而受阻。

## 1. 一句话结论

Codex 对话现在可以直接发送消息、回复提示、压缩上下文和切换目标，不再因为额度接口超时或暂时无法确认而被拒发。只有在明确读到订阅账号触发额度保护线时，系统才会暂停并拦截后续发送。后台额度刷新也调整了超时、缓存和退避策略，减少网络波动带来的卡顿。

## 2. 做完了什么

**发送消息不再因额度检查失败而受阻。** 所有 Codex 发送与操作入口现在只拦截明确的额度保护线命中，不再因为额度接口超时、网络抖动或账号状态待确认而拒绝用户输入。相关改动落在 `src/main/codex/structured/catalog/codex-quota-reserve.ts`、`src/main/codex/structured/turns/codex-structured-dispatch-authority.ts`、`src/main/codex/structured/prompts/codex-structured-prompt-ownership.ts`、`src/main/codex/structured/threads/codex-structured-thread-goal.ts` 和 `src/main/codex/structured/session-lifecycle/codex-quota-protection.ts`。

**发送过程不再反复等待 500ms 预算。** 当额度检查处于失败态且未触达保护线时，发送消息会改为后台异步刷新并立即放行，同时对失败重试增加 30 秒冷却窗口，避免连续发消息时反复请求接口。相关改动落在 `src/main/codex/structured/session-lifecycle/codex-quota-protection.ts` 和 `src/main/codex/structured/catalog/codex-quota-reserve.ts`。

**额度查询更稳定且手动刷新能正确恢复状态。** 后台额度查询超时从 3 秒放宽到 10 秒，缓存有效期从 60 秒延长到 180 秒，已确认账号类型后不再每次重复调用 `account/read`。手动刷新额度时也会同步写入账号类型，确保失败态能够被可靠清除。相关改动落在 `src/main/codex/structured/catalog/codex-quota-reserve.ts` 和 `src/main/codex/structured/session-lifecycle/codex-session-account-usage.ts`。

## 3. 没做完什么

**未提交当前修改。** 工作区中原有 1246 个未提交变更文件，`pnpm check:changed --base=HEAD` 会扫描这些与本次无关的改动并报错，因此本次只对修改的 7 个文件做了定向验证，改动留在当前工作区未提交。你可以直接重启本地桌面应用体验，或在清理工作区后按常规流程提交。

## 4. 证据

### 测试

本次针对 Codex 额度保护与结构化会话的 7 个测试文件共 53 项单元测试全部通过，耗时 653ms，覆盖额度保护线拦截、失败态放行、手动刷新恢复和冷却退避。单元测试证明状态机与发送闸门行为符合预期，不替代真实联网环境下对远程 OpenAI 接口的端到端观察。

```sh
npm_config_manage_package_manager_versions=false pnpm test \
  src/main/codex/structured/catalog/codex-quota-reserve.test.ts \
  src/main/codex/structured/session-lifecycle/codex-quota-protection.test.ts \
  src/main/codex/structured/prompts/ \
  src/main/codex/structured/threads/ \
  src/main/codex/structured/turns/ \
  --maxWorkers=2
```

### 格式、Lint 与类型检查

对本次修改的 7 个文件执行格式检查（6ms 通过）、Lint 检查（0 warnings、0 errors，耗时 34ms）以及全量 Node 类型检查（通过）。

```sh
files=(
  src/main/codex/structured/catalog/codex-quota-reserve.ts
  src/main/codex/structured/catalog/codex-quota-reserve.test.ts
  src/main/codex/structured/session-lifecycle/codex-quota-protection.ts
  src/main/codex/structured/turns/codex-structured-dispatch-authority.ts
  src/main/codex/structured/prompts/codex-structured-prompt-ownership.ts
  src/main/codex/structured/threads/codex-structured-thread-goal.ts
  src/main/codex/structured/session-lifecycle/codex-session-account-usage.ts
)
npm_config_manage_package_manager_versions=false pnpm exec oxfmt --check "${files[@]}" && \
npm_config_manage_package_manager_versions=false pnpm exec oxlint "${files[@]}" && \
npm_config_manage_package_manager_versions=false pnpm tc:node
```

## 5. 怎么自己复核

在仓库根目录执行以下命令，可复现本次全部 53 项单元测试与类型检查（当前本机 pnpm 版本管理器路径不可用，需要加 `npm_config_manage_package_manager_versions=false` 前缀）。

```sh
npm_config_manage_package_manager_versions=false pnpm test \
  src/main/codex/structured/catalog/codex-quota-reserve.test.ts \
  src/main/codex/structured/session-lifecycle/codex-quota-protection.test.ts \
  --maxWorkers=2
```

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 额度状态机：`src/main/codex/structured/catalog/codex-quota-reserve.ts`
- 发送闸门：`src/main/codex/structured/turns/codex-structured-dispatch-authority.ts`
- 额度保护调度：`src/main/codex/structured/session-lifecycle/codex-quota-protection.ts`
- 手动额度刷新：`src/main/codex/structured/session-lifecycle/codex-session-account-usage.ts`

---

修改留在当前工作区未提交，未触碰仓库内其他未提交文件。
