<!-- 交付报告：彻底隔离全部 Tavro 启动的 Codex 会话（方案 A），关联 BUG-054 / BUG-018 -->

# 彻底隔离全部 Tavro 启动的 Codex 会话报告

日期：2026-12-17
范围：系统默认账号下全部本地 Codex 会话（普通聊天、Bot 主会话与 Worker、结构化会话、终端与非交互调用）及历史扫描恢复链路
结论：系统默认账号的 Codex 会话已统一改用 Tavro 专属的持久化隔离目录，相关定向测试、类型检查、格式与 lint 均通过；未推送、未打包，也未改动已安装应用。

## 1. 一句话结论

Tavro 现在会为所有未指定独立托管账号的 Codex 会话分配自己的持久化隔离目录，普通聊天、Bot 会话、终端和后台调用都不再写入用户的默认 Codex 会话目录。隔离目录会共享登录态与用户配置，同时保留对旧会话历史的只读扫描和安全复制恢复。本地定向回归、Node 与 Web 类型检查、格式与 lint 已全部通过；改动仅保留在本地工作分支，没有推送、没有重新打包，也没有修改已安装的 Tavro 应用。

## 2. 做完了什么

**系统默认账号的 Codex 会话全部隔离。** 运行时服务现在把系统默认账号的启动目录、只读启动目录、配额探测和只读 app-server 准备统一指向持久化隔离目录；结构化启动层即使遇到旧记录仍指向默认目录，也会强制改写为隔离目录并注入 `CODEX_HOME`，因此普通 Codex 聊天、Bot 主会话、Bot 派发 Worker 和非交互调用都走同一隔离入口。相关实现位于 `src/main/codex-accounts/runtime-home/routing/`、`src/main/codex/structured/launch/codex-structured-launch-resolution.ts` 与 `src/main/runtime/agent-session/environment/structured-agent-account-home.ts`。

**登录态与用户配置无缝共享，会话文件完全留在隔离目录。** 隔离目录使用 `0700` 权限，只复制 `auth.json`、`config.toml`、`version.json` 等共享文件并按现有窄名单共享技能、指令等资源；同步状态只保存 SHA-256 摘要，不保存凭据明文。隔离目录内合法的同身份 token 刷新会原子写回原始 `auth.json`，格式损坏或身份不符的副本不会覆盖原始凭据。实现位于 `src/main/codex/configuration/homes/codex-isolated-home.ts`、`codex-isolated-home-sync.ts` 与 `codex-isolated-home-files.ts`。

**符号链接穿越与回填污染已封堵。** 隔离目录拒绝本身为符号链接，启动前会移除 `sessions`、`archived_sessions`、`history.jsonl`、`rollout-migrations` 和 SQLite state 等禁止条目上的符号链接；系统默认会话不再把会话回填到用户的默认 Codex 会话目录。PTY 面板新增隔离路由，旧镜像与旧真实目录遗留面板仍可识别。

**隔离历史可恢复，旧历史向下兼容。** 会话扫描根、文件解析器、使用量统计、清理、CLI 会话候选与可信恢复目录都已纳入隔离目录，同时保留对旧默认目录历史的只读扫描；恢复旧会话时会把对应 rollout 复制到隔离目录而不是硬链接，终端恢复、结构化恢复和会话历史采纳都改写到隔离目录，原始旧历史保持可读且不被修改。相关改动位于 `src/main/ai-vault/discovery/session-scanner-roots.ts`、`src/main/native-chat/session-file-resolver.ts`、`src/main/codex/history/resume/` 等文件。

**审查发现的边界问题已全部加固。** CC Switch 的 `codex/system` 订阅路径现在也指向隔离目录，原生账号识别与模型目录指纹保持一致，恢复会话不会再向默认目录写入 rollout。旧会话迁移只接受系统默认目录、旧共享镜像或隔离目录本身，明确拒绝托管账号与 WSL 来源。系统默认隔离模式下迁移异常或无法映射会直接失败，不再回退到共享默认目录启动。不可信托管账号的只读回退改为返回隔离目录；资源同步使用指定的源目录；并发创建相同符号链接遇到 `EEXIST` 时先确认目标一致再接受；登出或隔离 `auth.json` 损坏时会相应清理并从源自愈。

**问题已登记。** 现象、根因、修复方案、回归测试与永久防回归约束已写入 `docs/bug-checklist.md` 的 `BUG-054`，并关联 `BUG-018`。

## 3. 没做完什么

**没有在真实打包应用里逐项点击验收。** 本轮只运行了单元与集成层面的定向测试、类型检查和静态检查，没有启动 Electron 窗口或打包版应用做界面点击验证；任务要求禁止打包和修改已安装应用。需要你在本地启动开发版或现有应用后，新建一个系统默认账号的 Codex 聊天并观察新会话是否只出现在隔离目录中。

**没有清理已有历史会话。** 修复只影响之后的启动与恢复，不会删除或移动用户之前已经写入默认 Codex 目录的历史文件；这些历史仍然作为旧会话可读、可恢复。如果需要整理旧历史，需要你另行确认迁移策略。

**没有执行推送。** 按任务要求改动只保留在本地分支 `cDragonFly69/fix-isolate-tavro-codex-sessions` 的本地提交中。

## 4. 证据

### 测试

