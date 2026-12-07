# R97 Gemini 用量采集与显示修复

日期：2026-12-05。范围：Antigravity 托管会话的回合用量及桌面用量总览。

## 1. 结论

源码已修复并通过生产构建。新的 Gemini 调用会保存实际返回的 token 消耗，费用未知时保留条目并显示“未定价”。当前安装版尚未替换，更新安装包后生效。

## 2. 做完了什么

**保存真实消耗。** ACP 回合响应中的用量进入现有会话账本，沿用已有扫描、模型分组和日志统计。发送时保存已确认的模型；迟到响应只更新原回合，重复响应替换原值，不累加，也不重新打开已经停止的回合。

**正确处理缓存和思考。** 实测 agy 1.5.24 的输入不含缓存读取，输出已经包含思考 token。计算总量时分别加普通输入、缓存读取、缓存写入和输出，不再次加思考 token，也不把上下文占用算作消耗。

**保留未知费用。** 总览保留 Antigravity 分组和有实测用量的 Gemini 模型行。没有价格的费用、按天明细及合计显示“未定价”；未上报 token 的历史记录继续明确提示。仅有未上报记录时保留原有缺失提示，不生成零值总览。

本次复用现有 ACP 方言、回合身份、SQLite 修订和用量统计模块，没有增加另一套账本，也没有复制第三方源码。

## 3. 限制与未完成项

此前的 28 条历史记录没有保存原始消耗，不能从上下文占用或当前选择的模型恢复；本次没有补造或修改这些记录。费用也没有可靠价格依据，因此继续显示“未定价”。

当前运行的安装版仍是旧代码，本次完成源码和构建验证，未打包、安装、重启应用或推送代码。新采集逻辑需要包含本次修复的安装包才能生效。

整仓门禁没有通过。最终扫描当前工作区 1,166 个变化文件，49 项检查中 22 项通过、27 项失败；失败包括环境事务测试无法读取安装进程身份、原有规则基线、格式、本地化及其他模块的编译器兼容性问题。没有扩大范围修复这些问题。

其中两类检查仍命中本轮接触的文件：用量视图在 HEAD 中已有的行数豁免，以及提供方列表原有的品牌字符串。它们不是本轮新增；本轮 20 个源码文件及探针脚本的定向格式、lint 均通过。

## 4. 证据

### 真实调用和持久化

最终两轮验证使用本机 agy 1.5.24、`gemini-4-neon` 和空临时工作区，只要求回复 OK。客户端文件、终端和权限请求未开放；响应转换调用了本次修改后的真实代码。回执不包含账号、会话标识或消息正文，子进程退出已确认。

| 最终复验 | 普通输入 | 缓存读取 | 输出（含思考） | 服务端总量 | 修复后总量 |
| -------- | -------: | -------: | -------------: | ---------: | ---------: |
| 第一轮   |    9,523 |        0 |             26 |      9,549 |      9,549 |
| 第二轮   |    2,165 |    7,466 |             26 |      9,657 |      9,657 |

[真实调用回执](assets/2026-12-05-gemini-usage-fix/live-smoke.json)证明真实协议响应及归一化结果；[探针源码](assets/2026-12-05-gemini-usage-fix/live-smoke.ts)可复核调用过程。这不是已安装 Tavro 界面的端到端验证。

五个文件共 13 项定向测试通过，Vitest 耗时 857 ms，外层硬超时 60 秒。覆盖真实计数回放、思考与缓存不重复计算、模型快照、缺失字段保留、迟到用量写回已停止回合、真实 SQLite 修订及重复扫描去重。[测试输出](assets/2026-12-05-gemini-usage-fix/targeted-tests.txt)

### 界面

五种合成状态各生成明暗两张截图，视口均为 1280 × 900，覆盖混合提供方、历史缺失、仅 Gemini、按天费用和 token 总览。这些截图证明显示规则与布局，不代表用户的实际消耗。验证使用无头 Chromium，服务与浏览器均已关闭。

![仅 Gemini 时显示模型和未定价费用](assets/2026-12-05-gemini-usage-fix/screenshots/stats__t3-code__T3UsageModal--geminiOnly.light.png)

![历史用量缺失时保留 Antigravity 条目](assets/2026-12-05-gemini-usage-fix/screenshots/stats__t3-code__T3UsageModal--geminiMissing.dark.png)

[按天费用截图](assets/2026-12-05-gemini-usage-fix/screenshots/stats__t3-code__T3UsageModal--geminiByDay.light.png)、[截图命令输出](assets/2026-12-05-gemini-usage-fix/screenshots.txt)与[最终按天复验](assets/2026-12-05-gemini-usage-fix/screenshots-day-final.txt)保留完整证据。

### 构建与检查

主进程、预加载和渲染器生产构建分别用时 7.65 秒、41 ms、14.99 秒，沙箱预加载与渲染器启动图验证通过。四个桌面类型工程也通过。完整门禁仍失败，不据此宣称整个工作区可以发布。

[构建输出](assets/2026-12-05-gemini-usage-fix/desktop-build.txt)、[最终门禁](assets/2026-12-05-gemini-usage-fix/changed-checks-final.txt)、[格式检查](assets/2026-12-05-gemini-usage-fix/scoped-format.txt)、[lint 输出](assets/2026-12-05-gemini-usage-fix/scoped-lint.txt)和[源码与截图指纹](assets/2026-12-05-gemini-usage-fix/source-manifest.json)用于复核。构建产物在 `out/`，可随构建清理；证据保存在本报告目录。

[核验摘要](assets/2026-12-05-gemini-usage-fix/verification.json)记录最终结果、检查范围、进程清理和源码未再变化的核对结果。

## 5. 自行复核

前提是仓库依赖已安装，并使用 Node 24.22.3、pnpm 12.18.0。本机已有工具链可以按以下命令运行定向测试；不会调用模型或读写真实会话数据库。

```sh
cd /Users/dragonfly/codeproject/Tavro
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
export PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false TAVRO_BACKGROUND_LAUNCH=1
timeout 60 pnpm test src/main/acp/timeline/acp-turn-usage.test.ts src/main/acp/timeline/acp-compaction-context-usage.test.ts src/main/acp/acp-dialects/antigravity-dialect.test.ts src/main/antigravity-usage/journal-usage-event.test.ts src/main/antigravity-usage/store.test.ts --maxWorkers=2
```

组件截图使用 `pnpm fixtures:shot stats/t3-code/T3UsageModal:geminiOnly --theme both`，结束后运行 `pnpm fixtures:shot --stop`。该操作需要本机端口和无头浏览器启动权限。

## 6. 参考

本次对应 [R97 Antigravity 用量需求](../requirements.md#r97-antigravity-usage-log)及 [OT 完成记录](../milestones/OT-desktop.md#gemini-usage-fix-20261205)。原始问题的只读核验见[排查报告](2026-12-05-gemini-usage-diagnosis.md)。

关键代码位于 `src/main/acp/acp-dialects/antigravity-turn-usage.ts`、`src/main/acp/timeline/acp-prompt-turns.ts`、`src/main/native-chat/agent-session-timeline/provider-timeline-turn-decisions.ts` 和 `src/renderer/src/components/stats/t3-code/UsageOverviewView.tsx`。改动留在 `tavro-main` 工作区，保留其他会话的已有改动，未提交或推送。
