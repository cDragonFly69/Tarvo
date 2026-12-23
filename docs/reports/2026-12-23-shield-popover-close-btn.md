# 防护弹窗补齐关闭按钮、彻底解决遮挡主界面操作问题 报告

日期：2026-12-23
范围：`src/renderer/src/components/native-chat/composer/shield/` 与同体系防护弹窗（防泄漏、DSH 清理）、`tests/tools/shield-popover-rendered/`、`docs/bug-checklist.md`
结论：防护弹窗现在右上角都有看得见的关闭按钮，点 ×、点外部、按 Esc、再点盾牌都能收起，关闭后主界面立即可点，单测与隐藏 Electron 实机交互全部通过。

## 1. 一句话结论

用户可以放心点开输入框左下角的盾牌弹窗了：右上角有明确的关闭按钮，点外面、按 Esc、再点盾牌也都能收起，关掉之后输入框和发送按钮马上恢复可点。同体系的防泄漏弹窗和 DSH 清理弹窗也补上了同样的关闭按钮。没有遗留未完成项。

## 2. 做完了什么

**盾牌快捷引导弹窗右上角新增 × 按钮。** 点击输入框左下角盾牌弹出「网络与隔离」引导后，标题行右侧现在有一个独立的 `×` 关闭按钮，悬停有底色反馈，点击热区约 32×32 像素（满足不小于 28×28 的要求），并带 `aria-label` 与 `title`「关闭」。这个按钮在 `src/renderer/src/components/native-chat/composer/shield/TavroShieldGuide.tsx`，通过 `TavroShieldChip.tsx` 传入的 `onClose` 收起弹窗。

**四条关闭路径全部生效且互不打架。** 除点 × 外，点弹窗外部、按键盘 Esc、再点一次盾牌触发按钮都能收起；再点盾牌时通过 `onPointerDownOutside` 排除盾牌本身，走 Radix 的 toggle 逻辑而不是「先关再开」。关掉后检查过页面里没有残留的弹窗节点或定位包装层，主界面的坐标点可以直接命中页面。

**弹窗不再撑出小窗口。** 快捷引导弹窗补了 `max-w-[calc(100vw-2rem)]` 约束，窗口较窄时不会溢出可视区挡住输入框。

**同体系防护弹窗补齐关闭按钮。** 完整盾牌面板 `TavroShieldPopover.tsx` 传入 `onClose` 时会在刷新/复制诊断右侧渲染 `×`（头部抽到 `TavroShieldPopoverHeader.tsx`，因为原文件已达 400 行上限）；`ClaudeLeakProtectionChip.tsx` 的防泄漏弹窗与 `DshPurgeChip.tsx` 的清理弹窗头部也各补了一枚 `×`。四处按钮统一使用现有 `X` 图标、`Button` 的 ghost 样式和既有 `common.close` 中英文文案（中文「关闭」）。

## 3. 没做完什么

没有未完成项。

## 4. 证据

### 实机交互（隐藏 Electron + CDP）

`tests/tools/shield-popover-rendered/run.mjs` 用真实渲染的 `TavroShieldChip` / `TavroShieldGuide` 与仓库正式样式，在隐藏窗口里跑完 10 项断言并全部通过：点击盾牌后 `×` 可见、`aria-label`/`title` 为「关闭」、按钮盒子约 31.9×31.9 且在弹窗内；点 × 后弹窗节点为 0、Radix 定位包装层为 0、主界面坐标可命中；点外部、Esc、再点盾牌 toggle 均关闭且能再次打开；原有的「查看实时网络流量与连接」打开右侧网络面板行为不变；全程 `pageerror` 为空。

```sh
env -u ELECTRON_RUN_AS_NODE TAVRO_BACKGROUND_LAUNCH=1 node tests/tools/shield-popover-rendered/run.mjs
```

断言明细见 `docs/reports/assets/shield-popover-close-btn/report.json`。

### 截图

- `docs/reports/assets/shield-popover-close-btn/01-shield-popover-close-button.png`：点击盾牌后弹窗右上角 `×` 清晰可见，无截断、无重叠。
- `docs/reports/assets/shield-popover-close-btn/02-after-close-button-click.png`：点击 `×` 后弹窗彻底消失，主界面输入框与盾牌按钮正常显示、可点。
- `docs/reports/assets/shield-popover-close-btn/03-network-panel-opened.png`：沿用原 CTA 打开右侧网络面板，行为未被破坏。

### 单测与门禁

- `pnpm tc:node`：退出 0。
- `pnpm tc:web`：退出 0。
- 改动文件 `oxlint --deny-warnings`：0 错 0 警；`oxfmt --check`：通过。
- 相关 Vitest：`TavroShieldPopover.test.tsx` 20/20（新增 2 条关闭路径用例）、`TavroShieldVmSetupRecovery.test.tsx` 5/5、`NativeChatComposerActions.test.tsx` 3/3，共 3 文件 28/28 通过。
- `workbench-render-smoke.test.tsx`：4/4 通过。

```sh
pnpm test src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.test.tsx \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldVmSetupRecovery.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/NativeChatComposerActions.test.tsx --maxWorkers=2
pnpm test src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
```

## 5. 用户怎么自己复核

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-shield-popover-close-btn
pnpm tc:web && pnpm tc:node
pnpm exec oxlint --deny-warnings \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldGuide.tsx \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldChip.tsx \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.tsx \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldPopoverHeader.tsx \
  src/renderer/src/components/native-chat/composer/shield/TavroShieldPopover.test.tsx \
  src/renderer/src/components/native-chat/composer/controls/ClaudeLeakProtectionChip.tsx \
  src/renderer/src/components/native-chat/composer/controls/DshPurgeChip.tsx
env -u ELECTRON_RUN_AS_NODE TAVRO_BACKGROUND_LAUNCH=1 node tests/tools/shield-popover-rendered/run.mjs
```

## 6. 参考

缺陷记录见 `docs/bug-checklist.md` 的 BUG-085。改动文件：`TavroShieldGuide.tsx`、`TavroShieldChip.tsx`、`TavroShieldPopover.tsx`、`TavroShieldPopoverHeader.tsx`（新增）、`TavroShieldPopover.test.tsx`、`ClaudeLeakProtectionChip.tsx`、`DshPurgeChip.tsx`、`tests/tools/shield-popover-rendered/run.mjs`、`docs/bug-checklist.md`、`docs/reports/2026-12-23-shield-popover-close-btn.md` 及其截图与 `report.json`。

未执行 `git push`。
