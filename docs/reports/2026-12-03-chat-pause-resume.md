# 同一会话暂停后继续

## 结论

暂停确认后，输入区同一位置会变成继续按钮，可接着处理原会话中未完成的任务。代码、状态机验证和明暗界面验证已完成，并于 2026-12-04 随新版桌面包安装、后台启动。

## 做完了什么

运行时显示暂停图标，等待停止确认时禁用并显示进度，确认停止后显示继续。按钮沿用设计系统的表面、边框、字号和 reduced-motion 规则。

继续通过现有会话发送槽提交续接指令，提示 Agent 先核对上一步是否已完成。编辑框草稿和附件保留；有草稿时提供独立发送按钮。不能确认是否送达时禁止重复继续，明确未送达的拒绝才恢复可点击状态。

只有同一根任务的已确认停止或额度保护暂停可以显示继续，普通错误、运行中、无法确认终止和子任务状态不会误触发。额度保护使用手动继续，不进入额度耗尽后的定时自动继续。

## 验证边界

截图使用真实按钮和继续 hook，传输结果由 fixture 驱动，证明状态反馈、草稿保留和防重复发送。它们不证明真实模型能够准确恢复每个外部操作；继续指令要求检查上一步结果，原客户端仍负责执行和权限。

## 证据

三项状态机测试通过；600 CSS 像素宽的五个状态、两种主题共 10 次离屏交互检查通过。点击两次只产生一条继续请求，拒绝和迟到拒绝可恢复操作，接受后不再显示继续。测试浏览器与 fixture 服务已关闭。

![暂停后保留草稿](assets/2026-12-03-chat-pause-resume/native-chat__composer__controls__NativeChatPauseResume--pausedWithDraft.light.png)

![等待继续确认](assets/2026-12-03-chat-pause-resume/native-chat__composer__controls__NativeChatPauseResume--pending.dark.png)

完整截图位于[证据目录](assets/2026-12-03-chat-pause-resume/)，本轮构建和安装状态见[额度保护交付报告](2026-12-04-codex-quota-reserve.md)。

## 自己复核

运行一项任务后点击暂停，等待按钮变成继续；保留一段草稿再点击继续，确认仍在原会话执行且草稿不变。脚本验证需要 Node 24、pnpm 12.18.0 和本地 headless Chromium。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
TAVRO_BACKGROUND_LAUNCH=1 pnpm fixtures:shot native-chat/composer/controls/NativeChatPauseResume --theme both
pnpm fixtures:shot --stop
```

## 参考

需求为 [R97 暂停继续](../requirements.md#r97-chat-pause-resume-20261203)，完成记录在 [OT](../milestones/OT-desktop.md#chat-pause-resume-20261203)。实现复用 `NativeChatComposerActions.tsx`、`use-native-chat-paused-continuation.ts` 和 `native-chat-paused-turn.ts`，没有新增执行器。
