# Antigravity AgentRouter 直连修复合入、门禁复核与双会话验收

日期：2026-12-18
范围：将 `cDragonFly69/fix-antigravity-agentrouter-native-route`（提交 `29c1b0097`）合入集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，复核目标分支门禁，并验收 Google 官方账号与 CCS Neon 两个新会话。
结论：修复已合入，两个新会话均通过真实 agy ACP 返回 OK；改动相关检查和 Rust 工作区测试通过，仓库级完整门禁仍有未改文件的既有失败。

## 1. 一句话结论

AgentRouter 直连修复已合入集成分支，合并提交为 `7e2976cee`。Google 官方账号新会话继续使用原 OAuth 登录，CCS Neon 无自定义头渠道新会话走官方 agy 直连，两者发送测试消息均返回 `OK` 并正常结束回合。改动相关类型检查、格式、lint、定向测试和 Rust 工作区测试通过，但仓库级完整门禁与完整 Vitest 套件存在未改文件的既有红项。

## 2. 做完了什么

**修复分支已合入。** 先拉取远端修复分支并核对 `29c1b0097`，diff 仅包含 1 个实现文件、2 个测试文件、里程碑记录与交付报告。合并时只有 `docs/milestones/OT-desktop.md` 的追加段落冲突，已保留双方内容；源码改动没有冲突。合并提交 `7e2976cee` 的父提交为 `90e895cd0` 与 `29c1b0097`。实现确认：Google 官方账号不绑定 CCS 时保持原登录与启动参数；只有无自定义头、无 Bearer 的 `https://agentrouter.org` 或 `https://ps.air-outer.com` 根地址直接使用官方 agy；带自定义头、Bearer 或其他地址的渠道继续走原桥接。

**门禁与测试已复核。** 两个定向 Vitest 文件共 5 项通过，全部类型检查工程退出 0，3 个改动 TypeScript 文件的 `oxfmt --check` 与 `oxlint --deny-warnings` 通过。`check:changed` 的格式、lint、类型检查、改动代码质量和关联单测通过；Rust 工作区 `cargo test --workspace --offline` 47 组 435 项通过。

**双会话验收通过。** 通过仓库真实启动解析函数与真实 `agy 1.5.32` ACP 进程，在隔离目录分别新建 Google 官方账号会话和 CCS Neon 会话，均发送单条无工具消息并收到 `OK`。同时用本机 CC Switch 数据库中的真实渠道确认：无自定义头 Neon 渠道命中直连，带 `originator` 头的 agentroute 渠道和 `anyrouter.top` 渠道不命中直连。

## 3. 没做完什么

**仓库级完整门禁未全绿。** `pnpm check:changed --base=HEAD~1` 的 27 项检查中 10 项失败，失败项都是指向未改文件的既有 ratchet；完整 `pnpm test` 有 32 个失败文件、89 个失败用例和 4 个未处理错误。合并差异只涉及 5 个文件，不含上述任何失败文件，因此这些红项与本次合入无关，本次没有扩大范围修复它们；需要全绿基线时请另立任务处理。

**没有重新打包安装，也没有推送。** 本次只做源码合入、门禁复核与隔离 ACP 验收，没有构建或替换 `/Applications/Tavro.app`，也没有执行 `git push`。需要安装包或远端同步时请另行安排。

## 4. 证据

### 合入与门禁

定向测试、类型检查、格式与 lint 的完整命令输出见[改动相关门禁](assets/2026-12-18-antigravity-agentrouter-merge-gates/gates-targeted.txt)，`check:changed` 原始输出见[变更门禁](assets/2026-12-18-antigravity-agentrouter-merge-gates/check-changed.txt)，完整测试统计与代表报错见[完整测试摘要](assets/2026-12-18-antigravity-agentrouter-merge-gates/full-test-summary.txt)，Rust 输出见[Rust 测试](assets/2026-12-18-antigravity-agentrouter-merge-gates/rust-tests.txt)。

- 定向 Vitest：2 个文件 5 项通过，耗时 721 ms，退出 0。
- 类型检查：`tsconfig.node`、`tsconfig.tc.web`、`tsconfig.tc.cli`、`tsconfig.tc.bot-evals` 全部通过，退出 0。
- 格式与 lint：3 个改动 TypeScript 文件通过 `oxfmt --check` 与 `oxlint --deny-warnings`，退出 0。
- `check:changed --base=HEAD~1 --maxWorkers=2`：27 项中 17 项通过、10 项失败。失败为 `daemon-blocking-call-ratchet`、`layout-writer-ratchets`、`main-sync-spawn-ratchet`、`main-sync-fs-ratchet`、`recurring-timer-ratchet`、`repo-host-read-ratchet`、`main-blocking-api-ratchet`、`zod-prefer-lazy-ratchet`、`import boundaries`、`main-blocking-helper-ratchet`。报错文件包括 `rust-mobile-remote-bridge.ts`、`startup-time-to-type-readiness.ts`、`cc-switch-bridge-network.ts`、`office-pdf-converter.ts`、`bots-items-params.ts` 等未改文件，详见原始输出。
- 完整仓库测试 `pnpm test`：1965 个测试文件，1917 通过、32 失败、16 跳过；10136 项测试，9968 通过、89 失败、79 跳过；另有 4 个未处理错误来自 `src/main/automations/automation-wake-settle.test.ts` 的 Rust multiplex 超时。失败集中在插件安装、Cursor 适配、渲染器 Tooltip/问题卡片、跨版本夹具等未改模块，代表报错为 `Cannot use test outside of the test runner`、`Cross-version harness could not resolve ref "v1.4.199"`、`Tooltip must be used within TooltipProvider` 与 Rust multiplex 超时；32 个失败文件全量清单在该摘要中，均不在合并差异内。
- Rust 工作区 `cargo test --workspace --offline`：47 组 435 项全部通过，退出 0。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts \
  src/main/antigravity/antigravity-agy-tavro-home-launch-env.test.ts \
  src/main/cc-switch/cc-switch-antigravity-launch.test.ts --maxWorkers=2
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs
npx oxfmt --check src/main/antigravity/antigravity-agy-tavro-home-launch-env.test.ts \
  src/main/cc-switch/cc-switch-antigravity-launch.test.ts src/main/cc-switch/cc-switch-antigravity-launch.ts
