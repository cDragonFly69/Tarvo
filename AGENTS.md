# Dravion 开发约定（给人和 AI Agent）

开始任何任务前先读：

1. `docs/requirements.md`：**目标与需求编号**（所有工作的源头；阶段文档必须能追溯到这里）
2. `docs/development-guidelines.md`：**源码复用优先准则**（必须遵守）
3. `docs/architecture.md`：当前 Tavro 架构与历史基线
4. `docs/decisions.md`：已定的决策（ADR）
5. `docs/milestones/`：每个阶段的完整开发文档；完成一个阶段后必须更新它的“完成记录”
6. `docs/agent-scheduling.md`：**会话调度与 token 上限**（一个会话写文档、一个会话执行任务，其余派廉价 agent）
7. `docs/reporting.md`：**任务完成后的呈现规范**（完成的定义是三件齐全：代码、证据、一份人可读的报告）

要点：

- **任务完成必须留呈现（硬规则）**：代码、证据、报告三件齐全才算交付，只有一句“做完了”算未交付。报告写到 `docs/reports/<日期>-<slug>.md`，截图等证据复制进同名的 `docs/reports/assets/` 目录。不要拿 `.build/`、`.dravion/` 这类 gitignore 目录里的产物当证据——那里面的东西除执行者本人以外没人打得开，包括三个月后的用户。这份报告不是审批门禁，是用户随时可以来看、来审的入口。
- **写给人看的文字先句子后列表**：每节开头一两句完整的话，列表只用来展开；一屏内标记符号不超过三种；不用 emoji 当项目符号；不用箭头链代替因果；段落不超过四行。用户明确说过满屏符号的回复“没有可读性、没有层次、看起来很累”。
- **调度省 token（硬规则）**：同时在跑的 Claude 会话最多 2 个——`doc` 写文档、`exec` 执行任务；不开第 3 个。新活优先用消息派给已有会话，不为新任务重开会话；其余任务派给廉价子 agent（同时 ≤2 个），一条命令能解决的事自己做。细节见 `docs/agent-scheduling.md`。
- **重复工作优先自动化（用户要求，2026-11-12）**：持续重复且规则明确的工作，先复用已有脚本、工作流或自动化；没有现成入口时，在已授权范围内把稳定步骤写成可参数化、可验证的程序。之后直接执行，不为每一项或每一轮重新调用模型。模型只负责首次编排、需求变化、需要判断的步骤和异常；保留命令、参数、结果和失败信息，不另建调度引擎。
- **测试、验证、构建后清理产物**：每次任务结束都清理自己的临时产物和已被替换的旧包。新任务用 `node config/scripts/development/build-scratch.mjs create` 分配独立输出目录；停止本次进程并把交付包和可复验证据移出该目录后，在脚本的退出清理中调用 `node config/scripts/development/build-scratch.mjs clean --apply <输出目录>`，失败或取消也执行。省略 `--apply` 可预览。不要把用户数据、源码、唯一备份、其他会话的目录或正在使用的产物交给清理脚本。
- 先找再写：先搜本机 `~/codeproject/` 和 GitHub，找到合适的源码就直接拷贝进本仓库再修改，并登记到 `docs/source-provenance.md`。
- 当前唯一源码在仓库根：`src/`、`config/`、`tests/`、`native/`、`mobile/`、`cloud/` 沿用 Orca 结构。旧平台与 Dravion 应用已按 R97 清理，不新建第二套产品目录。
- 不把 AGPL/GPL 片段拷入当前应用；依赖及复用源码必须保留许可证和来源。
- 永远不拷贝、不提交 `.env`、密钥、数据库文件、日志和用户数据。
- 验证：Node 24、pnpm 12.18.0；`npm run verify` 执行完整桌面类型、导入边界和迁移影响测试，每个测试进程最多 60 秒。提交后的增量继续使用下方 Orca gate。
- 本机保留数据在 `.dravion/legacy-local-state/`，其他会话的 `.worktrees/` 不能清理；历史报告内的旧源码路径按 Git 历史追溯。

# Tavro 源码开发规则

# Checks

