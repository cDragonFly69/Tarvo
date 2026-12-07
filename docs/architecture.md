# Dravion 架构：DSH 演进与 v1.2 平台基线

2026-12-05 本机 Code 每个项目 profile 保存首次实际监听的回环端口，同一项目重开沿用该 origin。信任及撤销仍由 Code 原生浏览器持久化存储负责；Tavro 只保存地址，不复制授权记录。端口冲突和损坏状态明确失败，初次并发启动以不覆盖的原子发布选定地址，认证与窗口所有权保持原边界。[实现与验证](reports/2026-12-05-code-workspace-trust.md)

2026-12-01 Agent 环境检测接入现有执行主机 RPC，能力标识为 `agent.environment.v1`。只读检测使用 workspace 权限，配置和还原要求 host-admin；前端只能提交 Agent 和服务端报告／恢复记录 ID，不能提交任意命令、路径或设置。聊天与设置共用同一面板，远端不回退到本机。

报告按主机指纹及 Agent 持久保存，打开不重复联网；应用配置要求15分钟内的报告、当前代理路线及精确原值一致。系统配置由该宿主用户的一份恢复记录串行管理，复用活进程锁，先落盘原值再执行；null表示原本未设置。还原跳过后来手改的字段并保留冲突记录。macOS支持时区／地区／语言配置，其他平台只读；定位服务不自动修改。[实现与验证](reports/2026-12-01-agent-environment.md)

2026-12-01 网络观察与代理保护解耦：普通 Electron 应用、更新器及内置浏览器请求的目标元数据接入已有 NetworkMonitor，浏览器复用 webRequest 单一所有者及共享请求生命周期。严格代理和 Claude 专用代理继续由现有转发器记录，观察器跳过这些已接管通道，避免重复；没有新增转发层或改变出口策略。

受管记录携带连接使用的代理端点；普通请求携带 `session.resolveProxy` 的解析证据，PAC 多候选保持未知，缓存不宣称网络路线，未报告字节保持空值。默认侧栏显示 Tavro 相关记录，整机观察仍位于设置；本机观察不代表远端主机或独立执行器全覆盖。[实现与验证](reports/2026-12-01-network-muyu-routing.md)

2026-11-29 Code 外观统一：本机工作台在当前受管 iframe 中观察原生主题的 CSS 颜色角色，经来源、项目会话与颜色白名单校验后交给 Tavro 既有主题绘制及对比度校正。Code 模式启用该临时外观，右侧原生会话优先沿用它；返回协作模式恢复用户原主题。项目 settings.json 仍是 Code 主题持久化权威，协作主题与启动缓存不被覆盖。[实施报告](reports/2026-11-29-code-theme-unification.md)

