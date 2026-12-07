# Antigravity 会话模型不匹配诊断

日期：2026-12-06。范围：用户指定会话的只读排查，关联 R97 Antigravity 模型选择。

## 结论

会话保存的模型为 `gemini-4-neon`，Antigravity 在应用该选择时返回 `Unknown model ID: gemini-4-neon`。当时保存的实时模型目录只包含 `gemini-4-hydrogen`，因此本次失败原因是会话选择与执行器当时支持的模型不一致。随后独立刷新的目录已经包含 Neon，不能将本次拒绝解释为该模型永久不可用。

## 核实了什么

北京时间 2026-12-06 16:09:02.376，用户消息进入发送账本；16:09:06.048，Antigravity 启动完成并上报实时模型目录；16:09:06.105，发送记录变为 `rejected`，拒绝类别为 `providerRejected`。没有保存助手回复或模型执行回合。

发送记录中的模型为 `gemini-4-neon`，思考等级为 `medium`。首次取证时，模型目录的发现结果与实时结果都只列出 Gemini 4 Hydrogen，且支持 `medium`。运行时回报的当前选择是 Hydrogen／high；Tavro 随后按会话保存的 Neon 选择申请设置，被执行器拒绝。

复核期间，用户侧又产生一次发送，16:13:24.913 以相同原因被拒绝。16:14:01.439 的独立目录刷新已返回 8 个模型，其中包含 Neon；保存的实时会话目录仍为 16:09:06.048 的 Hydrogen 单模型结果。两次失败都发生在这次完整目录刷新之前，不能宣称刷新后的再次发送仍会失败。

源码先应用模型和思考参数，再发起提示词请求。原始拒绝信息已持久保存，能够直接解释本次报错；不能根据先前浏览器截图把本次失败归因于登录回调连接中断。

## 处理方式与边界

可先在该会话选择实时目录明确支持的 Gemini 4 Hydrogen，再重新发送。若继续使用 Neon，新的目录已经包含它；若原会话仍报相同错误，可新建 Antigravity 会话，让新的执行进程重新读取模型目录。实际回复是否成功仍需发送后验证，本轮未代发请求。

本轮没有改动会话、账号、模型选择或产品代码，没有发起模型请求。现有证据不能确定早先目录为何缩减，也不能判断是否由认证刷新、CLI 或服务端状态造成。菜单目录刷新并不构成现有执行进程已采用新目录的证据。

## 证据与复核

[脱敏核对结果](assets/2026-12-06-antigravity-session-model-rejection/diagnosis.json)仅保存诊断字段、时间及数量，不包含会话标识、消息正文、账号、凭据、数据库副本或原始日志。证据来自只读 SQLite 查询与运行时追踪的时间对照。

首次一致性复核因取证期间新增发送、目录更新而未通过，随后按明确的提交时间和目录观察时间重新对照。回执记录两次发送与新旧目录各自的时点，避免将运行中的变化混为同一快照。

本机安装 Tavro 且存在数据文件时，在下方命令中填入需要检查的会话 UUID。查询使用只读连接与参数绑定，只输出模型选择及拒绝原因。

```sh
python3 - '<会话 UUID>' <<'PY'
import json
import sqlite3
import sys
from pathlib import Path

path = Path.home() / 'Library/Application Support/tavro/agent-session-domain.db'
db = sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)
db.execute('PRAGMA query_only=ON')
sql = 'SELECT payload_json FROM journal_submission_attempts WHERE session_id=? ORDER BY submitted_at'
for (value,) in db.execute(sql, (sys.argv[1],)):
    row = json.loads(value)
    print(json.dumps({key: row.get(key) for key in ['options', 'dispatchState', 'reason']}, ensure_ascii=False))
db.close()
PY
```

本轮只做诊断与文档核验，没有产品改动，未运行应用构建或代码门禁，未启动浏览器。

## 参考

发送前参数设置及提供方拒绝转换见 `src/main/acp/turns/acp-message-execution-options.ts` 的 `applyAcpMessageOptions`；原生模型写入见 `src/main/acp/options/acp-session-option-write.ts` 的 `writeAcpSessionOption`。工作区已有其他改动均保留，本轮未提交或推送。
