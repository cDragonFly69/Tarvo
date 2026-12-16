# 修复聊天翻译 API 流解析与兜底 报告

日期：2026-12-16
范围：聊天翻译主进程传输层、SSE / JSON 解析与 CC Switch 供应商适配
结论：解析与兜底已修好并通过定向单测、类型、格式与 lint 门禁，待实机用 Kernex 账号复核。

## 1. 一句话结论

聊天翻译现在可以统一解析 OpenAI 兼容、Anthropic 与 Responses 三种流式响应，也能处理上游忽略 `stream: true` 直接返回完整 JSON 的情况，不再因为格式差异统一报「翻译 API 流无法读取或格式无效，原文已保留。」。定向单元测试、Node 与 Web 类型检查、格式与 lint 均已通过。尚未用真实 Kernex 账号在应用内做实网请求验证，需要你按第 6 节复核或在聊天里实际发送一次确认。

## 2. 做完了什么

**定位了旧报错来源。** 「翻译 API 流无法读取或格式无效，原文已保留。」来自传输层最后的统一 catch：旧解析器按配置协议严格要求响应格式，Anthropic / Responses 分支把 `[DONE]` 当作 JSON 解析、跨协议响应缺 `type` 会触发校验错误、严格终态或未知事件会抛普通错误，读取与 UTF-8 解码异常也落入同一兜底；同时非流式 JSON 没有兜底，`reasoning_content` 被当作非正文拒绝。现在这些分支分别得到兼容或明确的错误原因。

**统一流式解析，兼容 Kernex / DeepSeek Flash 的常见响应差异。** 同一解析器现在接受 OpenAI Chat Completions 的 `delta.content`、Responses 的 `output_text.delta` / `response.completed` 与 Anthropic 的 `content_block_delta`，会跳过 `reasoning_content`、`thinking`、`signature` 等推理内容，并正确处理 `\r\n`、`data:` 无空格、UTF-8 多字节跨 chunk、跨 chunk 不完整行、末尾无换行残余缓冲、`[DONE]` 终止符，以及 `done` 后的 `ping`。落在 `src/main/tavro-tools/translation/translation-stream.ts` 与 `src/main/tavro-tools/translation/translation-json-text.ts`。

**非流式 JSON 兜底。** 当上游无视 `stream: true` 返回完整 JSON（OpenAI / Anthropic / Responses 格式，甚至 `Content-Type` 标成 `text/event-stream`）时，会按响应体内容识别并提取译文，不再直接报错。响应读取、模式识别、大小限制与错误处理集中在 `src/main/tavro-tools/translation/translation-response-reader.ts`。

**错误更准确且不泄露密钥。** 真正的空响应、仅推理无正文、流事件无法解析、JSON 无法解析、工具调用或提前结束都会保留原文并给出对应原因；上游 200 错误 JSON 的诊断信息会截断、脱敏 API Key 与 Bearer 值。请求头与请求体构建保留在 `src/main/tavro-tools/translation/translation-transport.ts`。

**CC Switch 自定义请求头与两条翻译链路。** `src/main/tavro-tools/translation/translation-ipc.ts` 现在把供应商 `customHeaders` 传给请求头，并过滤 hop-by-hop、`host`、`content-length` 等禁用头，鉴权头与 `Content-Type` 仍由翻译请求覆盖；缓存键也纳入 `customHeaders`。发送前翻译与已完成回复翻译继续共用 `ChatTranslationService` → `translateWithProvider` → `readTranslationResponse` 同一入口。

## 3. 没做完什么

**未做真实 Kernex / DeepSeek Flash 实网请求验证。** 本次只在隔离工作树用协议夹具复现并验证了各解析分支，没有调用真实账号，也没有改动安装包或运行中的应用。原因是你要求不打包、不触碰 `/Applications/Tavro.app`，且隔离工作树不应读取或提交你的真实凭据。需要你在设置里保持 Kernex 与 `deepseek-flash` 后，用输入框 `文A 中→英` 发送一条中文消息并触发一次回复翻译确认。