- **Gate**: `pnpm check:changed` runs format, lint, typecheck, the tests that import your changes, and the ratchets your paths select, and prints only failures. Run it once when you are done editing (and again after a rebase or fix), then push. A pass is cached, so don't rerun it "to be sure", and don't also run `pnpm tc`, `pnpm lint`, or the full suite. Never `--no-verify`.
- **While iterating**: run only what you touched: `pnpm test <file.test.ts> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `pnpm exec oxlint <files>`, `pnpm exec oxfmt --write <files>`. Transitive tests and the full suite are CI's job ([details](.github/CONTRIBUTING.md#targeting-local-tests)).
- Run checks in the foreground with `timeout 900`. Don't background them and poll with `sleep`.
- Stacked PRs: `TAVRO_CODE_QUALITY_BASE=<ref>` or `--base=<ref>`; `--base=HEAD` covers only uncommitted edits.
- CI: `gh pr checks --watch` or `gh run watch <id> --compact --exit-status` (no polling). Read failures with `gh run view <id> --log-failed`; for long logs, filter with `grep -nE "error|FAIL|✗"` instead of tailing.

# Repo Rules

- Ensure main is always releasable
- Never break the CI. If it's broken, merge fixes.
- **Tests are the exception.** Prove a change by running it (app via CDP screenshot, CLI, script), not by committing a test. Commit one only for logic where a silent regression is costly: parsers/codecs/round-trips, security boundaries (escaping, path traversal, auth, crypto), persistence/migrations/data loss, concurrency or state-machine invariants, cross-platform paths. It must call real code with minimal mocks, hardcode its expectations, and fail if the fix is reverted; prefer one invariant over many examples. Never test UI behavior ("button does X"), wiring/IPC glue, mock calls, copy, constants, or timing. Critical user flows belong in the golden E2E journeys (`tests/e2e/golden-journeys`), not unit tests. Delete low-value tests you touch instead of updating them. Perf contracts: `*.performance.test.*` only ([rules](./docs/agents-md-refs/test-antipatterns.md#perf-contracts)); more in [anti-patterns](./docs/agents-md-refs/test-antipatterns.md).

# Design System

All UI work — layout, color, typography, spacing, component selection, UX behavior — must follow [`docs/STYLEGUIDE.md`](./docs/STYLEGUIDE.md). Use the tokens defined in `src/renderer/src/assets/main.css` (the canonical source) and the shadcn primitives in `src/renderer/src/components/ui/`. Don't invent new color values, font sizes, or shadow tiers when a documented one already covers the role.

# Electron UI Validation

- Always run tests and agent-launched apps in the background with `TAVRO_BACKGROUND_LAUNCH=1`.
- Never steal monitor focus or reveal test windows: no `show()`, `showInactive()`, `bringToFront()`, `app.focus()`, or OS activation. Use CDP screenshots of hidden renderers.
- Keep native-focus and visible-window tests paused on the user's desktop; run them on an isolated display or CI.
- Rebuild modified launch-policy code before running an app (stale build wrappers are not safe).
- Use the `$electron` skill and Playwright CDP for rendered Tavro UI checks. Do not use computer-use for Tavro UI validation.
- Rendered UI E2E checks need an explicit, reproducible viewport and state.
- Screenshot presentational components without Electron: `pnpm fixtures:shot <id>` ([fixtures](docs/agents-md-refs/component-fixtures.md)).

# Code Style

## Reuse Before Reimplementing

Before writing new logic at any scale extend or generalize it instead of building a parallel version.

## Avoid Comments

- Only use when code does not describe
- BE CONCISE. 1 LINE if possible (why not how)

## File and Module Naming

Never use vague names like `helpers`, `utils`, `common`, `misc`, or `shared-stuff` for files, folders, or modules. They carry zero info and tend to become dumping grounds. Name files after what they _actually_ contain — prefer the concrete domain concept (e.g. `tab-group-state.ts`, `terminal-orphan-cleanup.ts`) over the generic role (`tabs-helpers.ts`, `terminal-utils.ts`). If you find yourself reaching for `helpers`, the file probably has more than one responsibility and should be split, or there's a better name hiding in the code that describes what the functions operate on.

# First Class Citizens

Every change must consider these areas:

1. Cross-Platform Support (mac/linux/windows)
   - Guard platform-specific behavior at runtime; use platform-aware shortcuts, paths, and existing process wrappers. Before changing platform-specific code, processes, shells, shortcuts, paths, or native modules, read [`docs/agents-md-refs/cross-platform-support.md`](./docs/agents-md-refs/cross-platform-support.md).
2. Remote hosts
   - Features should work locally and on remote hosts
3. Mobile
4. Folder Workspaces
   - Don't assume every workspace is a git worktree.

# Footguns

## Git / GitHub

If changing code around `git`, `gh`, source-control, or review behavior read [`docs/agents-md-refs/git-workflow.md`](./docs/agents-md-refs/git-workflow.md).
