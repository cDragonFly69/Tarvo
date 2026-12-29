# 知识格式兼容与门禁修复

本批已修复知识格式兼容和资料查询意外写入，启动时的资料内容复制已改为异步。统一门禁随后暴露的本批格式、类型断言和生成物检查范围问题也已修复并重新冻结；整仓最终复验、完整知识兼容和三平台产品验收尚未完成。

## 做完了什么

旧生产实现固定到 Git `972794430564d141f0a714001d9f06db35613d0b`，使用它的真实存储、卡片解析、输入 schema 和旧库 importer，与当前 Rust 子进程双向读写。所有数据库、文件、Git 仓库和宿主目录均为临时合成数据。

验证脚本的历史源码入口已改为完整 `revision:path` Git 对象，并由 esbuild 的独立虚拟命名空间加载；缺失历史 import 明确失败，不回退当前源码。修复后重新执行 115 组对照通过，定向路径检查只识别到实际存在的当前 Rust 入口，没有新增规则豁免。

### 知识卡片与旧库兼容

YAML 本地标签和非特定标签保留旧实现的字符串语义。核心标量规则复用已安装的 ISC 许可 `yaml 2.9.1`：修复前导零整数、带引号及转义的显式整数，并阻止 Rust 将 `+0x1`、`0b1`、`!!float 1` 等旧版拒绝的修订值错误接受。

多字节块文本后的偏移错误已修复。底层 scanner 的全局 index 混入 UTF-8 字节数，不能直接用于字符偏移；现在按原文行列定位编辑，保留 literal/folded 多行标题及后续标签。未知扩展原文、个人记忆、来源和历史 before 原文继续保留；别名、重复键和损坏输入仍明确拒绝。

Unicode 输入限制按旧 Zod schema 的 code point 计数。1000 个 emoji 标题可双向保存，1001 个拒绝且持久状态不变；查询边界为 8000/8001 个，摘要继续保留原 UTF-16 截断规则。验证脚本已纠正“直接调用旧 store 代替生产 IPC 输入校验”的错误，没有降低生产校验。

两种旧库布局均验证中文、emoji、组合字符、反斜杠分隔、空格和 URL 特殊字符。越界路径、缺失文件、目录冒充文件、符号链接及来源校验和错误会拒绝；第二张卡失败时第一张也回滚，重复导入保持幂等，来源数据库哈希不变。NFC/NFD 是否等价按本机真实文件身份判断，不按视觉归一化推定。

### 异步文件访问和门禁根因

插件 manifest 复用有界异步读取，继续要求普通文件、最大 1 MiB，并保持内容哈希和新旧名称冲突拒绝。隐藏探测目录新增异步入口，Antigravity fetcher 已改用它；同步调用者保留原入口和相同目录安全校验。

DSH 本地检查、目录枚举和 chmod 改为异步，动态模块路径使用 file URL。错误只在明确不存在时转换为缺失，权限和其他 I/O 错误继续抛出。去掉 `Reflect.get` 读未知值，显式校验嵌套 manifest；登记 bundle 保留其他字段并备份原文。测试只操作临时假宿主，没有安装、修改或重启真实 Harness。

工作区注册、根目录探测和 Git marker 回退复用同一生成器决策树，异步执行器使用异步文件系统操作。原有同步 API 的读取集中在同步执行器，直接调用基线从原两个文件的 18 处缩至 4 处；对应调用链的 helper 基线同步缩小。真实文件验证还会阻止异步探测调用同步文件 API，覆盖同库别名、跨库符号链接、无效嵌套 marker 和缺失路径。

门禁超长参数按原选定范围分批执行。此前 12 份基线共 274 条旧路径迁移保持计数不增加。状态 Map、主机归属、进程封装、lazy Zod、样式入口和测试收集的修复已保留，没有放宽检查规则。

### 统一门禁后的六组修复

运行时 metadata 的两个生产读取者已接入现有异步入口，包括 Electron sidecar 启动轮询和 tavrod 旧锁回收。同步读取与仅测试使用的无条件删除入口已移除。只有文件不存在才读取旧名称，损坏 JSON 和文件 I/O 错误不能复活旧 token；退出时仍按 pid/runtimeId 判断归属，不把读取与删除改成存在 await 空隙的操作。

