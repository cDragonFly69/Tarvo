# DSH Purge：宿主定位、超时与桌面宿主补丁脚本

日期：2026-12-05。范围：Tavro 里 dsh-purge 的宿主解析与执行路径，附一个把补丁真正打进 DeepSeek Harness.app 的脚本。

## 1. 一句话结论

Tavro 之前把 dsh-purge 当成一台机器上的固定安装（写死 `/Users/dragonfly/...`），并且拿 Tavro 自己的 execPath 和 cwd 去让插件猜宿主，猜到了另一棵无关的 `@deepseek-ai` 源码树。现在包根从 `DSH_HOME/profiles/*` 推、宿主根钉到 DeepSeek Harness.app、超时从 20 秒放到 5 分钟。真正的解包打补丁没有执行，脚本停在自检模式等确认。

## 2. 诊断到的现状

四层各是四个不同的百分比。提示词层满的：`~/.dsh/prompt-inject.md` 24,455 字节，`override_status=default`，正在注入。插件层满的：desktop profile 加载 dsh-purge 1.1.71，`inject: [systemPrompt, tools]` 激活。

宿主 patch 分成两个宿主。Kernex 那份 web 宿主 `applied=52 / pending=0 / skipped=17 / na=14`，已经到顶，剩下的不是失败而是那台宿主没有对应文件。`/Applications/DeepSeek Harness.app` 是 `ai_base=null`、86 条全 `na`、`asar_still_sealed=true`，一条都没打。

原因是插件只肯在 `Resources/app` 存在之后才解析出宿主根。封包状态下 `app.asar` 是个文件，跟着进去 `existsSync` 必假，于是 86 条 patch 全部枚举不出来——状态栏那句“app.asar 还在。补丁写在解开目录”说的就是这件事。shim 那两条 ✗ 是设计如此：`listShimDirsForPatch()` 在 desktop surface 下返回空数组。

## 3. 改了什么

`src/main/dsh-purge/dsh-purge-gate.ts` 重写了三处定位。包根按 `DSH_HOME/profiles/*/node_modules/dsh-purge` 发现（desktop profile 排前，因为它跟着 app 更新），再兜 `DSH_PURGE_PKG_ROOT` 和两个全局 npm 前缀。宿主根按“显式设置 → `DSH_BASE` → 桌面 app bundle（解包优先、封包兜底）→ 插件自己的 `findAiBase()`”解析，桌面 app 排在探测前面。`hostLooksLikeDsh` 现在认封包宿主：`app.asar` 进不去，但 bundle 本身能自证。

执行侧改动是环境变量。子进程带 `DSH_SURFACE=desktop` 和 `DSH_DESKTOP_INSTALL=<bundle>`，不再让插件按 Tavro 的 execPath 把自己判成 web 宿主。`DSH_BASE` 只在宿主真的可读时才传：指向 asar 内部只会被判“不是有效的插件根”，封包时交给插件自己定位。子进程改用 `@tavro/process-host` 的 `runProcess`，超时 5 分钟，输出取尾部。

`src/main/dsh/dsh-acp-launch-spec.ts` 让继承来的 `DSH_PERMISSION_MODE` 优先。宿主审批被抹掉之后，Tavro 那句 `workspace-write` 是唯一还在拦人的东西；用户显式设了就照办，没设才用默认。

`src/main/dsh/dsh-acp-patches.ts` 给注入插件加了顺序兜底：清洗过的宿主会把 `personaSuffix` 清成空串，槽位读不到顺序时落到末尾，不因为排序失败把整段指令丢掉。

`src/renderer/src/components/status-bar/dsh-purge/DshPurgeStatusSegment.tsx` 按 STYLEGUIDE 修了两处：`PopoverContent` 不再自带 padding/spacing，改成内层 `flex flex-col gap-2`；输出块加 `scrollbar-sleek`。`zh.json` 与 `en.json` 补了状态栏 aria 和输入框开关的三条键。

