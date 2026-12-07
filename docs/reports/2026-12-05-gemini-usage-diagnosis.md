# Gemini 用量未显示的原因

日期：2026-12-05。范围：R97 Antigravity 用量与使用日志，只读排查。

## 结论

Gemini 会话已被统计扫描识别，但请求级 Token 和费用没有进入账本，因此费用页隐藏了对应分组。当前实现存在采集缺口，不能把界面的“未上报”直接解释为 Gemini 服务端没有返回用量。

## 核实了什么

本机 Antigravity 统计已启用。数据库中有 3 个 Antigravity 会话，当前配置模型均为 `gemini-4-neon`，共 28 个终态回合，和用户截图提示一致。28 个回合都没有 `body.tokenUsage`；其中 26 个只保存了上下文占用估算。当前配置不能证明历史每次实际调用的模型。

面板按执行提供方归类，因此这条接入显示为 Antigravity。统计解析器只接受完整的回合用量；上下文占用不能相加作为请求消耗。前端遇到全部缺少用量或费用未知的 Antigravity 分组，会从图表和模型明细中移除。

ACP 响应类型已有可选 `usage` 字段，但当前回合结束转换只保留停止原因、时间及控制信息，没有把 `result.usage` 转成 journal 的 `tokenUsage`。费用解析和汇总则直接返回 `null`。因此即便提供方返回了对应数据，当前这条转换链也不能完整呈现。

## 尚未证明的部分

本轮没有原始 ACP 响应证据，无法判断这 28 个历史回合究竟有没有返回请求级用量。已查看本机相关 CLI 日志的字段出现次数，其中没有请求用量字段；这只能说明现有日志不能回答该问题，不能证明服务端未返回。不能从上下文占用反推历史账单。

本轮未修改产品代码、未调用模型、未替换应用。修复需要将真实回合用量持久化到既有 journal，再验证聚合与费用口径；已缺失的历史记录是否可恢复仍取决于原始数据。

## 证据与复核

[只读聚合回执](assets/2026-12-05-gemini-usage-diagnosis/source-audit.json)记录启用状态、会话和回合数量及用量字段完整性。回执不含会话标识、消息正文、账号或凭据。该证据证明本机已保存数据的情况，不代表协议原始响应。

可在仓库根目录运行以下只读命令复核缺失数量。前置条件是本机已有 Tavro 数据库及 Python 3；`mode=ro` 和 `query_only` 均禁止写入。

```sh
python3 - <<'PY'
import sqlite3
from pathlib import Path
path = Path.home() / 'Library/Application Support/Tavro/agent-session-domain.db'
db = sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)
db.execute('PRAGMA query_only=ON')
sql = '''SELECT count(*),
sum(json_extract(payload_json, '$.body.tokenUsage') IS NULL)
FROM journal_items WHERE root=1 AND kind='turn'
AND json_extract(payload_json, '$.body.state') IN ('completed','interrupted','unverifiable')
AND session_id IN (SELECT session_id FROM agent_session_records
WHERE json_extract(record_json, '$.provider')=?)'''
print('终态回合数、缺少用量的回合数：', db.execute(sql, ('antigravity',)).fetchone())
db.close()
PY
```

本轮为诊断，没有产品改动；未运行应用构建或代码门禁，未启动调试浏览器。

## 参考

已有需求和阶段记录分别在 [R97](../requirements.md#r97-antigravity-usage-log) 与 [OT 阶段](../milestones/OT-desktop.md#gemini-usage-diagnosis-20261205)。关键实现如下。

- 协议响应声明：`src/main/acp/generated/acp-protocol.generated.ts` 的 `PromptResponseSchema`。
- 回合结束转换：`src/main/acp/turns/acp-prompt-failure.ts` 的 `acpPromptResponseEnding`。
- 统计读取：`src/main/antigravity-usage/journal-usage-event.ts` 与 `src/main/antigravity-usage/store.ts`。
- 图表过滤：`src/renderer/src/components/stats/t3-code/UsageOverview.tsx`。

旧报告中的合成用量界面验证证明展示能力，不证明真实 ACP 用量采集已经完整接通。
