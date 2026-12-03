# 上下文压缩质量与 Codex 运行时对照

日期：2026-12-03。范围：R97，统一 xsj-1000 提供商与 6a，先验证压缩质量，再讨论省配额策略。

## 1. 当前结论

原生压缩能保留这次明确指定的代码任务要求，但会丢掉后来才被问到的历史细节。上下文变短也不代表当轮更省：压缩本身需要一次模型调用，高缓存命中时尤其不能只看原始输入长度。全局窗口、自动压缩和子代理策略均未调整。

Tavro 标识的 app-server 对照请求被提供商以“仅允许 Codex 官方客户端”拒绝。因此已完成的是两款 App 所用官方 CLI 二进制的原生入口对比，不能冒充两款 App 完整界面的结果。

## 2. 已完成的实验

基础矩阵使用同一提供商、同一模型目录、两道合成工程题、三个推理等级，分别从同一历史分出未压缩和原生自动压缩两组。24 个结果的 600 项检查全部通过；每题包括 8 项精确事实、16 项代码行为与 1 项输入不变性。两组实际窗口均为 258,400 token，模型目录为 272,000、有效比例 95%，不再混用原先 500,000 窗口的 sol 模型。

| 推理等级 | Codex App 运行时：未压缩／压缩 | Tavro 所用运行时：未压缩／压缩 |
| -------- | ------------------------------ | ------------------------------ |
| xhigh    | 50/50 ／ 50/50                 | 50/50 ／ 50/50                 |
| max      | 50/50 ／ 50/50                 | 50/50 ／ 50/50                 |
| ultra    | 50/50 ／ 50/50                 | 50/50 ／ 50/50                 |

二进制版本分别为 `0.171.0-alpha.13.2` 与 `0.173.0`，均使用官方 `codex exec`，provider 为 `custom`，模型为 `gpt-6-astra`。日志中的 turn_context 已核对实际 effort；没有用另一个模型替代不支持的等级。基础矩阵包含读取资料在内共有 60 条独立用量记录，输入 1,186,454 token，其中缓存输入 494,080；输出 23,282。这是实验用量，不是套餐扣费。

基础矩阵中，压缩后答题输入减少 38.3%–39.3%；但把压缩调用算上，紧接着的一次答题总输入反而增加 41.7%–42.7%。两组各 12 次答题汇总如下。输出内已包含推理输出，不再重复相加。

| 输入模式   | 总输入（含压缩） | 缓存输入 | 非缓存输入 |   输出 |
| ---------- | ---------------: | -------: | ---------: | -----: |
| 未压缩     |          296,468 |  125,696 |    170,772 |  6,138 |
| 原生压缩后 |          421,508 |  173,568 |    247,940 | 15,348 |

仅按原始输入做静态估算，压缩成本约在第 3 次相近的后续请求收回；此估算假设历史大小、缓存、输出、工具行为不再变化，不能当作套餐节省承诺。自动压缩实验阈值临时设为 20,000，作用域仅是隔离实验进程；它是制造可比较压缩事件的条件，绝非建议用户采用的阈值。

追加的历史追问测试先读取 48 条合成历史记录，在未透露后续问题时触发原生压缩，之后才抽问其中 8 条。两版运行时的三个等级结果完全一致：代码 17 项仍全对，压缩组历史事实 0/8，未压缩组为 8/8。八个待问值均已确认存在于原工具输出中；工具曾截断其他归档内容，因此不把“读不到”误报为“压缩遗忘”。原生事件时间戳和 fork 父链也证明，追问发生在压缩完成之后。

| 推理等级 | Codex App 运行时：未压缩／压缩 | Tavro 所用运行时：未压缩／压缩 |
| -------- | ------------------------------ | ------------------------------ |
| xhigh    | 25/25 ／ 17/25                 | 25/25 ／ 17/25                 |
| max      | 25/25 ／ 17/25                 | 25/25 ／ 17/25                 |
| ultra    | 25/25 ／ 17/25                 | 25/25 ／ 17/25                 |

为了单独测量摘要保留的信息，两个条件都禁止重新读取文件。这不代表允许检索原资料时的最终任务成功率；真实工程里能否再次找到原资料，是决定损失能否恢复的关键条件。

历史追问矩阵有 42 条独立用量记录，输入 902,041、缓存输入 455,936、输出 15,207。两矩阵合计 102 条响应，输入 2,088,495、缓存输入 950,016、输出 38,489；另有两次 READY 连通性检查，输入合计 24,424、输出 10。拒绝与网络失败没有可归属的成功用量记录，未假设它们一定不收费。

## 3. 尚未证明的部分

完整 Tavro 客户端与 Codex App 界面对比尚未完成。匹配 Tavro `clientInfo.name=tavro_desktop` 的请求返回 HTTP 403，正文为 `This account only allows Codex official clients`。本轮没有伪装官方客户端来绕过限制；原生 CLI 的成功不能证明 Tavro 界面链路也成功。要完成这部分，需要提供方允许真实 Tavro 客户端，或提供方澄清受支持的接入方式。

本实验用两道明确要求题及追加历史追问题，每个条件一个样本，上下文约 2.5 万 token，未覆盖原任务 28–35 万 token 的长历史、多次压缩和跨文件工程迭代。三个等级基础题均满分形成测量上限，不能据此宣称推理等级没有区别。调用存在网络波动和一次并发限流恢复，耗时不构成客户端速度排名。