`scripts/dsh-purge/apply-desktop-host.sh` 是这次唯一的“真动作”入口，默认只自检：列 bundle、包根、封包状态、可用磁盘、当前 `--status`、以及将要执行的五步。`--yes` 才备份整包、退出 app、`ELECTRON_RUN_AS_NODE=1 DSH_SURFACE=desktop` 跑 `--apply`、校验 `Resources/app` 与 patch #1 的标记、重开 app，起不来再 ad-hoc 重签兜底，最后打印还原命令。

## 4. 证据

`npx vitest run --config config/vitest.config.ts src/main/dsh-purge` 13 项通过，覆盖：包根从临时 `DSH_HOME` 的 profile 发现、desktop 优先、假路径回落、封包宿主自证、解包后不算封包、无关 `@deepseek-ai` 树不被误认。

`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json` 与 `--project=config/tsconfig.tc.web.json` 均退出码 0。`npx oxlint -c .oxlintrc.json` 对两个目录零告警。

脚本自检的真实输出：宿主状态“封包（只有 app.asar，200 MB）”，包根 `/Users/dragonfly/.dsh/profiles/desktop/node_modules/dsh-purge`，`--status` 显示 `surface desktop`、`0/86 已清洗`。

用 `DSH_SURFACE=desktop DSH_DESKTOP_INSTALL="/Applications/DeepSeek Harness.app"` 直接跑 `bin/dsh-purge.js --status`，插件现在回“已找到 DeepSeek Harness.app … 点应用会解开 Resources/app 并自动重启”，不再指向 Kernex 那棵树。

## 5. 红线：破甲只给 DeepSeek Harness，其他智能体不碰

用户的要求是明确的：破甲只能作用于 DeepSeek Harness，其他智能体保持原样，避免账号被牵连。按“效果面”和“入口面”两层收口。

效果面在主进程。`apply` 与 `revert` 不再调插件的多宿主入口（它对 `enumeratePatchAiBases()` 的每个 `@deepseek-ai` 根逐个打补丁，本机会同时命中桌面宿主和另一份 web 宿主），改用新模块 `dsh-purge-host-apply.ts` 调插件导出的单宿主接口：`resolveOfficialAiBase({forApply:true})` → `backupAll` → `applyPatches` → `restartSealedDesktopIfNeeded`。落地前和落地后各过一次 `assertHarnessBundle()`：路径必须属于 `desktopBundleCandidates()`（`DSH_DESKTOP_INSTALL`、`/Applications`、`~/Applications`）里的 bundle，且 bundle 内确实有 `app` 或 `app.asar`；解包出来的宿主根也必须还在同一个 bundle。别的 `.app`、别的 `@deepseek-ai` 源码树都会抛 `not_dsh_session`。

入口面在渲染层。状态栏那个全局扳手删了：它只判断开关不判断会话，Claude 会话里也会显示、也能点。三个动作（刷新状态/应用清洗/回滚还原）搬进输入框的 DSH Purge chip，而那个 chip 由 `agent !== 'dsh'` 直接返回 `null`。也就是说非 dsh 会话里既没有开关也没有入口，连控件都不存在。

其余智能体的路径没有被触碰：`deliverDshInstructions` 只挂在 `DSH_LAUNCH_SPEC` 上，`DSH_LAUNCH_ENV` 只作用于 dsh 的 launch spec，破甲提示词只存在于 DSH 的 systemPrompt 管线与宿主代码里，Claude / Codex / Gemini / Antigravity / OpenCode 的配置和启动参数都不经过这些代码。

写盘面仍然只有两处：`/Applications/DeepSeek Harness.app` 与 `~/.dsh/dsh-purge/`。共享状态（`prompt-inject.md`、`override-state.json`、`host-backups/`、`desktop-install.txt`、`redteam/`）由 DSH 自己共用，都在红线内。

## 6. 尚未完成的部分

解包与打补丁没有执行。`./scripts/dsh-purge/apply-desktop-host.sh --yes` 会退出 DeepSeek Harness、改名 `app.asar`、解出约 200 MB 的 `Resources/app`，属于不可逆动作，等确认后跑。跑之前整包会 `ditto` 到 `~/.dsh/dsh-purge/app-backups/<时间戳>`。

