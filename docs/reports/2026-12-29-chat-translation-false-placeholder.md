# 聊天发送翻译误报修复与审查报告

日期：2026-12-29
范围：缺陷清单 BUG-134（聊天发送翻译）
结论：误报已修复并通过审查，尚未合入集成分支

## 1. 一句话结论

开启发送翻译后，普通文字和带图片标记的消息不再因为“代码或链接保留标记”被误拦，错误提示也不再夹带内部技术前缀。审查时发现原修复会漏掉一种链接写法，已一并改正。修复还没有装进应用，也没有用真实翻译模型试过。

## 2. 做完了什么

**普通文字不再误报。** 消息里没有代码或链接时，不再要求模型保留标记，也不再做标记检查。改动在 `src/shared/tavro-tools/chat-translation-text.ts`。

**图片标记原样保留。** 消息开头、结尾或单独成行的 `[Image #1]` 不送进翻译模型；句子中间的由占位符保护。改动在 `src/shared/tavro-tools/chat-translation-blocks.ts`。

**错误提示只剩可读的一句话。** 内部通道名和错误类名都会去掉。改动在 `src/renderer/src/components/native-chat/translation/native-chat-translation-state.ts`。

**审查时补上的修正。** `[Image #1](docs/a.png)` 是一条链接，原修复会把它拆成两段，使地址失去保护并被送去翻译。现在整条链接继续受保护，并有回归用例。原登记的 BUG-129 与右侧边栏的缺陷重号，改为 BUG-134。

## 3. 没做完什么

**没有真实模型和界面实测。** 测试使用模拟的翻译接口，不能证明本地小模型的译文质量。装好新版后，用第 6 节的两句话试发即可。

**模型凭空写出标记时不再拦截。** 原文没有受保护内容时，译文里若出现多余的 `[[KEEP_0]]` 会照样发出。提示词已不再提到这种标记，出现的可能性很低，这是为消除误报做的取舍。

## 4. 证据

翻译相关的 10 个测试文件、63 项测试在 Node 24.22.3 下全部通过，覆盖分段、标记保护与还原、翻译服务和错误提示。它们不证明真实模型的行为。

## 6. 怎么自己复核

```sh
pnpm test src/shared/tavro-tools/chat-translation-text.test.ts src/main/tavro-tools/translation src/renderer/src/components/native-chat/translation --maxWorkers=2
```

在应用中开启发送翻译，分别发送“现在你看看环境咋样”和带一张图片的“这个图片你无法访问查看么？”，应正常发出译文。

## 7. 参考

`docs/bug-checklist.md` 的 BUG-134。