插件测试工具保留同步 `mockHost` 公共 API，每个候选 manifest 只读一次并用同一 Buffer 比较、解析。原实现吞掉新旧文件冲突、损坏和 I/O 错误后向父目录继续查找，会错误继承父插件能力；现在这些情况显式拒绝。独立 Node 中 8 项通过，用 HEAD 原源码重新构建会在冲突不变量上失败；发布用 ESM 已重新生成并检查一致。

启动目录专项另外复现了大小写不敏感卷的真实失败：`Tavro` 和 `tavro` 指向同一目录，却被当作两个数据源。现在按非零 inode 与 device 身份比较，不依赖名称小写或“必须是符号链接”的假设。原 16 项中 2 项失败，修后 16 项通过；两份真实独立数据的拒绝与来源保留仍受测试覆盖。

六组定向扫描复用原门禁分析器。metadata 的直接同步调用为 2（现有上限 3）、helper 为 2（上限 3）；插件测试工具分别为 1（上限 1）、4（上限 4）。这一批未改任何共享基线，也未重新跑全仓 gate。

### README、编译器和测试入口

README 本地链接检查通过：删除失效的 GIF source，保留现有图片；根 Orca 许可证按上游固定提交逐字恢复。协调聊天的统一 gate 已确认完整 React Compiler、oxlint 与五套类型检查通过；这些结果属于六组后续修改前的候选。其他本地化和拆分由协调聊天继续维护，本聊天没有覆盖它们。

鉴权测试补上 TypeScript loader 后实际执行 24 项通过，macOS 分发 runner 执行 7 项通过。Gemini 的回环监听限制经允许本地端口后复验 4 项通过。DSH 测试同类权限失败不再挂起：给监听 Promise 接入错误事件后会立即报告 EPERM；允许本地回环后两文件 29 项通过。

### 资料发现与初始化边界

原位置查询会复制旧 JSON、备份、导出和迁移标记，预检只取 profileId 也会写磁盘；真实临时目录已复现。现在位置查询只返回规范路径，SSH 预检与离线 hooks 在旧名称下直接读取，恢复列表也列出旧导出且拒绝同修订不同内容；查询不会为了兼容而创建新副本。

运行期云鉴权等调用的 `ensureActiveTavroProfile` 不再迁移资料内容。初始化改由 `initializeActiveTavroProfile` 显式完成，桌面、tavrod 和离线新资料入口已接入；索引的创建与 backup 修复语义仍保留，不能把身份入口说成完全没有文件 I/O。

恢复和已有资料的离线修改在维护锁内迁移。恢复入口在复制前验证真实、仍有效的维护所有者，规范路径校验保留；旧 JSON、export 和 backup 不删除，SQLite authority 与已完成迁移的旧源不会被再次采用。恢复测试两处旧路径期待已修正，另补真实旧导出恢复至规范主文件的验证。

第一批六文件 53 项专项通过，包含云登录并发提交、旧源保留、损坏索引与 backup、跨名称恢复证据、失效维护锁拒绝、显式初始化及恢复。其 Node/CLI 类型和 lint 已通过；后续异步化的最终证据见下一节，旧日志与指纹保留为历史快照。

### 资料内容复制异步化

桌面 ready foundation、tavrod 启动及离线 CLI 修改已经 await 资料准备。文件名迁移和根目录旧资料导入复用同一生成器决策；异步执行器使用真正的异步文件操作。主 JSON、五份 backup、两类 export 和浏览器资料继续保留旧源，已有目标必须字节一致，发布使用不覆盖目标的原子硬链接。

复制、权限和冲突失败会抛出，不写完成标记；并发创建的目标不会被覆盖，当前操作的临时文件会清理。初始化等待期间若活动 profile 被切换，会拒绝继续启动并保留新的索引选择。身份索引仍有同步读写，不能把资料复制异步化说成整个初始化无同步操作。

Windows ACL 最后一处间接同步调用也已修复：`grantDirAclAsync` 改用现有 `loadWindowsSecurityAsync`，不再借同步加载器执行 `realpathSync`。原生模块冷加载和 SID 查询仍属于既有加载器行为，本机没有 Windows 执行证据；不声明 Windows 启动完全零阻塞。