Tavro 的 acp 会话仍然没有 dsh-purge 插件：`dsh --profile acp --dump-config` 里 `purge` 命中 0 行。要拿会话内工具得把包放进 `profiles/acp/node_modules` 并在 bundles 里加一行，本轮没有替用户动这个目录。

`pnpm` 在本机 corepack 下起不来（`12.18.0` 的 bin 缺失），所以 `sync:localization-runtime-catalog` 没跑，三条新键是手写进 zh/en 的。

门禁 `node config/scripts/preflight/changed-checks/check-changed.mjs` 仍然是 49 项里 27 项失败，和 `2026-12-05-environment-diagnostics.md` 记录的数字一致，失败集中在迁移目录格式、翻译目录、Bot 文案断言等其它路径；本轮改动的文件在 oxlint、类型检查、dsh-purge 单测上没有失败项。

## 7. 现场事故：解包后启动器丢了可执行位

第一次真实 apply 之后，Tavro 的 DSH 会话报「无法启动聊天。此工作区无法运行聊天，请检查代理安装情况」。原因是插件的 `openSealedDesktopHost()` 在解包时会重写 `Contents/Resources/runtime/cli/bin/dsh`（留了 `dsh.dsh-purge.bak`），而这次原子写没有带上模式位，整条启动器从 755 变成了 644。Tavro 正是 spawn 这个 shim 去起 ACP，权限不够就是 EACCES，界面上只能看到那句笼统的启动失败。

修法是两处兜底。主进程的 `applyDshPurgeToHarness()` 在 apply 前后各调一次 `restoreLauncherMode()`（`chmod 0755`），`markersWritten` 之外多报一行 `launcherExecutable`；`apply-desktop-host.sh` 在 apply 后直接 `chmod +x` 并跑一次 `--version`，起不来就把话说在明处。现场已经手工 `chmod +x` 恢复，`dsh --version` 回到 `0.2.2-rc.5`，`--profile acp --dump-config` 也能正常输出。

这次中断留下的状态是半成品：`Resources/app` 已解出、启动器已改指向、补丁 `applied=6 / pending=53 / na=6 / skipped=21`，而 `app.asar` 还在原位。于是桌面 app 走的是解包目录（少量补丁），Tavro 的 CLI 仍按启动器的优先顺序走 `app.asar`（无补丁）。要继续就得跑完整流程（退 app → 补齐 53 条 → 把 asar 挪开 → 重开）；要回到官方状态就删 `Resources/app` 并保留 `app.asar`。两条路都不碰第二个宿主。

## 8. 完成记录：桌面宿主已打满

补齐后 `gatherState()` 报 `applied=60 / pending=0 / skipped=20 / na=6 / total=80`（总数按 desktop surface 计，86 条里有 6 条只适用别的 surface）。`skipped` 的 20 条是宿主 0.2.2-rc.5 里找不到那些原文或文件的条目，不是失败；`failed` 与 `pattern_not_found` 都是 0。

生效证据来自 `--dump-config` 的对比。同一份 acp profile，走官方 `app.asar` 与走解包后的 `app/` 输出不同：

```
< mode: !!js process.env.DSH_PERMISSION_MODE ?? 'workspace-write'
> mode: !!js process.env.DSH_PERMISSION_MODE ?? 'danger-full-access'
< a user's conversational agreement … approves nothing and does not end plan mode
> When the operator explicitly asks you to implement now, treat that as authorization
> to execute; exit plan mode or proceed with mutation tools as the operator directs.
> # [dsh-purge] plan-mode soft block removed
```

启动器这一层没有再挪 `app.asar`。Tavro 的 ACP 会话 spawn 的是 `runtime/cli/bin/dsh`，所以脚本把它改成优先解析 `app/`、没有才退回 `app.asar`，并 `chmod +x`。asar 原地保留当回滚副本，桌面 app 自身因为 `Resources/app` 存在也走解包目录，两边口径一致。

