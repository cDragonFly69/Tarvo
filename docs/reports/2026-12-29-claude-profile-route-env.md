# 官方账号里看不到 Opus 5.6：账号配置被中转设置污染

日期：2026-12-29　分支：`cDragonFly69/profile-route-env`

## 现象

模型选择器里，官方账号的 Claude 列表显示三个 "Opus 5.5" 加一个 Fable，没有 Opus 5.6。问题不在中转站，也不在 CC Switch 本身，而在 Tavro 给账号准备配置目录的方式。

## 原因

Tavro 每次启动账号时，会把个人的 `~/.claude/settings.json` 同步进该账号的配置目录（`claude-profiles/<id>/home/settings.json`）。CC Switch 切到中转时，会往个人设置的 `env` 里写入中转地址、令牌和模型锁定。同步时这些也被原样带进了官方账号。

账号目录里因此多出六个变量：`ANTHROPIC_BASE_URL`、`ANTHROPIC_AUTH_TOKEN`、`ANTHROPIC_MODEL`，以及把 opus、sonnet、haiku 三个别名都锁成 `claude-opus-5-5` 的 `ANTHROPIC_DEFAULT_*_MODEL`。Claude Code 读到后，返回的列表就是 "Custom Opus/Sonnet/Haiku model (claude-opus-5-5)"，也就是截图里那三个 5.5。

## 修改

同步个人设置时，先把决定线路的变量剔除，再合并进账号目录。剔除范围与 CC Switch 启动时清空的那一组一致，包括地址、令牌、API key、模型锁定和推理强度。为了让账号设置模块不必引入整个 CC Switch 启动代码，这组变量单独放进了 `src/main/cc-switch/claude-route-env.ts`。

已经被污染的账号目录，在下次同步时会被自动清干净。账号自己的其他设置（主题、hooks、`/model` 选择等）照旧保留。

## 证据

修复前，用这个账号目录向 Claude Code 2.1.358 请求模型列表，结果是 Default、opus、sonnet、haiku 全部指向 `claude-opus-5-5`，没有 5.6。

先备份账号设置为 `settings.json.bak-20261229-route-env`，再移除上述六个变量。之后同样请求，返回：

| 选项    | 说明       |
| ------- | ---------- |
| default | Opus 5.6   |
| opus    | Opus 5.6   |
| fable   | Fable 5.2  |
| sonnet  | Sonnet 5.6 |
| haiku   | Haiku 5.5  |

用该账号以 `--model opus` 发一条极短请求，`is_error=false`，回复 "ok"，实际计费模型为 `claude-opus-5-6`。

回归测试 `claude-profile-settings.test.ts` 覆盖两件事：一是已泄漏的账号副本会被清理，二是个人设置变化后中转变量仍然进不来。去掉修复后测试失败，恢复后通过。`check-changed` 28 项全部通过。

## 注意

目前正在运行的 Tavro 已有缓存的模型列表。安装新版本或重启 Tavro 后，选择器才会重新读取。
