# 共享文档增补建议

本文件供协调聊天合并。没有直接修改共享阶段清单、Cargo、CLI 或根来源登记，以下结论均有本批报告和同名 assets 证据。

## RUST-03 第 3 域

保留 3.2、3.3 未勾选。可以在 3.2 下增补一条已完成的专项记录：

“2026-12-08 完成核心 YAML 标量、Unicode 长度和 macOS 旧库路径专项。修复本地标签、前导零及显式数值解析差异，并修复多字节块文本后 scanner index 混合单位造成的偏移错误。固定旧生产 Git 972794430564d141f0a714001d9f06db35613d0b，115 组真实子进程对照通过，其中 YAML 55 种、两类旧库路径 30 组、搜索/读取/双向写入及 Unicode 输入边界 30 组。Rust 22 项测试、clippy 和独立开发运行时构建通过。没有接触真实用户数据库或替换安装包。孤立 UTF-16、其他 YAML schema、三平台和真实 MCP 客户端仍未完成。证据见 2026-12-08-rust-knowledge-compatibility.md。”

## 根 source-provenance

在 Rust 知识来源段补充：yaml 2.9.1 的 core int/float/bool/null 规则以 ISC 许可复用于 yaml_header.rs；保留完整 LICENSE.yaml。原规则、版本和 SHA-256 见本批 yaml-scalar-source.json，crate SOURCE_PROVENANCE.md 已登记。不新增 Cargo 依赖。

根 LICENSE.orca 从 stablyai/orca 固定提交 dc171e6797e40e66eca047dc355ec43eefae716c 的 LICENSE 恢复，Git blob fbf46fc17dacb1f65e03e2b6290eb53ba94b149d；完整 MIT 文本与 Lovecast Inc. 版权保留。

## 统一门禁说明

README 已通过，React Compiler 最后三个文件定向诊断通过，鉴权 24 项、macOS 分发 7 项、Gemini 4 项、DSH 29 项通过。工作区异步探测 3 项通过；直接同步文件调用从两个旧文件的 18 处集中为旧同步执行器的 4 处，并缩小对应 helper 基线。

统一候选 gate 已确认五套类型、完整 React Compiler、oxlint、README 通过，结果为 6/54 失败、253 单测通过/1 插件冲突失败；后者由协调聊天处理。这个结果早于本批六组修复，不能当作后续修改后的最终候选。

历史脚本已采用完整 Git revision:path 对象和 esbuild 虚拟命名空间，115 组对照再次通过，定向路径检查无失败。metadata 的两个生产读取者改成 async，删掉同步读取和仅测试使用的无条件删除；六项不变量和十二项集成通过。插件测试工具保留同步 API，每个候选只读一次，冲突/损坏/I/O 错误拒绝父目录 fallback；八项独立 Node 检查通过，HEAD 原码在同一冲突断言上失败，发布 ESM 已生成。

目录迁移专项另修复大小写不敏感卷的 Tavro/tavro 同一对象误判：按非零 inode 与 device 比较；修前 16 项中 2 项失败，修后 16 项通过。它仍是 pre-ready 同步入口，不能算同步门禁已过。

六组第一批的直接同步/helper 快照为 metadata 2/2、插件 testing 1/4，均在旧基线内；legacy migration 16/10、http1 profile 11/15、ready identity 1/1、product directory 22/9 当时失败。该计数已被后续资料异步化更新，不能当最终结果。详细调用顺序在 startup-io-boundaries.md；本批没有继续修改共享 baselines，请协调者统一 prune。

本聊天新增 tc:node 留有另两路改动中的 workspace hooks、图像 SQLite 测试、usage worker 类型错误，没有本批 metadata/插件/目录文件诊断。整仓最终类型与 gate 仍由协调者唯一复验，本聊天不重复跑全 gate。

## 后续资料发现修复与独立审查

2026-12-08 后续完成资料发现的写入副作用修复。`getActiveProfileStateLocation` 不迁移，兼容读取直接使用旧名称并保留新旧恢复证据；`ensureActiveTavroProfile` 不再复制资料，初始化由 `initializeActiveTavroProfile` 在桌面/tavrod/离线新资料入口显式执行。恢复列表只读，恢复操作在复制前校验真实维护锁，规范路径与旧源保留不变。