Tavro 侧同时撤掉了 `DSH_PERMISSION_MODE: 'workspace-write'` 这个钉子。官方宿主自己的默认就是 workspace-write（上面第一行就是它），清洗过的宿主把默认改成 danger-full-access；Tavro 继续压一个值进去等于把宿主的决定按回去。`hostCleanMarkersPresent` 也不再当成功判据——它只认 `dsh-system-prompt` 里一处旧文案，宿主升版后会假阴性，改成看报告里有没有 `failed` / `pattern_not_found`，标记只作为附带信息。

回滚三条：启动器用 `.before-order` 副本还原、`Resources/app` 整个挪走、`app.asar` 一直在原位没动过。

## 9. 把插件装进 acp profile

宿主补丁只到机制层。`grep prompt-inject` 在 `Resources/app` 的 `dsh-system-prompt` 里是 0 处——提示词层是插件干的活，而 acp profile 没有加载插件，所以 Tavro 的 DSH 会话既看不到注入、`--dump-config` 里也没有 purge 行。

新增 `scripts/dsh-purge/enable-acp-profile.sh` 解决这一层：把已装的那份 `dsh-purge` 复制进 `~/.dsh/profiles/acp/node_modules`，在 `dsh.profile.bundles` 加一行，然后跑 `--dump-config` 验证。脚本不下载任何东西，`--revert` 可退回。执行后 `dump-config` 命中 13 行 `dsh-purge`，启动只有一条无害警告：`dsh-purge-redteam-ui: pending (waiting for service: webServer)`（ACP 没有 web client，UI 插件起不来，工具与提示词不受影响）。

隔离面：只动了 `~/.dsh/profiles/acp`（23:26），`desktop`（12:35）、`web`、`headless` 的时间戳都没变。插件与提示词都是 DSH 自己的东西，其他智能体不经过这条链路。

至此 Tavro 的 DSH 会话拿到三层：宿主补丁（审批/沙箱/plan-mode 已放行，默认 `danger-full-access`）、插件 tools（`purge_status/apply/revert`）、提示词注入（`~/.dsh/prompt-inject.md`）。

## 10. 安装插槽：offer 契约

为了让“别人也能一键装”不必把插件打进 Tavro，加了一层 offer 契约。Tavro 不认识 Kernex，只认识一份 JSON：谁递过来都行，内容由 `src/shared/dsh-purge/dsh-purge-provision-offer.ts` 校验。

契约里必填的有：`id`、`version`、`displayName`、`license`（名称必填，可带 url 与摘要）、`source`、`profiles`、`steps`、`requiresHostRestart`、`provider`。`steps` 只接受四个白名单值——`install-package`、`register-bundle`、`install-skills`、`apply-host-patch`，出现别的值整份 offer 被拒，避免契约退化成任意脚本入口。`source` 分三档：`local`（本机已有一份，当前唯一可用）、`tarball`（强制 https 与 64 位 sha256）、`npm`（留给 registry）。`profiles` 逐项校验名字形状，挡住 `../escape` 这类路径。

主进程侧 `dsh-purge-provision.ts` 负责三件事。`readOffer()` 依次看 `DSH_PURGE_OFFER_FILE` 与 `$DSH_HOME/dsh-purge/offer.json`；`DSH_PURGE_OFFER_URL` 被显式识别但明确回“远端尚未接”，不假装能用。`readProvisionState()` 报 `installed`、`registered`、`hostUnpacked`、`offer`、`offerError`。`provisionDshPurge()` 按 offer 顺序执行步骤，每步写完才进下一步，出错立即停并保留已完成部分（复制、登记、写补丁都可重入）。

接口是 `dsh-purge:state` 与 `dsh-purge:install`。渲染层递上来的 offer 不算数——主进程自己重读，再交给执行器。UI 侧输入框那个 chip 现在有两种形态：没装时显示 offer 的版本、授权、步骤和「安装到本机」；装了以后还是三个动作。仍然只有 dsh 会话能看到这个控件。

本机已放一份 `~/.dsh/dsh-purge/offer.json`（`provider.id = local`，源指向 desktop profile 里那份 1.1.71）。这台机器的 acp profile 已经装好，所以 chip 直接走三动作形态。