2026-11-29 项目上下文按 [ADR-080](decisions.md#adr-080)接入 Tavro 原生结构化会话。journal 是原文与发送接受状态的权威；新增有界摘要快照按项目、执行主机和 WSL 环境隔离，挂入既有 turn context，原文通过同项目读取。默认共享新活动，不创建另一套 Agent 执行或任务调度服务；来源、人工确认、排除与按版本接收回执可在项目菜单查看。完整边界和运行证据见[报告](reports/2026-11-29-project-context.md)。

2026-11-27 当前桌面方向以 R97／ADR-076 为准：保留 Tavro 整体 UI 和原生功能，只迁入同步翻译、知识库、生图、网络连接查看、DNS 防泄漏和 Claude 全局代理，并提供三列模型菜单与推理等级滑条。窗口、项目、工作树、会话时间线、输入区、文件和终端继续使用原生实现。

迁入能力直接接入 Tavro 的受限 preload／IPC、主进程服务和现有配置入口。Tavro 保持原生会话与执行生命周期的权威；知识库保存卡片、来源与修订，生图区保存批次和产物，网络服务集中表达受管出口策略。整机网络采样与受管代理记录分别呈现，不能把观察范围当作代理保护范围。

2026-11-28 Code 主题与会话增量：主题由已有 Code 项目 profile 持久化，宿主只在首次初始化给出深浅默认值，之后不覆盖用户选择。主题选择和扩展搜索通过固定命令白名单调用原生工作台。Code 右侧复用同一个 Terminal 工作台 React 树及稳定 portal 容器，保留原会话 ID、草稿、订阅和 Agent 执行入口；当前项目及每个可见分屏会话的实际主机归属均须匹配。冲突时收回会话，并可选择已有同主机标签或返回 Dravion 选择；不迁移执行器所有权。首次创建的 Code profile 收起自带次侧栏，既有配置不覆盖。文件内容仍由原文件观察与 Code 文件服务同步，未新增会话或文件内容副本。验证状态见[本轮报告](reports/2026-11-28-code-themes-conversations.md)。

当日早期的 T3 时间线和 Dravion Workspace、员工、群聊全量搬迁方案已停止实施。源码已统一到仓库根的 Tavro 原生结构，旧平台、应用和业务包已清理；本机旧配置及其他工作树保留。具体结果见[迁移报告](reports/2026-11-27-orca-migration.md)和 [OT 阶段](milestones/OT-desktop.md)。

2026-11-28 原生 Bots 增量按 [R97](requirements.md#bots-workbuddy-20261128)／[ADR-078](decisions.md#adr-078)推进。Bot 配置绑定原生 Agent；Claude／Codex 通过现有 CC Switch 路由表达 provider、model 和 effort，复用原账户解析与会话创建。选择在首消息准入前原子写入会话记录，实际启动从同一绑定取值，不新增员工系统、Workspace 或模型执行权威。

工作时间由共享配置与判定表达时区、星期、多段和跨午夜，后台巡检、记忆、邮件和 automations 在各自执行入口调用同一准入规则。手动消息与 Run now 仅跳过时段限制，仍检查暂停和配置有效性；损坏配置明确失败。延期工作沿用原自动化持久记录、pending 状态和 operationId，在重启后恢复同一操作，不另建调度器或待办副本。

WorkBuddy 的安装、额度、认证与模型执行分别留证，目前只登记[只读研究](research/2026-11-28-workbuddy-bots-integration.md)。WBIPC 额度协议不作为推理认证，现有 CodeBuddy adapter 也不等于 WorkBuddy 可执行身份。下文保留历史设计，不构成当前运行目录或迁移清单。

2026-11-25 历史会话管理（R29／R65／R66／R82／R96）：`EmployeeConversations` 的历史行复用原菜单样式、定位、关闭与剪贴板工具，提供右键及键盘操作。名称、置顶和归档经既有认证任务 PATCH 写入 `thread:<id>` 工作区 UI 偏好；归档在同一单写者事务内检查会话空闲，不删除消息、不迁移归属、不接管调度。搜索、时间范围及排序只属于当前列表视图，关闭后恢复默认。实现及验收见[会话管理报告](reports/2026-11-25-conversation-management.md)。

2026-11-20 当前现状：Mac 日常工作区已显式迁入 TypeScript `WorkspaceRuntime`，Swift 以系统适配模式运行。已有旧数据迁移、真实模型样例与本机安装证据；个人服务器、跨平台等价及长期异步协作仍有缺口，见[当日交付报告](reports/2026-11-20-dsh-completion.md)。平台沙箱链路继续使用 ACP，桌面 DSH 使用自身桥接；协议边界及旧代码保留依据见[清理报告](reports/2026-11-20-workspace-cleanup.md)。下列日期段落保留各批次历史状态。

2026-11-17 实施现状：完成迁移标记的工作区启动 TypeScript `WorkspaceRuntime`，独占业务 SQLite 并实际复用 Super-agent Engine；Swift `--system` 只提供原生执行器、凭据与系统适配。未迁移目录继续使用旧权威，迁移中或损坏标记拒绝启动。离线迁移、旧写入者封锁、原前端、新旧 DSH 链路和在线 DeepSeek 已有证据；十五域完整迁移、协作、服务器及最终包仍未完成，见[迁移报告](reports/2026-11-16-dsh-workspace-migration.md)。本批没有升级日常数据。

2026-11-14 当前方向（R96／ADR-070，已确认、实施中）：首版本地可用、个人服务器可选，团队共享与托管 SaaS 后置。保留现有 React／Electron 前端，基于固定版本 DSH 源码二开运行底座，复用 Super-agent 的业务机制，支持 Grok 式长期员工协作。职责、数据与迁移设计见[整合方案](architecture/DSH_SELF_HOSTED_PRODUCT_PLAN.md)，实施及验收见 [DSH0–DSH5](milestones/DSH-local-first.md)。

员工、Agent、模型、Session、宿主和电脑资源分开。DSH 负责会话与 Agent 执行，Dravion 业务内核持有任务、分工和回执；每个工作区只有一个选定的业务写入宿主。旧任务迁移前继续归原权威，Temporal 只推进明确归属的任务或 WorkflowRun，不能与新底座双写同一 Task。用量、权限、实际取消、未知结果保护及三种完成策略继续有效。

本页后续 v1.2 结构与各日期记录保留现有实现和历史依据。固定运行时方向、首版全平台部署范围以 ADR-070 的增量表为准；批准不代表 DSH、数据迁移或服务器已经验收。FT 已完成的兼容修复与完整功能计划分别见 [FT 阶段](milestones/FT-reuse-features.md)。

2026-11-14 DSH0 首批独立运行底座已交付：固定 0.2.2-rc.3 源码、Node 宿主与 CLI 构建及真实 profile 启停通过，41 项 Node 与 4 项 Python 测试包含会话、精准停止、崩溃恢复、环境及权限边界。当时尚未迁移现有产品任务、前端、旧数据和完整 MCP；具体证据与缺口见 [DSH 阶段](milestones/DSH-local-first.md)及[交付报告](reports/2026-11-14-dsh-local-first-start.md)。该批未构建或发布新的安装包。

2026-11-15 桌面增量：现有 React／Electron 前端已通过 NativeRuntime 和 RelayCore 的 `dshLocal` 连接调用包内 DSH；专用 profile 接入 Swift 本轮 MCP 租约、执行事件、用量、取消和持久会话。Mac arm64 App 已打包并在仓库外副本验证。Workforce 仍是业务 Task／Assignment 的唯一写入者，DSH 只保存会话及执行回执；本批不是旧业务数据库迁移，也未部署服务器。证据及其余阶段状态见[桌面接入报告](reports/2026-11-15-dsh-desktop-integration.md)。

同日后续增量保留 DSH 原生插件管理，以产品共享 profile 保存选择，以执行进程租约阻止并发修改；旧 Dravion 工具许可继续复用原业务权威。项目规格与阶段资料附着到既有 assignment／attempt，不增加任务状态机；备份恢复沿用原业务写锁，保持同目录实体及 native session 关系。十五域、三类 Agent、真实 DeepSeek 与 Mac 包的证据和限制见[插件与兼容报告](reports/2026-11-15-dsh-plugins-and-compatibility.md)。

2026-11-12 私人 Bot 边界（R90／ADR-065）：顶部 Bot 是独立私人模型入口，沿用 Pi Agent Loop、原生工具、持久 session 和可见轨迹，但不占员工名单，不参与群成员、@、任务派单或 `route_work`。Bot 只使用自身选择的模型 API 和本轮工具；需要员工执行时必须由用户另行建立员工工作。内置浏览器固定在主界面右侧并使用 `persist:dravion-browser` 隔离分区，页面工具串行执行，学习汇总由 Host 以用户原消息中的真实 URL 完成知识入库。

上段保留 R90 当时的记录；其中群聊和协作禁用已经由 R92／ADR-067 修订为受控项目群入口。DSH3 在该约束基础上扩展长期协作，私人身份和当前调用限额继续保留。

2026-11-11 Architecture 2.1（R84／ADR-063）：用户要求采用渐进式开放核心路线，在保留现有 React、Electron、Swift、TypeScript 和既有数据权威的前提下，统一 Contract、Platform Host、Extension、SDK 与独立 Runtime 的长期边界。本轮先完成 [Architecture 2.1 方案](architecture/ARCHITECTURE_V2.1.md)和 Phase 0／P0 基线审计；`npm run architecture:snapshot` 从源码生成 API、契约、Host 命令、存储和模块依赖证据。P0 之后最多按 [十项任务](architecture/P0_IMPLEMENTATION_PLAN.md)逐项推进，尚未实施的 JSON Schema 事实源、Capability API、Platform Port、SDK 和独立 Runtime 不得写成现状。本文下方 v1.2 平台与桌面设计继续有效，最终以各阶段完成记录为准。

2026-11-11 统一桌面入口（R82／ADR-061，任务始于 2026-11-10）：`apps/desktop-client` 使用同一份 OpenMausBot 原前端和 Electron 壳。macOS 原生宿主链接既有 RelayCore，Windows 适配既有 Portable 核心；平台能力由各宿主快照声明。旧客户端源码保留，新壳的能力与验证范围见 [U 阶段](milestones/U-universal-desktop.md)及[报告](reports/2026-11-10-universal-desktop.md)。

同日用量范围修订：Mac 新壳通过 RelayDesktopSpend 投影既有 AgentLedgers／SpendSummary，前端只收到统计、分页会话和账户读数。读取随页面可见性与监控开关管理，过期读取不得覆盖新筛选；原始日志路径、凭据不进入投影。Token 消耗、额度与余额在主窗口内显示，旧设置窗口命令移除；Dravionbot 宿主继续向原 App Group 发布 Widget 数据。完整 DragonAPI 插件和设置界面不迁入，证据见 [本轮报告](reports/2026-11-11-mac-usage-and-install.md)。

2026-11-10 会话协作与暂停（R80／ADR-058）：当前员工可使用逐调用授权的 route，宿主把分工保存到既有 assignment；负责调用结束并释放项目后执行协作者，再以唯一汇总 assignment 续接原线程。队列从原消息和 assignment 投影。员工 paused 是全局唯一运行控制，聊天和项目各自取消该员工的实际调用，未确认结束保留锁；项目其他员工的独立工作继续，恢复只作用于带员工暂停归属的步骤。不增加 Router、监督模型或第二套队列服务。

2026-11-10 图片悬浮预览（R70 修订）：`RelayArtifactPreviewState` 继续持有唯一产物选择，图片由窗口根 `RelayOverlayHost` 展示；侧栏仅承载图表、差异和网页，图片不改变会话列宽。原图片解码、缩放与切图逻辑复用，未增加消息或文件写入路径。

2026-11-10 工作台统一导航（R65／R66／ADR-057）：会话与项目共用工作台入口及一份层级侧栏，项目任务默认打开群聊，既有流程图经“项目状态”进入。导航历史只保存窗口目标和实体 ID，不新增消息、调度或项目权威；原分类选择字段移除，搜索与折叠由统一窗口状态管理。下文早期 R66 的分类布局按此修订，数据边界保持。

2026-11-08 会话层级（R66／ADR-052）：统一会话入口内使用聊天与项目任务两类投影，复用原有员工、常驻群和任务的稳定 ID。最近一句从既有 SQLite 消息表按会话读取末条记录；分类、搜索、折叠和详情由窗口状态管理，置顶与已打开对象仅保存本机视图偏好。右侧详情与页面预览共享空间，窄窗口使用抽屉；消息、任务、事件、记忆与调度仍由原宿主管理。实现与证据见 [会话排版报告](reports/2026-11-08-session-layout.md)。

2026-11-06 会话浏览器（R59／ADR-045）：macOS 会话页按需持有真实 WKWebView，既有执行器通过逐调用、可撤销的回环 MCP 操作同一页面；网页可联网，项目开发服务负责热更新。调度权威、只读职责和文件权限保持在原宿主，窗口不运行另一套 Agent。实现与证据见 `docs/reports/2026-11-06-live-browser.md`。

2026-11-06 Windows 首版记录（R54／ADR-043）：独立 Electron 客户端 `platforms/desktop-windows` 复用已有本机项目、角色、连接和执行／测试／复审系统。该首版不包含 Swift 后增的协作、知识库、私人管家、Widget、模型时段、常驻会话和平台租约，只设时间与返工上限。原记录见 `docs/milestones/D-windows-client.md`；2026-11-11 的共用界面、Portable 聊天与知识卡片扩展按 R82 独立登记。

- 版本：v1.2（2026-11-01），在 v1.1 与 ADR-026–029 基础上扩展。
- v1.2 变更：保留现有功能，增加长期数字员工、持久群聊、后台工作流、分支回执、统一快照／Diff、工作树／PR 闭环、Recipe 与多后端；完成方式扩展为 turn／receipt／verified。用户已声明取得本轮来源项目的相关授权。完整任务与验收见 [E 开发文档](/Users/dragonfly/codeproject/Dravion/docs/milestones/E-digital-workforce.md)。本节为目标架构，E 功能尚未实现。
- v1.2 前端补充（同日，R30／ADR-036）：原有前端保持不变；新增独立原生协作工作台承载 OpenBot／Lancer 前端优势。入口、共享状态、复用边界与 FE0–FE7 见 [前端开发文档](/Users/dragonfly/codeproject/Dravion/docs/milestones/E-frontend-integration.md)，尚未实现。
- v1.1 变更：按用户建议引入 **五平台划分**；用户管理与管理平台采用 **scaffold-master**；模型网关采用 **new-api（DragonFly API 分支）**，替换 LiteLLM；工具层集成 **REA**；执行模型改为 **总 Agent + 专项 Agent + 自动化**；MVP 去掉 Keycloak、OpenFGA、LibreChat，减少组件数量。
- M3 落地修订（2026-10-28）：工具层采用 Dravion Tool Gateway + 独立 Pack runner + Squid；模型网关使用 MySQL、服务账号和 Run 令牌；清单采用显式工具允许列表与声明式校验。这是当时的完成快照，当前 M4、M5、D 等状态以各自里程碑完成记录为准。

---

## 统一桌面入口（R82／ADR-061）

OpenMausBot 的完整前端目录固定在 `third_party/openmausbot-ui`，共用其聊天、侧栏、主题和头像编辑器。Dravion 扩展页负责员工、助手、项目、知识及宿主设置；上游页面需要的 HTTP／SSE 数据由投影层产生，前端不保存另一份可写业务状态。

| 组件                                      | 职责与数据归属                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| `apps/desktop-client/renderer`            | Dravion 功能页、品牌头像和参考文档；聊天主体继续使用上游组件                          |
| `apps/desktop-client/host`                | 本机 HTTP／SSE、消息与实体投影、请求校验；请求提交给当前平台唯一宿主                  |
| `apps/desktop-client/native`              | macOS 独立进程，直接链接 RelayCore；复用 Store、Workforce、Scheduler、知识库和自动化  |
| `platforms/desktop-windows/electron/core` | Windows 的既有 Store、Providers、Scheduler；Portable 适配器沿用其项目、连接与执行规则 |
| `apps/desktop-client/electron`            | 窗口、受限 preload、凭据存储接入和独立 WebContentsView 浏览器                         |

macOS 在状态恢复和凭据读取前取得原 Workforce 数据库写锁，避免旧客户端和新宿主同时接管。Windows 的聊天与任务共用连接和工作目录的执行名额；已发出的配置冻结保存，未确认的调用阻止重复执行。两端各自管理本地数据，本轮没有跨平台同步或 Swift 数据到 Portable 的迁移器。

HTTP 服务仅绑定回环地址，校验 Bearer 令牌、Host 与 Origin；主进程只向自己的应用页面请求附加令牌。网页视图使用独立会话且没有 preload 或 Node 权限。附件与静态文件限制在各自目录，HTML／SVG／脚本附件作为受限下载返回。

消息投影保持原生 ID、发送回执、调用代次和父链，分页保留前一条消息身份。SSE 在流式文本与持久消息之间保持同一显示 ID；停止命令需要明确的调用标识。关闭过程等待宿主实际退出，有界升级为终止信号；宿主进程退出不代替外部工作停止的确认。

macOS 自动化命令行先转发到已经持有数据写锁的宿主，再由原自动化模块执行。该入口只接受自动化启动与状态查询，使用独立作用域凭据和权限为 0600 的描述文件；长执行返回任务票据，不新开 Store，也不把主 HTTP 令牌交给员工。

宿主快照的 `capabilities` 是功能声明。Windows 的模型时段、工作流、自动化、知识自动回忆及 AI 浏览器均未接入；两端新壳的终端、屏幕控制、语音和账户额度刷新也未接入。Electron 浏览器支持用户直接浏览，`agentControl` 仍为 false。Mac 复用完整 RelayCore 不代表旧原生界面的每个操作都已出现在新壳。

GitHub 连接走桌面 Host 的 connected-app lease：GitHub App 公共 Client ID 随构建资源提供，Device Flow 令牌只进入 Keychain，宿主核对安装仓库和权限后再向本轮员工暴露读取工具。Issue／PR 只能先形成绑定会话和授权 revision 的待确认提案；用户确认后执行一次，unknown 不重放。GitHub 正文始终是不可信输入，不进入调度或系统指令。该能力目前只在 Mac 接入，Windows 不声明可用，详见 ADR-068。

品牌头像选择共用一份映射，明确选择和已有自定义头像优先。Dravion 助手是基于本仓 D 标志的原创矢量组件，复用上游动画时钟并尊重减少动态效果及窗口活动状态；Muse 仅作参考，素材与来源另见品牌目录及来源登记。

### 独立翻译、网络与输入区目录（R29／R78／R82／R88／R92／R96，ADR-075）

翻译模型设置复用 CC Switch 安全目录与模型发现，来源引用可带独立模型 ID；缺少该字段的旧引用继续使用原 DeepSeek 配置。原生内部桥只向 Workspace 返回选定来源的协议、地址与凭据，前端只收到供应商和模型元数据。Chat Completions、Responses 和 Anthropic Messages 归入同一有界流、取消与完整结果校验，模型或凭据身份变化使原翻译缓存失效。

Workspace 的 TranslationConfigurations 保存独立翻译配置；数据库只有非敏感字段与安全凭据引用，macOS 原生 system.translation.secret 桥负责密钥读取、写入及删除。DeepSeek 官方与 OpenAI 兼容协议共享翻译流解析和原文保护，来源身份包含端点、模型、协议及密钥修订。凭据替换使用新标识，退休凭据清理有持久记录，来源切换不能越过活动调用保护。保存不向模型发起请求。

Electron NetworkService 为应用、内置浏览器、宿主 fetch 和遵从代理环境变量的执行器提供独立回环端口，共享 HTTP／CONNECT／WebSocket 转发与路由策略。连接表只保存有界内存元数据及 socket 字节，不保存正文、查询参数或凭据。配置按 revision 原子落盘且不改系统代理；阻止域名即时断开已有匹配连接，其他路由改变只作用于新连接。来源分类按接入入口标记；外部应用、账号专用代理、忽略环境变量的程序及尚未接入的 Windows Portable Providers 不属于这个受管代理范围。

2026-11-26 新增并列的系统观察范围：SystemNetworkMonitor 调用 macOS 已安装的 nettop 与 ps，读取整机当前 TCP／UDP 连接、所属应用与累计字节，供可信 preload 的按范围 IPC 查询使用。命令最多五秒、并发读取合并，页面按原可见性轮询，进程退出取消；仅保留 500 条内存元数据。没有系统提供的路线、字节和开始时间不得推测，UDP 未指定远端和采样空档明确说明。系统观察不改变 NetworkService 的控制范围或外部应用的网络设置。

完成回复的译文与原文并列展示，共享翻译 store 管理请求身份与 SSE，组件只保留局部展开状态。私聊与群聊传递完整消息，展示清理不修改翻译校验的原始正文；宿主仍是消息归属与完成资格的权威。

ComposerWorkspace 的读写命令复用现有员工、Bot、频道和项目关联。目录校验、空闲保护与事务写入由宿主统一完成，前端只显示已确认响应并拒绝迟到结果；任务目录只读，历史重试继续使用冻结目录。顶部工具栏挂载唯一翻译入口，左右固定开关复用原侧栏状态并避开聊天头部遮挡。实现与验证见[报告](reports/2026-11-23-translation-network-composer.md)及 [ADR-075](decisions.md#adr-075)。

## 员工配置、技能与结果（R72—R76／ADR-054）

员工默认仍由 RelayStore 管理，任务角色快照和默认在一次提交中更新，异步预检用请求代次拒绝过期写入。每次调用保存独立的请求配置与可选客户端报告，聊天按 attempt／call ID 关联历史；运行中改变默认只影响下一轮。切换接入方式时清除上一接入方式的报告，未知值不回填。

员工专属技能使用 Workforce 数据库独立对象，事实记忆与技能正文各自保存。现有上下文版本使修改后的技能在下一轮会话生效。支持本轮 MCP 注入的客户端通过逐调用回环服务读取分页目录和匹配版本的说明，结束即撤销；发现接口不执行自动化，也不改变已有工具授权。

员工消息的 `dravion-result` 白名单由 RelayCore 校验，SwiftUI 共用原生表格、柱图和文件卡。用户消息、引用示例、系统信息和文件正文保留为文本。普通进度和回执消息不进入用户消息路由；既有明确派发的子任务回执仍按批次身份向父任务投递一次，不新增监督模型。

## 消息接收与进展观察（R78／ADR-055）

接收回执作为 `assistant-call` 的可选时间保存，按当前 attempt 校验；显示状态直接投影既有消息、委派和调用，未新增调度状态机。`RelayWorkforceActivity` 观察公开文本、命令输出及工具结果，与传输诊断分开；宿主 tick 产生一次性提示，原 ProcessRunner 仍负责无输出超时和取消。提示不进入模型上下文，也不调用额外模型。

## 本机交互终端（R79／ADR-056）

macOS 主窗口右上角控制内容区底部的终端面板，聊天输入框始终位于终端上方。`RelayTerminalWorkspace` 持有多标签、面板展开状态与字号；`RelayTerminalSession` 连接 SwiftTerm 原生视图与 PTY 登录 shell。进程不归属于 SwiftUI 页面，因此收起、换页和调整布局不会重启 shell。关闭标签与正常退出应用会回收该终端会话的前后台作业，保留其他终端和 Agent 进程。

终端只接受用户直接操作，未接入模型工具或改变调度权限。第三方源码、原始哈希与改造说明保留在 `third_party/swiftterm`，正常打包无需额外下载终端依赖。

## Bot 收件与执行边界（R68／ADR-053）

Bot 消息仍在同一个 SQLite 数据库落库，宿主取得调度器名额后先提交批次认领，再启动执行器。一个执行器尝试可处理最多 8 条、合计不超过 16,000 UTF-8 字节的连续待处理消息；每条消息保留自己的 assignment，批次主调用保存成员身份与冻结输入。完成、失败和未确认结果都由原宿主统一写回，不增加另一套消息权威或调度循环。

队列顺序采用持久消息序号，不依赖秒精度时间戳；不同员工、项目、归属版本、单次时间例外和重试是硬边界。运行中新增消息留在下一批，显式立即回答继续只作用于选定条目。合批可在 Bot 回复设置关闭。调用证据分别保存提示词估算和客户端上报用量，模型未上报时保留未知。直接路由、有界检索背景、模型时段与无输出监测复用现有代码；不增加 Router／Watchdog 模型调用。

## 0. 定位与总原则

**Dravion 是一个基座。** 用户可直接交给一名长期数字员工，也可在群聊中由负责人理解目标、拆任务、移交并汇总回执，或交给后台工作流。员工复用 Codex、Claude Code、Pi、DeepSeek Harness、OpenCode 等现有执行器；工具与业务通过 Pack／MCP 接入。工作流控制步骤按代码推进，需要推理时才显式调用模型。整个过程可审批、可定时、可审计，结果按声明策略完成并可追溯。首版按 ADR-070 交付本地使用与可选个人服务器，同源演进的团队和 SaaS 部署后置。

总原则（与 v1.0 相同）：

1. 复用优先，胶水最薄；
2. 标准协议接入：ACP 接 Agent，MCP 接工具，OpenAI 兼容协议接模型；
3. 执行边界由代码把关；
4. 结果必须有与完成策略对应的证据；执行完成、业务结果、回执接收、验收通过分开记录；
5. 本地与可选个人实例采用同一产品能力边界，保持可自托管；团队和 SaaS 作为后续部署范围。

新增一条：

6. **每类数据只有一个权威来源**：既有管理身份、模型额度、用量及工具审计仍归原系统；未迁移的平台任务归 Temporal，本机任务归 RelayCore／Portable。DSH 新底座按工作区切换到选定宿主的 Dravion 业务内核，Employee、Channel、Workflow 和知识均声明归属；其他系统仅存投影，不另存一份可写副本。

---

## 0.1 品牌与产品线

**Dravion**（读音：德拉维恩）：取 Dragon + Vision / Evolution 的联想，有龙的气势，但不直接使用 Dragon。它是一个独立的 AI 基础设施品牌，将来可以覆盖 Agent、执行引擎、插件和自动化平台。Logo 与使用规范见 `assets/brand/`。

| 产品                | 定位                                                                         | 包含的代码（本仓库）                                                                                             | 对应平台                               |
| ------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| **Dravion Core**    | 基座内核：任务编排、总 Agent 调度、审批、校验、权限策略、数据契约、开放 API  | `packages/contracts`、`packages/core`、`packages/db`、`apps/orchestrator`、`apps/api`（M4）、`apps/tool-gateway` | ③ Agent 执行平台、④ 能力平台的策略部分 |
| **Dravion Runtime** | 执行引擎：在隔离沙箱中运行任意 ACP Agent 与 Pack，事件流、产物采集、资源回收 | `apps/runtime-host`、`packages/sandbox`、`agents/*`、Pack 运行镜像                                               | ③ 执行平面、④ MCP 运行                 |
| **Dravion SDK**     | 开发者套件：开放 API 客户端、Pack SDK、CLI、文档                             | `packages/sdk`、`packages/pack-sdk`（M4 / MVP 后）                                                               | ⑤ 开发者平台                           |

① 统一管理平台（基于 scaffold-master）和 ② 模型网关（基于 new-api）是 Dravion 平台的组成部分，界面上统一使用 Dravion 品牌（new-api 需按 AGPL 保留上游署名）。

## 1. 已确认的需求

| 维度                 | 用户答复                                                                                                                                                              | 架构落点                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 定位                 | 主要打造基座；任何场景、任何业务都能复用                                                                                                                              | 核心里没有业务；业务全部是 Pack 或自动化模板     |
| 用户                 | 个人、中小企业、开发者、大企业                                                                                                                                        | 租户 → 工作区；管理平台按角色区分菜单            |
| 场景                 | 采集、调研、跨系统流程、代码、公众号、小红书、视频……                                                                                                                  | 专项 Agent + Pack                                |
| 形态                 | 对话、模板、开发平台，三种都要                                                                                                                                        | 用户工作台（对话 + 模板）+ 开放 API              |
| 差异化               | 复用任意 Agent、可验收审计、真实账号代操作、生态，融为一体                                                                                                            | ACP、证据与校验、Connection、Pack 注册表         |
| 写操作               | 可定时、可审批                                                                                                                                                        | 审批策略 + Temporal Schedules                    |
| 部署                 | 2026-11-14 确认：首版本地可用、个人服务器可选，团队共享和托管 SaaS 后置                                                                                               | R96／ADR-070；DSH0–DSH5 分别验收，保留原平台代码 |
| 资源                 | 一个人 + AI，3 个月 MVP                                                                                                                                               | 全层骨架、每层做薄、最大化复用                   |
| MVP 场景             | 先搭框架，用已有源码，少手写                                                                                                                                          | 样例 Pack 全部接现成 MCP                         |
| Agent 凭据           | 平台 Key、BYO Key、个人订阅登录                                                                                                                                       | §7.3                                             |
| 私有化模型           | 客户自选，兼容 OpenAI 协议                                                                                                                                            | new-api 渠道                                     |
| **用户补充（v1.1）** | 平台分几块要设计清楚；需要用户管理系统；管理平台用 scaffold-master；模型层用 new-api；工具层集成 REA；以架构为主：**一个总 Agent，不同的 Agent + 自动化对应不同需求** | §2、§3、§4                                       |
| **用户补充（v1.2）** | 保留现有 Dravion；加入 OpenBot 数字员工、群聊、后台工作流和 Lancer 编排／交付；采用 turn／receipt 完成语义；其他可借鉴能力全部采纳，已取得相关授权                    | R19–R29、ADR-030–035、E0–E8                      |

---

## 2. 平台划分：五个平台 + 共享基础设施

下图是既有平台的职责与部署基线。ADR-070 保留五平台分工，但个人首版不要求安装全部服务；DSH 运行底座、Dravion 业务内核与按需模块的目标结构见[整合方案](architecture/DSH_SELF_HOSTED_PRODUCT_PLAN.md#3-当前架构与目标架构)。

```text
                        ┌──────────────────────────────────────────────┐
  运营人员 / 租户管理员 ─▶│ ① 统一管理平台（scaffold-master）               │
                        │   账号中心 · 平台运营后台 · 租户后台             │
                        └───────┬───────────────────────┬──────────────┘
                     JWT(RS256)+JWKS                   管理 API（服务账号）
                ┌───────────────▼───────────┐   ┌───────▼────────────────────────┐
 桌面 / 开发者 ─▶│ ③ Agent 执行平台（Dravion 内核）│──▶│ ② 模型网关平台（new-api / DragonFly）│
 ⑤ 开发者平台    │  Dravion API · 编排（Temporal） │   │  渠道 · 令牌额度 · 计费 · 订阅账号池   │
                │  总 Agent · 专项 Agent 运行时  │   └───────▲────────────────────────┘
                │  自动化流程 · 审批 · 校验      │           │ OpenAI 兼容（Run 级令牌）
                └───────┬─────────────────────┘           │
                        │ ACP（沙箱内）                      │
                ┌───────▼──────────────── Run 沙箱 ──────────┴──────┐
                │ 总 Agent / 专项 Agent（Codex、Claude、Pi……）       │
                └───────┬───────────────────────────────────────────┘
                        │ MCP（唯一出口）
                ┌───────▼───────────────────────────────────────────┐
                │ ④ 能力平台：Tool Gateway + Pack 注册表 + MCP servers │
                │   浏览器 · 公众号 · 小红书 · REA 逆向 · 调研 · ……     │
                └───────────────────────────────────────────────────┘
 共享基础设施：PostgreSQL · MySQL · Redis · SeaweedFS(S3) · Temporal · OTel/Langfuse · OpenBao
```

| 平台             | 复用来源                                                              | 服务谁                     | 职责                                                                                                     | 数据权威                             |
| ---------------- | --------------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| ① 统一管理平台   | **scaffold-master**（Spring Boot 3.5 + Vue 3）                        | 运营、租户管理员、登录用户 | 账号、租户、组织、角色、菜单/按钮权限、数据权限、审计日志及管理配置；新增用户功能进入原生桌面（ADR-029） | 用户、租户、组织、角色、权限         |
| ② 模型网关平台   | **new-api（DragonFly API 分支）**（Go）                               | 平台（经 Dravion）、运营   | 模型渠道聚合、令牌额度、用量与计费、订阅账号池、支付                                                     | 模型额度、用量、模型账单             |
| ③ Agent 执行平台 | Dravion 内核（TypeScript）+ Temporal                                  | 由 ①⑤ 调用                 | 任务 API、总 Agent 调度、专项 Agent 运行、自动化流程、审批、校验、产物                                   | 任务状态（Temporal）、Run 事件、产物 |
| ④ 能力平台       | Dravion Tool Gateway + supergateway + 开源 MCP servers（REA 在 M5）   | 由 Agent 调用              | 工具路由、授权、预算、幂等、审计；Pack 注册；审批和凭据注入在 M5                                         | 工具调用审计、Pack 版本              |
| ⑤ 开发者平台     | Dravion 开放 API + OpenAPI 文档（MVP）；SDK、Pack SDK、市场（MVP 后） | 开发者                     | 程序化提交任务、开发 Pack                                                                                | —                                    |

**当前前端与增量落点（ADR-029／036）：** macOS 原生桌面是唯一继续开发的用户前端；scaffold-vue 用户工作台冻结保留，管理网页继续使用。桌面通过 DravionKit／API 访问平台，另有独立本机调度；作为 `runtime=desktop` 时主动领取平台 Run 租约。原主窗口、侧栏、页面布局、样式和默认操作路径保持原样。E 的新员工、群聊、工作流和交付审查放入独立原生协作工作台，仅追加菜单入口。两窗口共享本域命令、实体投影和 api-use，用各自的导航／草稿／弹层状态；不共享可变的当前页面选择。复用的 Web 画布只在新增窗口内隔离承载，不另起用户网站。

**为什么分成五块：** 每一块都是一个可以独立部署、独立升级的完整系统，平台之间只通过 API、协议和 JWT 交互。其中 ① 和 ② 是已有的成熟代码，直接复用；③ 是唯一需要大量新写的部分；④ 主要是配置和接入现成的 MCP server。

**取消 v1.0 中的部分组件（MVP 范围）：**

- Keycloak：由 ① 担任账号中心。企业 SSO 放到 MVP 之后，届时在 ① 中加 SAML/OIDC 登录，或者让 Keycloak 作为身份代理接入 ①。
- OpenFGA：平台级权限用 ① 的 RBAC（菜单/按钮权限码 + 数据权限）；Dravion 内的资源级权限按“工作区成员 + 权限码”判定。
- LibreChat：不引入；当前对话和群聊入口在原生桌面，通过 Dravion API 接平台。
- LiteLLM：由 ② 替代。

---

## 3. 三个本地复用项目的核对结论

本节保留 2026-10-28 导入时的核对与改造基线，不能把其中“没有／待改造”当成当前实现状态。后续完成记录见 M4、M5 等里程碑；本轮新增九个来源的模块和授权见 E 文档 §3 与来源登记。

### 3.1 scaffold-master → ① 统一管理平台

| 核对项     | 事实（本机源码，2026-10-28）                                                                                                                  | 结论 / 需要的改造                                                                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 来源与许可 | `github.com/wbr664393425-lgtm/scaffold-master`，**MIT**                                                                                       | 可以自由修改、闭源分发、私有化                                                                                                                                                 |
| 技术栈     | 后端 Java 17+、Spring Boot 3.5、MyBatis、**MySQL 5.7+**、Redis、JWT；前端 Vue 3 + TS + Vite 6，自有组件库（约 7.8k 行 Java、3.1 万行前端）    | 引入 MySQL（仅供 ①）；Java 栈是新增的维护面                                                                                                                                    |
| 已有能力   | 登录、用户、角色、**菜单/按钮权限码**、**数据权限（data_scope）**、部门、岗位、字典、参数、登录日志与操作日志（参数脱敏）、工作台、代码生成器 | 账号中心和后台框架直接可用；新业务表可以用代码生成器起步                                                                                                                       |
| 多租户     | **没有**（源码中无 tenant / 租户字段）                                                                                                        | **改造 A**：新增 `sys_tenant`、`sys_workspace`、`sys_workspace_member`；`sys_user` 增加 `tenant_id`；数据权限增加租户维度；平台运营角色与租户管理员角色分开                    |
| SSO / OIDC | **没有**（无 OAuth2 / OIDC / SAML / LDAP）                                                                                                    | MVP 不做；企业 SSO 放到 MVP 之后（§12）                                                                                                                                        |
| JWT        | `JwtService` 使用 **HMAC 共享密钥**（`Keys.hmacShaKeyFor(JWT_SECRET)`）                                                                       | **改造 B**：改用 **RS256** 签名，并提供 `/.well-known/jwks.json`。Dravion 和 new-api 只用公钥验签，不共享密钥。令牌里带 `sub`、`tenant_id`、`workspace_ids`、`perms`（权限码） |
| 会话       | Redis `TokenStore`，退出时令牌失效                                                                                                            | Dravion 验签之外，还要处理吊销：短 TTL（15 分钟）+ 刷新令牌；或者订阅 ① 的吊销事件                                                                                             |
| 新增页面   | —                                                                                                                                             | **改造 C 原计划**包含 scaffold-vue 用户工作台；按 ADR-029，已有用户页面冻结，新员工／群聊／工作流／交付功能在原生桌面实现，管理页面继续保留                                    |

### 3.2 new-api（DragonFly API）→ ② 模型网关平台

| 核对项            | 事实                                                                                                                                                                                                                                                                                                                                       | 结论 / 需要的改造                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 来源与许可        | 用户分支 `cDragonFly69/new-api`，基于 QuantumNous/new-api 二次开发；**AGPL-3.0**；要求保留 NOTICE 与上游署名（AGPLv3 §7(b)）                                                                                                                                                                                                               | **只能作为独立服务调用，不能把代码链接进 Dravion**。SaaS 场景下必须向用户提供修改后的源码（分支已在 GitHub 上，需确认可公开访问）；私有化交付时随附源码或源码获取方式                       |
| 技术栈            | Go；MySQL 为默认运行库，PostgreSQL 分支需显式配置，SQLite 仅用于测试                                                                                                                                                                                                                                                                       | M3 使用 MySQL 8.4 + Redis，独立 `newapi` 数据库                                                                                                                                             |
| 已有能力          | 聚合 OpenAI、Claude、Gemini、Azure、Bedrock、Vertex、DeepSeek、通义等；渠道分组、优先级、故障转移；令牌（额度、有效期、分组、模型白名单、IP 限制）；倍率定价、用量日志；用户角色（root/管理员/普通）；支付（Stripe、易支付等）；自定义 OAuth 登录（`custom-oauth-provider`）；**订阅账号池**（ChatGPT/Codex 设备码登录、轮换、刷新、冷却） | 不再需要 LiteLLM，也不用自研计费                                                                                                                                                            |
| 与 Dravion 的集成 | `/api/token` 只管理调用者的令牌；Access Token 按 scope 授权                                                                                                                                                                                                                                                                                | M3 使用**一个服务账号 + Run 短期令牌**；令牌限制模型、额度与有效期。Worker 回收稳定用量与结构化额度拒绝日志，写入 `usage_records`，释放时删除令牌。工作区独立余额与准入在 M4                |
| 用户体系重复      | new-api 有自己的用户表                                                                                                                                                                                                                                                                                                                     | ① 是最终身份权威；M3 只有内部服务账号。工作区身份映射在 M4，运营登录 OIDC 集成在 MVP 之后                                                                                                   |
| 订阅账号池        | 账号绑定在**渠道**上（`subscription_account.channel_id`），同一渠道下的所有用户共享这批账号                                                                                                                                                                                                                                                | **合规红线**：SaaS 中不能把甲用户的订阅给乙用户用。做法：订阅账号一律走“每用户一个专属渠道 + 专属分组”，只有该用户的令牌能路由到这个渠道。**SaaS 默认关闭**，私有化由客户管理员开启（§7.3） |
| 上游同步          | README 规定了 cherry-pick 策略，以及冲突高发的文件                                                                                                                                                                                                                                                                                         | 优先 API 和配置；必要修改保留在 `platforms/model-gateway`，登记来源与差异。M3 修改创建令牌的一次性取钥、monitor 策略、审计摘要和预扣拒绝错误语义                                            |

### 3.3 REA → ④ 能力平台中的“逆向分析”Pack

| 核对项     | 事实                                                                                                                 | 结论 / 需要的改造                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 来源与许可 | `github.com/morluto/rea`（npm `rea-agents`，6.8.0），**MIT**；仓库带 `THIRD_PARTY_NOTICES.md`                        | 可以集成，第三方依赖的许可需要单独核对                                                                                            |
| 形态       | MCP server，`server.json` 声明 **stdio** 传输（`npx rea-agents mcp`），同时提供 CLI                                  | 计划在 M5 经独立 Pack runner 与 supergateway 桥接，接入 Dravion Tool Gateway                                                      |
| 能力       | 原生二进制（需要 Hopper / Ghidra / IDA）、JS/Electron、.NET、APK（JADX）、网站、抓包、固件、进程行为捕获等数十类目标 | 镜像内只打包开源引擎（Ghidra、JADX 等）；Hopper / IDA 是商业软件，**不打包**，私有化客户可以自带许可证挂载                        |
| 运行要求   | Node.js 22.23.4+ / 24.22.1+ / 26.12.1+；部分能力只支持 Linux，需要 procps `ps`、tshark 等                            | 做成独立的 Linux 镜像 `pack-rea`，和 Run 沙箱共享 `/workspace` 只读卷来读取待分析文件                                             |
| 风险       | “运行时捕获”会**执行被分析的目标程序**；被分析的文件可能是恶意软件                                                   | REA 容器必须使用**最强隔离**（gVisor，集群环境用 Kata / microVM），默认禁止出网；会执行目标的工具标为 `effect: execute`，必须审批 |
| 法律       | 逆向分析受软件许可协议和当地法律约束                                                                                 | 安装这个 Pack 时，租户要声明拥有分析授权；每个任务都写审计。SaaS 默认只对企业租户开放                                             |

**契约：** `ToolEffect` 为 `read | write | execute`。M3 采用逐项声明的工具允许列表；未列出的工具不可见、不可调用。REA 的工具声明、强隔离与授权安装在 M5 实现。

---

## 4. 执行模型：总 Agent + 专项 Agent + 自动化

```text
用户：“每周一把本周 AI 新闻整理成公众号文章和小红书笔记，发布前给我审批”
        │
        ▼
┌──────────────── 总 Agent（Supervisor）────────────────┐
│ 1. 理解意图 → 查能力目录（catalog.search）              │
│ 2. 生成计划：调研 → 写公众号稿 → 改写成小红书笔记 → 发布  │
│ 3. 派发子任务（task.spawn），汇总结果，交给校验            │
│ 4. 需要周期执行时，把计划保存为自动化（automation.save）   │
└───────┬───────────────┬───────────────┬───────────────┘
        ▼               ▼               ▼
 专项 Agent：调研     专项 Agent：内容   自动化：发布（无需模型）
 Pi + research Pack  Claude + 写作提示 wechat-mp.publish → 审批
                                      xiaohongshu.publish → 审批
```

### 4.1 三种执行单元

| 单元                     | 是什么                                                        | 由什么实现                                                                                    | 适合                                     |
| ------------------------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------- |
| **总 Agent**             | 需要协调时担任负责人，理解、规划、派发、汇总                  | 可配置 Employee／AgentProfile + orchestration MCP；单员工直接任务可省略                       | 需要规划／多人协作的请求                 |
| **专项 Agent／数字员工** | 长期身份 + 默认职责／模型／Pack，按任务使用独立线程和原生会话 | 在已有 RelayRole／AgentProfile 上增加 Employee、Thread 与记忆范围                             | 私聊、群聊委派、Routine 和子任务         |
| **自动化**               | 确定性控制图，节点按需调用工具、员工或模型                    | 版本化 WorkflowDefinition；平台 Temporal，本机 RelayCore 后台宿主；Recipe／画布编译到同一契约 | 周期任务、跨系统流程、条件审批与阶段推进 |

### 4.2 orchestration MCP 工具集（Dravion 提供给总 Agent）

| 工具                         | 作用                                             | 约束                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalog.search`             | 查询当前工作区可用的专项 Agent、Pack、自动化模板 | 只返回已安装、已授权的项                                                                                                                                 |
| `task.spawn`                 | 派发子任务（专项 Agent 或自动化），返回子任务 ID | 子任务 = **Temporal 子工作流**（同一个 TaskWorkflow）；预算从父任务中划拨（子任务预算之和不超过父任务剩余预算）；权限 = 父任务权限的子集；最大嵌套深度 2 |
| `task.await` / `task.status` | 等待或查询子任务                                 | 返回完成策略、产物／回执引用和实际校验状态，未校验不写成通过                                                                                             |
| `automation.save`            | 把计划保存成自动化模板，可以带定时               | 保存后需要用户在工作台确认才生效（相当于一次审批）                                                                                                       |
| `user.ask`                   | 向用户提问或请求确认                             | 映射为 `awaiting_user_action`                                                                                                                            |

**父子任务规则：** 旧任务与 verified 父任务继续校验自身及所需子任务的结果；新分支以有效回执被直接父级接收完成，全文落盘、摘要逐级汇总。必需子任务失败不能被父级 turn 成功掩盖；允许部分交付须明确 `allowPartial` 和输出条件。取消父任务级联到所属子任务；回执接收不等于 Git 合并。

### 4.3 长期员工、群聊与移交（E1–E2）

Employee、Task、Thread、ProviderSession 分开建模，员工跨任务存在，会话可以停放／换新。群聊有持久消息、成员、负责人和关联任务；明确对象先用规则路由，模糊意图才调用模型。Mailbox、Assignment 和 Handoff 通过 commandId／revision／执行代次保证唯一 owner，正在执行或状态未知时不启动第二个写者。日常、群聊、Routine 和分支隔离上下文，所有新调用仍受原有限额约束。

### 4.4 后台图式工作流（E4、E6–E7）

采纳 OpenBot 的图与触发、Lancer 的自动子会话／人工阶段门、Goose Recipe。支持 cron／interval／once／webhook／消息触发、Agent／模型／工具／条件／审批／等待／输出节点；运行固定定义版本，有界循环、occurrence 去重、重叠和错过触发策略。平台沿用 Temporal；本机通过单写者后台宿主驱动 RelayCore，窗口关闭不等于后台退出。审批与未确认副作用都先持久化，等待时不调用模型。

---

## 5. Agent 执行平台（Dravion 内核）

### 5.1 组件

| 组件                 | 语言 | 职责                                                                          | 状态      |
| -------------------- | ---- | ----------------------------------------------------------------------------- | --------- |
| `packages/contracts` | TS   | zod 契约                                                                      | M1 已完成 |
| `packages/core`      | TS   | 状态机、审批策略合并                                                          | M1 已完成 |
| `apps/orchestrator`  | TS   | TaskWorkflow（M1 已完成）、AutomationWorkflow、Activities                     | 部分完成  |
| `apps/api`           | TS   | 任务 / 审批 / 模板 / Connection REST API；JWKS 验签；orchestration MCP 工具集 | M2+       |
| `apps/runtime-host`  | TS   | ACP 客户端；在沙箱里驱动 Agent；ACP 事件 → RunEvent                           | M2        |
| `apps/tool-gateway`  | TS   | MCP 路由、Run 鉴权、权限、预算、幂等、审计；审批与凭据注入在 M5               | M3        |
| `apps/pack-runner`   | TS   | 在无平台凭据的独立容器中启动 MCP 工具，按 session 回收进程                    | M3        |
| `packages/sandbox`   | TS   | SandboxProvider：Docker + gVisor / k8s agent-sandbox                          | M2        |

### 5.2 任务状态机与完成策略

以下图为**当前已实现的 v1／verified 路径**（`packages/core/src/task-state.ts`），E 扩展按 ADR-032 增加策略条件，未实现前不得把文档当成当前代码行为。

```text
created ─▶ queued ─▶ running ⇄ awaiting_approval
   │          │         │  ⇅
   │          │         │ awaiting_user_action
   │          │         ▼
   │          │     verifying ─▶ completed | partial | failed
   ▼          ▼          └─(重试)─▶ running
rejected   （任意非终态）─▶ cancelled
```

- 审批超时 → `failed`（`APPROVAL_EXPIRED`），被挂起的工具调用以 `expired` 释放，**不会默认通过**。
- 审批被拒 → 回到 `running`，Agent 收到拒绝结果后自行调整；拒绝本身不会让任务失败。
- 这些行为已经由 `apps/orchestrator/test/task-workflow.test.ts` 的 12 个场景测试覆盖。

E 目标策略：新普通员工对话／Routine 默认 `turn`，可靠轮次结束且无显式失败允许 `running → completed`；新委派分支默认 `receipt`，有效回执接受后允许同一迁移；旧任务及强制验收任务继续 `verified`。Routine 的业务失败由 `routine_report_failure` 归一为本域失败命令。执行、业务、回执、验收分别保存证据，运行异常、取消、超时和未知执行不会被正常 turn 结束覆盖。详细真值表与兼容规则见 E 文档 §6。

### 5.3 Run 生命周期

签发 Run 令牌（含工具预算的 Dravion JWT + new-api 短期令牌）→ 创建沙箱或领取设备租约 → 配置 Tool Gateway MCP → 原生／ACP 调用 → 流式事件落库 → 心跳／取消 → 收集产物及执行结束证据 → 确定 RunOutcome → 按冻结的完成策略归约（既有任务继续校验）→ 释放工具会话、记录用量并删除模型令牌。Pi 的 ACP 不接受 HTTP MCP 配置，适配器将地址与 Run JWT 写入沙箱内 `mcp.json`。

### 5.4 统一交付与工作区（E3、E5）

ArtifactManifest 记录归属、收件人、大小和 sha256；TurnCheckpoint 使用应用专属对象库关联 before／after 与 turn；Receipt 保存完整报告、短摘要和证据链接。原生工具事件、OpenCode 证据与 Lancer 快照归入同一投影，缺快照不拿当前 Diff 代替。工作树／分支隔离并行写，集成后验收；PR／CI 反馈按来源事件和 owner 去重，待审批会话不能被反馈注入。现有节点、群聊、Quick Look、终端和用量界面继续复用。

---

## 6. 能力平台（工具层）

### 6.1 Pack 清单（M3 实际契约）

```yaml
name: research
version: 0.1.0
egress: ['*'] # 只允许公开 HTTP(S)，私网始终拒绝
servers:
  - name: search
    transport: stdio
    scope: shared # 无状态工具可共享；浏览器使用 run
    command: mcp-searxng
    env:
      SEARXNG_URL: ${DRAVION_SEARXNG_URL}
tools:
  - { server: search, name: searxng_web_search, effect: read, approval: never }
  - { server: search, name: web_url_read, effect: read, approval: never, evidenceUrlArgument: url }
verifiers:
  - { kind: artifact, key: report.md }
  - { kind: citations, artifact: report.md, min: 2, requireInline: true }
```

`effect` 的取值：`read`（只读）/ `write`（修改外部状态）/ `execute`（执行不可信代码或驱动真实设备）。

上例展示搜索部分，完整清单见 `packs/research/pack.yaml`。校验规则自动应用，任务输入只能增加校验。引用验证成功访问证据和段落结构，不判断事实语义真假。

### 6.2 MVP Pack 列表

| Pack          | 复用                                             | 效果           | 验证的基座能力                            |
| ------------- | ------------------------------------------------ | -------------- | ----------------------------------------- |
| `research`    | Playwright MCP + 搜索 MCP                        | read           | 浏览器、证据、校验                        |
| `wechat-mp`   | wenyan-mcp（Apache-2.0）                         | write          | Connection、审批、定时                    |
| `xiaohongshu` | xiaohongshu-mcp / social-auto-upload（许可待核） | write          | 浏览器会话 Connection、实时画面登录、审批 |
| `rea`         | REA（MIT）                                       | read / execute | 强隔离、执行类审批、授权声明              |
| `code`        | 不需要 Pack：Codex / Claude Code 的 AgentProfile | write（仓库）  | ACP、订阅凭据                             |

### 6.3 Tool Gateway

`apps/tool-gateway` 基于官方 MCP SDK，承担路由、JWT 鉴权、Run 归属和状态校验、工具权限、原子调用预算、幂等与审计（ADR-005）。工具只在独立 runner 中执行，supergateway 桥接 stdio；浏览器按 Run 隔离并释放。带显式幂等键的调用可重放已保存结果，不重复执行或计费；无键调用逐次执行。

Agent 与 runner 均无直接公网出口；每个 Pack 有自己的 runner / 代理网络，Squid 从同一清单生成 ACL。`egress: []` 默认拒绝公网，指定域名则限制白名单，`["*"]` 放行公开 HTTP(S)。私网与 metadata 始终拒绝，实际连接和重定向也经过代理校验。

---

## 7. 身份、多租户与凭据

<a id="tavro-account-architecture"></a>

### Tavro 账号服务

2026-12-06 补齐单实例容器部署。生产配置在创建数据库前统一校验，服务器与部署预检共用同一解析入口；会话密钥约束与存储共用实现。HTTP 服务的启动和有界停止供生产入口与真实 HTTP 冒烟复用。`/readyz` 检查实际 SQLite 表，失败返回 503；身份提供方可用性仍需真实授权验收。Compose 将 SQLite 放在持久卷，容器以普通用户和只读根文件系统运行，仅发布宿主回环端口，由 HTTPS 代理接入。[部署操作说明](../cloud/deploy/auth/README.md)

账号服务采用模块化单体，和客户端放在同一仓库，由 Tavro 运营方独立部署。桌面设置页使用 React 和 TypeScript，Electron 主进程负责登录和会话。后端包 `@tavro-cloud/auth` 使用 JavaScript ES 模块、Node.js 24 和 Hono。一个 Node.js 进程通过 HTTPS 入口对外服务，并将 SQLite 数据库写在持久卷上。[桌面登录入口](../src/main/tavro-profiles/cloud-auth/profile-cloud-service.ts) · [后端启动入口](../cloud/apps/auth/src/server.mjs)

```mermaid
flowchart LR
    Desktop["桌面客户端"] -->|登录、续期、退出| Auth["Tavro 账号服务"]
    Host["远程执行主机"] -->|申请短码、领取授权码| Auth
    Browser["手机或系统浏览器"] -->|登录或批准主机| Auth
    Auth <-->|身份验证、组织成员| WorkOS["WorkOS AuthKit"]
    WorkOS <-->|GitHub 登录| GitHub["GitHub"]
    Auth -->|会话和短码状态| DB[("SQLite 持久卷")]
```

桌面打开系统浏览器，用户在 GitHub 授权名为 Tavro 的应用。WorkOS 完成身份核验后，浏览器返回 Tavro 的 `/auth/callback`。账号服务再把自己生成的一次性授权码送回桌面的本机回调。桌面用发起登录时保存的 PKCE 校验值换取 Tavro 会话。远程主机通过短码取得用户批准，再由主机领取授权码、兑换并保存会话。[浏览器和回调](../cloud/apps/auth/src/browser-sign-in.mjs) · [服务端会话接口](../cloud/apps/auth/src/app.mjs)

代码按数据归属组织。WorkOS 提供已验证的用户和组织成员关系。Tavro 在 SQLite 保存账号及成员资料的本地副本，并管理自己的会话和批准记录。

| 职责                                             | 源码入口                                                                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 接入 WorkOS，读取和管理组织成员、邀请            | [身份接入](../cloud/apps/auth/src/authkit.mjs) · [组织操作](../cloud/apps/auth/src/workos-organizations.mjs)        |
| 签发一次性码、轮换与撤销会话、保存短码状态       | [会话存储](../cloud/apps/auth/src/session-store.mjs) · [SQLite 表结构](../cloud/apps/auth/migrations/0001_auth.sql) |
| 为中继、连接器和唤醒服务签发各自的令牌           | [云服务令牌](../cloud/apps/auth/src/cloud-tokens.mjs)                                                               |
| 配置客户端使用的服务地址，在部署平台注入后端密钥 | [公开部署清单](../src/shared/product/tavro-cloud.json) · [部署说明](../cloud/apps/auth/README.md)                   |

桌面和远程主机共用一套会话规则。一次性码兑换和刷新令牌轮换在 SQLite 事务中完成，组织成员变更按组织在进程内排队。若扩到多个服务实例，会话数据和同一组织的写入顺序都需要在实例间共享。

本地已验证桌面回调、短码、续期与退出。发行版的认证地址 `authOrigin` 仍为空，真实 GitHub 账号验收依赖 Tavro 的 HTTPS 服务、WorkOS 环境和 GitHub OAuth App。[验收记录](reports/2026-12-02-tavro-github-sign-in.md)

### 7.1 身份流

下图记录历史 Dravion 管理平台的身份流程。

```text
用户 ─登录─▶ ①管理平台 ─签发 RS256 JWT（sub, tenant_id, workspace_ids, perms, exp=15min）
                 │
                 ├─ /.well-known/jwks.json ◀── Dravion API 验签（缓存公钥）
                 └─ 刷新令牌、吊销（Redis）
Dravion ─服务账号─▶ ②new-api 管理 API（M3：Run 令牌；工作区余额映射在 M4）
```

### 7.2 权限

| 层                      | 机制                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| 平台功能（菜单 / 按钮） | ① 的 RBAC 权限码，例如 `dravion:task:create`、`dravion:approval:decide`、`dravion:pack:install` |
| 数据范围                | 租户 → 工作区成员关系；Dravion 的 Postgres 表都带 `workspace_id` 并开启 RLS                     |
| 工具 / 写操作           | Tool Gateway 策略 + 审批（ADR-014）                                                             |
| 模型                    | new-api：服务账号额度、Run 令牌额度与模型白名单；工作区独立余额在 M4                            |

### 7.3 Agent 凭据三模式（结合 new-api 后的实现）

| 模式                 | 实现                                                                                                                     | 默认                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| `platform_key`       | Run 令牌 → new-api → 平台渠道                                                                                            | 开启                                      |
| `byo_api_key`        | 用户的 Key 在 new-api 中建成**该用户专属渠道 + 专属分组**；Run 令牌限定在该分组                                          | 开启                                      |
| `subscription_login` | new-api 订阅账号池：用户在工作台用设备码完成 OAuth 授权 → 建成**该用户专属渠道**；凭据只保存在 new-api，**不会进入沙箱** | **SaaS 默认关闭**；私有化由客户管理员开启 |

条款约束：

- Anthropic 不允许第三方产品提供 claude.ai 登录，也不允许中转其会话令牌（未获批准时）。所以 Claude 订阅在任何部署形态下都**不提供**；私有化客户如果自行接入，责任由客户承担。
- ChatGPT / Codex 订阅：OpenAI 的条款尚未核对，通常禁止共享账号和转售。所以只允许“本人订阅只给本人的任务使用”，**绝不跨用户共享账号**，SaaS 默认关闭。

---

## 8. 部署形态

当前首版范围按 R96／ADR-070 执行。下表区分已确认的新交付目标与保留的旧平台部署方式，实际可用组合只以阶段证据认定。

| 形态                         | 组成                                                                                                                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 本地首版（DSH1–DSH3／DSH5）  | 现有桌面前端、自有 DSH 派生底座与本地业务宿主；平台能力按需启用，数据迁移与发布待阶段验收                                         |
| 可选个人服务器（DSH4／DSH5） | 同一产品后台、工作区数据和按需云电脑；桌面安全配对。纯云任务可独立于本机运行的能力需实际断开本机验收                              |
| 开发 / 单机私有化            | 沿用 compose 各现有 profile；完整运行范围以阶段验收为准。E7 验证 admin＋API＋Temporal＋Gateway＋Mac 的 Pack／产物链路             |
| 既有本机独立使用             | macOS 原生桌面＋既有执行器；E4 增加可启用的用户级后台宿主，关闭窗口后可继续 Routine，退出后台按显式操作处理；迁移前仍由原宿主管理 |
| 团队／托管／集群（后续）     | 成员隔离、配额、运营与企业身份另行交付；保留 Helm 与 k8s 沙箱方向，不作为个人首版安装依赖                                         |

语言与运行时：Java（①）、Go（②）、TypeScript（③④）、按需 Python（部分 Pack）。各平台各自出镜像，部署时统一编排。

---

## 9. 数据存储

下表保留既有系统存储。DSH 个人版采用一个业务写入进程与 SQLite／文件，DSH 自有会话存储只管理执行上下文；具体迁移结构在 DSH0 样例验证后固定。远程工作区的知识可随工作区迁至选定宿主，本机原库不自动成为可写镜像；版本、修订、权限和恢复约束保持。

| 存储                              | 使用者                      | 内容                                                                                                       |
| --------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| MySQL                             | ②（`newapi` 库）；① 在 M4   | 模型令牌与用量；管理平台使用独立数据库                                                                     |
| PostgreSQL                        | ③（`dravion` 库）、Temporal | 任务投影、Run 事件、工具调用、审批、产物索引、归集用量；工作流历史                                         |
| Redis                             | ①、②                        | 会话、缓存                                                                                                 |
| SeaweedFS（S3）                   | ③④                          | 产物、证据（前缀 `ws/<id>/`）                                                                              |
| OpenBao                           | ③④                          | Connection 凭据（浏览器会话、公众号 AppSecret……）                                                          |
| 本机 SQLite／文件对象库（E 目标） | RelayCore 单写者宿主        | Employee、Channel、Mailbox、Workflow、命令回执、快照索引；旧元数据一次性兼容迁移，原日志／原生会话路径保留 |

---

## 10. 仓库与代码归属（单仓，源码复用优先）

按 `docs/development-guidelines.md`，复用的源码**全部拷贝进本仓库**再修改，来源登记在 `docs/source-provenance.md`。

```text
Dravion/
├── apps/ · packages/          # ③ Dravion 内核：自研胶水与不变量（TypeScript）
├── platforms/
│   ├── admin/                 # ① 统一管理平台 ← scaffold-master（MIT，Java + Vue）
│   ├── model-gateway/         # ② 模型网关 ← new-api DragonFly 分支（AGPL-3.0，独立服务）
│   └── desktop/               # 原生桌面＋RelayCore＋DravionKit；E 员工／群聊／工作流
├── packs/
│   └── rea/upstream/          # ④ REA 源码（MIT）；同目录放 pack.yaml 与 Dockerfile
├── third_party/               # 被 Dravion 代码 import 的复用库（按需）
├── infra/                     # compose / Helm
└── docs/
```

| 目录                      | 修改原则                                                                        |
| ------------------------- | ------------------------------------------------------------------------------- |
| `platforms/admin`         | 改造 A/B/C；同时遵守其 AGENTS.md、DESIGN.md                                     |
| `platforms/model-gateway` | 只能作为独立服务运行；代码片段不得流入 `apps/`、`packages/`；履行 AGPL 源码义务 |
| `packs/*/upstream`        | 先原样导入并单独提交，再修改                                                    |

## 11. 原 MVP 基线（3 个月）与 E 追加范围

本节保留原 MVP 与 E 的范围依据。2026-11-14 起，首版部署与运行时交付按 R96／ADR-070 和 DSH5 验收；旧 M8 的全量平台部署不再是个人首版的安装前提。已承诺的业务能力与原验收记录继续保留，未完成项在 DSH／FT 阶段映射或明确列为后续，不能由重构自动标记完成。

| 能力               | MVP                                                                                 | MVP 之后                                       |
| ------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------- |
| 管理平台／用户前端 | 管理平台改造 A/B/C；用户功能按 ADR-029 继续在原生桌面开发                           | 企业 SSO、SCIM                                 |
| 模型网关           | new-api 渠道、工作区额度、Run 令牌、用量回收；BYO Key                               | 订阅模式在 SaaS 开放（取决于条款）、平台套餐   |
| 执行内核           | 总 Agent + 专项 Agent + 自动化（定时 + 审批）                                       | 数字员工、图式工作流和更多适配能力已纳入 E1–E7 |
| 工具层             | Dravion Tool Gateway + Pack runner；research、wechat-mp、xiaohongshu、rea 四个 Pack | 视频、Pack 市场                                |
| 开发者平台         | 开放 API + OpenAPI 文档                                                             | SDK、Pack SDK、市场                            |
| 部署               | compose 单机                                                                        | Helm、k8s 沙箱                                 |

**E 全量采纳范围已确认：** R19–R29、SRC01–SRC09 均必须交付，按 E0–E8 的依赖与 AC01–AC26 验收推进。不是仅调研候选，也不把未实现的新能力计入 MVP 已完成项。原生桌面与既有平台功能的保留清单见 E 文档 K01–K08。

---

## 12. 风险

| 风险                                     | 应对                                                               |
| ---------------------------------------- | ------------------------------------------------------------------ |
| 三种后端语言（Java、Go、TS），一个人维护 | ①② 只做必要改造；新代码集中在 TS；每个平台独立镜像，各自有冒烟测试 |
| new-api 是 AGPL                          | 只通过网络服务调用，不链接；履行源码提供义务；在 decisions.md 记录 |
| 订阅账号池的条款风险                     | 每用户专属渠道，SaaS 默认关闭，Claude 订阅不提供                   |
| REA 分析恶意样本、执行不可信代码         | 最强隔离、禁止出网、execute 类工具必须审批、租户授权声明           |
| scaffold 的 JWT 改造影响已有登录         | 改造 B 写成独立的提交，补测试，保留 HMAC 平滑切换期                |
| 总 Agent 失控派发、成本爆炸              | 预算逐级划拨，嵌套深度 2，派发次数计入预算                         |
| 第三方 MCP 有额外工具或不完整错误语义    | 显式工具允许列表；清单声明来源参数和错误模式；真实调用验收         |

---

## 参考

- 本地：`~/codeproject/scaffold-master`（README、PROJECT_MAP、JwtService）、`~/codeproject/new-api`（README、router/api-router.go、model/subscription_account.go）、`~/codeproject/REA/rea`（README、server.json、LICENSE）
- ACP：https://agentclientprotocol.com ；AgentAPI：https://github.com/coder/agentapi
- agentgateway：https://agentgateway.dev/docs/about/introduction
- Steel Browser：https://steel.dev/blog/self-hosting-steel-browser
- wenyan-mcp：https://mcpservers.org/servers/caol64/wenyan-mcp ；xiaohongshu-mcp：https://ai-tldr.dev/tools/xiaohongshu-mcp/ ；social-auto-upload：https://github.com/dreammis/social-auto-upload
- Kubernetes Agent Sandbox：https://agent-sandbox.sigs.k8s.io
- Claude Code 法律与合规：https://code.claude.com/docs/en/legal-and-compliance
- Temporal：https://github.com/temporalio/temporal ；Pi：https://github.com/earendil-works/pi ；DeepSeek Harness：https://github.com/deepseek-ai/deepseek-harness
- Dify 许可：https://docs.dify.ai/policies/open-source ；n8n 许可讨论：https://community.n8n.io/t/n8n-as-a-saas-backend-how-much-does-the-license-allow/238586
- MinIO 状态：https://itsfoss.com/news/minio-moves-away-from-open-source/
