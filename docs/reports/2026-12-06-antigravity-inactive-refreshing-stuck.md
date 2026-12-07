# 修复 Antigravity 非当前账号持续显示“正在刷新”报告

日期：2026-12-06
范围：Antigravity 多账号额度悬浮卡状态展示与后台轮询清理
结论：已完成修复并通过格式化、Lint、单元测试及 Node/Web 类型检查，已有数据的非当前账号不再在后台轮询期间持续显示“正在刷新…”。

## 1. 一句话结论

非当前 Antigravity 账号在拿到额度数据后，后台轮询期间不再被覆盖成“正在刷新…”，而是和当前账号一样保留正常的更新时间提示。同时修复了后台轮询异常未记录防抖时间以及代际退出时的状态清理问题，避免重复拉取和状态串扰。

## 2. 做完了什么

**已有读数的非当前账号不再被强行显示为“正在刷新…”。** 此前当前账号在后台刷新时会保留已有状态，但非当前 Antigravity 账号只要处于后台拉取中，无论是否已有读数都会被强行覆写为 `fetching`，导致每次后台调用隔离 CLI（最长 30 秒）期间都显示“正在刷新…”。现在改为仅在尚未取得有效读数时显示刷新中，改动落在 `src/renderer/src/components/status-bar/usage/provider-quota-ring-accounts.ts`。

**修复后台轮询异常防抖与代际状态清理。** 此前 `readInactiveAntigravityUsage` 仅在整轮正常结束后才记录防抖时间戳，一旦中途失败就会在下次轮询或焦点切换时立刻重试；`finally` 中直接清空整个集合也会在账号切换时误伤新一轮拉取。现在改为在 `finally` 中按本轮 `generation` 精确清理本轮加入的账号并更新防抖时间戳，改动落在 `src/main/rate-limits/service/service-antigravity-usage.ts`。

## 3. 没做完什么

**未提交当前修改。** 工作区中存在其他未提交变更，本次修改留在工作区未提交；重启本地桌面应用后即可看到修复效果。

## 4. 证据

### 问题现场

![问题现场截图](assets/2026-12-06-antigravity-inactive-refreshing-stuck/issue.jpg)

### 测试与静态检查

执行 `oxfmt`、`oxlint`（0 warnings、0 errors）、6 项 Antigravity 账号竞态单元测试（919ms 全部通过）以及全量 Node 和 Web 类型检查，全部通过。单元测试覆盖并发拉取、账号切换竞态与防抖逻辑，不替代真实联网环境下对本地 `agy` CLI 响应耗时的实测。

```sh
files=(
  src/renderer/src/components/status-bar/usage/provider-quota-ring-accounts.ts
  src/main/rate-limits/service/service-antigravity-usage.ts
)
npm_config_manage_package_manager_versions=false pnpm exec oxfmt --check "${files[@]}" && \
npm_config_manage_package_manager_versions=false pnpm exec oxlint "${files[@]}" && \
npm_config_manage_package_manager_versions=false pnpm test src/main/rate-limits/service/service-antigravity-account-race.test.ts --maxWorkers=2 && \
npm_config_manage_package_manager_versions=false pnpm tc:node && \
npm_config_manage_package_manager_versions=false pnpm tc:web
```

## 5. 怎么自己复核

在仓库根目录运行以下命令，验证 Antigravity 账号刷新单元测试与类型检查：

```sh
npm_config_manage_package_manager_versions=false pnpm test src/main/rate-limits/service/service-antigravity-account-race.test.ts --maxWorkers=2
```

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 渲染层账号组装：`src/renderer/src/components/status-bar/usage/provider-quota-ring-accounts.ts`
- 主进程 Antigravity 轮询：`src/main/rate-limits/service/service-antigravity-usage.ts`

---

修改留在当前工作区未提交。