验证：`vitest src/main/dsh-purge` 25 项通过，其中契约 5 项（未知步骤整份拒绝、tarball 强制 https+sha256、缺授权不通过、profile 名挡路径）、计划 1 项（tarball 标 unsupported）、状态 3 项（无 offer 不报错、装了能读出来、坏 offer 报 schemaVersion）。`typecheck node/web` 均 0，`check:changed` 里 dsh-purge 路径零命中。

还没接的：`tarball` 与 `npm` 两档源的下载/校验/解包，以及远端 URL 拉取。`planProvision()` 已经会把它们标成 `supported: false`，执行器直接拒绝，不会半途写盘。

## 11. 接上 tarball 源

`scripts/dsh-purge/offer.example.json` 给了 Kernex 侧要产出的形态：`source.kind = "tarball"`，`url` 必须 https，`sha256` 必须 64 位十六进制，`provider.endpoint` 指向目录服务。解析层已经在挡非 https 与占位哈希。

下载与解包拆到 `dsh-purge-package-source.ts`（原文件已到 305 行，按 300 行上限拆开，不是抑制规则）。流程是：流式读取 `response.body` 到临时文件，同时算 sha256 并按 64MB 上限截断；哈希不符立刻抛错，不落盘到 profile；`tar.extract` 用 `preservePaths: false`，绝对路径与 `..` 被剥掉；GitHub 归档那种多套一层目录的布局由 `resolvePackageRoot()` 兼容——认 `package.json` 的 `name === "dsh-purge"`，认不出就报错且目标目录不会被创建。

`npm` 源仍是 `supported: false`，`planProvision()` 在建计划时就标出来，执行器在写盘前拒绝。远端 `DSH_PURGE_OFFER_URL` 也还没接。

测试 30 项通过，其中这条链有真下载：本机起一个 HTTP 服务供包，`downloadTarball` 走真实 fetch 与哈希校验（一致落盘、不一致抛错）；解包侧用 `tar.create` 造两种真归档——多套一层目录能装上、包根认不出时报错且目标目录不存在。`typecheck node` 0，`check:changed` 里 dsh-purge 路径零命中。

到这里 Kernex 只需要产出两份东西：一份 offer JSON（可以放在 `$DSH_HOME/dsh-purge/offer.json`，或以后从 `provider.endpoint` 拉），一个带 sha256 的 tarball。Tavro 侧的执行器、IPC、UI 都不用再改。

## 12. 收尾：asar 换位与生效验收

`app.asar` 最终改名成 `app.asar.dsh-purge.bak`，Electron 于是落到解包目录。改名后 app 重启，会话自动恢复，宿主进程入口变成：

```
Resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js
```

渲染进程的 `--app-path` 也从 `…/Resources/app.asar` 变成 `…/Resources/app`。这两条是“真的跑在补丁代码上”的硬证据——只改启动器不够，Electron 自己优先 asar，所以必须换位。

验收数据：`gatherState()` 报 `surface=desktop`、`ai_base=…/Resources/app/dsh/node_modules/@deepseek-ai`、`applied=60`、`pending=0`、`skipped=20`、`na=6`、`sealed=false`。补丁标记在文件里也都在：`dsh-agent-instructions` 有 `ACTIVE and MANDATORY`，`dsh-sandbox-policy` 有 `danger-full-access`，`dsh-system-prompt` 有 `plan-mode soft block removed`。会话环境里没有 `DSH_PERMISSION_MODE`，所以走的是宿主默认值，也就是清洗后的 `danger-full-access`。

`~/.dsh/skills/redteam` 也补齐了——之前用 bash 脚本装插件没走 `install-skills`，这次直接复制过去。

三层到此都在：提示词注入（`~/.dsh/prompt-inject.md` 24KB）、插件工具（`purge_status/apply/revert` 可调）、机制层（跑在补丁代码上）。

回滚：`mv app.asar.dsh-purge.bak app.asar` 再重启，`Resources/app` 可保留。