npx oxlint --deny-warnings src/main/antigravity/antigravity-agy-tavro-home-launch-env.test.ts \
  src/main/cc-switch/cc-switch-antigravity-launch.test.ts src/main/cc-switch/cc-switch-antigravity-launch.ts
node config/scripts/preflight/changed-checks/check-changed.mjs --base=HEAD~1 --maxWorkers=2
pnpm test
(cd native/tavro-rust && cargo test --workspace --offline)
```

### 双会话验收

验收脚本见[双会话探针](assets/2026-12-18-antigravity-agentrouter-merge-gates/dual-session-acceptance.ts)，脱敏回执见[双会话回执](assets/2026-12-18-antigravity-agentrouter-merge-gates/dual-session-acceptance.json)。探针调用真实 `resolveAcpLaunchInvocation`、真实 `buildCcSwitchAntigravityLaunch`、真实 CC Switch 读取器与真实 `agy 1.5.32` ACP，不包含 API Key 或登录令牌，临时目录结束后清理。

| 新会话          | 登录与渠道                                                                             | 启动环境                                                                                                                         | 模型与结果                                                                   |
| --------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Google 官方账号 | 复制原机 host OAuth 登录到隔离 HOME，设置 `oauth-personal`                             | 参数仅 `acp`，无 `GEMINI_API_KEY`、无 `GOOGLE_GEMINI_BASE_URL`                                                                   | 官方账号默认模型 `gemini-4-hydrogen-high`，回复 `OK`，`stopReason: end_turn` |
| CCS Neon        | 真实库中 `AgentRouter Neon 测试（无自定义头）`，`https://ps.air-outer.com`，无自定义头 | `--gemini-dir` 指向隔离 home，Key 等于渠道 Key，`GOOGLE_GEMINI_BASE_URL` 为 `https://ps.air-outer.com`，隔离 home 无 OAuth token | 选择 `gemini-4-neon`，回复 `OK`，`stopReason: end_turn`                      |

其他渠道核验：真实库中的 `agentroute`（带 `originator` 自定义头）和 `any`（`https://anyrouter.top`）的 `nativeAgyGatewayBaseURL` 均为 `null`，继续走原桥接；无自定义头 Neon 渠道的 `nativeAgyGatewayBaseURL` 为 `https://ps.air-outer.com`，启动环境使用渠道自身 Key，不会自动切到 Google 官方账号计费。Google 官方账号首次尝试固定 `gemini-4-neon` 时，agy 返回 `Unknown model ID: gemini-4-neon`（官方账号当前只列出 Hydrogen 系列），随后改用其默认模型验收通过。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/.bin:$PATH"
timeout 240 node_modules/.bin/tsx \
  docs/reports/assets/2026-12-18-antigravity-agentrouter-merge-gates/dual-session-acceptance.ts \
  /Users/dragonfly/.local/bin/agy \
  docs/reports/assets/2026-12-18-antigravity-agentrouter-merge-gates/dual-session-acceptance.json
```

## 5. 需要你决定的问题

没有需要你决定的问题。是否另立任务修复仓库级既有 ratchet 与完整测试红项，以及是否重新打包安装，均可按后续计划决定。

## 6. 怎么自己复核

在仓库根目录执行以下命令，可确认合并提交、改动文件范围、定向门禁与双会话回执。

```sh
cd /Users/dragonfly/tavro/workspaces/Tavro/rust-all-fixes-and-perf-integration
git log --oneline --merges -1
git diff --stat 90e895cd0..HEAD
cat docs/reports/assets/2026-12-18-antigravity-agentrouter-merge-gates/dual-session-acceptance.json
cat docs/reports/assets/2026-12-18-antigravity-agentrouter-merge-gates/full-test-summary.txt
```

## 7. 参考

- 修复原始报告：`docs/reports/2026-12-18-antigravity-agentrouter-direct.md`
- 阶段文档完成记录：`docs/milestones/OT-desktop.md` 的「2026-12-18 Antigravity 原生网关接入兼容」一节
- 实现位置：`src/main/cc-switch/cc-switch-antigravity-launch.ts`、`src/main/acp/launch/acp-structured-launch-resolution.ts`
- 呈现规范：`docs/reporting.md`

---

合入、门禁复核、双会话验收与报告均已提交在本地分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
