# 空白对话点“在终端中继续”直接打开新终端报告

日期：2026-12-06
范围：原生对话分叉至终端的空对话兜底逻辑
结论：已完成修改并通过格式化、Lint 与全量 Node/Web 类型检查，在尚未发过消息的对话中点击“在终端中继续”会直接打开对应的全新终端标签页，不再弹出报错。

## 1. 一句话结论

在还没有发过消息的 Codex 或其他支持的原生对话里点击“在终端中继续”时，系统不再弹出英文错误提示，而是直接在当前工作区新开一个对应 Agent 的终端标签页。

## 2. 做完了什么

**区分“尚未保存对话”与“本机不支持分叉”。** 此前主进程把新建对话尚未建立底层会话句柄（`!head`）的情况和其他主机/权限校验合并，统一抛出 `This chat has no saved conversation available on this host.`。现在将其拆出并统一归为 `This chat has no saved conversation to copy.`，改动落在 `src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts`。

**空白对话自动降级为打开新终端。** 当渲染层捕获到空对话无法复制时，不再弹出失败提示，而是复用 `launchAgentInNewTabWithOutcome` 在当前工作区直接启动对应的终端标签页（强制 `requestedSurface: 'terminal'`）。改动落在 `src/renderer/src/components/tab-bar/session-actions/native-chat-cli-fork-run.ts`。

## 3. 没做完什么

**未提交且未重新打包安装桌面应用。** 改动留在当前工作区未提交，待你确认后再打包覆盖 `/Applications/Tavro.app`。

## 4. 证据

对修改的 2 个文件执行格式化（1ms）、Lint（0 warnings、0 errors，6ms）以及全量 Node 和 Web 类型检查，全部通过。

```sh
files=(
  src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts
  src/renderer/src/components/tab-bar/session-actions/native-chat-cli-fork-run.ts
)
npm_config_manage_package_manager_versions=false pnpm exec oxfmt --check "${files[@]}" && \
npm_config_manage_package_manager_versions=false pnpm exec oxlint "${files[@]}" && \
npm_config_manage_package_manager_versions=false pnpm tc:node && \
npm_config_manage_package_manager_versions=false pnpm tc:web
```

## 5. 怎么自己复核

在仓库根目录运行上述命令可复现静态与类型检查；重新构建应用后，新建一个空白 Codex 对话且不发消息，直接点击右上角“在终端中继续”，应立即在当前工作区打开新的 Codex CLI 终端标签页。

## 6. 参考

- 呈现规范：`docs/reporting.md`
- 主进程分叉校验：`src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts`
- 渲染层终端分叉执行：`src/renderer/src/components/tab-bar/session-actions/native-chat-cli-fork-run.ts`

---

修改留在当前工作区未提交。