最终七文件 62 项专项通过，其中真实文件迁移和根资料导入在禁止全部 `node:fs` 同步导出的情况下成功，竞争目标和权限失败也得到验证。最终 lint、格式检查通过；Node/CLI 类型在最后 ACL 调用改动前通过，后者已复验 62 项及 lint，整合构建和全套类型由协调聊天统一执行。

### 网络与启动同步边界独立审查

网络设置同步预读有当前 pre-ready 调用时序依据：生产只从顶层 preflight 构造一次，设置 QUIC/DNS 开关后才进入 ready 初始化；运行期保存使用异步文件操作。读取同一 descriptor，拒绝非普通文件和超过 64 KiB 的内容。该范围可交由协调者按现有一次性启动规则审阅，没有修改基线。

其他三项 pre-ready 目录/HTTP1 读取也逐项复核并给出具体条件。资料复制已经异步化，不需要整模块 startup-only 例外；同步恢复适配器和旧源只读路径继续留在原模块接受扫描。完整依据及时间、大小、平台限制见下方独立审查记录。

### 统一门禁的定向收尾

协调者的整合候选已通过同步 fs、SQLite、helper、路径检查和五套类型，但还有 5/54 项失败。本聊天承担审计脚本、四份 YAML 证据格式、两处新增类型断言，以及插件测试生成物的三条类型感知诊断；其他单测与 WorkBuddy 修复由协调者处理。

审计脚本改为模板字符串和显式输出字段，实际执行通过。metadata 与迁移测试改用类型注解，读取及失败语义不变；两文件 10 项专项通过。四份 YAML 证据格式化前原字节已保存，使用 Decimal 解析后深层比较，JSON 值全部一致。

插件诊断的根因是 secondary scan 未继承根配置早已存在的精确生成物排除。secondary 配置位于 config 下，ignorePatterns 不能引用父目录；现在由扫描入口读取根配置中的同一条生成 bundle 规则，作为从仓库根解析的 CLI 参数使用。没有新增全局排除，也没有放宽手写源码规则。

合成前后对照证实：修前生成物和手写文件均报同类错误，修后手写文件仍报错；根配置移除该排除时，secondary 也随之取消。曾尝试的 Zod 构建转换已撤回，构建器、依赖和 bundle 与本批前逐字一致。最终普通 lint、casting、type-aware 和格式专项通过，发布 ESM 的 8 项加载与生成器一致性检查通过。

## 没做完什么

RUST-03 的 3.2 整体仍未完成。当前仅覆盖已保存的 55 种 YAML 输入和 30 组旧库路径案例；孤立 UTF-16、其余显式 tag/schema、特殊数值极端范围尚未穷尽。需要继续扩展固定旧实现对照；不需要用户重新确认实施方向。

Windows/Linux 实机文件语义、Claude/Codex/Antigravity 真实 MCP 客户端、远程/移动端和打包桌面验收尚未运行。本批只有 macOS arm64、本机真实子进程及合成库证据；跨平台和真实客户端需要对应隔离测试环境，不能用核心测试替代。

同步恢复适配器、旧源只读选择和启动失败后的恢复时间读取仍保留。最终定向快照中，迁移模块为 5 处直接同步调用、8 处 helper；active-location helper 为 2、recovery-command 为 40、恢复提示为 4，尚超过当时基线。根资料导入已为 0/0，profile-index helper 从 26 降至 20，低于原上限 21；没有靠移动到排除目录或提高基线消除诊断。

HTTP1 配置、packaged userData 和产品目录迁移仍有先于路径锁、加密身份及首个 session 的顺序约束。协调者正在按独立审查登记具体一次性边界并统一缩减基线；本聊天未改共享基线。恢复提示发生在 ready 初始化失败之后，不能误称 pre-ready，且不能据它给正常资料复制增加额度。

整仓最终门禁由协调聊天唯一复验。最新已完成的整合候选仍有 5/54 项失败，本轮分派项已定向修复，但不能据专项结果声称整仓全过。同步 fs/SQLite/helper 和五套类型已在该候选通过；完整桌面、真实客户端及三平台验收仍未执行。

状态 Map 和部分编译器修复已有类型/静态诊断依据，但本批没有完成自动合并状态机的完整执行验收，也没有启动可见应用。没有对本批 YAML 改动做性能基准。

