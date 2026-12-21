# 恢复子会话完成后 2 分钟自动关闭倒计时并修复可见失焦轮询

日期：2026-12-21

范围：在当前隔离工作区恢复 `68e60cbed` 引入的回归，将临时工作代理完成后的自动关闭宽限期恢复为 2 分钟，并修复应用窗口可见但失焦时倒计时不展示、不轮询的问题。未推送、未打包、未改动 `/Applications/Tavro.app`。

## 结论

临时工作代理完成后重新拥有 2 分钟宽限期，终端横幅与 Bot 子会话标题栏胶囊以 `2:00` 至 `0:00` 的 `m:ss` 倒计时展示，并可随时点击「保持打开」。倒计时轮询与本地秒表只在文档真正隐藏时暂停；窗口可见但暂时失焦时仍持续获取 `autoReleaseAt` 并每秒刷新，避免主进程静默关闭而用户看不到倒计时。

## 改动摘要

**2 分钟宽限期与文案**

- `src/shared/orchestration/workers/worker-auto-close.ts` 将 `WORKER_AUTO_CLOSE_GRACE_MS` 从 `20_000` 恢复为 `120_000`；`formatWorkerAutoCloseCountdown` 保持 `m:ss` 格式，2 分钟即显示 `2:00`。
- `src/renderer/src/components/terminal-pane/worker-lifetime/worker-auto-close-banner.tsx` 将运行态文案恢复为 `{{minutes}}`（`Closes {{minutes}} min after finishing`），横幅与 `SubsessionLifecyclePill` 继续共用 `workerAutoCloseCopy`。
- 11 份语言包（`de`/`en`/`es`/`fr`/`ja`/`ko`/`pt`/`ru`/`tr`/`zh-Hant`/`zh`）的 `bannerRunning` 同步恢复为分钟占位符文案。

**可见窗口失焦轮询修复**

- `src/renderer/src/lib/window-activity/window-engagement.ts` 新增 `useWindowVisible()`，通过稳定布尔 selector 读取 `snapshot.visible`；该值在窗口可见但失焦时保持 `true`，仅在文档隐藏时变为 `false`。
- `src/renderer/src/runtime/agent-orchestration/worker-auto-close.ts` 用 `useWindowVisible()` 替换 `useWindowEngaged()` 门控轮询与倒计时 `ticking`，窗口可见但失焦时仍正常获取 `autoReleaseAt` 并每秒刷新。

**防回归记录**

- `docs/bug-checklist.md` 末尾新增「二十四、子会话自动关闭倒计时恢复与可见失焦轮询」及 BUG-062，记录现象、根因、修复方案、回归测试与重构注意事项。

## 验证记录

- `src/main/runtime/orchestration/db/worker-terminal/worker-terminal-auto-release.test.ts`：断言宽限期为 `120_000`、截止时间为 `nowMs + WORKER_AUTO_CLOSE_GRACE_MS`、倒计时 `2:00` 与两秒后 `1:58`，以及到点前 1ms 不领取、到点领取。
- 新增 `src/renderer/src/runtime/agent-orchestration/worker-auto-close.test.tsx`（2 项通过）：窗口可见但失焦时仍调用 `orchestration.workerAutoClose`、发布 `closesAt` 并每秒推进 `nowMs`；文档隐藏时不发起轮询。
- 更新 `src/renderer/src/lib/window-activity/window-engagement.test.ts`：失焦时保持 `visible: true`、`engaged: false`，文档隐藏后 `visible: false`。
- 定向运行 7 个相关测试文件共 30 项全部通过：`worker-terminal-auto-release.test.ts`、`worker-auto-close.test.tsx`、`worker-auto-close-banner.test.tsx`、`BotSubsessionUnifiedHeader.test.tsx`、`mirrored-terminal-orchestration.test.ts`、`window-engagement.test.ts` 与 `workbench-render-smoke.test.tsx`（4/4）。
- `tc:node` 与 `tc:web` 通过 `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=...` 直接运行，退出码均为 0。
- 全部代码、测试与语言包改动文件共 18 个通过 `oxlint --deny-warnings`（退出 0）与 `oxfmt --check`；两份文档也通过 `oxfmt --check`。

## 证据与边界

证据为上述测试与静态门禁输出；本次未启动 Electron 窗口或组件截图服务，未生成截图。未执行 `git push`，未打包，未覆盖安装 `/Applications/Tavro.app`；待独立只读审查通过后再统一合入、四视图冒烟与打包。