未 push、未打包、未启动应用；改动只留在当前隔离分支的本地提交中。

## 4. 证据

### 测试

定向 Vitest 4 个文件共 24 项全部通过（`translation-transport.test.ts` 10 项、`translation-stream.test.ts` 6 项、`translation-cc-switch-protocol.test.ts` 3 项、`chat-translation-service.test.ts` 5 项），覆盖 OpenAI 兼容 SSE（含 `reasoning_content` 跳过、UTF-8 跨 chunk、`\r\n`、`data:` 无空格、末尾无换行 `[DONE]`、可空中转字段）、Anthropic SSE、Responses SSE、非流式 JSON 兜底、超大 JSON 响应上限拦截、reader 取消失败不掩盖主错误、非法/空响应与密钥脱敏、以及发送前翻译与已完成回复翻译两条链路。以下命令均实际执行并通过（退出码 0）：

```sh
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run \
  src/main/tavro-tools/translation/translation-stream.test.ts \
  src/main/tavro-tools/translation/translation-transport.test.ts \
  src/main/tavro-tools/translation/translation-cc-switch-protocol.test.ts \
  src/main/tavro-tools/translation/chat-translation-service.test.ts \
  --maxWorkers=2
npx tsc -p config/tsconfig.node.json --noEmit
npm run tc:web
npx oxfmt --check <改动文件>
npx oxlint --deny-warnings <改动文件>
```

单元测试证明解析与错误分支按预期工作，不证明真实 Kernex 服务端的实际请求头或网络环境连通性。

## 5. 怎么自己复核

在仓库隔离工作树已安装依赖后，可直接运行下面的命令复核门禁；`npm run tc:web` 在本机若遇到 `pnpm` shim 的 `ENOEXEC`，需要先修复本机 pnpm 或按本次方式用 Node 入口启动 pnpm。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-chat-translation-api-stream
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run src/main/tavro-tools/translation --maxWorkers=2
npx tsc -p config/tsconfig.node.json --noEmit
npm run tc:web
npx oxfmt --check src/main/tavro-tools/translation/translation-stream.ts \
  src/main/tavro-tools/translation/translation-transport.ts \
  src/main/tavro-tools/translation/translation-response-reader.ts \
  src/main/tavro-tools/translation/translation-json-text.ts \
  src/main/tavro-tools/translation/translation-ipc.ts \
  src/main/tavro-tools/translation/chat-translation-service.ts
npx oxlint --deny-warnings src/main/tavro-tools/translation
```

应用内复核：打开设置 → 聊天界面 → 聊天翻译，确认发送前翻译与翻译完成的回复开启、来源为 Kernex、模型为 `deepseek-flash`；在聊天输入框开启 `文A 中→英` 发送一条中文消息，应调用翻译接口并显示英文译文；再触发一次英文回复翻译确认中文结果。

## 6. 参考

- Bug 登记：`docs/bug-checklist.md` 的 BUG-044
- 呈现规范：`docs/reporting.md`
- 传输与解析源码：`src/main/tavro-tools/translation/translation-transport.ts`、`src/main/tavro-tools/translation/translation-response-reader.ts`、`src/main/tavro-tools/translation/translation-stream.ts`、`src/main/tavro-tools/translation/translation-json-text.ts`
- 回归测试：`src/main/tavro-tools/translation/translation-transport.test.ts`、`src/main/tavro-tools/translation/translation-stream.test.ts`、`src/main/tavro-tools/translation/translation-cc-switch-protocol.test.ts`、`src/main/tavro-tools/translation/chat-translation-service.test.ts`
- 解析 schema：`src/main/tavro-tools/translation/translation-stream-schemas.ts`

---

改动位于隔离分支 `cDragonFly69/fix-chat-translation-api-stream`，已在本地提交；未 push、未打包，未触碰 `/Applications/Tavro.app`。