## 证据

[验证清单与源码指纹](assets/2026-12-08-rust-knowledge-compatibility/verification.json)记录分支、HEAD、运行时哈希、平台、相关源码指纹及专项边界。证据保存在仓库内；临时 Cargo target 只作构建缓存，不作为交付证据。

最新门禁收尾见[冻结状态与命令](assets/2026-12-08-rust-knowledge-compatibility/gate-followup-status.md)、[10 项专项](assets/2026-12-08-rust-knowledge-compatibility/gate-followup-tests.txt)、[secondary 范围前后对照与零诊断](assets/2026-12-08-rust-knowledge-compatibility/gate-followup-secondary-scope-frozen.txt)、[YAML 值等价记录](assets/2026-12-08-rust-knowledge-compatibility/gate-followup-yaml-format.json)和[插件真实加载](assets/2026-12-08-rust-knowledge-compatibility/gate-followup-plugin-restored-smoke.txt)。[统一门禁 5/54 失败日志](assets/2026-12-08-rust-gate-repair/integrated-gate-sandbox.txt)是修复前候选，原失败保留。

| 验证                                                                                                                                                                                                                                                                                                                                                                                 | 结果                       | 证明范围                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- | -------------------------------------------------------------------- |
| [Rust 测试](assets/2026-12-08-rust-knowledge-compatibility/core-scalars-tests-final.txt)                                                                                                                                                                                                                                                                                             | 22 项通过                  | YAML、路径、CAS、事务、真实双连接快照、凭据与 UTF-16 摘要不变量      |
| [clippy](assets/2026-12-08-rust-knowledge-compatibility/core-scalars-clippy-final.txt)、[独立构建](assets/2026-12-08-rust-knowledge-compatibility/core-scalars-build-final.txt)                                                                                                                                                                                                      | 通过                       | 知识 crate 静态质量与开发运行时；不等于三平台打包                    |
| [Git 对象完整对照](assets/2026-12-08-rust-knowledge-compatibility/compatibility-git-objects/knowledge-equivalence.json)、[历史路径检查](assets/2026-12-08-rust-knowledge-compatibility/history-path-literals.txt)                                                                                                                                                                    | 115 组通过；无失效当前路径 | 55 种 YAML、30 组旧库路径及 30 组搜索/读取/双向写入与输入边界        |
| [固定 YAML 输出](assets/2026-12-08-rust-knowledge-compatibility/compatibility-final-2/yaml-baseline.json)、[路径输出](assets/2026-12-08-rust-knowledge-compatibility/compatibility-final-2/legacy-paths.json)                                                                                                                                                                        | 无差异                     | 保留字段、历史原文、macOS 文件身份和失败回滚                         |
| [目录与 fetcher](assets/2026-12-08-rust-knowledge-compatibility/probe-cwd-tests.txt)、[工作区探测](assets/2026-12-08-rust-knowledge-compatibility/repo-discovery-tests.txt)                                                                                                                                                                                                          | 8 项、3 项通过             | 真实临时文件、链接边界和异步入口                                     |
| [DSH 最终专项](assets/2026-12-08-rust-knowledge-compatibility/dsh-files-loopback-final.txt)、[类型感知 lint](assets/2026-12-08-rust-knowledge-compatibility/filesystem-final-lint-2.txt)                                                                                                                                                                                             | 29 项通过；lint 通过       | 合成宿主、manifest 保留/备份、下载哈希和失败边界                     |
| [门禁与插件](assets/2026-12-08-rust-knowledge-compatibility/gate-roots-tests.txt)                                                                                                                                                                                                                                                                                                    | 10 项通过                  | 参数分批与有界 manifest/hash                                         |
| [鉴权](assets/2026-12-08-rust-knowledge-compatibility/auth-runner-final.txt)、[分发 runner](assets/2026-12-08-rust-knowledge-compatibility/registered-node-runners.txt)、[Gemini](assets/2026-12-08-rust-knowledge-compatibility/gemini-loopback.txt)                                                                                                                                | 24、7、4 项通过            | 真实 runner 与本地回环；分发日志还保留首次鉴权 loader 失败           |
| [README](assets/2026-12-08-rust-knowledge-compatibility/readme-links-final.txt)、[React Compiler](assets/2026-12-08-rust-knowledge-compatibility/react-compiler-targeted.json)                                                                                                                                                                                                       | 通过                       | 本地链接；三个指定文件的编译诊断，不是全渲染器验收                   |
| [metadata 不变量](assets/2026-12-08-rust-knowledge-compatibility/runtime-metadata-tests.txt)、[运行时集成](assets/2026-12-08-rust-knowledge-compatibility/runtime-discovery-integration-local-sockets.txt)                                                                                                                                                                           | 6 项、12 项通过            | 旧名称发现、损坏拒绝、归属清理、锁回收、错误 token 拒绝              |
| [插件测试清单](assets/2026-12-08-rust-knowledge-compatibility/plugin-testing-manifest.txt)、[构建](assets/2026-12-08-rust-knowledge-compatibility/plugin-testing-build.txt)、[生成物一致性](assets/2026-12-08-rust-knowledge-compatibility/plugin-testing-bundle-check.txt)                                                                                                          | 8 项通过；构建与检查通过   | 真实 Node 加载发布 ESM，冲突/损坏/非对象/I/O 失败不会借用父 manifest |
| [启动目录与资料迁移](assets/2026-12-08-rust-knowledge-compatibility/startup-migration-tests-bigint.txt)                                                                                                                                                                                                                                                                              | 16 项通过                  | 本机真实目录身份、重复迁移、独立来源拒绝与资料保留                   |
| [六文件 sync-fs](assets/2026-12-08-rust-knowledge-compatibility/six-file-sync-counts.json)、[helper](assets/2026-12-08-rust-knowledge-compatibility/six-file-helper-counts.json)                                                                                                                                                                                                     | 2 组在原基线内；4 组仍失败 | 只检查指定六组及其依赖，未改共享基线                                 |
| [类型感知 lint](assets/2026-12-08-rust-knowledge-compatibility/runtime-discovery-lint-final.txt)、[目录 lint](assets/2026-12-08-rust-knowledge-compatibility/startup-identity-bigint-lint.txt)、[历史脚本 lint](assets/2026-12-08-rust-knowledge-compatibility/startup-identity-lint-final.txt)、[格式](assets/2026-12-08-rust-knowledge-compatibility/runtime-discovery-format.txt) | 通过                       | 本批新增源码；不是整仓 gate                                          |