使用仓库工具链中的 Node `24.22.3` 与本地 Vitest 5.1.0，通过仓库统一的 Vitest 运行器执行新增回归与相关既有测试共 14 个文件、68 项用例，全部通过。完整输出见 [vitest-targeted.txt](assets/2026-12-17-isolate-tavro-codex-sessions/verification/vitest-targeted.txt)。

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/codex/configuration/homes \
  src/main/codex-accounts/runtime-home \
  src/main/codex/history/resume/codex-session-resume-home.test.ts \
  src/main/codex/structured/turns/codex-project-context-isolation.test.ts \
  src/main/ai-vault/discovery/session-scanner-root-aliases.test.ts \
  src/main/cc-switch/cc-switch-subscription.test.ts \
  src/main/cc-switch/cc-switch-session-policy.test.ts \
  src/main/bots/bot-worker-routes.test.ts \
  --maxWorkers=2
```

新增的 16 项用例覆盖首次交付的隔离目录、共享凭据与配置、符号链接防护、启动注入、扫描恢复与复制迁移，也覆盖审查加固的 CC Switch `codex/system` 路径与指纹一致、托管账号/WSL 来源防劫持、迁移失败 fail-closed 不回退默认目录、不可信托管账号只读回退、`sourceCodexHome` 透传、登出清理与损坏凭据自愈，以及并发 EEXIST 符号链接接受和状态文件临时文件原子 rename。

### 类型检查与静态检查

- Node 类型检查与 Web 类型检查均退出 0，完整输出见 [typecheck.txt](assets/2026-12-17-isolate-tavro-codex-sessions/verification/typecheck.txt)。
- 相对基线 `5760257c7` 的 37 个改动或新增 TypeScript/Markdown 文件通过 `oxfmt --check`，35 个改动或新增 TypeScript 文件通过 `oxlint --deny-warnings`，完整输出见 [format-lint.txt](assets/2026-12-17-isolate-tavro-codex-sessions/verification/format-lint.txt)。

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node_modules/.bin/tsc -p config/tsconfig.node.json --noEmit
node_modules/.bin/tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
git diff --name-only --diff-filter=ACMR 5760257c7 -- '*.ts' '*.md' | xargs node_modules/.bin/oxfmt --check
git diff --name-only --diff-filter=ACMR 5760257c7 -- '*.ts' | xargs node_modules/.bin/oxlint --deny-warnings
```

### 未包含的验证

没有生成构建产物、安装包或截图，因为任务要求禁止打包且不能修改 `/Applications/Tavro.app`。因此本报告不宣称打包后应用或真实 Codex 客户端登录后的端到端行为已经验证。

## 5. 需要你决定的问题

**旧历史是否要迁移到隔离目录？** 当前修复保留旧默认目录历史的只读读取，并在恢复单个旧会话时把它复制到隔离目录，不批量移动旧历史。如果希望把全部旧历史一次性迁移到隔离目录并清理原目录，需要你先确认迁移范围和是否保留副本；倾向保持现状，避免误删官方 Codex App 仍在使用或依赖的旧记录。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可复核新增测试、类型检查和静态检查结果。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/fix-isolate-tavro-codex-sessions
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/codex/configuration/homes \
  src/main/codex-accounts/runtime-home \
  src/main/codex/history/resume/codex-session-resume-home.test.ts \
  src/main/codex/structured/turns/codex-project-context-isolation.test.ts \
  src/main/ai-vault/discovery/session-scanner-root-aliases.test.ts \
  src/main/cc-switch/cc-switch-subscription.test.ts \
  src/main/cc-switch/cc-switch-session-policy.test.ts \
  src/main/bots/bot-worker-routes.test.ts \
  --maxWorkers=2
node_modules/.bin/tsc -p config/tsconfig.node.json --noEmit
node_modules/.bin/tsc -p config/tsconfig.tc.web.json --noEmit --composite false --declaration false
```

## 7. 参考

- Bug 清单与永久防回归约束：`docs/bug-checklist.md` 的 `BUG-054` 与关联的 `BUG-018`
- 隔离目录实现：`src/main/codex/configuration/homes/codex-isolated-home.ts`、`codex-isolated-home-sync.ts`、`codex-isolated-home-files.ts`
- 启动路由：`src/main/codex-accounts/runtime-home/routing/runtime-home-service-launch.ts`、`src/main/codex/structured/launch/codex-structured-launch-resolution.ts`
- 历史扫描与恢复：`src/main/ai-vault/discovery/session-scanner-roots.ts`、`src/main/native-chat/session-file-resolver.ts`、`src/main/codex/history/resume/codex-isolated-session-resume.ts`、`src/main/codex/history/resume/codex-resume-rollout-install.ts`
- 回归测试：`src/main/codex/configuration/homes/codex-isolated-home.test.ts`、`codex-isolated-session-launch.test.ts`、`codex-isolated-home-hardening.test.ts`、`codex-isolated-home-race.test.ts`
- 审查加固：`src/main/cc-switch/cc-switch-subscription-home.ts`、`cc-switch-native-account.ts`、`src/main/codex/history/resume/codex-isolated-session-resume.ts`、`codex-session-resume-launch-preparation.ts`、`codex-ai-vault-session-resume.ts`、`src/main/codex/configuration/homes/codex-isolated-home-sync.ts`
- 呈现规范：`docs/reporting.md`

---

本次改动提交在本地分支 `cDragonFly69/fix-isolate-tavro-codex-sessions`，未推送、未打包、未修改已安装应用。
