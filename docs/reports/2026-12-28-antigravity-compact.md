# Antigravity 压缩完成后误报失败

## 一句话结论

Bot 和普通聊天现在能识别 Antigravity 在没有普通回复时发回的压缩结果。31 秒回放显示“上下文已压缩”。

## 做完了什么

本次对应 R97、OT 桌面阶段和 BUG-120。只读核对 1.4.253 最近一次 `/compact`，该轮在 30.597 秒收到用量更新，30.990 秒结束，错误为 `compactionUnconfirmed`。渲染器根据失败结果和实际耗时生成“30s 后失败”。

ACP 的 `session/prompt` 默认不设截止时间。旧判定只认固定短句或成对的压缩状态。Antigravity 现在也接受本轮只返回用量更新或非空摘要且正常结束的情况。摘要不写入聊天正文，失败、停止和未配对的状态仍保留原判定。

Bot 与普通聊天使用同一命令通路。Codex 的 `thread/compact/start` 负责发起请求，随后用压缩条目或 `thread/compacted` 确认。Claude 使用 `compact_boundary` 确认。两者没有改动。成功提示沿用已有中英文本地化。

## 验证范围

历史记录没有保留原始 ACP 回复，无法复原当时每一个事件。验证使用构造的 ACP 回执，未连接在线模型或操作真实 Bot。完全没有用量、摘要或其他成功依据时仍显示未确认。

## 证据

新增复现用例在修改前返回失败。修改后 5 个测试文件共 31 项通过，包含四视图渲染 4/4。单测覆盖正常结束、摘要内容不外泄、显式失败、停止、未完成及过期事件。

隐藏 Electron 窗口使用独立用户目录、基础密码存储和模拟钥匙串，视口为 780 × 340。Playwright 在临时夹具输入命令，实际 ACP 翻译器接收用量更新并结算，再由聊天时间线组件渲染。30.2 秒未显示失败，31.049 秒成功。页面异常、错误边界和 React #185 均为零。

![压缩成功的聊天时间线](assets/2026-12-28-antigravity-compact/01-compact-ok.png)

## 怎么自己复核

在仓库根目录运行回归用例。用支持压缩的 Antigravity 聊天发送 `/compact` 时，正常完成应看到“上下文已压缩”，主动停止应显示中断。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm exec vitest run --config config/vitest.config.ts --maxWorkers=2 \
  src/main/acp/timeline/antigravity-compaction.test.ts \
  src/main/acp/timeline/acp-compaction-context-usage.test.ts \
  src/main/acp/turns/acp-compaction-admission.test.ts \
  src/main/bots/bot-token-budget.test.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx
```