[启动与资料边界](assets/2026-12-08-rust-knowledge-compatibility/startup-io-boundaries.md)列出保留同步入口的调用时机及异步复制的完整依赖链。[历史类型检查失败](assets/2026-12-08-rust-knowledge-compatibility/runtime-discovery-typecheck.txt)完整保留协作中间态；[协调统一 gate](assets/2026-12-08-rust-gate-repair/gate.txt)与[统一构建](assets/2026-12-08-rust-gate-repair/build-electron-vite.txt)属于此前候选。

资料迁移最终以[62 项专项](assets/2026-12-08-rust-knowledge-compatibility/profile-migration-async-acl-tests.txt)、[类型感知 lint](assets/2026-12-08-rust-knowledge-compatibility/profile-migration-async-acl-lint.txt)、[格式](assets/2026-12-08-rust-knowledge-compatibility/profile-migration-async-format-final.txt)及[最终定向计数](assets/2026-12-08-rust-knowledge-compatibility/profile-migration-async-counts-final.json)为准。[冻结记录](assets/2026-12-08-rust-knowledge-compatibility/profile-migration-freeze.md)说明同步余项，[20 份源码及 7 份依赖指纹](assets/2026-12-08-rust-knowledge-compatibility/profile-migration-async-freeze.json)和[差分](assets/2026-12-08-rust-knowledge-compatibility/profile-migration-async-changes.diff)保留可审阅版本。

[Node 类型](assets/2026-12-08-rust-knowledge-compatibility/profile-migration-async-types-node-final.txt)与[CLI 类型](assets/2026-12-08-rust-knowledge-compatibility/profile-migration-async-types-cli-final.txt)在最后 ACL 入口改动前通过；最终集成类型归协调者复验。[第一批 53 项](assets/2026-12-08-rust-knowledge-compatibility/profile-discovery-final-tests.txt)、[修前查询生成四个文件](assets/2026-12-08-rust-knowledge-compatibility/profile-discovery-before-test.txt)及[冻结源码的两个失败不变量](assets/2026-12-08-rust-knowledge-compatibility/profile-discovery-reverted-invariants-final.txt)继续保留，不改写成最终快照。