六文件 53 项专项、Node/CLI 类型和本批类型感知 lint 通过。恢复测试原有两处 orca 当前路径期待已更正，并新增真实旧导出恢复到 tavro 主文件、保留旧源的验证。原始失败和冻结源码回归证据见主报告；没有跑统一 gate、改 baseline、创建 worker 入口或修改本机安装包。

第一批资料发现快照中 profile-index 为 26/21、active-location 为 2/0、recovery-command 为 40/36、恢复提示为 4/3；后续异步化已把 profile-index helper 降到 20，根资料导入降为 0/0，详见下一节。active-location 直接调用已回到 2/2，临时 recovery-exports 拆分文件已删除。不要将编辑中 audit 的 3 次 direct 调用或已删文件当最终源码。

独立审查在 `pre-ready-io-review.md`：network-settings-store 四处 sync 可按明确的顶层 pre-ready 路径审阅，64 KiB 有限普通文件、同 descriptor、仅 ENOENT 默认、运行期 async save。ready userData、product directory 和 HTTP1 profile 有各自先于锁/session/Chromium开关的时序依据；资料复制在 async ready 入口仍不适用整模块例外。没有替协调者修改或提高基线。

## 最终资料异步化冻结

生产源码已冻结，可直接进入统一构建/gate；本聊天没有工具受阻，也不再扩大本批范围。`initializeActiveTavroProfile`、文件名迁移与根资料导入已 await 真正异步 I/O，复用同一迁移决策；显式恢复留同步核心，旧源、五份 backup/export、不覆盖发布与维护锁边界保留。

最终七文件 62 项通过，含禁止全部 node:fs Sync 导出的真实文件复制、竞争目标保留、权限失败、无临时残留和初始化期间 profile 切换拒绝。lint 与格式通过；Node/CLI 类型在最后 ACL 加载调用调整前通过，最终整合类型由 root 统一复验。未跑全 gate、未修改 baseline 或 worker 配置。

helper-v3 暴露的 grantDirAclAsync 间接 realpathSync 已修：使用已有 loadWindowsSecurityAsync。最终 migration direct/helper 为 5/8，root import 为 0/0，profile-index helper 为 20/21。active-location 2/0、recovery-command 40/36、恢复提示 4/3 为仍需审核的 helper 边界；只读与恢复不等于异步，恢复提示实际发生在 ready 失败后，不要登记为 pre-ready。

[冻结状态](profile-migration-freeze.md)、[最终源码与依赖指纹](profile-migration-async-freeze.json)、[最终计数](profile-migration-async-counts-final.json)和[差分](profile-migration-async-changes.diff)均已保存。旧 53 项快照和修前失败不覆盖。网络生命周期审查的证据已更正为本地 Electron 官方包声明，在线抓取无可用正文，不再声称网页已验证。

## 统一 gate 后的精确范围修复

本聊天分派的格式/lint/casting/插件生成物问题已修复并再次冻结。审计脚本实际执行、四份 JSON 值等价、10 项相关单测、普通 lint/casting/type-aware 与格式通过；完整 gate 仍由协调者执行。

生成物诊断采用协调者建议的范围根因修复。构建器、Zod 转换及 bundle 已恢复到本批前的确切字节；type-aware 配置也没有改动。`secondary-scan-directive-pattern.mjs` 读取根配置已有的 `resources/plugins/declarative/*.mjs`，`check-changed-code-quality.mjs` 仅对显式 secondary config 传入对应 CLI ignore 参数，从仓库根解析，不排除其他手写源码。

配置内直接加路径会相对 config 目录解析，加 `..` 又被 oxlint 拒绝，故采用 CLI 范围传递。真实 oxlint 前后对照证明手写源码的相同错误仍可检出；根规则删除后 secondary 规则也消失。相关手写源码和实际生成物一起参与定向检查，casting/type-aware 零诊断；普通 lint、8 项发布 ESM 加载、生成器 `--check` 通过。

最终证据与命令在 [gate-followup-status.md](gate-followup-status.md)。已撤回的 Zod 转换只留非执行的 .txt 证据和中间日志，不是交付源码，无需新增来源登记。最新指纹在 verification.json 的 gateFollowup；历史迁移冻结清单不覆盖，本轮只调整其测试类型声明，没有改变迁移生产行为。