没有调用提供商账单接口，也没有隔离其他会话的同期消耗，因此不对套餐实际扣减下结论。压缩引入新摘要，后续缓存是否仍能命中必须看实际用量；本实验已按响应分别保留 cached input。

## 4. 证据与验证

所有题目都是确定性生成的合成数据。每个结果保存答案、逐项评分、原生压缩摘要、压缩响应 ID 与独立 token 记录；不复制真实用户会话、凭据或数据库。运行时 token_usage_record 按本线程和 response_id 去重，避免把 fork 继承的父线程用量或重复 token_count 通知算成新请求。

- [基础矩阵汇总](assets/2026-12-03-context-quality-experiment/summary.json)
- [历史追问矩阵与逐项结果](assets/2026-12-03-context-quality-experiment/late-recall/summary.json)
- [Tavro 入口拒绝回执](assets/2026-12-03-context-quality-experiment/tavro-access.json)
- [评分器正例、错误例和输入修改检测](assets/2026-12-03-context-quality-experiment/scoring-self-check.jsonl)
- [全部已保存答案的独立重评分](assets/2026-12-03-context-quality-experiment/rescoring.json)
- [整仓门禁回执](assets/2026-12-03-context-quality-experiment/gate.json)及[输出](assets/2026-12-03-context-quality-experiment/gate.txt)
- [最终门禁回执](assets/2026-12-03-context-quality-experiment/gate-final.json)及[输出](assets/2026-12-03-context-quality-experiment/gate-final.txt)
- [实验进程退出核验](assets/2026-12-03-context-quality-experiment/process-cleanup.json)及[连通性调用用量](assets/2026-12-03-context-quality-experiment/connectivity-usage.json)

评分器正例、错误例、输入修改检测、脚本 lint、类型规则 lint 与 Python 语法检查通过，36 份保存的答案全部独立重新评分一致。首轮门禁发现实验脚本类型断言与一份 JSON 格式问题，第二轮发现进程包装器导入边界，均已修正并重跑；没有关闭规则或跳过校验。

最终门禁 48.69 秒完成，42 项中 25 项失败，输出没有定位到本次实验脚本或报告路径。失败仍涉及既有更新器类型、迁移基线及其他会话 UI／本地化等；关联单测 93 项通过、1 项因 `127.0.0.1:0` 本机监听启动失败而未通过。具体失败保留原始回执，不宣称整仓全绿。实验模型进程已全部退出，未修改全局省配额设置，也没有启动或替换第二点构建的 App。

旧会话重新按响应去重后，2026-12-03 北京时间 18:46:27–19:09:41 的主会话及两个子会话共 187 条独立用量记录，输入 59,736,171、缓存输入 59,571,840，缓存命中率 99.7249%。此前 218 次的口径包含重复通知，予以更正。它们使用 sol 与不同目录，不能作为本轮同提供商、同 6a 对照的样本。[脱敏统计](assets/2026-12-03-context-quality-experiment/previous-session-usage.json)

## 5. 省配额策略讨论

当前证据支持保留大窗口能力，避免仅为“输入数字变小”而频繁压缩。压缩前先把不可丢失的需求、决策和任务状态保存在可检索文件中，并保持引用可用；后续问题可能转向旧细节时，需要允许从原资料重新读取。这是基于实验的方案建议，尚未实施为产品配置。

对子代理优先传当前子任务需要的材料和定位信息，是值得验证的节省方向；本轮没有测试子代理上下文策略，不能给出质量或扣费收益数字。推理等级、压缩阈值与提供商的真实收费规则仍应分别讨论，不根据这次满分小题自动降低等级。

## 6. 自行复核

需要 Node 24、pnpm 12.18.0、本机 CC Switch 中名为 xsj-1000 的 Codex API 配置，以及含 6a 三等级的目录。脚本只读取该提供方凭据，通过子进程环境传递；实际执行会产生模型用量。两版运行时应串行运行，避免提供商并发限制。

```sh
node --import tsx config/scripts/diagnostics/context-quality/run-context-quality.mts --self-check
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 node --import tsx config/scripts/diagnostics/context-quality/run-context-quality.mts --client tavro-runtime --binary /opt/homebrew/bin/codex --output /tmp/context-tavro.json
TAVRO_BACKGROUND_LAUNCH=1 timeout 900 node --import tsx config/scripts/diagnostics/context-quality/run-context-quality.mts --client desktop-runtime --binary /Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex --output /tmp/context-desktop.json
```

将 cases 指定为 `late-recall` 可复测历史追问。结果汇总脚本的 `--require-complete` 会拒绝缺少任何等级、题目或压缩条件的矩阵。原始实验文件位于本机 `.dravion/context-quality-probe/` 和结果标明的临时目录，随清理消失；人可读报告与脱敏证据已存入仓库目录。

## 7. 参考

实现复用仓库现有 CC Switch 解析、进程包装和 Codex 原生协议／日志，没有导入外部源码。官方网页工具此次返回空结果，公开源码读取也遇到证书信任错误；机制结论以本机二进制生成的协议、CLI 帮助和真实原生压缩事件为依据，不伪造网上引用。

[需求](../requirements.md#r97-context-quality-experiment-20261203) · [阶段记录](../milestones/OT-desktop.md#context-quality-experiment-20261203) · [第二点交付报告](2026-12-03-antigravity-quota-refresh.md) · [实验入口](../../config/scripts/diagnostics/context-quality/run-context-quality.mts) · [题目与评分](../../config/scripts/diagnostics/context-quality/context-quality-cases.mts) · [用量统计](../../config/scripts/diagnostics/context-quality/summarize-context-quality.py)