[旧恢复测试复验](assets/2026-12-08-rust-knowledge-compatibility/profile-recovery-frozen-tests-final.txt)明确记录冻结源码和旧测试被加载，两处旧名称期待仍失败。首次验证配置没有把替换插件传入 `extends: false` 的子工程，该次输出不能作为回退证明，已在验证清单标为无效；改正后的 final 日志逐条记录实际加载的 Frozen source，原输出没有覆盖。

[网络与启动同步边界独立审查](assets/2026-12-08-rust-knowledge-compatibility/pre-ready-io-review.md)记录调用图、64 KiB 限制及例外边界。生命周期依据已改为[本地 Electron 官方包声明摘录](assets/2026-12-08-rust-knowledge-compatibility/electron-ready-package-evidence.json)，在线抓取没有可用正文，不能当作已核验官方网页。该证据是源码审查，不是 Electron 实机启动验收。

新增的失败证据也保留：[目录迁移修前 2 项失败](assets/2026-12-08-rust-knowledge-compatibility/startup-migration-tests.txt)、[插件 HEAD 原源码不能拒绝冲突](assets/2026-12-08-rust-knowledge-compatibility/plugin-testing-before.txt)、[受限 socket 运行超时](assets/2026-12-08-rust-knowledge-compatibility/runtime-discovery-integration.txt)。socket 复验获准后 12 项通过，仍使用临时数据和 60 秒硬超时。

失败和纠正记录没有覆盖。[数值对照失败](assets/2026-12-08-rust-knowledge-compatibility/yaml-roundtrip-expanded/knowledge-equivalence.json)、[多行标题失败](assets/2026-12-08-rust-knowledge-compatibility/multiline-title-before.txt)、[完整对照的多行失败](assets/2026-12-08-rust-knowledge-compatibility/compatibility-final/knowledge-equivalence.json)、[DSH 超时](assets/2026-12-08-rust-knowledge-compatibility/dsh-files-final.txt)、[明确 EPERM](assets/2026-12-08-rust-knowledge-compatibility/dsh-provision-before-loopback.txt)可追溯修复前状态。

[全局同步 I/O 诊断](assets/2026-12-08-rust-knowledge-compatibility/sync-fs-current.txt)和[helper 诊断](assets/2026-12-08-rust-knowledge-compatibility/blocking-helper-current.txt)生成于最后一次基线缩小之前；工作区探测的已迁移/缩小行已处理，其他新阻塞调用未消失。[诊断清单](assets/2026-12-08-rust-knowledge-compatibility/remaining-gate-diagnostics.json)保留原计数，不能将其当作通过记录。

历史整仓失败在[第二批 gate](assets/2026-12-08-rust-knowledge-compatibility/gate-batch-2.txt)。此前 49 文件格式调整的原始字节和 JSON 值等价记录在[格式证据](assets/2026-12-08-rust-knowledge-compatibility/formatting-record.json)，不把格式化后的旧证据冒充最初输出。

## 用户怎么自己复核

在仓库根使用 Node 24、项目 pnpm，以及已缓存依赖的 Rust 工具链。下面命令只写临时构建目录和合成验证目录；回环测试需要允许监听 127.0.0.1。所有后端测试设 60 秒硬超时。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:/private/tmp/tavro-rust-toolchain/cargo/bin:$PATH"
export CARGO_HOME=/private/tmp/tavro-rust-toolchain/cargo
export RUSTUP_HOME=/private/tmp/tavro-rust-toolchain/rustup
export TAVRO_BACKGROUND_LAUNCH=1

timeout 60 cargo test --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-knowledge --target-dir /private/tmp/tavro-knowledge-compat-target
timeout 60 cargo clippy --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-knowledge --all-targets --target-dir /private/tmp/tavro-knowledge-compat-target -- -D warnings
timeout 900 cargo build --offline --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-rust --target-dir /private/tmp/tavro-knowledge-compat-target
timeout 60 node config/scripts/runtime-verification/rust-knowledge/verify-knowledge-compatibility.mjs /private/tmp/tavro-knowledge-compat-target/debug/tavro-rust /private/tmp/tavro-knowledge-recheck
timeout 60 pnpm exec vitest run --config config/vitest.config.ts src/main/git/repositories/discovery/repo-detection.test.ts src/main/dsh-purge/dsh-purge-gate.test.ts src/main/dsh-purge/dsh-purge-provision.test.ts --maxWorkers=2
timeout 60 pnpm test src/main/runtime/rpc/server/runtime-metadata.test.ts src/main/startup/profile-startup/migrate-legacy-user-data-directory.test.ts src/main/startup/profile-startup/ready-app-identity.test.ts src/main/persistence/profile-state/legacy-json/profile-state-legacy-path-migration.test.ts --maxWorkers=2
timeout 60 pnpm test src/main/tavrod/instance-lock/tavrod-stale-lock-reclaim.test.ts src/main/runtime/rpc/server/runtime-rpc-request-authorization.test.ts --maxWorkers=2
timeout 60 pnpm test src/main/persistence/profile-state/legacy-json/profile-state-migration-publication.test.ts src/main/persistence/profile-state/offline-access/profile-state-active-location.test.ts src/main/tavrod/profile-state/serve-profile-ssh-targets.test.ts src/main/tavro-profiles/profile-index-store.test.ts src/main/tavro-profiles/cloud-session/profile-cloud-session-commit.test.ts src/main/persistence/profile-state/legacy-json/profile-state-legacy-path-migration.test.ts src/cli/profiles/profile-state-recovery-admission.test.ts --maxWorkers=2
timeout 60 node config/scripts/plugin-build/declarative-runtime/build-plugin-declarative-runtime.mjs --check
timeout 60 node docs/reports/assets/2026-12-08-rust-knowledge-compatibility/plugin-testing-manifest-check.mjs
pnpm check:readme-local-links
```

临时工具链若已清理，先按项目工具链文档配置相同版本。最终整仓 `timeout 900 pnpm check:changed --base=HEAD --timeout=1` 由协调聊天执行，避免三个聊天并跑。分支保持 `tavro-main`，没有提交、推送、创建任务 worktree 或替换日常安装包。

资料定向计数可重复运行下面脚本，输出写到指定临时文件。冻结源码检查只替换测试加载的模块，不改工作树；它应以两个不变量失败结束，不能把预期失败当作当前源码回归。

```sh
timeout 60 node docs/reports/assets/2026-12-08-rust-knowledge-compatibility/profile-discovery-audit.mjs /private/tmp/tavro-profile-discovery-counts.json
timeout 60 pnpm exec vitest run --config docs/reports/assets/2026-12-08-rust-knowledge-compatibility/profile-discovery-frozen.config.mts src/main/tavrod/profile-state/serve-profile-ssh-targets.test.ts src/main/tavro-profiles/profile-index-store.test.ts --maxWorkers=2 -t 'discovers and reads|does not import legacy state while discovering profile identity'
```

## 参考

知识完成记录应由协调者登记到 [RUST-03 第 3 域](../milestones/RUST-03.md)。本聊天没有抢写共享 milestone、Cargo 清单/锁文件、CLI 入口或根来源登记；[共享文档建议](assets/2026-12-08-rust-knowledge-compatibility/shared-docs-suggestions.md)提供可直接采用的增补内容。

核心源码为 `native/tavro-rust/crates/tavro-knowledge/src/yaml_header.rs`、`card.rs`、`contract.rs`；来源与完整许可见 [crate 来源登记](../../native/tavro-rust/crates/tavro-knowledge/SOURCE_PROVENANCE.md)和 [YAML 原规则及哈希](assets/2026-12-08-rust-knowledge-compatibility/yaml-scalar-source.json)。读取快照的上批交付见[知识快照报告](2026-12-08-knowledge-snapshot-compatibility.md)。

Orca 许可证恢复自上游 `stablyai/orca@dc171e6797e40e66eca047dc355ec43eefae716c:LICENSE`，Git blob 为 `fbf46fc17dacb1f65e03e2b6290eb53ba94b149d`。完整 MIT 文本保存在根 `LICENSE.orca`，原 Lovecast Inc. 版权声明保留。
