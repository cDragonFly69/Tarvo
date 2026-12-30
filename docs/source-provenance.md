# 源码来源登记

## 2026-12-30 Kettu 风格更新日志弹窗与轻提示

只读参考 [Kettu](https://github.com/KettuAI/Kettu)（AGPL-3.0）的更新通知与发布说明界面架构：更新后改用右下角单行非阻塞轻提示胶囊替代左下角大卡片，点击「查看更新」或从菜单打开时呈现居中宽幅编辑风更新日志弹窗，包含版本分段切换条、本次重点浅色卡片、滚动上下渐隐遮罩、三色圆点分类（新增 / 优化 / 修复）及左侧模块图标与右侧双栏分组列表。所有组件、分类解析器与样式均为 Tavro 自行实现，未拷入上游源码或资源。

## 2026-12-30 左侧栏用量页与账号/API 渠道筛选

只读参考 [Kettu](https://github.com/KettuAI/Kettu)（AGPL-3.0）用量页的视觉信息架构与交互规范：左栏 Tbots 下方独立「用量」导航入口、顶部双卡「用量统计 / 套餐额度」切换、吸顶筛选栏、四联 KPI 卡片（含 30 日微柱与 Token 构成条）、堆叠趋势图、环形明细下钻、53 周活动热力图、24 小时活跃时段图及套餐额度进度条。所有组件与样式代码为 Tavro 自行实现，直接复用仓内既有 `useUsageOverviewData`、`useTokenUsageBreakdownData`、`buildUsageBillingBreakdown`、`rateLimitsToUsageLimitGroups`、`UsageLogPane` 与 `SkillUsageStatsPane`，未拷入上游源码或资源。

## 2026-12-30 审批条与新对话

只读参考 [Kettu](https://github.com/KettuAI/Kettu)（AGPL-3.0）的交互行为：左栏底部审批条、空白新对话。代码为 Tavro 自行实现，未拷入上游源码或资源。

## 2026-12-21 聊天阅读与侧栏配色

只读对照 [T3 Code 主分支快照](https://github.com/pingdotgg/t3code/tree/02b153c6c44999ff9090b3e8dc7fae4560b01032/apps/web/src)（MIT）的 `index.css`、`ChatMarkdown.tsx`、`chat/MarkdownFileLink.tsx` 和 `chat/TimelineOverlays.tsx`。复用 Tavro 的文件路由、语言图标和滚动时间线，配色按本次需求调整。未引入上游源码或依赖。

## 2026-12-21 Antigravity 统一登录

按 [Orca f871d5f](https://github.com/stablyai/orca/tree/f871d5f48e54d892ceb181107a8b4caaba88d36f/src/main/antigravity) 的 native-credential-slot、native-credential-codec、native-file-credentials、antigravity-chat-sign-in 和 antigravity-sign-in-failure 适配统一登录标记、凭据选择、令牌过期时间和旧版 CLI 兼容。保留 Tavro 的账号仓库、代理和 Rust 投影。[MIT 许可](../LICENSE.orca)。

## 2026-12-20 DeepSeek 活动摘要

预览直接使用 [Tianshu-harness 的 activity-status.ts](https://github.com/Primordial-Order/Tianshu-harness/blob/2d0b22e0b3554686e1e4131f8bdc568ef768e060/src/tui/activity-status.ts) 的开始和完成逻辑。桌面端在 `DeepSeekActivity.tsx` 中适配其 `formatActivitySummary` 的活动与结束时间分支，沿用 Tavro 的可见性计时、耗时格式和本地化。三瓣 SVG 按用户截图绘制。许可见 [Apache 2.0](../resources/licenses/tianshu-harness/LICENSE)。

## 2026-12-17 聊天排版对齐 T3 Code 与 Orca

对照 T3 Code `92101d640217c40f0f7f32e76836700deb173ac5`（MIT）的 `apps/web/src/index.css`、`apps/web/src/components/ChatMarkdown.tsx`、`apps/web/src/components/chat/WorkLog.tsx` 与 `TimelineWorkGroupRows.tsx`，以及 Orca `7803a6c4e23f815aa872e7a849497baf8b45993c`（MIT）的 `native-chat-appearance.css`、`native-chat-markdown.css` 和 `NativeChatTurnActivityLine.tsx`，复用 14px `text-sm` 正文、行内代码相对句子缩放、单字重活动流摘要与配色体系；按主人审阅的方案 B 进一步采用 SF Pro Text / PingFang SC 精工无衬线栈、14/13/12.5/12px 紧凑阶梯、0.88em 行内代码与暖炭黑前景，适配至 `src/renderer/src/assets/main.css`、`native-chat-appearance.css`、`native-chat-markdown.css` 及聊天活动流组件。两份上游许可沿用仓内 `resources/licenses/t3-code/LICENSE` 与既有 Orca 声明；完整来源与改动范围见[交付报告](reports/2026-12-17-chat-typography-t3code-orca-reuse.md)。

## 2026-12-17 TCode 编辑器与数据库

按 R13、R97 从 [OpenIDEA](https://github.com/l0ng-ai/openidea/tree/145c8ad502fd000beb8b3e57deabdd70e1d60e24) 的 Apache-2.0 快照复用源码。编辑器使用 `editor/core/cm` 下的 highlight、inlineBg、indentGuides、spaceWidth、lineInset 和 rainbowBrackets，调整行内边距、类型与主题变量。数据库从 Grid、model、resultView、cellPreview 提取排序、预览、对齐与复制逻辑，放在 `src/renderer/src/vendor/openidea/features/database`。共享 SQL 词法、方言大小写处理及只读判断来自 `features/database/sql`，放在 `src/shared/vendor/openidea`，已适配 Tavro 的驱动类型。

上游 LICENSE 与旧副本一致。保留 [NOTICE](../src/renderer/src/vendor/openidea/NOTICE) 和 [第三方许可](../src/renderer/src/vendor/openidea/THIRD_PARTY_LICENSES.md) 原文并追加修改与依赖说明。新增 CodeMirror Merge、Lezer Common、pg、mysql2 均为 MIT。未引入外部仓库或 Tauri 运行时。验证和未覆盖范围见[交付报告](reports/2026-12-17-tcode-openidea-1to1-deep-parity.md)。

## 2026-12-16 聊天工作日志

T3 Code 92101d640217c40f0f7f32e76836700deb173ac5 的 WorkLog、TimelineRowParts 和 index.css 适配至 Tavro 工作日志行与文字微光。Orca 7803a6c4e23f815aa872e7a849497baf8b45993c 的流式槽位判定和补丁解析复用至对应文件。两者均为 MIT，原许可、文件和修改范围见[报告](reports/2026-12-16-timeline-t3code-orca-and-antigravity-classic.md)。

## 2026-12-16 会话思考动画

按用户提供的 Tavro-Motion-Code.html（SHA-256 为 `2224c3fa6a2ccab2840e7350e72f736598856fab209bbc74d924b7bd61d01469`）移植四组 Canvas 绘制公式，接入现有会话状态和模型品牌解析。未引入外部依赖、视频或帧素材。见[报告](reports/2026-12-16-xhs-120fps-ai-thinking-animations.md)。

## 2026-12-08 Codex 配置主线程隔离

复用同仓 Codex trust worker、WorkerThreadRequestQueue、配置 mutation queue、文件观察和原 CAS／原子发布；同步镜像、设置回写与账号 OAuth 算法保持在同一核心，WSL 复用原 guest helper。没有导入外部源码、新增依赖或另建配置权威，原许可保留。

旧源码及补充入口／基线在 [Codex 配置报告](reports/2026-12-08-codex-config-off-main.md)的 assets 冻结。对照程序实际加载其中 35 份源码，完整输出与构建 worker 比较；夹具、标记与网址均为合成数据。读取屏障只暂停真实读取，不模拟业务读写结果；完整差分、来源哈希和初始失败均保留。

## 2026-12-08 SQLite 主线程隔离

复用同仓 WorkerThreadRequestQueue、UsageScanRequestScheduler、foreign SQLite reader、SyncDatabase、withProfileStateWriteTransaction、SecretStore 与既有退出期限；不新建调度权威，不复制密钥存储或使用 Promise 包装主线程同步 SQL。Antigravity 解析／定价与 CC Switch 路由保持原算法，图片回执与翻译配置保持原数据库格式。

未导入外部源码或增加依赖，仓库与原模块许可保留。104 份初始源码及哈希、退出入口的 Git HEAD 补充基线、失效基线删除前快照与最终差分见 [SQLite 报告](reports/2026-12-08-sqlite-off-main.md)及其 assets。全部验证采用临时合成数据库／凭据，不含真实用户数据；本机既有 worker 与事务实现是此次复用来源。

## 2026-12-08 Rust 迁移整仓门禁修复

本轮按职责拆分既有网络启动、侧栏、会话提示和用量组件，复用仓内 `window-visibility-interval.ts`、`base64-bytes.ts`、翻译提取与响应式翻译 codemod。没有引入外部源码或新依赖，也没有复制价格、子进程生命周期或可见性调度规则。

后续门禁修复复用同仓 `resolveCliCommandAsync`、`withCliRuntimeOnPathAsync`、`runKeyedSerializedOperation`、`stageCredentialFile`、CC Switch reader worker 和原有有界读取器；WSL 两种入口共享同一查找规则，工作区与网络审计只替换真实文件等待。插件旧新最低版本冲突、云组织切换和账号取消保持原不变量。补充修改前源码与差分进入报告的 `additional-baseline-sources`，不包含真实账号、设置或凭据。

用量图表几何、明细和标记继续保留 T3 Code 固定提交及 MIT 来源标注；宠物保持 obsidian-prism 原来源。本轮图表拆分前后完整输出、可见性生命周期和组件截图使用合成数据。修改前源码、修改清单和失败修复过程见[门禁报告](reports/2026-12-08-rust-gate-repair.md)及同名证据目录。

## 2026-12-08 Claude 跨文件与报表聚合迁入 Rust

同日性能优化复用同仓聚合器、Buffer/DataView、Rust 标准 I/O 和既有进程生命周期；二进制编解码由已冻结字段契约推导，没有新增依赖或导入远端源码。借用已有聚合规则处理精确 token 和排序，未保留 TS 数值聚合 fallback。上一批 26 份源码原样冻结，补充三份既有行模型/生命周期来源及四个新模块，形成 33 份最终源码与可反向验证差分；补充来源与前阶段哈希核对见 [性能报告](reports/2026-12-08-claude-rollup-performance.md)及其 assets。Apache-2.0 和原有依赖许可证保持，所有夹具均为合成数据。

本轮复用同仓 `claude_rollups.rs`、旧 `usage-aggregation.ts`、范围过滤/小时桶和 `UsageSnapshotCache`；扩展现有 `createRustUsageProcess` 调用，没有复制进程管理、价格或缓存权威。新输入/输出 tuple 适配器由本仓数据结构直接推导，无外部源码及新依赖。21 份迁移前依赖与受影响入口已冻结在 [2.5b.1 基线](reports/assets/2026-12-08-claude-rust-rollups/baseline.json) 对应的源码目录；14 组合并及 4 组查询完整期望来自冻结生产实现，未根据新结果修改期望。

Apache-2.0 及已有依赖许可保持。小时桶计算抽取自既有 `usage-event-window.ts`，沿用其 T3 Code 来源标注。基准、测试全部使用合成数据，不读取真实用户用量；本轮没有抓取或导入远端源码。原始失败、协议缩小过程和纯累计量回退见 [交付报告](reports/2026-12-08-claude-rust-rollups.md)。

## 2026-12-08 Pi 历史活动分支迁入 Rust

同日恢复边界修复复用原 `transcript-stream-lines.ts` 分行器，并参考仓内 `jsonl-line-offsets.ts` 的原字节计数语义；解码和大小限制保持原入口。没有导入外部代码或新增依赖，原许可保留；修改前源码、损坏字节回归及独立基准见 [4.3a 报告](reports/2026-12-08-rust-history-byte-integrity.md)。

移植本仓 `journal-pi-active-branch.ts` 的临时 SQLite 索引、父链遍历与压缩选择规则，继续使用原 OMP/Pi 内容解码、来源校验和 journal 持久身份。迁移前四份源码与 SHA-256 保存在 [基线目录](reports/assets/2026-12-08-rust-pi-history/baseline-sources/) 和 [指纹](reports/assets/2026-12-08-rust-pi-history/baseline-sha256.json)。生产删除旧 TS 索引算法，不保留双实现开关。

新 `tavro-history` crate 复用工作区已锁定的 `rusqlite 0.37.0`、`serde`、`serde_json` 和 `thiserror`；没有引入新依赖版本或外部源码。借用字段与原始 JSON 的处理参考仓内用量解析器；JavaScript 孤立 UTF-16 经原 SQLite 字符串绑定后的语义，用已安装 serde_json 的 `deserialize_bytes` API 和冻结旧输出验证。公共 GitHub 搜索未取得可用结果，未声称核实远端 Pi 格式。工作区 Apache-2.0 及原依赖许可证继续保留，证据全部使用合成记录。

## 2026-12-08 Claude 文件聚合与增量投影迁入 Rust

移植本仓 `transcript-usage-projection.ts`、`transcript-token-checkpoint.ts` 与 `usage-aggregation.ts` 的文件投影规则，复用已锁定 ICU 排序器、选择字段解析器、JSONL 文件快照及共享子进程生命周期。基于 `4a2272d478fb2c17203dcc7d359fdafb8f7e33ea` 加本聊天 2.1–2.5a 改动，39 份宿主依赖源码及摘要保存在 [基线目录](reports/assets/2026-12-08-claude-rust-projection/baseline-sources/) 和 `baseline.json`。

新增 `claude_projection*.rs`、`claude_rollups.rs` 保留工作区 Apache-2.0 许可；没有新增依赖版本或外部源码。`serde_json` 启用已有 `float_roundtrip` 特性，固定结果验证增量状态中的小数 token 不发生额外舍入。价格/别名/模型阈值仍使用原 `claude-model-pricing.ts`，未复制价格表。本机搜索复用仓内实现；公共 GitHub/serde_json 页面查询未返回可用内容，没有把外部搜索结果当作验证依据。所有夹具、基准和证据仅含合成数据。

## 2026-12-08 Claude 原始记录与流式去重迁入 Rust

移植本仓 `src/main/claude-usage/transcript-record-parser.ts` 的解析、五类 token 最大值和首次元数据规则，原解析器、投影、检查点与聚合源码保存在 [基线目录](reports/assets/2026-12-08-claude-rust-parser/baseline-sources/)。基于 `4a2272d478fb2c17203dcc7d359fdafb8f7e33ea` 加本聊天 2.1–2.4 的既有改动；生产删除旧原始解析与无调用入口，复用原归属、价格表、快照和增量投影。

`claude_record.rs`、`claude_record_input.rs`、`claude_json.rs` 保留 Apache-2.0 许可，沿用已锁定的 `serde_json`、`memchr` 与仓内借用字段名实现，无新依赖版本。通用子进程管理从现有用量桥接抽出，原始字节读取复用相同文件句柄和校验。检索本机及 GitHub 未找到适合替代本仓语义的新增实现，未复制外部源码。样本与基准全部合成，不读取或保存用户会话、凭据和数据库。

## 2026-12-08 OpenCode 用量 SQLite 读取迁入 Rust

移植本仓 `src/main/opencode-usage/` 的 schema 查询、行解析、会话累计量和小时明细合并规则，复用现有 Rust 聚合与有界子进程通道。迁移前五份源码保存在 [基线目录](reports/assets/2026-12-08-opencode-rust-sqlite/baseline-sources/)，基于 `4a2272d478fb2c17203dcc7d359fdafb8f7e33ea` 加本聊天既有流式改动。新模块位于 `native/tavro-rust/crates/tavro-usage/src/opencode_*.rs`，旧生产 TS 查询/解析器已删除。

本机源码检索命中仓内实现；GitHub 定向检索未取得可复用结果，没有导入外部源码。直接复用知识模块已锁定的 `rusqlite 0.37.0`（MIT，A 类，来源 rusqlite/rusqlite），启用相同 `bundled` 特性，没有新增包版本。工作区 Apache-2.0、依赖许可与 NOTICE 继续保留。仅保存合成 SQL、固定输出和验证证据，不复制用户数据库、日志或凭据。

## 2026-12-08 Muse 原始用量解析迁入 Rust

移植本仓 `src/main/muse-usage/muse-usage-record-parser.ts` 与 `src/shared/agent-hook-listener/providers/muse/muse-session-log.ts` 的既有规则，复用 2.2 的借用 JSON 字段、有界原始读取、子进程生命周期和聚合器；批次协议归一到 `raw_record_input.rs`。基于 `4a2272d478fb2c17203dcc7d359fdafb8f7e33ea` 加本聊天 2.1/2.2 的未提交工作，迁移前解析器/扫描器保存在 [基线目录](reports/assets/2026-12-08-muse-rust-parser/baseline-sources/)。

`muse_record.rs`、`provider_record.rs` 与协议胶水沿用原来源声明及 Rust 工作区 Apache-2.0 许可。没有复制新外部源码或增加依赖；仍使用已锁定的 `serde_json`、`chrono` 与 `memchr`。固定样本和全部性能输入均由脚本合成，不含用户日志、数据库或凭据；来源、兼容边界和验证见 [Muse 报告](reports/2026-12-08-muse-rust-parser.md)。

## 2026-12-08 Codex 原始用量解析迁入 Rust

本轮移植本仓库 `src/main/codex-usage/codex-usage-record-parser.ts`、`codex-usage-token-delta.ts` 的规则，复用现有 `tavro-usage` 有界 JSONL reader、聚合器、`@tavro/process-host`、文件快照与检查点。基于 `4a2272d478fb2c17203dcc7d359fdafb8f7e33ea` 加本聊天上一轮未提交的管道/去重修复；迁移前的解析器与读取器保存在报告同目录的 `baseline-sources/*.ts.txt` 中。

移植代码放入 `native/tavro-rust/crates/tavro-usage/src/codex_*.rs`，沿用仓库及 Rust 工作区的 Apache-2.0 许可。检索本机既有实现并尝试 GitHub 定向搜索，未复制外部代码。`serde_json/raw_value` 已由知识模块使用；将锁文件中既有 `memchr 2.8.4`（Unlicense OR MIT，A 类，来源 BurntSushi/memchr）增加为用量 crate 的直接依赖，复用有界 JSONL 分行，不改变包版本或另抄实现。只保存合成日志及测试/测量证据，没有复制真实会话、账号、数据库或环境配置。验证与测量见 [报告](reports/2026-12-08-codex-rust-parser.md)。

## 2026-12-08 Rust 运行边界与用量流式扫描

本轮在主仓库现有代码上重构，未新增第三方依赖或复制外部源码。复用 `src/packages/process-host/` 的跨平台进程启动、`src/main/text-generation/prompts/source-control-prompt-producer.ts` 的排空/退出处理思路，以及 `config/scripts/performance/measurement/` 的交替顺序和样本汇总。生产解析、SQL 和去重规则均沿用原 Tavro 实现。

变更位于 `src/main/usage/rollups/rust-usage-aggregation.ts`、三类用量扫描器和知识运行时适配器。测量脚本从固定 Git 基线读取旧桥接代码，双方调用同一个 Rust 二进制并比较完整输出哈希；输入为合成事件，不包含用户日志、凭据或数据库。基线、源码哈希、命令和原始样本见 [本轮报告](reports/2026-12-08-rust-runtime-streaming.md)。

<a id="agent-addons-20261207"></a>

## 2026-12-07 agy-fast 工具与 Gemini 前端设计技能

先核查本机既有安装，再查上游。agy-fast 使用 [INK-Q/agy-fast](https://github.com/INK-Q/agy-fast) MIT 发行包 `0.3.4` 的公开 MCP 命令，npm integrity 为 `sha512-ErNYK1L4GDnK5pwOLezDmcrefMDw+DHpz3MR5+0DKPKWqwIacS2uwLoKfD+ifAg3ecLO7cxy1T7tCf2UO9gqRg==`。本仓库只新增工具目录配置，不复制其源代码、AGY hooks 或注入器。

gemini-frontend-design 原文来自 [google-gemini/demolab](https://github.com/google-gemini/demolab/tree/6a5e364114af46a31afd64f833a41e3d83271da6)，固定提交 `6a5e364114af46a31afd64f833a41e3d83271da6`，保存在 `skills/gemini-frontend-design/SKILL.md`，SHA-256 `ddb259be8994bd83beaac0c70eaa0d199175c4b54e4200bed5b82c0ec1614e23`，与本机既有副本相同，未改正文。Apache-2.0 原文与来源保留在 [许可证目录](../resources/licenses/gemini-demolab/)。随包清单由现有脚本生成，安装和会话投递复用 Tavro 原逻辑，见[报告](reports/2026-12-07-agent-addons.md)。

<a id="obsidian-prism-mascot-caret-and-dm-sans-20261207"></a>

## 2026-12-07 Obsidian Prism 像素伙伴引擎、平滑光标与 DM Sans 字体

按用户 2026-12-07 已取得作者许可的明确授权声明，自本机源码 `/Users/dragonfly/.local/share/antigravity-topic-plugins/obsidian-prism/`（上游 `RMvdesi/obsidian-prism@1.0.9-beta.6`，原许可 `GPL-3.0-only`）直接引入像素伙伴与平滑光标模块，保留上游 `LICENSE` 与 `NOTICE` 于 `src/renderer/src/vendor/obsidian-prism/`：

- `dual-mascot-rig.js`：原样拷贝至 `src/renderer/src/vendor/obsidian-prism/dual-mascot-rig.js`，由 `NativeChatComposerMascot.tsx` 与 `native-chat-composer-mascot.css` 挂载至聊天输入框顶部，接入 agent 阵营、流式工作态、打字书写、提问卡片 `?` 反应及右键预设切换。
- `smooth-caret.js`：拷贝至 `src/renderer/src/vendor/obsidian-prism/smooth-caret.js`（仅扩展编辑器选择器以匹配 `[data-native-chat-prompt-editor="true"]`），由 `NativeChatSmoothCaret.tsx` 挂载至 TipTap/ProseMirror 聊天输入框。
- `DM Sans` 可变字体：自 Google Fonts 官方拉取 `DMSans-Variable-Latin.woff2`、`DMSans-Variable-LatinExt.woff2` 与 `DMSans-OFL.txt`（SIL OFL 1.1，A 类），保存在 `src/renderer/src/assets/fonts/` 并设为默认界面字体。

<a id="t3-usage-antigravity-sync-20261207"></a>

## 2026-12-07 T3 最新用量读取器、Antigravity 数据源对齐与日志来源

自 GitHub 拉取 `pingdotgg/t3code@734ca3feeb356a3525439d52c8890bd5cee7f3b7`（MIT，A 类，Copyright 2026 T3 Tools Inc.，许可证保留在 `resources/licenses/t3-code/LICENSE`），同步了 Antigravity 本地会话数据库解析器、配额采集约定与小时明细标签逻辑。

- `apps/server/src/provider/Drivers/antigravityUsageReader.ts` 与 `AntigravityUsage.ts`：拆分为 `src/main/antigravity-usage/antigravity-model-ids.ts`、`antigravity-protobuf-usage.ts`、`antigravity-usage-cache.ts`、`antigravity-database-reader.ts`、`antigravity-usage-dedupe.ts` 与 `antigravity-usage-reader.ts`；去除 Effect 包装后保留原 protobuf 解码、模型 ID 映射、跨目录并查集去重和 `usage-antigravity-cache-v1.json` 持久化缓存。
- `apps/server/src/provider/antigravityUsageLimits.ts`：同步至 `src/main/rate-limits/providers/antigravity/antigravity-usage-fetcher.ts`（`agy >= 1.5.22` 改用 `agy usage --json`）与 `antigravity-usage-response.ts`（过滤未启用桶的 Unix 纪元 `0` 重置时间）。
- `apps/web/src/components/usage/usageBreakdown.ts`：同步 `breakdownHourLabel` 至 `src/renderer/src/components/stats/t3-code/usage-breakdown.ts` 并在 `UsageOverviewView.tsx` 接入。
- 未复制任何凭据、用户历史或数据库；交付报告见 [2026-12-07-t3-usage-antigravity-sync.md](reports/2026-12-07-t3-usage-antigravity-sync.md)。

## 2026-12-06 光学聊天与原创主题

本轮仅参考 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) 的光学界面方向，未复制 GPL 源码、CSS、图片或注入器。四款配色与 PNG 背景独立生成，MIT 许可及参数化生成器保存在 `resources/plugins/launch/local.tavro-optical-themes/`，安装标识为 `local.optical-studio`。主题使用现有 data theme 与背景 API；液体瓶复用原上下文统计及弹层，模型效果复用现有 ModelPicker，像素伙伴复用本工作区已有实现。本轮不把已有未提交伙伴代码算作新导入。证据见[报告](reports/2026-12-06-optical-chat.md)。

<a id="performance-language-audit-20261204"></a>

## 2026-12-04 性能与语言边界诊断

诊断复用仓内已登记 Orca MIT 的 native-chat-fold-benchmark-workloads、当前生产解析／投影模块、用量扫描只读脚本、日志前后对照，以及 Electron 隔离 profile／退出清理入口。新增脚本保存于 `docs/reports/assets/2026-12-04-performance-language-audit/`；没有拷贝用户日志、数据库、凭据或新增运行依赖。

外部研究读取 Grok 官方 2026-11-30 公告、Electron／Node 官方性能文档，以及 `xai-org/grok-build@2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8` 的 CLI/TUI README、Cargo 清单和文件／会话搜索模块。公开提交日期 2026-09-29；第一方 Apache-2.0，第三方另有声明。未导入其源码，不能将它视为新版桌面 Agents Window 源码。来源、文件 blob 哈希与范围见[证据](reports/assets/2026-12-04-performance-language-audit/external-sources.json)和[报告](reports/2026-12-04-performance-language-audit.md)。

<a id="native-codex-cua-ego-20261204"></a>

## 2026-12-04 CUA 与 EgoLite 接入

复用仓内 Orca MIT 的主机 MCP 目录、命令编辑器、移动端粘贴解析及随包 Skill 安装流程，扩展目录以表达 stdio 命令。没有复制 CUA 模型循环或另建调度器。

EgoLite 的 `skills/ego-browser/SKILL.md` 改编自 `citrolabs/ego-lite` 的 `1d6c2e61c99f445f97c5ab1e91b47ee86f207ff9`，bootstrap 2.2.1，导入日期 2026-12-04，MIT／A 类。许可证保留在 `resources/licenses/ego-lite/LICENSE`。改动为精简适用范围、保留 `ego-browser skill` 版本指南与结束标记、把安装和清理引用改成固定提交链接，以适应随包单文件 Skill。未导入浏览器二进制、用户数据、安装脚本或模型凭据；浏览器应用不以仓库 MIT 许可重新分发。

CUA 使用官方 `trycua/cua` 的 Cua Driver 0.45.4 stdio 接口，启动命令 `cua-driver mcp`；`skills/cua-driver/SKILL.md` 是 Tavro 集成说明，没有复制其实现。官方驱动按自身安装包独立安装，代码与许可证不混入 Tavro 应用；发行来源与校验值记录在[证据目录](reports/assets/2026-12-04-native-codex-cua-ego/)。本机 OpenMausBot 的固定 0.45.4 安装来源作为查找线索，未复制该项目代码。

<a id="quota-continuation-performance-20261204"></a>

## 2026-12-04 额度恢复、切换提醒与有界日志投影

继续复用本仓已登记的 Orca MIT 基线与既有 Tavro 改动：额度暂停的 sweep、账号归属与刷新服务、continuation cut、journal SQL、发送槽，以及原模型/API picker、status notice 和桌面/移动分隔组件。新增自动或手动选择直接扩展现有持久字段和能力协商；没有引入第二套执行器、刷新调度器或外部依赖。

交付快照复用 `docs/reports/assets/2026-11-28-model-picker-repair/complete-snapshot-resources.py` 的独立依赖目录与内部链接重定向方式；构建、签名、包内哈希验证、隐藏启动和安装继续参数化已有报告脚本。只复制构建所需源码、资源和已安装依赖，排除环境配置、密钥、数据库与日志；系统签名私钥不导出。

用量日志复用仓内 `quick-open-path-search` 的有界候选堆思路，将全量投影排序改为保留最近 K 条候选后投影；排序、稳定同键顺序、48 小时范围和筛选语义保持一致。原函数快照、合成基准与新实现哈希保存在[证据目录](reports/assets/2026-12-04-quota-continuation-performance/)。没有复制外部源码、账号凭据、用户历史、日志或数据库；原 LICENSE/NOTICE 继续保留。[报告](reports/2026-12-04-quota-continuation-performance.md)

<a id="agent-model-protocol-20261203"></a>

## 2026-12-04 跨模型协议与额度暂停

跨协议映射参考并移植本机 `/Users/dragonfly/codeproject/CLIProxyAPI` 的提交 `ce07d189b3de2a39d37fd68ae093b102ce3aabee`（上游 `router-for-me/CLIProxyAPI`，MIT，A 类）。Messages、Responses、Chat Completions 的请求、工具身份、流事件及 usage 语义由 Go 实现移植为 `src/main/cc-switch/protocol/` 下 TypeScript；不是原样拷贝整个代理服务。完整许可证保留在 `src/main/cc-switch/protocol/CLIProxyAPI-LICENSE`，分发副本与 NOTICE 位于 `resources/licenses/cliproxyapi/`。

回环鉴权、主进程网络出口、私有目录、原子持久写入、来源目录和 CLI 生命周期复用本仓库已有实现。未复制外部配置、凭据、用户日志或数据库；回放证据只含合成内容。

1% 额度保护与暂停继续复用 Orca 基线的窗口分类、原生停止、目标暂停、子任务追踪、journal 与发送槽，在本仓库扩展状态不变量，没有引入第二套执行器或调度器。额度字段依据本机官方 app-server 协议，联网文档查询未返回可用内容，不声称已核验最新线上契约。报告见[协议修复](reports/2026-12-03-agent-model-protocol.md)、[暂停继续](reports/2026-12-03-chat-pause-resume.md)与[额度保护](reports/2026-12-04-codex-quota-reserve.md)。

<a id="deepseek-harness-chat-20261203"></a>

## 2026-12-03 官方 DeepSeek Harness ACP 接入

复用本仓库 ACP 启动注册、进程管理、选项、权限、恢复、账号目录和主机 Agent 菜单。新增代码仅为 `src/main/dsh/dsh-acp-launch-spec.ts` 与 `dsh-acp-patches.ts` 的协议配置和官方插件接口胶水，没有引入第二套 RPC 客户端或复制外部运行时。

参考本机官方源码 `/Users/dragonfly/codeproject/AI_Project/deepseek-harness`（上游 `deepseek-ai/deepseek-harness`，提交 `47f943859bef60e4160492346772ded9b24f765a`，MIT，A 类），并以 `/Applications/DeepSeek Harness.app` 内已安装的官方 `@deepseek-ai/dsh-acp`、`dsh-system-prompt`、`cordis-plugin-loader` 和 `dsh-session-persistence-jsonl` 0.2.2-rc.5 程序实现及真实握手为兼容基准。本机旧源码的 ACP 能力落后于安装包，因此没有以旧文档推断恢复和模型能力。

外部源码、node_modules、ASAR、配置、密钥及用户数据均未复制进仓库或分发。联网查询未返回可用页面，不声称已核对最新上游版本。运行验证只使用生成的独立目录与本机合成服务；详见[报告](reports/2026-12-03-deepseek-harness-chat.md)。

<a id="question-card-response-20261203"></a>

## 2026-12-03 复用原生询问卡片与确认驱动的终端投递

继续复用本仓库已登记的 Orca MIT 源码（A类宽松许可，底座`dc171e6797e40e66eca047dc355ec43eefae716c`及既有本地修改）：`NativeChatQuestionCard`、`ImeTextarea`、Claude/Codex按键构造器、observed writer与PTY发送队列。修正逐组固定等待、零估算自动成功和取消后迟到确认；视觉使用既有聊天令牌。没有导入新的外部代码或运行时依赖，没有复制凭据、用户会话或数据库，原有LICENSE和NOTICE保留。

改前快照、源码哈希、合成输入、受控确认和离屏截图保存在[仓内证据目录](reports/assets/2026-12-03-question-card-response/)。工作区同时已有的紧凑卡片与语音控件改动予以保留；本轮单独记录发送链路差异。完成状态与验证边界见[报告](reports/2026-12-03-question-card-response.md)。

<a id="t3-usage-refresh-performance-20261203"></a>

## 2026-12-03 T3 扫描缓存与刷新持久化流程

沿用 `pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9`，MIT、A类宽松许可。对照 `apps/server/src/usage/UsageService.ts`、`usageScanCache.ts` 和 `apps/web/src/state/usage.ts`，核对未变文件复用、增长文件offset续读、共享inflight及返回结果后后台持久化。固定原件和完整LICENSE位于[证据目录](reports/assets/2026-12-03-usage-refresh-performance/upstream/)，[清单](reports/assets/2026-12-03-usage-refresh-performance/upstream-sources.json)保留Git blob SHA-1和SHA-256；既有NOTICE和产品许可登记继续保留。

本轮按上游流程修复Tavro已有scanner、provider lifecycle和renderer slice，移除Tavro新增的32 MiB/s等待，后台处理报告和自有遥测，合并重复刷新。这是既有实现的流程修正，没有将整套T3 Effect服务移植进产品，不宣称两者服务源码完全一致。没有新增第三方依赖、复制凭据、用户历史、配置或数据库；基准只保留脱敏时延、计数及摘要。[交付报告](reports/2026-12-03-usage-refresh-performance.md)

<a id="t3-usage-source-parity-20261203"></a>

## 2026-12-03 T3 用量页完整曲线、原版布局与图形

继续使用 `pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9`，导入日期为 2026-12-03，许可类别 A（MIT），版权为 2026 T3 Tools Inc.。[固定上游](https://github.com/pingdotgg/t3code/tree/34846ca8d66b90e6da7323c447e24c2631e50cf9) · [许可证](../resources/licenses/t3-code/LICENSE) · [原始文件及全部哈希](reports/assets/2026-12-03-t3-usage-source-parity/source-parity.json)

这是对 [12 月 2 日移植](#t3-usage-source-20261202)的修正。旧记录中的图表拆分和简化明细已被完整图表与原版总览结构替代；模型独立历史与24小时数据现已接入。当前完整范围以本记录和[交付报告](reports/2026-12-03-t3-usage-source-parity.md)为准。

| 上游源码                                                                                                                                       | 本地使用范围                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web/src/components/usage/UsageProviderChart.tsx`                                                                                         | `stats/t3-code/UsageProviderChart.tsx`；完整图表、曲线、面积、刻度、hover及读屏表，11个函数AST一致。                           |
| `usage/UsagePage.tsx`、`UsageModelDialog.tsx`、`UsageShareBar.tsx`                                                                             | `UsageOverviewView`、`T3UsageModal`、`UsageFilters`、`UsageModelDialog`、`UsageShareBar`；总览、统计、模型／日／小时表及多选。 |
| `WorkspacePageContainer.tsx`、`WorkspaceBreadcrumb.tsx`、`AppRouteModal.tsx`                                                                   | 内容容器和面包屑直接迁入；路由弹窗的尺寸、页眉和滚动结构由宿主 Dialog 承载。                                                   |
| `ui/toggle.tsx`、`toggle-group.tsx`、`button.tsx`、`menu.tsx`、`dialog-styles.ts`、`index.css`                                                 | `UsageToggleGroup`、`usage-surfaces.css` 与菜单／弹窗样式。Radix 代 Base UI，仅桥接控件属性和受控状态。                        |
| `usageBreakdown.ts`、`usageProviders.ts`、`packages/shared/src/usageFormat.ts`、`usageMerge.ts`                                                | 费用／token／速度占比、颜色顺序、格式、小时和窗口契约；`createUsageTimeWindow` 与小时枚举采用原窗口算法。                      |
| `Icons.tsx`、`chat/ProviderPackageIcon.tsx`、`chat/ProviderInstanceIcon.tsx`、`packages/provider-{grok,cursor,opencode,pi,muse}/src/client.ts` | 八个原始品牌图形与包图形渲染器；原路径、填充、渐变、Antigravity 内嵌图像未改，限用量界面。                                     |
| `packages/provider-core/src/client.ts`、`packages/client-runtime/src/providerClients.ts`                                                       | 图形类型与品牌映射依据；只迁入图形类型，不引入 provider 后台。                                                                 |

上表未写前缀的 `usage/` 指 `apps/web/src/components/usage/`，本地组件均在 `src/renderer/src/components/stats/t3-code/`。原件保存在[证据目录](reports/assets/2026-12-03-t3-usage-source-parity/upstream/)，逐文件保留 Git blob 和 SHA-256。完整 MIT 许可及 NOTICE 沿用仓内登记，未导入凭据、配置、数据库、日志、用户历史或构建产物。

宿主修改限于 imports、类型、i18next 翻译、主题变量、Radix 控件接口与现有四提供方数据投影。保留明确缺价和读取失败状态。没有迁入 T3 的价格覆盖存储、共享用量、跨环境聚合或完整额度服务；速度组件保留原条件，但宿主没有速度记录时不伪造数值。原件导入与宿主改动尚未提交；工作区保留[文件清单](reports/assets/2026-12-03-t3-usage-source-parity/changed-files.json)与有限范围的[前端快照 diff](reports/assets/2026-12-03-t3-usage-source-parity/frontend-changes.patch)。

<a id="workspace-board-icon-refinement-20261203"></a>

## 2026-12-03 看板图标圆角与三列结构调整

基于本仓已登记的 `@phosphor-icons/core@2.1.1` Kanban Duotone 继续适配。`WorkspaceBoardIcon.tsx` 改为 32 单位圆角面板、16 单位描边和分离的三列圆角卡片，使用现有 `currentColor` 与 0.2 填充透明度。此版为 Tavro 修改的图形，MIT 许可和版权沿用原记录。[原始来源](#workspace-phosphor-icons-20261202) · [修改图形与哈希](reports/assets/2026-12-03-workspace-board-icon-refinement/source.json) · [SVG](reports/assets/2026-12-03-workspace-board-icon-refinement/source/kanban-duotone.svg)

<a id="workspace-phosphor-icons-20261202"></a>

## 2026-12-02 工作区底栏 Phosphor 图标

从用户指定的 Phosphor 官网定位官方 `@phosphor-icons/core`，使用 npm 固定版本 `2.1.1` 的 `kanban-duotone.svg` 和 `crosshair-simple-duotone.svg`。下载归档的 SHA-512 与 registry 完整性字段一致。许可为 A 类 MIT，版权为 2023 Phosphor Icons。[官网](https://phosphoricons.com/) · [官方源码](https://github.com/phosphor-icons/phosphor-core) · [来源与哈希](reports/assets/2026-12-02-workspace-phosphor-icons/source.json)

原始 SVG 保存在报告证据的 source 目录。图形路径、viewBox、填充和透明度原样适配到 `src/renderer/src/components/icons/WorkspaceBoardIcon.tsx` 与 `RevealCurrentIcon.tsx`，仅增加 React 的 className 和装饰图标无障碍属性。新增图标由现有按钮承载。版权声明已写入 NOTICE，完整许可证位于 `resources/licenses/phosphor-icons/LICENSE`。[原始图标](reports/assets/2026-12-02-workspace-phosphor-icons/source/) · [许可证](../resources/licenses/phosphor-icons/LICENSE)

<a id="tavro-auth-sources-20261202"></a>

## 2026-12-02 Tavro GitHub 登录与云身份

客户端沿用仓内已登记的 Orca MIT 源码，包括桌面 PKCE 和本机回调、账号与凭据封存、手机和 CLI 的主机短码、云组织及 Relay／Connector 契约。底座提交为 `dc171e6797e40e66eca047dc355ec43eefae716c`，继续使用仓内已采用的补丁。本次将可信 origin 和客户端 ID 归到 Tavro 产品清单，校验账号签发方，复用 Tavro 标识。上游公开范围和所选补丁见[补丁清单](../config/dravion-upstream-patches.json)及[云工作区说明](../cloud/README.md)。

认证服务使用未经修改的 npm 发行包，全部为 A 类 MIT 许可。WorkOS Node SDK 12.3.0 处理托管身份和组织 API，Hono 4.13.17、@hono/node-server 2.1.6 与 jose 6.2.16 复用 cloud 工作区的 HTTP 和签名技术。版本与完整性记录在 [cloud 锁文件](../cloud/pnpm-lock.yaml)。数据库使用 Node 24 内建 SQLite。桌面会话、短码、令牌用途和权限适配在 [Tavro 认证服务](../cloud/apps/auth)；依赖保留随包许可证，凭据、上游用户数据及私有云实现均未导入。[WorkOS SDK](https://github.com/workos/workos-node) · [Hono](https://github.com/honojs/hono) · [Node 适配器](https://github.com/honojs/node-server) · [jose](https://github.com/panva/jose)

<a id="t3-usage-source-20261202"></a>

## 2026-12-02 T3 Code 用量显示源码

Tavro 的用量总览直接移植自 T3 Tools Inc. 的 `pingdotgg/t3code`，固定提交为 `34846ca8d66b90e6da7323c447e24c2631e50cf9`。逐个核对了 GitHub 源码树中的 Git blob SHA-1，并保留 MIT 许可及版权声明。[上游固定版本](https://github.com/pingdotgg/t3code/tree/34846ca8d66b90e6da7323c447e24c2631e50cf9) · [许可证](../resources/licenses/t3-code/LICENSE) · [NOTICE](../NOTICE)

下表中 `usage/` 指上游 `apps/web/src/components/usage/`。本地组件位于 [stats/t3-code](../src/renderer/src/components/stats/t3-code)。

| 上游文件                             | Git blob SHA-1                             | 本地复用内容                                                                                        |
| ------------------------------------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `usage/UsagePage.tsx`                | `f4aa54b160eb2e7b3b71329eb188cd7499b9f90b` | 总览、提供方列表、指标、模型与日期表，分别放在 UsageOverview 和 UsageBreakdown                      |
| `usage/UsageProviderChart.tsx`       | `b19c479ccd4a3d036be8b1f87cc276e10fbe3c4e` | 曲线、刻度、填充、悬停定位及读屏表格，分为 UsageProviderChart、UsageChartPlot 和 usage-chart-series |
| `usage/UsageShareBar.tsx`            | `5bc35111f070142e5b10a20895251efcead0c393` | 分段条、图例和提示                                                                                  |
| `usage/UsageModelDialog.tsx`         | `d2b5dcc6caa0efbc811ec385eeaeb3662095f26a` | 模型明细，显示费用、Token、缓存命中率及构成                                                         |
| `usage/usageBreakdown.ts`            | `a99027bb563882157aab3de5666fe25b42f0f018` | Token 类型、颜色与分段值                                                                            |
| `usage/usageProviders.ts`            | `ba86171e87a4ca567399408397d93398644f660b` | 提供方颜色、顺序和按指标排序                                                                        |
| `apps/web/src/lib/observeResize.ts`  | `8e5bad5ac9176369558133db7a8f1ca17733a609` | 图表提示的尺寸监听及清理                                                                            |
| `packages/shared/src/usageFormat.ts` | `36c560cf54dcedec9353e8684aa5a4605aa16d3d` | 货币、数量、百分比、日期格式与进位规则                                                              |
| `LICENSE`                            | `55ee675bb1de9e580b69f3dd68684df2a4dffba7` | 原文保存在 resources/licenses/t3-code/LICENSE                                                       |

宿主适配包括 Tavro 的设置入口、筛选、已有图标与控件、翻译、数据类型和扫描服务。每日费用来自提供方记录，未知价格以缺价状态呈现。当前数据源按天聚合，模型明细使用可核实的总量与 Token 类型。[交付报告](reports/2026-12-02-model-button-t3-usage.md)

## 2026-12-01 聊天翻译适配 DeepSeek API 协议

沿用现有 CC Switch Codex 配置读取和翻译传输层。Codex CLI 的 `wire_api=responses` 不适用于 DeepSeek 的翻译 API 请求；新增翻译专用协议选择，将 `api.deepseek.com` 路由到 DeepSeek Chat Completions，同时保留显式 Anthropic 协议及其他供应商的现有协议。没有新增依赖、读取或复制密钥，也没有修改 Codex CLI 配置。[诊断与验证](reports/2026-12-01-chat-translation-auth-diagnosis.md)

<a id="agent-environment-20261201"></a>

## 2026-12-01 Muyu 环境检测与系统还原

2026-12-04 补充：用户要求按 Muyu 2.0.15 还原。REA 静态确认本机安装包版本与 SHA256，Craft Anything 分析当前包内环境检查入口；没有运行私有应用的认证或配置写入，没有将其源码、图标或真实检测结果带入产品。中心弹窗、启动开关和账号入口复用仓内 React／shadcn 组件与环境服务；检测标记按公开系统字段独立实现，Claude 地区限制仅依据当日官方支持政策。工具证据和合成截图见[本轮报告](reports/2026-12-04-muyu-environment.md)。

只读检查本机 Muyu 2.0.6 包内的合成环境检测 fixture 和界面翻译，确认参考功能包括网络出口、定位服务、时区、地区、首选语言及匿名接口连通性。参考总结卡和连续检测行的结构，没有导入其私有实现、图标、账号资料或真实检测数据；没有采用未经证实的账号封禁判断。参考文件与边界保存在[观测记录](reports/assets/2026-12-01-agent-environment/reference-observations.json)。

复用仓内已登记 Orca MIT 来源的 Sheet、SettingsGroup、Button、主题变量、执行主机归属和 RPC 权限；宿主复用现有 HTTP 代理通道、受管出口策略、进程执行器、管理员命令执行、主机／进程身份、活进程文件锁及安全原子写入。新增环境检测的业务组合与配置事务，没有新增依赖、第二套代理或认证来源。

地理定位使用 ipapi.co 的匿名 JSON 响应，按 IP、国家、时区、语言白名单和大小上限解析。官方 API 仅以无凭据、禁重定向的 GET 检查响应，不抓取账号或模型权限。公开官方文档检索未获得可用正文，系统读取以本机命令和真实只读探测验证；写入只以隔离适配器及无害授权后守卫验证，未改用户真实系统设置。[交付报告](reports/2026-12-01-agent-environment.md)

<a id="network-muyu-routing-20261201"></a>

## 2026-12-01 Muyu 网络侧栏与目标路线

直接查看本机 Muyu 2.0.6 的网络列表与展开详情，复核 36px 标题、39px 双行、12px 域名、11px 元数据和14px路线标签；行为参考独立标记及 AI 解释入口。没有复制其私有源码、账号数据、流量或界面资源。历史观测见[11 月 29 日来源](reports/assets/2026-11-29-network-muyu-design/reference-observations.json)，本次边界见[观测记录](reports/assets/2026-12-01-network-muyu-routing/reference-observations.json)。

复用仓内已登记 Orca MIT 来源的 NetworkMonitor／NetworkService、Electron 代理就绪策略、浏览器 webRequest 单一所有者、Collapsible、Badge、Button、主题 token 与聊天草稿接口，没有新依赖或第二套转发器。Electron 官方网页检索未返回可用正文，代理和请求事件契约核对本机已安装 `electron.d.ts`；实际行为由隔离 Electron 回环请求验证。`resolveProxy` 只作为本次请求的会话代理解析证据，不冒充 socket 实测上游。

验证脚本复用本仓已登记的 fixture 截图入口、隔离 Electron profile／清理、命令超时记录与临时 Git 索引检查。所有截图和连接均为合成测试数据；实现及完整证据见[交付报告](reports/2026-12-01-network-muyu-routing.md)。

## 2026-12-01 按网页原版还原两个模型控件

已读取 [AdiKodez Model Picker](https://21st.dev/@AdiKodez/components/model-picker) 与 [lumesec Effort Slider](https://21st.dev/@lumesec/components/effort-slider) 实际预览；页面标明 MIT，原稿来自本聊天已保存的两份附件。保留此前来源与原件，补充 [网页及预览链接](reports/assets/2026-12-01-model-picker-fidelity/reference-page.json)、[原版测量](reports/assets/2026-12-01-model-picker-fidelity/reference-measurements.json) 和截图，不把本机合成目录称作线上模型。

复用现有 ModelPicker、Popover、Button、RadioGroup、EffortSlider、品牌图标与生产模型目录 parser，没有新增依赖。原版系统字体、行距、圆角、阴影和动画参数限定于这两个组件；到达效果从原稿恢复为 Web Animations，保留离屏暂停、卸载清理与减少动态效果。不同于前轮仅识别 ultracode，效果现在适用于最高真实可用档位，文案和执行权限仍由模型目录决定。

API 目录继续复用现有 CC Switch 来源认证、端点与 Electron IPC，修正自动请求及来源隔离，不复制凭据。签名构建、原子安装和隐藏 Electron 复核复用仓内既有报告脚本；完整范围见[交付报告](reports/2026-12-01-model-picker-fidelity.md)。

## 2026-12-01 回复等待三点动画

按用户要求查找 21st.dev；公开目录和 [Status Loader / Quiet Loader](https://21st.dev/@sarat-asymmetrica/components/loader/quiet-loader) 已实际读取，作为低干扰装饰与真实状态文字的视觉方向参考。Typing Dot 旧候选链接返回 Page not found，未将其当作已取得的素材；没有复制远端组件源码或新增依赖。[来源回执](reports/assets/2026-12-01-chat-activity-dots/reference.json)

本机搜索后，复用仓内已登记 Orca MIT 来源的 `worker-dock-dot-wave`、`shared-animation-clock`、共享离屏观察器及窗口可见性订阅；新增聊天三点排布，保留原 live region、状态优先级和 reasoning disclosure。夹具、签名打包与隔离 Electron 验证复用既有报告脚本，不触及真实账号与用户资料。[交付报告](reports/2026-12-01-chat-activity-dots.md)

## 2026-12-01 用户提供的 EffortSlider 组件

来源为本聊天附件 `1fd11b26-6916-4b5f-ba9b-a2509fb4839f/已粘贴的文本.txt`，完整原件保存在[用户组件](reports/assets/2026-12-01-effort-slider-component/user-component.txt)。用户授权本项目集成；附件没有独立许可证声明，不声明为新第三方 MIT 库。

先检索本机 `~/codeproject/` 与 GitHub，复用当前 EffortSlider、Radix Slider、主题和 `usePrefersReducedMotion`。公开检索没有取得可用源码，候选注册地址因 DNS 失败未能核验，因此没有导入远端源码或新增依赖。像素格、光脉冲和粒子绘制取自用户原稿，放入 `src/renderer/src/components/ui/effort-slider-trail.ts`；缺失的 canvas／动画工具按现有 React、ResizeObserver 和 requestAnimationFrame 生命周期接入 `use-effort-slider-motion.ts`，没有建立通用工具目录。

保留真实档位和保存接口，移除固定英德文本、演示型号及 Ultracode 自动多智能体文案。用现有翻译、动态档位与 Radix 键盘替代；只在真实值为 `ultracode` 时显示该效果。颜色从旧组件局部变量迁到 `main.css` 的浅深主题与 Tailwind 绑定；其余无引用的示例色不引入。交付边界与复核见[报告](reports/2026-12-01-effort-slider-component.md)。

### 2026-12-01 型号声明的原生思考档位

复用 `CcSwitchModelCatalog` 的有界目录解析、CC Switch 当前连接、Codex 的 `supported_reasoning_levels` 和 Anthropic API 型号的 `effort.supported_levels`；界面顺序复用 `orderEffortLevels`，默认档不映射为厂商档位。DeepSeek 的精确 Anthropic 端点和型号仅补充[官方来源已核验的 low／high／max](reports/assets/2026-11-25-deepseek-effort/official-source.json)，代理不继承此能力。未读取凭据或发起生成请求。

复用用户提供的 EffortSlider、既有菜单和主题 token。模型菜单内限宽 288px、轨道高 24px；重新检查六档 GPT、三档 DeepSeek、两档 Claude 和窄窗布局。截图使用合成目录，完整实现与证据见[交付报告](reports/2026-12-01-model-picker-reasoning-adaptive.md)。

## 2026-12-01 用户提供的紧凑 ModelPicker 组件

用户在本聊天提供完整 React 源码，并确认用于普通聊天与 Code 的现有菜单。原始素材保存为[用户组件](reports/assets/2026-12-01-model-picker-component/user-component.txt)，本轮授权范围为组件集成；素材未附新的独立许可证，不将其声明为第三方 MIT 包。

先检索本机现有 ModelPicker、OpenMausBot 实现和仓内已登记的 11 月 29 日组件来源；GitHub shadcn 与 Radix 文档检索未返回可用内容，没有据此导入远端源码。集成复用仓内 ModelPicker、Command、Popover、RadioGroup、品牌 SVG、模型目录及会话保存；依赖 clsx、radix-ui、lucide-react、tailwind-merge 已在现有清单和锁文件中，无新增依赖。删除旧宽菜单 CSS 与只用于重复型号标题的组件。

原始素材中的布局及分段指示器适配为当前主题 token、中文翻译和 Radix 键盘行为；演示模型仅留在 dev-only fixture。组件路径沿用 `src/renderer/src/components/ui/`，不新建根目录第二份 `components/ui`。[本轮报告](reports/2026-12-01-model-picker-component.md)

## 2026-11-30 模型菜单宽屏参考图

用户提供 1447 × 1087 PNG 作为弹层与思考等级滑杆的最终视觉参考，SHA256 为 `1fa7afae98370f3f9d78925932e02240582887aa29549b3e9fdfa9d937d7b0d5`。[原图](reports/assets/2026-11-30-model-picker-visual/reference.png)

沿用 11 月 29 日已登记的用户组件素材、品牌图标、Command、Popover、Radix Slider 与原生聊天保存路径；本轮只调整现有模型菜单和等级滑杆的响应式排版，没有新增依赖或复制外部源码。[组件来源与边界](#2026-11-29-用户模型选择器与等级滑动器) · [交付报告](reports/2026-11-30-model-picker-visual.md)

## 2026-11-29 模型菜单最终参考图

界面依据用户提供的 663 × 421 PNG 与此前提供的 React 组件，复用其中的布局、精确型号对应的说明及能力图标组合。原图 SHA256 为 `a4aeb2b2a3569b1f992ebae5a6073967a2bcf5cf6893b3523e33f36aafabbd86`。[原图](reports/assets/2026-11-29-model-picker-reference/reference.png) · [组件来源](reports/assets/2026-11-29-separate-model-effort/user-components.json)

沿用仓内品牌 SVG、Lucide 图标、Command、Popover、Button 和 Radix Slider，继续使用现有模型路由与会话设置接口。签名包的验证脚本复用前轮合成会话、隐藏窗口和 Code 侧栏测试。改动未新增外部依赖。[改动](reports/assets/2026-11-29-model-picker-reference/source-changes.diff) · [报告](reports/2026-11-29-model-picker-reference.md)

## 2026-11-29 模型菜单标记与点击复核

沿用已登记的 Orca 模型路由页脚、Button、国际化及 Radix Slider，不导入新代码或依赖。仅解耦刷新入口与来源标签，模型和等级保存入口保持原实现；验证脚本复用前一轮模型选择器、Code 会话夹具及构建安装脚本，增加指针逐档点击与包内回执。证据见[报告](reports/2026-11-29-model-picker-clicks.md)。

## 2026-11-29 用户模型选择器与等级滑动器

按用户明确提供并要求集成的两份 React 组件改造模型控件。第一份用于品牌栏、圆角模型列表、胶囊触发器与 Gemini／Grok SVG；第二份用于粗轨道、刻度、白色滑块、即时预览及松手保存语义。原稿来源和 SHA256 见[组件指纹](reports/assets/2026-11-29-separate-model-effort/user-components.json)，用户授权范围为本项目集成；未获得独立上游许可证声明，不将其标为新第三方 MIT 库。

保留既有 Orca MIT 来源的 Command、Popover、Tooltip、Slider、Fast 与 session option 保存入口，不新增依赖。第二份缺少导入的 canvas／motion 等辅助文件，因此用仓内 Slider 与 CSS 适配，不引入持续粒子循环；没有宣称完整移植原稿的全部动画。未导入演示模型、固定六档或 Ultracode 的多智能体权限描述。实现、隐藏验收与边界见[报告](reports/2026-11-29-separate-model-effort.md)。

<a id="code-auto-save-20261129"></a>

## 2026-11-29 Code 原生自动保存

复用已登记 MIT 来源的 VS Code `configurationDefaults`、`files.autoSave` 与原生文件保存／冲突机制；核对固定 code-server 4.146.0 内的 Code OSS 1.146.0 配置贡献实现，确认两个设置允许默认值贡献。GitHub 官方源码抓取未返回可用内容，没有据此新增第三方源码或依赖。

退出等待复用现有扩展桥脏稿通知、会话所有权检查和窗口关闭协调器，只等待原生保存事件，不实现第二套写盘逻辑。真实隐藏验收扩展既有 save-state／exit／theme 夹具，使用合成文件与隔离项目配置；原 mock UI 接线测试由真实文件落盘与退出流程替代。实现与证据见[报告](reports/2026-11-29-code-auto-save.md)。

<a id="code-save-state-20261129"></a>

## 2026-11-29 Code 未保存文件与退出确认

复用已登记 MIT 来源的 VS Code 文本、notebook 与 tab 脏稿状态、`workspace.saveAll(true)`，以及仓内 Code WebSocket 桥、窗口关闭协调器、确认弹窗、Tooltip 和国际化入口。没有引入新依赖或复制外部实现；文件名只作有界展示，不作为读写权限依据。

隐藏验收复用 Code exit／theme 夹具和内置桥迁移验证，新增保存流程断言；命令记录复用既有超时 runner。验证使用临时 HOME 和合成文件，不读取真实凭据或调用模型。来源、边界及证据见[报告](reports/2026-11-29-code-save-state.md)。

## 2026-11-29 Code 拖动与固定签名

继续扩展仓内 Code conversation slot 的几何观察器、受校验消息通道及持久会话停靠组件。核对已随包复用的 VS Code `monaco-sash` 实现：它以 `active` 类标识拖动，并在窗口监听 `mousemove`／`mouseup`；没有复制或修改压缩后的 VS Code 源码，也没有另写尺寸算法。

签名继续使用仓内 `build-mac-local.mjs`、`sign-mac-app.mjs`、electron-builder 26.15.3 与系统 `security`／`codesign`，集中本机身份选择及签后检查；不引入新依赖或第三方片段。隐藏验证复用既有 Code theme／model picker 隔离 fixture 和进程清理。官方依据核对 Apple TN2206、electron-builder v26 文档及已安装工具源码；来源与证据见[报告](reports/2026-11-29-code-resize-stable-signing.md)。

<a id="gemini-model-routing-20261129"></a>

## 2026-11-29 Gemini 供应商模型发现

复用仓内已登记 Orca MIT 的 CC Switch 只读来源解析、数据库读取 worker、凭据边界、主进程 HTTP 客户端、限长响应读取、模型 Command 组件和 Bot 路由。Gemini 标识复用已有 lucide-react 的 Sparkle，不引入新依赖、独立执行器或外部私有源码。

此前 Muyu 调查仅作私有行为参考；用户纠正范围后撤销本轮 Gemini CLI、登录与 ACP 入口。官方网页检索未返回可用内容，Any 的模型 ID 和可用性以当天只读 CCS 配置及真实接口回执为依据，不将供应商名称声明为 Google 官方型号。

同日晚间复测通过公开检索取得 `docs.anyrouter.top` 及本站 `/openclaw` 示例，确认 Claude 使用不带 `/v1` 的根地址。核对已安装 MIT 的 `@anthropic-ai/sdk` 0.122.0 的 `buildURL` 与 Messages 路由，并用本机 CLI 合成服务复现；只扩展仓内 CCS 解析与目录逻辑，未复制外部源码、未修改许可证或引入依赖。[本次官方依据](reports/assets/2026-11-29-gemini-model-routing/official-reference.json)

真实验证凭据只读且只在内存／子进程环境使用；请求只含合成文本和临时文件，永久证据无用户配置或密钥。隐藏组件验证、临时 Git 索引门禁沿用已有项目脚本。[报告与覆盖边界](reports/2026-11-29-gemini-model-routing.md)

<a id="tavro-brand-20261129"></a>

## 2026-11-29 Tavro 品牌统一

复用本仓库已登记 Orca MIT 的界面、国际化、Electron 打包、macOS 辅助程序及 Code 桥接；没有导入新的外部代码或运行依赖。新 T 标志直接以 SVG 编写，复用同一图形路径生成桌面和移动端资源，使用本机 Chromium 与 Pillow 渲染／导出并进行像素检查。

文案迁移使用 TypeScript AST 区分字符串与标识符，保留协议、数据目录、加密身份及上游归属。验收复用既有隐藏 Electron、隔离 HOME、CCS 夹具、进程清理与临时 Git 索引门禁；所有新增截图和源码差异保存于本轮永久证据目录。[报告与边界](reports/2026-11-29-tavro-brand.md)

系统菜单修正核对了 Electron `v45.4.1` 的 `application_info_mac.mm`、`electron_browser_main_parts.cc` 和 `browser.cc` 官方源码，通过 GitHub 连接器只读取得。没有复制外部实现；新增本地化元数据生成与原生 NSBundle 检查，分别验证显示名称和原始加密名称。[核对记录](reports/assets/2026-11-29-tavro-brand/native-name-source-review.json)

<a id="ccs-model-groups-20261129"></a>

## 2026-11-29 官方模型与 CCS 模型分组

复用仓内已登记 Orca 的 Command、Popover、模型图标、原生模型目录和 CC Switch 只读解析／会话路由。配置解析延续 TOML、modelCatalog 和 Claude 环境模型字段；仅增加显式配置／未列入目录标记，修正映射名称选择，未引入新的依赖或第三方源码。真实 CCS 只读检查仅保存聚合数量，不复制用户数据库或凭据。

隐藏验收与打包检查复用此前模型自由路由、Code 主题及安装脚本，使用合成 CCS 数据、脚本 CLI、真实 IPC 和 journal。来源及许可沿用原登记，结果和范围见[报告](reports/2026-11-29-ccs-model-groups.md)。

<a id="code-bridge-builtin-20261129"></a>

## 2026-11-29 Code 内置连接桥与旧配置迁移

没有新增第三方依赖或复制外部源码。检查固定 code-server 4.146.0／Code 1.146.0 包内 `extensionEnablementService` 的工作区包含判断和官方 CLI 的系统扩展卸载限制，复用现有构建资源复制、跨进程扩展安装锁和 CLI 调用入口。官方在线查询未返回可用内容，判断依据为包内源码及旧包失败／新包通过的真实隐藏验收；许可证沿用原 MIT 来源登记。[报告](reports/2026-11-29-code-bridge-builtin.md)

<a id="code-native-chat-20261129"></a>

## 2026-11-29 原生 Code 会话侧栏

本轮没有导入新的第三方代码。复用仓库内 MIT 来源的 VS Code／code-server 4.146.0 视图贡献、`registerWebviewViewProvider` 和现有 Orca 稳定 portal、聊天、账号模型及 journal。核对本地运行时的 `viewsContainers.secondarySidebar` 注册与原生 `.pane-body` 布局实现；新增仅为桥扩展声明、有限几何传递和宿主呈现胶水。线上官方文档查询未返回内容，实际 API 以包内源码和真实运行验收为依据。[报告](reports/2026-11-29-code-native-chat.md)

<a id="code-theme-unification-20261129"></a>

## 2026-11-29 Code 与智能体会话主题统一

本轮先检索仓内与本机 `~/codeproject/` 的主题实现，复用已登记 Orca 的 `completePluginAppThemeTokens`、`applyPluginAppTheme`、`readableOn`、`useNativeChatAppearanceStyle` 及持久会话 portal。仅新增受管 iframe 颜色读取、来源校验与现有主题入口的适配，没有引入外部源码或依赖。公共资料检索未返回可用内容，因此以固定运行时、已安装 Electron 类型和真实隐藏窗口验收为依据。

颜色来自包内 code-server／VS Code 工作台实际生效的公共 `--vscode-*` 变量，不拷贝另一份主题颜色常量。来源与许可证沿用原 Code／Orca 登记；本轮脚本复用已归档的 Code 主题夹具、隔离 HOME 与进程清理。实现和证据见[报告](reports/2026-11-29-code-theme-unification.md)。

<a id="first-message-latency-20261129"></a>

## 2026-11-29 首次发送等待优化

复用本仓库 Orca MIT 的技能准备配置结果、供应商选择、Codex 配置读取预算、连接超时与旧会话续接，沿用此前已登记的 HTTPS 传输／模型目录修复。没有新增依赖或外部源码；本轮只消除重复读取并限制必要的本地配置等待。

诊断沿用只读 SQLite 字段白名单工具；前后对照复用现有启动性能夹具，超时验证运行真实进程与传输。隐藏 App、签名、资源和安装验证沿用既有脚本。合成 provider 与本机计时不证明线上时延，具体边界见[报告](reports/2026-11-29-first-message-latency.md)。

<a id="project-context-20261129"></a>

## 2026-11-29 项目关键上下文共享

复用本仓库 Orca MIT 的 AgentSessionJournal、StructuredAgentSessionTurnContext、projectHostSetupProjectionFromRepos、AtomicSnapshotWriter、withFileTransactionLock、redactor、原生 RPC／CLI 路由与 Sheet／Select／Button；现有聊天和模型执行入口保持单一权威。新增代码负责项目隔离、来源信任、原子存储、发送版本和人类审查不变量，没有新增依赖或复制新的外部源码。

前期检索复用了已有项目与 Bot 上下文机制，未导入外部共享记忆执行器。验收沿用仓内模型选择的隔离 HOME、隐藏 Electron、脚本化 Claude／Codex provider、真实 journal 和进程退出清理；包检查沿用已有签名与资源比较脚本。合成 provider 不能证明真实模型理解上下文，永久证据见[报告](reports/2026-11-29-project-context.md)。

<a id="image-unified-source-20261129"></a>

## 2026-11-29 生图统一来源与自由选模

复用仓内 Orca MIT 的 Popover、Command、NativeChatModelCombobox、NativeChatModelIcon、nativeChatRouteModelChoices 与 CC Switch 读取 hook，账号管理、SecretStore、Images API 和 Codex 图片执行器继续使用既有实现。来源状态改为单一判别联合，删除旧账号专用选择器，没有新增依赖或外部源码。

隐藏 Electron 验收扩展此前生图账号验收与模型选择夹具，以合成 CLI 和本机 HTTP 确认所选模型、来源切换、保存和错误语义；截图中的账号、密钥与图片均为验收资料。独立包检查复用已有名称、图标、签名和资源字节比较脚本。[实现与证据](reports/2026-11-29-image-unified-source.md)

<a id="codex-account-add-20261129"></a>

## 2026-11-29 Codex 添加账号与登录隔离

复用仓内已登记的 Orca 账号注册、暂存重登、managed-home ownership、配置镜像与 runtime-owned TOML 扫描，保持同一账号和凭据权威。配置解析复用现有 `smol-toml` 依赖，普通设置保留原文字节，profile 表按原解析器重建；没有复制新第三方源码或增加依赖。

本机 Codex CLI 只在临时 HOME 中检查登录参数和合成登录状态，不读取个人凭据、不发送真实 OAuth 或模型请求。隐藏 Electron 与包检查复用仓内模型选择及工具中心验收脚本，新增断言检查 SQLite 持久化、失败重登保护和登录后无持久认证模式锁定。首次打包的 Node 头文件下载超时，最终复用本机同版本 24.22.3 头文件完成构建。[源码差异与证据](reports/2026-11-29-codex-account-add.md)

<a id="github-cli-repair-20261129"></a>

## 2026-11-29 GitHub CLI 缺失与议题恢复

复用仓内 Orca 的 `classifyPRRefreshError`、`extractExecError`、`codeHostErrorText`、`ghAuthLoginCommand` 与 `refreshPreflightStatus`。沿用已有 `ghExecFileAsync`、账号和来源主机路由，不增加独立 GitHub API 客户端或凭据存储；没有复制新第三方源码。

本机缺少 gh，通过 Homebrew 安装官方 GitHub CLI 2.105.0，安装路径为 `/opt/homebrew/bin/gh`。该工具作为用户环境依赖，没有打包进 Dravion；未执行账号登录、账号切换或远端写入。验证复用仓内隐藏 Electron 与组件夹具，边界见[报告](reports/2026-11-29-github-cli-repair.md)。

<a id="image-account-selection-20261129"></a>

## 2026-11-29 生图账号与 Kernex API

复用仓内 Orca MIT 的 `CodexAccountSelection`、`CodexAccountIdentity`、`CodexManagedHomePath`、原生 app-server 和已有 Dravion Images API／SecretStore。新增胶水将当前客户端登录纳入同一生图区目录，不复制凭据、不新增模型执行器。

强化包内验收发现既有 `shareCodexAccountHistory` 会把托管账号的 `generated_images` 链接到系统 Codex 目录。图片回执读取复用该共享设置与系统路径解析器，仅允许这一个已知共享根，并保留 `readToolFile` 的会话目录、文件链接、生成时间和读取一致性检查；不改历史共享服务或账号归属。

Kernex 接口按本机 `/Users/dragonfly/codeproject/Kernex` 的 `router/relay-router.go`、`controller/plugin_protocol_test.go` 与 `relaykit/dto/openai_image.go` 只读核对；该目录没有 Git 元数据，以[文件指纹](reports/assets/2026-11-29-image-account-selection/kernex-protocol-source.json)记录版本。没有复制 Kernex 源码或引入新依赖。验收复用原生隐藏 Electron 与既有报告脚本，合成账号和本机兼容服务不能替代真实供应商权限验收。[报告](reports/2026-11-29-image-account-selection.md)

## 2026-11-29 消息用量与 Codex 传输

复用 Orca 既有消息操作栏、Popover readout、DropdownMenu、引用输入、CLI 累计用量和 provider continuation；未复制新第三方源码。按 OpenAI Codex 官方配置与 Apache-2.0 开源实现核对 supports_websockets、requires_openai_auth 和模型目录契约；当前 CLI 0.172.0 的真实隔离探针用于确认内置 provider 不可覆盖、HTTPS 别名和历史续接行为。[产品报告](reports/2026-11-29-message-usage-codex-runtime.md)

参考文件为 OpenAI Codex 的 `codex-rs/model-provider-info/src/lib.rs`、`codex-rs/core/src/client.rs` 与 `codex-rs/protocol/src/protocol.rs`；缓存 token 拆分复用本仓库 `src/main/usage/reporting/token-usage/agent-token-usage.ts` 的口径。没有引入新运行依赖、凭据或用户日志。

<a id="code-default-codex-20261129"></a>

## 2026-11-29 Codex 官方扩展试装（已由共享会话方案替代）

本轮前半段复用默认扩展机制试装 `openai.chatgpt` 26.1120.50957，来自 OpenAI 已验证 namespace 的 Open VSX 发布，2026-11-29 核对 `preRelease=false`、VS Code API `^1.96.2`、无必需扩展依赖。可选扩展包 `openai.codex-audio` 未安装。随后用户澄清要复用当前聊天，产品默认安装机制已移除；本段保留来源审计，不代表仍默认分发该扩展。

macOS ARM64 包为 351,721,692 字节，SHA256 为 `77aea6f6928536d59f7e4c89c4f4027a74831cacffa7d510905bc10a0b2e9afc`。官方 README 指向 OpenAI Codex IDE 文档，许可证文件指向 OpenAI Terms of Use，按 D 类记录；第三方 VSIX 未打进 App 或仓库。来源清单、官方原始元数据、许可和真实校验回执见[报告资产](reports/assets/2026-11-29-code-default-codex/)。

试装验收复用 `2026-11-28-code-default-extensions` 资产，旧回执保持原样；其自动安装脚本对应已退役方案，不能再用于当前源码。测试目录信任只在隔离 HOME/profile 内确认，不改变用户项目信任或账号数据。[历史记录](reports/2026-11-29-code-default-codex.md)

<a id="code-shared-session-20261129"></a>

## 2026-11-29 Code 复用现有 Agent 会话

继续使用仓内已登记 Orca MIT 的持久化聊天、原生账号来源、模型选择和 journal，以及 CodeConversationPanel 的既有停靠方案；没有引入外部实现或额外模型执行器。移除第三方 Agent 编辑器扩展的自动安装流程，保留手动安装能力。验收复用 `2026-11-28-code-themes-conversations` 脚本，使用合成账号和本机 scripted CLI 验证切换及续聊，无真实模型请求。[当前报告](reports/2026-11-29-code-shared-session.md)

<a id="code-default-extensions-20261128"></a>

## 2026-11-28 Code 默认扩展

本节保留历史来源；该自动安装流程已由 2026-11-29 的共享会话要求替代，不再作为默认行为。

复用仓内 MIT 的 Code bridge VSIX 安装流程、`runProcess`、`runKeyedSerializedOperation`、`withFileTransactionLock` 和 `writeFileAtomically`。原 `scripts/code-workbench/download-runtime-archive.mjs` 分段下载逻辑移入 `src/main/network/verified-archive-download.mjs`，构建脚本和产品共享实现，增加大小约束、取消、成功块续传与可注入 fetch。没有新增依赖、复制其他编辑器实现或另建扩展管理系统。隐藏 Electron 脚本改编自本仓 Code 主题与模型选择验收脚本，使用独立 HOME 与项目。

固定首装项为 Anthropic 官方 `anthropic.claude-code` 2.1.332，来源为 `https://open-vsx.org/extension/Anthropic/claude-code`。2026-11-28 读取官方 Open VSX 元数据：namespace Anthropic、verified=true、trusted publishing=true、VS Code API ^1.94.0，darwin-arm64 下载为 178,959,772 字节，SHA256 为 `645e165b192893f507215cb9a5bfbd628162f28bbdfcc94e483f2a0c5535e9a5`。许可证为 Anthropic 保留所有权利及其 Legal Agreements（D 类），本项目只存 ID、版本、来源和归档校验元数据；用户 App 从官方目录下载到个人缓存，校验后交给原生安装器，不在 App 或仓库中重新分发第三方 VSIX／源码。

本次复用和产品代码的证据见[默认扩展报告](reports/2026-11-28-code-default-extensions.md)。扩展安装不等于账号登录或模型推理已验证。

<a id="free-model-routing-20261128"></a>

## 2026-11-28 模型、供应商与订阅独立选择

继续复用仓内 Orca MIT 的原生模型选择、CC Switch 只读配置、managed account、profile router、会话 launchChanges、provider handle chain 和历史 journal。本轮无新增第三方依赖，没有复制新的外部实现或引入第二套登录、凭据存储与模型执行器。

Codex 跨来源续接依据本机已安装 CLI 0.172.0 的实际 RPC 行为：已保存 thread 拒绝跨 provider resume，原生 fork 可带新来源并保留上下文。验证调用生产 openCodexThread，配合本机 HTTP／SSE 合成服务，保留成功、模型不存在与超时证据；这不证明外部订阅认证或额度。

隐藏 Electron、组件、包检查与启动脚本改编自本仓 `2026-11-28-model-picker-repair`、`2026-11-28-code-themes-conversations`、`2026-11-28-chat-model-account-fix` 和 `2026-11-28-tabbar-spacing` 资产。使用隔离 HOME、合成账号和来源，测试结束清理自身进程；不复制用户密钥、数据库或聊天内容。详细证据见[报告](reports/2026-11-28-free-model-routing.md)。

<a id="chat-model-account-20261128"></a>

## 2026-11-28 聊天字号、模型选择与账号显示

复用仓内已登记 Orca MIT 的原生 session option 接口、CC Switch 来源限制、账号身份服务、managed-account 名称和路径规范化、账号设置导航及共享会话状态流。本轮未引入外部源码或新依赖，没有建立另一套登录、密钥存储或模型执行器。

模型选择恢复调用原生 `onPickModel`，只有真实来源变更进入 CC Switch 路由写入；状态流只在工作状态等关键字段变化时重读可用状态。账号映射只返回邮箱、昵称、身份类别与作用域；不返回凭据，不把未知路径归到全局选中账号。正文与代码字号沿用原 appearance tokens。

验收脚本改编自仓内 `2026-11-28-model-picker-repair`、`2026-11-28-tabbar-spacing` 和 `2026-11-28-code-themes-conversations` 报告资产，复用隔离 HOME、合成 CC Switch 目录、本地 scripted CLI 与进程清理器。旧版启动前状态检查只保存数量与状态，不保存真实聊天内容。交付范围及锁屏导致的可见启动待确认见[报告](reports/2026-11-28-chat-model-account-fix.md)。

<a id="tabbar-spacing-20261128"></a>

## 2026-11-28 顶部标签栏间距

继续复用仓内已登记 Orca MIT 的 `TitlebarLeftControls`、`useAppChromeLayout`、`TabGroupPanel`、各类 Tab、Button 与 ResizeObserver。改动为统一标签排版、按控件实际宽度预留顶部空间，以及同步窄分屏阈值；保留原操作与会话状态，不导入新 UI 系统。

视觉参考为用户指定的本机 `/Applications/Muyu.app` 2.0.6，ASAR SHA256 为 `d712c17dcc527ae01557957d998305a22323d2b304aa36184a67256775fcfc8d`。只读检查已安装样式中的 36px 顶栏、80px macOS 留白及功能分区；Dravion 因新增模式切换和用户的大点击区要求采用 48px 顶栏、44px 标签行、14px 文字及 18px 图标。未复制私有源码／素材，也未读取账号和会话。[参数与资源摘要](reports/assets/2026-11-28-tabbar-spacing/reference.json)

本轮验证复用仓内组件 fixture、Playwright、隐藏 Electron 和 Code 工作台验收夹具。测试仅操作隔离项目、合成账号和临时 HOME，未发送在线模型请求。结果及边界见[报告](reports/2026-11-28-tabbar-spacing.md)与 [OT 完成记录](milestones/OT-desktop.md#tabbar-spacing-20261128)。

<a id="tool-hub-image-api-20261128"></a>

## 2026-11-28 工具直达入口与 API 生图

导航继续复用已登记 Orca MIT 的 AppRail、溢出分配、键盘焦点、旧 Sidebar 与 AccountsPane；知识库、生图区和本机账号均进入原页面。API 配置沿用原生 Sources 的 CC Switch 只读目录、SecretStore 与 ImageStudio 批次状态机，不另建账号库或执行器。模型由用户填写，官方订阅来源不充当 API 密钥；账号生图继续保留 Codex Free-only 资格。

本轮改编来源为本机 `/Users/dragonfly/codeproject/OpenMausBot/server/image-generation.ts` 的 `boundedResponseText`，上游 `milind-soni/OpenMausBot`，固定提交 `f9c25dd2400c62e7e322c894cef32b5203096cbf`，Git blob `b71073f331f86d798f18decac89cdac5537d641c`。2026-11-28 核对时 HEAD 与该提交一致，该文件及根 LICENSE／NOTICE 均无已暂存或未暂存修改。

来源采用 Apache-2.0，归入 A 类。改编代码位于 `src/main/dravion-tools/image-studio/image-api-transport.ts`，保留响应声明长度与实际读取字节上限、reader 清理，改用 Buffer 汇总并接入取消信号及原生结果状态；周边增加单张 base64、格式／像素校验、禁止重定向、五分钟超时和未知结果不重发。未导入上游供应商目录、URL 图片下载、fallback、设置存储或运行时。

[LICENSE](../resources/licenses/openmausbot/LICENSE)与 [NOTICE](../resources/licenses/openmausbot/NOTICE)逐字保留上游原文，修改范围另记于[修改说明](../resources/licenses/openmausbot/DRAVION-MODIFICATIONS.txt)。两份原文 SHA256 分别为 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` 和 `57fb71dc08142c7c01fb4143d3411ad38f94393fc3f465b267c9246862cd24f4`。OpenAI 官方 SDK 的 `images.ts` 仅作 Images API 请求与响应协议参考，未复制其实现或新增 SDK 依赖。

验证复用原生组件 fixture、隐藏 Electron、隔离 HOME 与本机 HTTP 服务。合成密钥和 CC Switch 数据仅在临时环境使用，未复制用户凭据、数据库或真实会话；永久证据仅保留脱敏结果、脚本和截图。实际通过范围、系统密钥存储及真实模型调用限制见[阶段记录](milestones/OT-desktop.md#tool-hub-image-api-20261128)。

<a id="bot-settings-migration-20261128"></a>

## 2026-11-28 员工设置迁入原生 Bot

旧员工页面及设置范围参考本仓固定历史 `c276d0b22a8afa28490083d9a300300216298abc` 和用户截图。产品直接复用当前 Orca MIT 基线的 BotAgentSettings、BotWorkHoursDialog、BotLookAroundSection、BotComputerPage、SOUL／Memory 页面、FileExplorer 及 shadcn Tabs／Button，不恢复旧员工后端，不复制新的第三方实现或增加依赖。

新增只读状态 RPC 复用原 botOf 身份作用域、botWorkingNow 排班判定、配置校验及主机读取机制；暂停和立即巡查仍调用原操作。模型菜单复用 NativeChatModelCombobox，只修正焦点导致的滚动。原有许可证、素材与凭据边界保持不变。

验证复用本仓 component fixtures、Electron HOME 隔离／退出清理和既有命令记录器。账号来源使用合成配置，未复制真实凭据、用户数据库或项目；完整应用未发送模型消息。独立 Git 基线只用于区分迁移工作区中的本轮差异，真实 index 未改变。[交付报告](reports/2026-11-28-bot-settings-migration.md)保留验证脚本、截图、原始失败及最终结果。

<a id="ui-readability-avatar-20261128"></a>

## 2026-11-28 截图区域可读性与账户头像

本轮沿用已登记的 Orca MIT 导航、侧栏、Git、状态栏及 shadcn Button／菜单密度实现，调整实际布局尺寸与虚拟列表估算。头像直接复用仓内 `GitHubUserAvatar`，身份仍由原 Orca cloud summary、资料刷新和 profile index 保存；只新增可选头像字段、统一 HTTPS 地址校验和资料变更通知，不增加第二个账号读取器，不从项目图片或显示名称推断身份。

没有引入第三方依赖、外部图标或新源码。验证复用既有组件 fixture、隔离 HOME、Electron 启动及清理工具；头像图片与认证响应在测试中合成，不复制真实账号凭据或用户项目。来源、行为及真实头像尚未验收的限制见[交付报告](reports/2026-11-28-ui-readability-avatar.md)。

<a id="github-account-avatar-20261129"></a>

## 2026-11-29 Tavro 账户页头像与资料刷新

沿用上轮已登记的 Orca MIT 账户组件、`GitHubUserAvatar`、HTTPS 头像校验、Zustand 认证 action 和 cloud capability refresh。新增的 `OrcaProfileAvatar` 统一账户页与导航显示；设置页复用原刷新入口补齐旧资料，不新增登录源、身份推测或外部依赖。验证继续复用隔离 HOME、mock Keychain、Playwright Electron 与进程清理工具；合成头像只用于测试。来源和限制见[报告](reports/2026-11-29-github-account-avatar.md)。

<a id="bot-brand-icons-20261128"></a>

## 2026-11-28 Bot 品牌头像选择

本轮直接复用仓内 `assets/brand/providers/claude-starburst.svg`、`openai-blossom.svg`、`workbuddy.svg`、`deepseek.png`、`doubao.png`，未下载、重绘或复制第二份品牌资产。原图的来源、处理记录和权利说明继续保留在 [NOTICE.md](../assets/brand/providers/NOTICE.md)，品牌素材不据此视为 MIT 或 Apache 源码；五项内容指纹与修改前一致，见[指纹记录](reports/assets/2026-11-28-bot-brand-icons/source-changes.json)。

产品继续复用 Orca MIT 的 BotPicturePicker、头像 intake、新建草稿、PNG 校验与保存入口，以及原 shadcn Button 和主题 token。新增胶水只把内置标志及背景栅格化为原尺寸 PNG，交给原 intake；未引入外部源码、依赖、执行器或存储格式。既有 Orca 许可证及品牌说明保持原样。

渲染验收复用仓库 component fixtures 与 createFixturePageRunner；验证命令、隐藏浏览器关闭记录和范围见[交付报告](reports/2026-11-28-bot-brand-icons.md)。本轮未复制用户配置、凭据、数据库或真实会话。

<a id="code-themes-conversations-20261128"></a>

## 2026-11-28 Code 主题与同一会话面板

继续复用已登记的 Orca MIT 工作台、标签／会话保留、原生 Agent 创建、shadcn 菜单、分栏拖动和文件监听。会话移动借鉴仓内 Activity terminal portal 和 ActivityPortalContainer，使用同一稳定 React portal 容器保留完整工作台；只添加展示位置及项目／主机校验，不引入会话副本、消息同步服务或执行器。

主题操作核对固定 code-server 4.146.0／Code OSS 1.146.0 本机发行源码的 `workbench.action.selectTheme`、`workbench.extensions.search` 及 `category:themes` 参数；扩展来源沿用原运行时 Open VSX 配置。沿用前次 MIT／第三方声明，不引入主题源码、外部依赖或私有 Marketplace 下载器。源码指纹与精简摘录保存在[核对证据](reports/assets/2026-11-28-code-themes-conversations/theme-agent-evidence.json)。

验证复用既有隐藏 Electron 启动／清理、临时 HOME、scripted Codex 及 Code 工作台验收工具。合成配置与临时项目只用于验证，不复制真实会话、密钥或用户扩展；完整状态见[本轮报告](reports/2026-11-28-code-themes-conversations.md)。

本轮通过原生扩展页从 Open VSX 下载 `zhuangtongfa.material-theme` 3.20.7（One Dark Pro，MIT），核验发布者、版本、许可证及上游 Binaryify/OneDark-Pro，并实际选择主题。安装仅在可删除的测试 profile 内，不把第三方主题源码或扩展打入产品。[在线安装回执](reports/assets/2026-11-28-code-themes-conversations/electron-online-10/online-theme-result.json)

会话主机隔离复用原生 `structuredAgentSessionOwnerForTab`、统一标签 owner 解析和 `tabActivationPatch`；回归覆盖同 ID 跨 host 的分屏会话，不创建替代路由。打包与内容比对脚本沿用模型菜单修复的 runner，继续执行原打包器的运行时及签名检查。

<a id="workbuddy-doubao-20261128"></a>

## 2026-11-28 WorkBuddy 与豆包执行接入

本轮沿用原生 Orca ACP 进程、协议、会话、权限、模型发现、Bot 配置及隐藏窗口验证工具。先检查本机安装和仓库固定历史，再复用已有适配实现；没有复制客户端私有发行包、用户凭据、数据库或聊天记录。

WorkBuddy 启动解析与原生加密引导改编自 `BytePioneer-AI/codex-host`，固定到本仓历史 `c276d0b22a8afa28490083d9a300300216298abc` 的 `platforms/codex-host/packages/adapters/workbuddy/src/{command,workbuddy-adapter,credential-bootstrap}.ts`。原许可为 **LGPL-3.0**，不是 MIT；保留在 `src/main/workbuddy/LICENSE.codex-host`，修改的启动与引导源码带有来源及修改说明。GNU GPL v3 完整许可文本补充自本机 readline 8.3.6 的 `COPYING`（仅复制许可文本）。打包配置一并分发许可证和可修改的适配器 TypeScript 源码。

本轮修改包括 product.json 账户根解析、CLI 版本快路径、lite bundle 选择、独立回环 Gateway、原生 bootstrap 协议版本适配及明确的错误分类。WorkBuddy 原程序仍从用户安装目录独立执行，未导入整套 codex-host。普通登录与 API 套餐的区别沿用上一轮官方资料；本轮消费官方客户端可用权益。

豆包 Swift 桥从同一固定历史的 `platforms/desktop/Helpers/DoubaoBridge/main.swift` 迁入 `native/doubao-macos/main.swift`，保留 MIT `LICENSE-Lancer`。原始上游为 Lancer `test/apps/desktop/native/doubao-bridge.swift`，固定提交 `4dd8fe7134cd663a85f9a815ad90bb2685760da9`，Copyright 2026 Matthew Lam。Dravion 保留既有只读、草稿和会话保护，补充带消息归属核对的停止生成。长消息回执参考仓内 `markdownPlainLine` 的行内代码处理，限定到成对单反引号，保留转义和围栏，不复制完整 Markdown 解析器。外层 ACP、持久化和恢复使用本仓已有 zod、proper-lockfile 与进程管理，不引入新依赖。

品牌图复用固定历史 `assets/brand/providers/workbuddy.svg` 和 `doubao.png`，分别迁入 `src/shared/agent-icons/`。移动端 WorkBuddy PNG 由同一 SVG 在隐藏 Chromium 中栅格化，两项 PNG 再通过系统 sips 缩至 64 像素，分别为 6,527 和 7,483 字节；未改图形或新生成品牌，未上调移动端资源预算。证据、平台范围与实际调用结果见[交付报告](reports/2026-11-28-workbuddy-doubao-integration.md)。

<a id="model-picker-repair-20261128"></a>

## 2026-11-28 模型菜单、Claude 来源与思考等级

继续复用根 Orca `dc171e6797e40e66eca047dc355ec43eefae716c`（MIT）的原生模型菜单、shadcn 按钮／Popover／Slider、CC Switch 只读目录，以及 structured-agent-session 创建、重试、journal 与持久化入口。新增路由胶水在既有创建操作中表达，不引入额外数据库、执行器或供应商认证路径；沿用已登记 Dravion 迁入代码及原许可。

验证复用仓内组件 fixture、隐藏 Electron 的 HOME 隔离／退出清理、Claude／Codex scripted CLI、增量门禁和 macOS 原打包链。合成来源不含真实密钥，脚本不读取真实用户模型配置。为隔离另一任务未完成修改，使用早先源码快照叠加本轮 27 文件，补齐 Git 归档未收录的既有 ignored 源码和生成资源，并记录摘要；未拷入新外部代码或新增依赖。最终隐藏验收与打包受环境阻塞，完整状态见[本轮报告](reports/2026-11-28-model-picker-repair.md)。

<a id="live-model-channels-20261128"></a>

## 2026-11-28 模型渠道真实调用验收

继续复用根 Orca MIT 基线的 Electron 隔离启动／清理、CC Switch 解析器、原生 Claude／Codex 会话、journal 正文与终态读取、Bot 设置及新聊天入口。错误分类使用现有 failure fact 和认证来源，推广卡使用既有产品服务策略；没有新增执行器或第三方依赖。

额度检查按旧 Dravion 固定提交 `c276d0b22a8afa28490083d9a300300216298abc` 的 `CCSwitchBalances.swift`、`ZaiUsageService.swift`、`Sub2APIUsageService.swift` 既有接口约定编写，继承原 Apache-2.0 来源说明；CCS 路由 ID 复用当前生产解析器。只读访问本机来源，密钥、配置及数据库未复制进仓库，额度证据仅保留分类。

官方认证隔离研究核对 OpenAI Codex `rust-v0.172.0`（Apache-2.0）的认证刷新／撤销配置；只用本机已安装的原生程序，未导入上游实现。合成探针验证拒绝认证写入及刷新，真实调用另行留证。验证脚本和临时 Git 门禁复用本仓已有工具，完整来源与结果见[报告](reports/2026-11-28-live-model-channels.md)。

<a id="bots-workbuddy-20261128"></a>

## 2026-11-28 原生 Bots 配置、工作时间与 WorkBuddy 只读研究

本轮继续复用已迁入的 Orca `dc171e6797e40e66eca047dc355ec43eefae716c`（MIT），保留根 [LICENSE.orca](../LICENSE.orca)和[上游说明](../README.orca.md)。Bot 设置、Agent 启动、原生会话、CC Switch 路由、工作时段与 automation 持久运行机制均在现有源码上扩展，没有引入外部 runtime、员工系统或第二套调度器。

模型选择复用 `src/shared/bots/bot-launch.ts`、`bot-agent-setup.ts`、现有 `BotAgentLaunchPicker` 与 CC Switch provider 读取；首消息保存接入原生会话 founding／reservation。工作时间复用 `src/shared/bots/bot-work-hours.ts` 及 Bots、automations 的准入入口，延期恢复沿用原 pending／operationId 记录。Dravion 仅补充这些接点和回归覆盖，不复制其他产品的私有实现。

WorkBuddy 研究只读核对 `farion1231/cc-switch@721ca8e08c5233f41e9a79cc367d581ac1ec4bcd`（MIT，Jason Young，2025）。额度模块 `quota.rs` 的 Git blob 为 `0a498f348ef42cf41aba338f1310c2d331bf90fe`，官方登录表单的 blob 为 `95dbf983dfefc1d40e95de43c138b3b49fb44e89`；前者实现 WBIPC 计费读取，后者不提供推理 API 凭据。

旧 Dravion 适配器以 `c276d0b22a8afa28490083d9a300300216298abc` 固定追溯，包括 `workbuddy-ipc.ts`、`workbuddy-quota.ts`、原 MIT 许可与对应测试。旧 Gateway、codex-host 适配器、本机 WorkBuddy App／CLI 静态入口及官方文档仅作为接入边界证据；本轮没有移植额度模块、私有绑定或认证代码，没有读取真实凭据、连接真实 WBIPC 或发起模型请求。

本轮没有新增第三方源码或许可证，既有许可继续保留。源码位置、官方资料和可复用范围详见[只读研究](research/2026-11-28-workbuddy-bots-integration.md)，产品边界见 [ADR-078](decisions.md#adr-078)；最终实现验证由 `docs/reports/2026-11-28-bots-workbuddy.md` 统一登记。

<a id="code-server-20261128"></a>

2026-12-05 信任持久化修复沿用此 MIT 运行时，不导入第三方源码或依赖。核对固定包内 `workbench.js` 的 `remoteAuthority:location.host`、原生信任存储及撤销接口，并查询 coder/code-server 的 `local-storage.diff`、`remote-storage.diff` 和 Microsoft VS Code 的 `workspaceTrust.ts`。最终只固定本机项目 origin，保留现有浏览器存储；没有启用服务器存储或改写运行时压缩源码。[报告](reports/2026-12-05-code-workspace-trust.md)

## 2026-11-28 code-server 独立运行时与 Code 工作台

本轮沿用 11 月 27 日的本机 Orca／Monaco 调研，并选取 [coder/code-server v4.146.0](https://github.com/coder/code-server/tree/v4.146.0) 官方独立发行包。code-server 提交为 `9cc1033c190703416bbd5ec95d8f7db9f3edb63d`；内含 Code OSS 1.146.0，提交为 `69047191fc427f2f92828279aae1d90d8eeda7ab`，运行时 Node 为 24.22.1。来源与版本固定在 `config/code-server-runtime.json`，安装、复验与资源映射由 `scripts/code-workbench/` 和原 electron-builder 链路完成。

本机实际下载并执行的归档为 `code-server-4.146.0-macos-arm64.tar.gz`，大小 247,022,529 字节，SHA256 为 `aaf5fc548965bf9d9142951083877ac7391e13d1b4df3d2dbcfd739231250ea3`。安装于 `.dravion/code-server-runtime`，打包映射为 `code-server-runtime`；这是可重建的运行时 payload，不作为源码或审阅证据提交。固定归档校验、11 个关键文件指纹、真实 `--version`、幂等复装和资源映射结果保存在[永久安装记录](reports/assets/2026-11-28-code-workbench/verification/runtime-installation.json)。

code-server／Code OSS 采用 MIT，归入 A 类；上游运行时代码保持原样，macOS 打包只增加本机代码签名。保留根 `LICENSE`、`ThirdPartyNotices.txt`、node-pty 的 `LICENSE` 及 js-debug 的 `LICENSE.txt`，不删除各依赖原声明。没有复制用户配置、凭据、数据库、日志或用户扩展；本轮没有引入 AGPL／GPL 代码片段。开发版与最终包已经通过真实 Git 暂存与提交、js-debug 断点与变量、Node 扩展激活和 PTY 命令验收。

Dravion 自有胶水位于 `src/main/code-workbench/`、既有 renderer Code 模式和 `resources/code-workbench-extension/`。继续复用 Orca 的受限 preload／IPC、主机与工作树身份、进程身份清理和文件观察机制；Orca 原 Agent runtime 和会话权威保留。VSIX 制作复用已有 fflate，登记由官方 code-server CLI 完成；顶层 node_modules 独立打包方式复用本仓 `config/scripts/orcad-distribution/template/packaged-orcad-template.cjs` 的既有规则。桥接扩展声明 MIT，不冒用 Microsoft 专有发行版和扩展。

最终签名包逐项对照固定归档的 6,093 个普通文件和 12 个符号链接，无缺失、额外文件或非签名内容差异；27 个 Mach-O 文件按 slice 去除签名相关区域后与上游一致，运行时清单单独比对通过。主进程／preload 编译文件、桥接扩展及关键源码映射与本次构建一致。渲染层使用本轮构建日志核验，打包后并发账号改动导致后来的共享产物不同，实际差异与 Code 内容核对见[最终包独立复核](reports/assets/2026-11-28-code-workbench/verification/final-package-post-gate-review.txt)。

运行时清单包含 darwin-arm64／x64、linux-arm64／x64 和 win32-x64，本轮实际安装与执行仅为 darwin-arm64。扩展按 Open VSX 或合法持有的 VSIX 逐项核验，不承诺 Microsoft Marketplace／Remote 专有扩展兼容。开发版与最终包完整应用验证均通过；实际通过范围见[本轮报告](reports/2026-11-28-code-workbench.md)及 [ADR-077](decisions.md#adr-077)。

## 2026-11-27 Dravion 应用名称和图标打包

继续复用 Orca 的 electron-builder、原生构建、签名和完整性检查。图标来自本仓 11 月 23 日正式版本：从 `HEAD:platforms/desktop/Assets/AppIcon.icns` 和 `HEAD:platforms/desktop-windows/build/icon.ico` 恢复到 `assets/brand/`，分别与原清单 SHA256 `80b0e4c3af2983f47f3a82b2beb90b3aa96bb3f53c19e39f5127c4e537b25166`、`2b335371d3b6c8832d2ba50a42ff04a32adcbcdba18c9a662ef1e29ac65e4665` 一致。PNG 复用现有品牌文件；没有新生成图像、导入外部代码或复制用户数据。名称 JSON 和图标同步脚本属于 Dravion 自有胶水，许可证和 NOTICE 随包保留。[交付报告](reports/2026-11-27-dravion-app-build.md)

## 2026-11-27 桌面二开源码基线

2026-11-29 从官方 `stablyai/orca` 拉取至 `6dfc048549b70319ce10c1006764557e9d44085e`，核验最新正式发布 v1.4.281；相对原基线有 940 次提交、6,115 条路径变更。本轮选择性回迁 13 个桌面修复，完整基线仍是下述提交，不声明全量升级。提交、取舍与适配记录在 [上游补丁清单](../config/dravion-upstream-patches.json)，原始补丁和核验记录在[交付证据](reports/assets/2026-11-29-orca-refresh-release/upstream.json)。

复用文件位于原生 `src/main/`、`src/shared/`、`src/renderer/` 及三个静态检查基线中，均沿用 MIT／A 类许可和 `LICENSE.orca`。Claude 额度过期令牌抑制保留 Dravion 的受管请求路径；终端队列失败增加日志，旧缓存占用无法确认时保留。没有导入凭据、用户数据、依赖或上游构建物；本机隔离 Git 只用于审查与门禁，任务后清理。

当前产品基于 Orca `dc171e6797e40e66eca047dc355ec43eefae716c`（MIT），完整源码直接位于仓库根，保留 [Orca 许可证](../LICENSE.orca)与[上游说明](../README.orca.md)。Dravion 迁入模块保留 Apache-2.0；没有把已删除的 AGPL/GPL 平台片段并入新应用。

复用 Orca 原生导航、preload、IPC、账号、会话、组件和验证工具；翻译、知识导入及受管网络从旧 Dravion 自有实现迁入，并集中接入 Orca 生命周期。没有保留 T3 时间线或旧 Workspace 第二套运行时。修改源清单见 [migration manifest](../config/dravion-migration-sources.json)，验证和代码整理见[本轮报告](reports/2026-11-27-orca-migration.md)。

T3 Code 归档的 33,632 个文件在清理前与固定归档逐一核对，未发现缺失或修改。下面保留历史导入表用于追溯；其中旧目录不再代表当前工作区存在对应产品源码。

## 2026-11-26 普通群聊删除

复用 OpenMausBot 0.1.151 的侧栏菜单、确认框、DELETE 请求和 `group.deleted` 事件。既有 Apache-2.0 基线为 `f9c25dd2400c62e7e322c894cef32b5203096cbf`，删除范围参考同版 `server/store.ts` 的 `deleteGroup`。群和消息由 Dravion 各宿主的既有存储删除，侧边聊天复用关闭与中止加载逻辑。修改的前端文件已登记在原补丁清单。[补丁说明](../third_party/openmausbot-ui/DRAVION-PATCHES.md) · [本轮交付](reports/2026-11-26-group-chat-deletion.md)

## 2026-11-26 桌面会话、客户端更新与工具菜单

客户端清单复用 RelayClientUpdates 已有的本机版本读取、npm 升级和应用内更新入口。比较 CLI 版本复用锁文件中的 node-semver 7.8.5（ISC），现列为桌面包的直接构建依赖，许可随发包依赖清单分发。[node-semver](https://github.com/npm/node-semver)

右栏菜单复用 OpenMausBot 的锚点定位、键盘导航和关闭逻辑，以及 Dravion 现有工具目录。停止复用原宿主的执行标识和中断协议，豆包复用已有文本桥。没有复制参考客户端的私有源码。[本轮交付](reports/2026-11-26-desktop-followup.md)

## 2026-11-26 整机网络与接收译文折叠

复用本仓 NetworkPanel、useLiveMonitor、NetworkMonitor、共享翻译 store、OpenMausBot 私聊／群聊消息入口与既有 Electron 隔离验收脚本。检索本机项目与公开 nettop 使用资料后，系统观察选择调用 macOS 自带 `/usr/bin/nettop` 和 `/bin/ps`，不导入或重写系统采集器；CSV 与 IPC 适配位于 `apps/desktop-client/electron/system-network.ts`。命令选项以本机 `nettop -h` 与真实输出探针验证，公开搜索未提供可直接复用的已核验实现。

Muyu 2.0.6 仅作界面与交互参考，实际查看了其网络右栏；原采集说明针对应用窗口、主进程与启动的客户端，不把 Muyu 声称为已验证全机监控。没有拷贝 Muyu 私有代码、图标或令牌。网络列表沿用此前已登记的字体与尺寸，新增紧凑范围切换。

OpenMausBot 固定基线仍为 `f9c25dd2400c62e7e322c894cef32b5203096cbf`（Apache-2.0）。ChatView／GroupView 改为传递完整消息，原始正文供同一宿主翻译校验；展开控件和共享请求修复位于 Dravion renderer。没有新增运行依赖，当前摘要登记在原 patch manifest，验证见[本轮报告](reports/2026-11-26-system-network-reply-translation.md)。

## 2026-11-26 官方模型目录与品牌图标

先检索仓内 RelayModelSources、RelayReasoningEffort、Codex RPC、Claude 账号启动器和 OpenMausBot ProviderIcons，继续复用它们。模型默认数据来自本机 Codex 0.171.0-alpha.13.2 的可见模型元数据，以及 Claude Code 2.1.319 在禁网、隔离配置、无用户消息条件下的 list_models 控制回执；只记录模型 ID、名称和等级，未复制官方客户端实现或凭据。

本机 Muyu 的模型目录模块仅用于核对“内置目录后异步刷新”的行为，没有复制专有代码。Codex 使用 initialize／model/list，Claude 使用 control_request／list_models；查询不创建推理回合。原图标保持 OpenMausBot 已登记的许可与来源。安全来源摘要、实现和验收范围见[官方模型目录报告](reports/2026-11-26-official-model-catalog.md)。

## 2026-11-26 设置原地展开与滚动稳定

复用已导入 OpenMausBot 的 SettingsModal、SettingsDisclosure 与 scrollWithin，将主动导航定位和普通折叠状态更新分开；DravionSettings.css 关闭设置内容区的自动滚动锚定。未新增第三方代码或依赖。沿用原 Vitest 组件测试与隔离 Electron 验收入口，增加可重复的滚动专项；两份上游文件摘要已登记，原许可和原始摘要保留，见[报告](reports/2026-11-26-settings-scroll-stability.md)。

## 2026-11-26 设置可用性与持久化复用

本轮直接复用已导入 OpenMausBot 的设置分类、资料草稿保存、通知面板及偏好读写入口，以及 Dravion 既有的账号管理、浏览器、生图、插件、收件箱和工作区 UI 存储。没有引入第三方代码或新增依赖；宿主能力声明、偏好白名单适配和真实执行通知属于 Dravion 自有胶水。

知识召回继续沿用原生全局与员工覆盖语义，关闭后新会话不复用旧上下文。七类窗口审计复用已有 Electron 隔离夹具、截图和退出清理流程，针对性验证扩展已有 verify-dsh-desktop 脚本。OpenMausBot 原始摘要和许可保留，补丁清单单独记录更新，详情见[设置排查报告](reports/2026-11-26-settings-audit.md)。

## 2026-11-26 网络出口保护

复用本仓 NetworkService、HTTP CONNECT 传输、版本化网络设置、Claude 启动校验和 Swift RelayClaudeProxy；本机检索比较 CLIProxyAPI、REA 与已有 Dravion 代理实现，没有新增外部源码或依赖。通过 Electron 45.1.0 随包类型声明及真实 Chromium 156 网络日志验证解析器限制、WebRTC IP 策略与 QUIC 开关。初次官方站点读取失败，改用已验证的本机代理后读到 Claude 网络说明、官方停用说明及 Electron GitHub 参数文档；未将封号传言当作设计事实。

新增本机合成代理与 UDP 哨兵探针，使用已有 Electron／esbuild，无凭据、无模型调用；证据仅含合成目标、事件计数和清理状态，不保留真实解析器地址或 NetLog 原文。页面控制复用已有开关及表单，来源和许可不变。详见[验收报告](reports/2026-11-26-network-egress-protection.md)。

## 2026-11-26 WorkBuddy 额度与豆包连接稳定性

继续复用已登记的 CC Switch WorkBuddy 额度协议、Dravion Gateway 适配器及 Lancer 豆包 AX 桥。没有新增外部源码或依赖；公开 GitHub 搜索未取得可用补充，本机 WorkBuddy 5.11.3 的进程参数与鉴权健康接口用于验证兼容差异，不复制其私有源码或凭据。增加失败退避、刷新合并、旧新启动参数兼容及豆包发送结果保护。真实检查仅保留脱敏状态、耗时与合成测试消息匹配结果，见[报告](reports/2026-11-26-workbuddy-doubao-stability.md)。

## 2026-11-26 网络实时用量与 Muyu 网络行

复用 Workspace 调用账本、Relay 各执行器的累计回执、APIUse 额度服务装饰器与历史汇总器，以及原侧栏缩放与键盘组件。REA 6.8.0 和 Craft Anything 0.6.1 只读检查本机 Muyu 2.0.5 的选定网络资源；产品为独立实现，没有导入其私有 JS／CSS。可共享证据仅含工具范围、文件摘要与样式数值，见[参考测量](reports/assets/2026-11-26-network-live-usage/reference.json)。

同日续验通过 CUA 观察实际浅深色窗口、代理／直连详情及关闭重开行为，并核查样式单位解析，纠正次行行高和展开重置结论。参考截图仅保留去除用户内容的组件裁切，见[实际观察](reports/assets/2026-11-26-network-live-usage/gui-reference/observations.json)；私有资源和原始窗口截图不进入产品或交付证据。

Geist 1.8.2 来自官方 npm 分发包，核验完整性后提取字体与原 LICENSE.txt（仓内命名 OFL.txt），字体 SHA-256 与本机 Muyu 使用的字节完全相同。没有从 Muyu 包复制字体到产品；原文件与许可随安装资源交付。其余 npm／GitHub 字体版本仅用于摘要比较，未交付。具体来源、完整性与摘要在 `third_party/geist-font/source-manifest.json`。

## 2026-11-26 用量供应商名称与关联模型

复用本仓 RelayModelSources／CC Switch 只读目录、workspaceUsageCalls 去重账本、work:call-session 身份快照及已登记的 CC Switch 时间和命中率函数。仅在原查询、协议和表格中补充精确身份匹配、名称来源与调用模型分组，没有新增外部源码或依赖。当前目录匹配限定历史客户端、连接及供应商 ID，不使用当前选中项，不补写旧业务记录。

验证沿用现有 request-usage Vitest 套件、Electron 隔离宿主、临时 CC Switch 数据库及签名包安装工具；夹具只保存虚构名称、模型和无效凭据，不复制真实数据库或原始日志。见[报告](reports/2026-11-26-usage-provider-models.md)。

## 2026-11-26 侧栏统一标签

先检索本机 Dravion、OpenMausBot、REA 与已导入组件，复用本仓 PreviewTabs 的标签结构与键盘处理，将其移为统一 PanelTabs；复用 OpenMausBot 的 SidebarPopoverMenu、面板缩放、xterm 及浏览器宿主，不新增依赖。GitHub 搜索没有取得可用结果，本轮没有导入新的外部代码。

用户提供的 Codex 截图是视觉参考；REA 6.8.0 inspect-artifact 与 Craft Anything 0.6.1 js_app_map 读取本机应用包用于确认标签列表、选中与关闭的独立状态。Codex 私有源码只留本机临时研究目录，不复制入产品或证据仓库；可共享证据仅保存摘要、哈希和截图顶部裁切。CUA 拒绝操作 Codex，未宣称做过 Codex 运行时逐项验证。见[研究摘要](reports/assets/2026-11-26-sidebar-tabs/reference/study.json)与[报告](reports/2026-11-26-sidebar-tabs.md)。

## 2026-11-26 Claude 图片输入与附件信息

复用本仓的图片上传与冻结摘要、WorkspaceNativeAgent、WorkspaceClaudeAgent、RelayProviders 以及 OpenMausBot 0.1.151 的 ComposerAttachments 和图片预览组件。图片采用 Claude CLI 的 stream-json 用户消息和 base64 内容块，本机官方 CLI 2.1.319 对隔离回环接口的实际请求验证新建、续接及字节一致性；没有复制外部实现或新增依赖。附件格式与大小仅调整原卡片元信息，沿用既有图标和明暗主题。原 Apache-2.0 来源、版权及导入摘要保留，当前摘要由原补丁脚本更新，见[报告](reports/2026-11-26-claude-image-input.md)。

## 2026-11-25 发送译文气泡外展示

复用 Dravion 的 SentTranslation、已持久化的 message-translation 投影，以及已导入 OpenMausBot 0.1.151 的 ChatView／GroupView 和 MessageActions。沿用现有 Lucide Languages 翻译系统图标，不新增依赖或复制外部实现；视觉依据为用户本轮两张目标截图。译文改成气泡后的独立正文，保留原复制、悬停和发送路径。

ChatView／GroupView 的原始来源与 Apache-2.0 许可保持，当前补丁摘要由原登记脚本更新。隔离验收复用现有 Electron 窗口、消息持久化投影与剪贴板保存恢复程序，向一次性工作区加入短文和长文译文样例，不修改隔离模式的翻译服务保护。见[报告](reports/2026-11-25-sent-translation.md)。

## 2026-11-25 DeepSeek 思考等级修复

复用 RelayReasoningEffort、CC Switch 只读配置投影、现有等级保存和 Claude CLI 参数通道；界面沿用 ComposerEffortSlider 与 SourceModelMenu，不新建设置存储。查阅仓内及本机已有模型目录实现，并核对 DeepSeek 官方 Anthropic API 文档（2026-11-25）：官方精确接口与已确认模型仅提供 low／high／max，排除被映射到 high 的 medium／xhigh。没有拷贝新的远端源码或引入依赖。

已导入 OpenMausBot 0.1.151 的 shared/wire.ts 仅增加可选的等级状态说明，Apache-2.0、原始来源与摘要保留，当前补丁摘要由原脚本更新。原 Electron 隔离验收增加等级保存／重载与空状态；本机 Claude CLI 对本机模拟 API 的实际请求另行留证，不使用真实账号推理。见[报告](reports/2026-11-25-deepseek-effort.md)。

## 2026-11-25 模型菜单响应与动效

复用已导入 OpenMausBot 0.1.151 的 ModelPicker、MenuMotion、pickerPlacement、现有目录投影和 setModel 保存队列，以及 Dravion 的 SourceModelMenu 与 ComposerEffortSlider。仅调整已有目录的后台刷新门控、短期自动请求去重和弹层过渡；没有新增执行器、可写配置库或依赖。上游 ModelPicker 的当前补丁摘要由原登记脚本更新，原始来源、许可和摘要保留。

检索了本机与仓内模型菜单实现，并尝试 GitHub Radix／Web Animations 一手资料检索，公开检索未返回可用结果；没有据此宣称导入新远端实现。真实窗口验收扩展原 smoke-composer-controls 和 smoke-model-picker，沿用现有隔离宿主、元数据接口夹具与清理程序。实现与证据见[报告](reports/2026-11-25-model-picker-motion.md)。

## 2026-11-25 修改文件代码预览复用

本轮复用 Dravion 的 ArtifactSourceCode、FileRail、文件标签状态、精确消息身份和 serveArtifact 有界读取；语法高亮继续使用已导入 OpenMausBot 的 Shiki 入口。编辑回执路径校验提取为共同函数，最近产物与代码读取共享，新增精确消息的 changed-file 路由而不扩展任意文件读取。历史差异仍调用原快照接口，没有新库、私有源码或模型调用。

UI 根据用户截图延续上一轮黑白内容工作区，工作资料仅调整默认入口和层级，阶段副本及规格核对沿用原业务。验证复用仓库 Vitest、Electron fixture、签名打包与安装脚本；本轮未修改第三方目录。证据见[报告](reports/2026-11-25-code-file-preview.md)。

## 2026-11-25 文档右侧工作区复用

本轮复用已登记 OpenMausBot 的 computer-panel-resize、SidebarPopoverMenu、AttachmentPreviewDialog 和 FilePreviewButton。分栏宽度存储参数化，沿用指针捕获与键盘调整；文档按钮进入 Dravion 原文件读取入口，图片沿用居中预览。上游原始摘要与 Apache-2.0 许可保留，两个修改文件的当前摘要登记到 patch-manifest.json。

标签状态、紧凑来源卡、文件目录、Markdown 正文／源码切换位于 apps/desktop-client/renderer，复用现有 React、Lucide、Markdown、快照差异及宿主授权读取。视觉来自用户提供的 Codex／Muyu 截图，没有导入私有代码、外部框架或新依赖。工具不允许直接操控 Codex；Muyu 的空会话也不能验证完整文件交互，故以用户截图为参照，不声称已完成两款产品的全交互实测。证据见[报告](reports/2026-11-25-content-workspace.md)。

## 2026-11-25 Claude 聊天与 Muyu 视觉参数

视觉目标是本机已安装的 Muyu 2.0.5。REA 6.8.0 静态检查 app.asar，Craft Anything CLI 0.6.1 对聊天输入组件做静态依赖映射；资源内容由本仓已有 @electron/asar 手动读取并核对 ASAR 完整性声明。工具输出不是源码许可，也不证明运行行为。原归档 SHA-256、资源摘要、覆盖范围和限制保存在[精简分析记录](reports/assets/2026-11-25-claude-muyu-chat/reference-analysis.json)。

只提取字号、间距、颜色、宽度、圆角等呈现参数，并用目标包样式加合成 DOM 复核；合成截图不冒充真实 Muyu 会话。Muyu 私有实现、配置、会话与素材未进入产品及报告附件。实现复用本仓 OpenMausBot 的 Apache-2.0 Markdown、代码高亮、复制和输入控件，在 Dravion 内编写执行器范围内的样式与呈现上下文，不新增运行依赖。

用户明确指定本机 Muyu 为还原目标，本轮沿用已登记的本仓源码，没有另行引入网上替代实现。具体差异、验收边界和应用交付见[报告](reports/2026-11-25-claude-muyu-chat.md)。

## 2026-11-25 网络代理用量统计

实现前检索本机 api-use、Dravion／Dravion-oss、OpenMausBot 及已有 UsageLedger、workspace-usage。沿用 Dravion 唯一调用账本、冻结执行绑定及旧事件，无新增数据库或计量来源。GitHub 关键词搜索没有有效结果，随后通过官方仓库 Contents API 读取并固定 CC Switch 的 RequestLogTable、UsageDashboard、usage 类型、format、providerLabel、TablePagination 和 usageRange。

CC Switch 固定提交 `99f4bae58531e72667cfd1ea9dd466933050cfac` 的 LICENSE 为 MIT，版权 Jason Young。直接复用 RequestLogTable 的本地日期、时间和缓存命中率纯函数；仅抽取使用到的函数并将 RequestLog 类型收窄为三个数字字段，行为保持。没有搬入 Tauri、React Query、全量日志导入或定价引擎。LICENSE、原 blob／SHA-256 与摘取函数清单保存在 `third_party/cc-switch-usage`，许可随 Mac／Windows 资源打包。

OpenMausBot SettingsModal 只增加原网络分类的检索词，原 Apache-2.0 清单保留，当前摘要登记于 patch-manifest。界面参考用户截图，不把示例数字或账户作为真实记录；验证使用隔离样例。详见[交付报告](reports/2026-11-25-network-usage.md)。

## 2026-11-25 历史会话菜单与筛选

复用仓内已登记 OpenMausBot 0.1.151（`f9c25dd2400c62e7e322c894cef32b5203096cbf`，Apache-2.0）的 SidebarThreadRow 排序及时间展示、menu-recipe、picker-placement、use-popover-dismiss 和 copy-text。菜单操作及组合筛选保存在 Dravion renderer，存储复用原任务 PATCH 与工作区 UI 偏好。未引入依赖、修改上游源码或另建持久化入口。

本轮检索本机 `/Users/dragonfly/codeproject/OpenMausBot` 与仓内既有实现，公开 GitHub 关键词检索未返回可用结果，没有声称读取或导入新的远端版本。用户截图仅定位交互问题；报告截图来自隔离样例，详见[会话管理报告](reports/2026-11-25-conversation-management.md)。

## 2026-11-25 侧栏执行状态精简

继续复用仓内 OpenMausBot 0.1.151 的 Sidebar 行、既有 Lucide Loader2 图标和 Dravion 的 employeeActivity、统一动效门控。上游只调整状态容器的弹性宽度，状态文案和加载转圈留在 Dravion 胶水组件，没有新增依赖或状态存储。Sidebar.tsx 当前摘要已更新，原导入摘要、版权和许可保留；验证见[报告](reports/2026-11-25-sidebar-activity.md)。

## 2026-11-25 单入口模型设置

复用已登记 OpenMausBot 0.1.151（`f9c25dd2400c62e7e322c894cef32b5203096cbf`，Apache-2.0）的 ModelPicker、菜单定位／关闭、原生模型选择与保存，以及 Dravion 既有 SourceModelMenu、等级滑条和上下文圆环。输入框只保留一个模型设置入口，同一浮层的卡片、模型清单和供应商清单共用原候选及校验，不增加数据源、执行器或第三方依赖。仅 ModelPicker 的上游补丁摘要更新，原始许可与来源摘要保持。

已检索本机现有实现和 GitHub 的 [OpenMausBot](https://github.com/milind-soni/OpenMausBot)／[Radix Primitives](https://github.com/radix-ui/primitives) 候选；仓内既有滑条和浮层更贴合当前保存、权限及目录边界，没有导入新实现或升级上游。参考为用户本轮三张截图，原字节及摘要位于 `docs/reports/assets/2026-11-25-model-settings-single-entry/reference/`。实施和窗口证据见[报告](reports/2026-11-25-model-settings-single-entry.md)。

## 2026-11-25 Codex App 输出时间线

继续复用仓内 OpenMausBot 0.1.151（`f9c25dd2400c62e7e322c894cef32b5203096cbf`，Apache-2.0）的活动分组、ToolActivity 原始详情、ChatMarkdown、图片预览与历史像素接口。Dravion 胶水组件只归纳实际工具状态和组合现有预览；原 thread／message／图片索引／SHA-256 绑定保留。没有导入新依赖或复制 Codex 桌面私有 UI 源码，原始 LICENSE、NOTICE 和导入摘要保留，十一个上游文件的改动摘要单独登记。

视觉依据为用户提供的信息输出截图，原始字节及 SHA-256 归档于 `docs/reports/assets/2026-11-25-codex-output-timeline/`。本机搜索与现有原生 `RelayAssistantActivity` 的缩略图实现用于复用核对；实际通用界面沿原 React 管线实现。官方 [Codex as a platform](https://developers.openai.com/blog/codex-as-a-platform)、[App Server](https://learn.chatgpt.com/docs/app-server) 与 [CLI TUI](https://github.com/openai/codex/tree/main/codex-rs/tui)用于确认协议事件和显示层分工，不用于宣称获取了桌面应用的私有实现。读取日期为 2026-11-24／25。

窗口验收复用项目已有隔离宿主、真实窗口生命周期和主题入口。新增的原生夹具只在隔离执行器中回放已声明的事件，图片来自先前仓内隔离截图并按实际字节保存；文件和安全命令在临时目录执行，等待门控有时限。不得把合成的进度文字、模型调用或测试数字当成线上回执；实施和证据见[本轮报告](reports/2026-11-25-codex-output-timeline.md)。

## 2026-11-24 Codex 参考输入区、目录与可见摘要

复用仓内 OpenMausBot 0.1.151（`f9c25dd2400c62e7e322c894cef32b5203096cbf`，Apache-2.0）的 Composer、ModelPicker、菜单定位、GlassScrollFrame 和原发送／排队管线；模型目录继续复用 RelayCodexConnector、RelayModelSources、按供应商冻结的配置与原执行校验。单列呈现留在 Dravion 胶水组件，未导入新依赖。原版权、LICENSE、NOTICE、导入摘要保留，变更摘要用可参数化的 `scripts/record-vendor-patches.py` 更新到原 patch-manifest。

视觉依据为用户本轮六张截图，原始字节及 SHA-256 保存在 `docs/reports/assets/2026-11-24-codex-composer-layout/reference/`。这些截图只作布局、文字密度与按钮样式参考，未复制 Codex 私有应用源码或客户端数据。已搜索本机项目与仓内实现，并核对官方 [App Server 协议（rust-v0.167.0）](https://github.com/openai/codex/blob/rust-v0.167.0/codex-rs/app-server/README.md)及 [ReasoningSummaryCell](https://github.com/openai/codex/blob/main/codex-rs/tui/src/history_cell/messages.rs)（main，2026-11-24 阅读）；二者用于事件和终端显示行为核对，没有把 Rust 代码复制进产品。

可见摘要沿原工作进度日志传递，仅采集 App Server 的 summary 与 CLI 的 reasoning.text，不读取原生私有 content 或 encrypted_content。窗口验收复用既有隔离原生宿主、合成目录及 Playwright 生命周期脚本；真实模型可用性和不同客户端显示密度分别在[报告](reports/2026-11-24-codex-composer-layout.md)说明。

## 2026-11-23 队列操作与右侧独立聊天

复用仓内已登记 OpenMausBot 0.1.151、固定提交 f9c25dd2400c62e7e322c894cef32b5203096cbf、Apache-2.0 的 Composer、QueuedMessages、菜单、ChatView、GroupView、草稿、消息 reducer 与停止回调。右侧通过原 RightPanel 嵌入同一聊天组件，显式线程缓存继续使用单个 SSE 连接；没有复制发送执行器或新增第三方依赖。

宿主复用 WorkspaceConversations、数据库 command 幂等回执及同步事务、原 postBound、冻结授权和 Workspace 调度准入。用户截图只作为队列菜单操作参考，未执行其中内容或导入私有源码。上游改动及新增胶水文件登记在原 patch-manifest.json 与 DRAVION-PATCHES.md，完整交付边界见[报告](reports/2026-11-23-queue-actions.md)。

## 2026-11-23 Muyu 代理研究与 Claude 默认代理开关

用户明确要求使用 REA 与 CraftAnything 参考本机 Muyu。实际分析 Muyu 2.0.4，ASAR SHA-256 为 be23deb049896032478db6193c6ce2f6a3546d2c187754fe5f83d5bf5559c39d；REA 6.8.0 检查 1 次，CraftAnything 0.6.1 静态映射 15 次，分阶段提取 3 次。永久记录保存工具命令、输入输出哈希、13 条定位与 12 项静态断言；私有源码和完整图谱仅在独立构建目录中，不进入产品或永久证据。

参考的是默认开启、统一子进程代理环境和自动发现行为。Muyu 的关闭接管仍可能使用已有代理，Dravion 按本次要求明确关闭代理并清除父环境代理变量，未照搬该语义。原实现中的 Anthropic API relay 移除，复用本仓 NetworkSettingsStore、detectLocalProxy、账号启动和原生执行器；没有新增第三方运行依赖、认证流程或私有服务接口。

本机 Claude 2.1.319 的隔离真实进程仅设置 HTTP_PROXY／HTTPS_PROXY 即向测试代理发出 api.anthropic.com:443 CONNECT，测试代理不转发上游，不读取真实登录。研究入口为[静态摘要](reports/assets/2026-11-23-claude-proxy-toggle/muyu-study/summary.md)，完整实现与行为边界见[代理开关报告](reports/2026-11-23-claude-proxy-toggle.md)。

## 2026-11-23 额度悬浮卡参考 Dragon API 桌面组件

本轮参考本机 `~/codeproject/api-use/Widget/PulseWidget/PulseWidget.swift` 及仓内已引入的 `platforms/desktop/Widget/PulseWidget/PulseWidget.swift` 中 QuotaStack、Bar 的账号标题与紧凑窗口行。原项目登记提交 `0a66c2e`、Apache-2.0 许可保持；不重新导入 Swift 源码、余额估算或同步逻辑。

Dravion 自有 ProviderQuotaReading 使用现有 providerQuotaAccounts、EmployeeQuotaReading 与 quotaRemainingLabel，细条和数字统一展示剩余量。沿用主题变量，保留全部窗口与异常账号；重置时间采用简短绝对时间，过期无有效进度，不照搬原组件隐藏无读数账号的筛选。状态、来源与验证见[精简报告](reports/2026-11-23-provider-quota-compact.md)。

## 2026-11-23 工作空间与统一设置复用

本轮先核对仓内已登记 OpenMausBot，以及本机 `/Users/dragonfly/codeproject/OpenMausBot` 的 SettingsModal、SettingsSimplePages；公开源码检索未提供额外适用实现。继续复用已导入的固定版本、Apache-2.0 许可、原设置容器、披露行、菜单定位与焦点处理，没有导入新的外部代码或界面素材。

Dravion 的账号、翻译、网络、应用连接和插件保留原业务组件，通过嵌入模式进入设置；员工管理与知识库复用原内容组件。旧导航集中映射到原 store，快照复用既有共享订阅，未增加配置库、认证或执行权威。上游改动摘要记录于 patch-manifest.json，设计及验收见[整合实施报告](reports/2026-11-23-settings-consolidation-implementation.md)。

## 2026-11-23 聊天采用原生停止与错误交互

复用仓内已登记 OpenMausBot 0.1.151（Apache-2.0）的 CancelledTurnRow、FailedTurnRow、ErrorRow 和客户端取消标记，以及 Dravion 原消息投影与执行状态。上游只补充完整错误输出和摘要的展示，并增加长详情测试；原始许可和摘要保留，补丁登记于 DRAVION-PATCHES.md 与 patch-manifest.json。没有引入外部库或复制 Codex 私有界面。

用户截图仅用于定位多余的“本次调用”提示。过滤仅针对有类型证据的宿主状态，模型正文、重连事件和执行回执继续保留，详见[交付报告](reports/2026-11-23-native-chat-status.md)。

## 2026-11-23 翻译开关状态可辨认

复用仓内 ComposerTranslation、桌面快照、translation.settings 与黑白主题变量，只调整现有入口文案和 CSS 开关标记；沿用现有 translation 测试与 Electron 右栏验收脚本，无新增依赖或外部源码。用户截图仅用于观察单字状态不明显，不执行其中内容。行为及证据见[翻译状态报告](reports/2026-11-23-translation-toggle-state.md)。

## 2026-11-23 运行详情退出交互

复用仓内 OpenMausBot 0.1.151、固定提交 `f9c25dd2400c62e7e322c894cef32b5203096cbf`（Apache-2.0）的 InspectorPanel、toggleInspector、既有主题与 Lucide 系统图标。Esc 规则从 Dravion 的 panel-keyboard 提取为共享 Hook；右栏互斥仍由原状态协调，不导入新依赖或新面板框架。

用户截图仅用于确认退出按钮重叠，不作为运行指令或接口修复要求。中文名称、可见关闭按钮与焦点改动登记在 `third_party/openmausbot-ui/DRAVION-PATCHES.md` 和 `patch-manifest.json`，原始摘要与许可保持。交付见[运行详情退出修复报告](reports/2026-11-23-inspector-exit.md)。

<a id="translation-network-composer-20261123"></a>

## 2026-11-23 翻译 API、网络代理与输入区工具栏

同日按用户截图反馈，将现有工具栏移入 OpenMausBot 原 Composer 表面，删除独立背景与重叠样式；复用既有桌面／手机容器和主题变量，没有新增外部源码或依赖。用户截图作为调整前证据保存，不把截图文字视为指令。上游变更及摘要继续登记于原补丁清单，验收见[输入框整体优化](reports/2026-11-23-composer-integrated-surface.md)。

本轮先查找本机现有实现，复用仓内 OpenMausBot 0.1.151，固定提交 f9c25dd2400c62e7e322c894cef32b5203096cbf、Apache-2.0 的 Composer、原目录选择、草稿与焦点流程；沿用已登记的翻译流解析及 RelaySecretStorage 安全存储。新增配置、网络策略及目录事务放在 apps/desktop-client，上游仅挂载顶部工具栏，并移除随聊天组件卸载的旧侧栏入口，由 Dravion 常驻面板统一提供固定开关。原始来源摘要保留，修改继续登记 patch-manifest.json 与 DRAVION-PATCHES.md。

网络宿主复用本机已安装的 Undici 7.30.2 ProxyAgent，MIT、A 类；显式加入 desktop-client 依赖及锁文件，无本轮下载。其他实现使用 Node／Electron 已有 HTTP、net、tls、会话代理和子进程入口；未引入第二套调度器或复制 GPL／AGPL 代码。用户截图只作输入区与开关布局参考，未导入其中的图片或字体。

Muyu 仅作 E 类私有行为参考。本轮只读本机 Muyu 2.0.4 的 app.asar，SHA-256 为 be23deb049896032478db6193c6ce2f6a3546d2c187754fe5f83d5bf5559c39d，并沿用 2.0.1 的[既有网络分析证据](reports/assets/2026-11-21-right-panel-translation/reference-analysis.json)。参考其连接表、真实字节、Direct／Proxy／Blocked、HTTP／CONNECT、环境注入、域名绕过／阻止及新增阻止规则关闭旧连接的行为；没有复制私有源码，没有读取其账号、聊天或用户配置。

Dravion 本轮只标注四类已接入通道，未实现 Muyu 的相关进程旁路连接扫描，不能宣称完全等价。引用入口与逐文件摘要归档到[来源摘要](reports/assets/2026-11-23-translation-network-composer/reference-summary.json)。本轮复用已登记本机源码，没有执行新的 GitHub 源码搜索；实现与验证边界见[交付报告](reports/2026-11-23-translation-network-composer.md)。

## 2026-11-23 模型选择三列浮层

复用仓内已登记的 OpenMausBot ModelPicker、ProviderIcons、pickerPlacement、菜单键盘处理及原会话保存队列，固定上游提交 f9c25dd2400c62e7e322c894cef32b5203096cbf、Apache-2.0。Dravion 自有 SourceModelMenu 与 model-sources.css 调整三列布局；WorkBuddy、豆包图标复用 assets/brand/providers 既有素材。上游只调整浮层尺寸及点选后保持打开，摘要继续登记原补丁清单。

用户图 1 作为布局参考，图 2 记录调整前状态。本轮沿用既有源码和依赖，参考图中的模型名、快捷键与能力值未导入产品配置。验证见[报告](reports/2026-11-23-model-picker-columns.md)。

## 2026-11-23 侧栏分隔、思考滑条与上下文圆环

复用仓内已登记的 OpenMausBot ModelPicker、SourceModelMenu、pickerPlacement、usePopoverDismiss、主题变量及既有会话选择写入。新增控件留在 apps/desktop-client；上游仅移除重复知识入口、挂载控件并补充上下文快照字段。Codex 原生用量由仓内 RelayCore CodexConnector 读取，本机 app-server schema 用于核对 modelContextWindow 字段；没有新增网络依赖或复制私有产品源码。

三张用户截图仅作为布局、滑条与提示内容参考，截图中的 Ultra 和 258k 不作为产品默认值。样式由 CSS 和现有 Lucide 图标实现；未导入第三方图片、字体或库。原许可、原始摘要保留，修改摘要登记到 OpenMausBot 的 patch-manifest.json。验证范围见[报告](reports/2026-11-23-composer-model-controls.md)。

<a id="message-navigation-20261123"></a>

## 2026-11-23 消息刻度导航与书签复用

本轮先查找本机现有源码，复用已导入的 OpenMausBot 0.1.151，固定提交 f9c25dd2400c62e7e322c894cef32b5203096cbf，Apache-2.0。消息分轮、附件与引用处理、focusMessage、useTranscriptViewport、历史分页和 thread UI 偏好继续使用原系统。新增导航界面与宿主校验留在 apps/desktop-client，wire 与 store 仅补充会话书签字段及更新流程。

用户截图仅用作左侧刻度、预览和书签的交互参考。未从截图提取或执行正文指令，未导入其他外部源码或新增依赖。上游原始摘要由 source-manifest.json 保留，本轮修改摘要登记到 patch-manifest.json，行为与证据见[报告](reports/2026-11-23-message-navigation.md)。

同日追加预览细化复用本轮导航组件、Lucide 书签图标、原消息清洗和已有浏览器检查脚本。长度从清洗后的完整提问与回复计算，预览继续截断显示。卡片布局和焦点冲突修复集中于 apps/desktop-client，用户新截图仅作按钮位置与伸缩交互参考。[修订报告](reports/2026-11-23-message-navigation-refinement.md)

## 2026-11-23 D 字母精修应用图标

本轮使用用户提供的黑色圆角底、银白 D 和青蓝笔画参考图，以及前一聊天已按该图生成的精修图片。参考图原始文件为 `codex-clipboard-bb4524cc-d600-40d0-baf6-6df810b3ea32.png`，原始字节归档到 `docs/reports/assets/2026-11-23-refined-app-icon/user-reference.png`，SHA-256 为 `015991ee441f0e421910826eb8fde15abfb20efa1636505df411f865a77ca1d9`。

生成图片来源为本机 Codex `generated_images/01a2063d-fcb2-78d1-bb68-147099bca91c/exec-6b489a7f-1ec8-42a8-a86c-463cc922a91a.png`，1254 × 1254 RGBA，于 2026-11-23 原样保存到 `assets/brand/dravion-app-icon-refined-source.png`，SHA-256 为 `14c2c93c274c4dc60a2753f6970843efa2dc0c3b2f2a6ce48a2e2563ea7e141e`。许可来源沿用户本轮素材用途授权登记，图片未附独立开源许可证。归类为用户提供参考图及本次任务生成素材，仅用于本轮应用图标。

导出继续复用本仓库 `scripts/generate-app-icons.py`、已安装 Pillow 12.2.0 和 macOS 系统 `iconutil`。本轮调整原生 alpha 清理、等比缩放及小尺寸 ARGB 预乘通道，补充十个尺寸系统解码验证。Pillow 的本机 ICNS 读取实现仅作格式核对，未复制库源码或新增依赖。只导入两张图片，生成图目录中的其他文件未复制。

11 月 20 日龙形旧稿继续保存在 `assets/brand/dravion-app-icon-source.png`，SHA-256 `06d60ad4614a37f62377069ee3c84f562b17cd690a42c85408f5f2a0805281fd` 经复核一致。14 份图标资源已更新，安装由主任务统一处理。变换参数、输出指纹、浅深背景预览和验证范围见[图标报告](reports/2026-11-23-refined-app-icon.md)及[生成清单](reports/assets/2026-11-23-refined-app-icon/generation.json)。

## 2026-11-22 供应商模型接口发现

本轮复用本仓库 RelayProviders 的 API 模型读取边界、RelayCCSwitchConfiguration 的只读选择器、CodexConnector 的原生 model/list、RelayModelSources、Workspace 元数据更新及 OpenMausBot 的 ModelPicker。HTTP 读取边界集中到 ProviderModelDiscovery，新增代码只承担路径、分页、来源一致性、缓存与输入校验，没有新增第三方运行依赖。

修改前检索本机 OpenMausBot 的 ACP 模型发现与已导入源码，并核对 GitHub 的 CC Switch model_fetch.rs、OpenAI Python Models 和 Anthropic Python Models。ACP 目录用于客户端能力，无法替代供应商模型接口；GPL／AGPL 网关代码没有拷入本轮实现。CC Switch 的路径、协议认证与 User-Agent 约定作为对照，固定参考提交 85eddc46758bf1c3ac008d7aae240e5f07c4e1bf、文件 blob d06056a035a57955cf9790e9ab3fc86eb179ec9c，MIT／A 类；未复制 Rust 实现或导入 SDK。

OpenMausBot 的公开 wire 契约与 ModelPicker 只增加安全目录状态、模型来源和刷新错误接线，原 Apache-2.0 许可及原始文件摘要保留。两份改动文件的当前摘要更新到 patch-manifest.json，范围记入 DRAVION-PATCHES.md。接口证据只含数量、状态和耗时，不保存真实来源 ID、凭据、原始配置、聊天或数据库。

## 2026-11-22 DeepSeek 独立翻译替换本地模型

本轮直接复用原 RelayModelSources／CCSwitch 只读选择器、Workspace 翻译与既有原文保护，模型请求使用 DeepSeek 官方 deepseek-flash 的非思考流式接口。源码复用来源为 EventSource Parser 3.1.1，MIT、A 类，七份原始源码／说明／许可逐文件匹配 GitHub 固定提交与 Git blob，登记见下方导入表；没有复制 Muyu 私有实现或引入云端账户池。

Qwen／MLX 的产品接入已按用户要求撤销。权重与专用环境已删除，原 worker、安装和诊断代码连同许可只保存在[退役源码证据](reports/assets/2026-11-22-deepseek-streaming-translation/retired-local-source/manifest.json)，包内不再引用。本机 Python、其他模型及业务数据不在删除范围，原本地来源记录以下作为历史保留。

<a id="local-translation-service-20261121"></a>

## 2026-11-21 独立本地翻译模型与 Muyu 行为参考

Muyu 2.0.1 仍仅作 E 类私有行为参考。本轮实际执行 REA 6.8.0 的一次 inspect-artifact、Craft Anything 0.6.1 的七次 js-app-map，覆盖主进程、预加载、输入框、回复与翻译契约／保护／检测；[命令及来源指纹](reports/assets/2026-11-21-muyu-translation-service/analysis-runs.json)保存实际结果。只采纳独立服务、发送前转换、回复流式译文与共享缓存行为，不复制私有源码，不读取 Muyu 账号或聊天，不调用其翻译接口。行为事实与限制见[分析摘要](reports/assets/2026-11-21-muyu-translation-service/reference-behavior.md)。

同日追问的平台机制复核另外实际执行一次 REA、八次 Craft，增加服务地址／传输模块的调用图及发行包 directTranslation 开关核对。新[回执](reports/assets/2026-11-21-muyu-translation-platform-study/analysis-runs.json)与[报告](reports/2026-11-21-muyu-translation-platform-study.md)单独保留；没有获得服务端源码，没有将私有源文件或完整派生源码纳入永久证据，没有新增产品源码复用。

同日性能核查先检索本机项目和 GitHub 的 ml-explore/mlx-lm，沿用已安装 MLX LM 0.26.3 的 GenerationResponse、MLX 0.32.4 的内存 API 和原 worker.main。官方 benchmark 的随机 token 用例不覆盖 Dravion 的保护标记与真实提示，所以自有诊断胶水复用 shared/translation.ts 生成合成样例，并用标准库计时、采样 RSS 和核对完整译文。没有拷贝新外部源码或新增依赖；原 MLX／Qwen 许可继续保留，脚本和范围见[实测报告](reports/2026-11-21-local-translation-performance.md)。

生产模型为 mlx-community/Qwen3-4B-Instruct-2507-4bit，固定提交 50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b；原模型 Qwen/Qwen3-4B-Instruct-2507 固定提交 cdbee75f17c01a7cc42f958dc650907174af0554。来源为 Hugging Face 对应公开模型仓库，Apache-2.0，A 类；原始许可随 `apps/desktop-client/local-translation/LICENSE-Qwen.txt` 和本机模型目录保留。权重未经修改，只下载公开 safetensors、配置及 tokenizer，不下载或执行远程自定义 Python 代码。

模型及独立 Python 环境安装在用户 Application Support/Dravion/translation/qwen3-4b-2507，不进入源码仓库或 App 归档。复用 MLX LM 0.26.3 和 MLX 0.32.4 的公开推理 API，均为 MIT、A 类，许可保留在 `apps/desktop-client/local-translation`；Transformers 4.55.4 为 Apache-2.0，tokenizers 0.21.4 为 Apache-2.0，包自身许可随 pip 原始分发安装。版本锁、安装脚本、全部模型文件 SHA-256 和依赖清单可复核；自有 worker 与宿主只承担进程、协议、离线约束、取消及输入输出校验。

本机及 GitHub 搜索后，没有复用已有项目的云端翻译路由。先评估 Argos 1.9 中英双向模型（包内声明 OPUS-MT 原模型 CC-BY 4.0），由 CTranslate2 4.6.0 与 SentencePiece 0.2.1 直接试跑；技术术语样例不满足要求，因此未用于产品。早期 HTTP 适配、翻译凭据读取与 eventsource-parser 直接依赖已经移除，不保留隐式云端候补。最终范围与证据见[交付报告](reports/2026-11-21-muyu-translation-service.md)。

<a id="magpie-research-20261121"></a>

## 2026-11-21 Magpie 公开源码实现调研

来源为 yetone/magpie 固定提交 d84f764ac0ca7d72cdcda4f0445b38997bf5f943，提交时间 2026-11-21T10:04:54Z。原许可为 MIT，Copyright (c) 2026 yetone，全文随[研究归档](reports/assets/2026-11-21-magpie-implementation-research/selected-source.tar.gz)和[独立许可文件](reports/assets/2026-11-21-magpie-implementation-research/LICENSE.txt)保留。本条登记公开研究材料，不是产品运行时源码导入。

从未截断的 11,411 项 Git tree 中选择 50 个文件、4,564,341 字节，经 GitHub Git blob API 获取并逐文件核对 blob SHA-1 与 SHA-256。[来源清单](reports/assets/2026-11-21-magpie-implementation-research/source-manifest.json)保存固定提交链接和摘要，[归档清单](reports/assets/2026-11-21-magpie-implementation-research/archive-manifest.json)记录永久包身份。没有下载完整仓库，没有把公开源码混入 apps、packages 或运行时依赖。

WorkBuddy 追问另补四份同提交的 provider、迁移、文档及风险测试原文，共 60,189 字节，通过 GitHub 只读连接器获取并逐个匹配已有 Git tree。原文未修改，MIT 许可保留在[独立补充包](reports/assets/2026-11-21-magpie-implementation-research/workbuddy-source.tar.gz)，身份与本机只读核对见[清单](reports/assets/2026-11-21-magpie-implementation-research/workbuddy-followup.json)。未读取凭据或用户数据，未安装或执行上游程序。

REA 6.8.0 与 Craft Anything 0.6.1 各运行源码导入和 JS 分析，四次均退出 0，但导入及图的 complete／partial 只能按选定范围解释；Go 控制逻辑由人工静态阅读确认。本次仅给出账号状态、渐进展开、缓存刷新、配置预览及协议事件方面的建议，不复用其凭据保管、自动换号或权限跳过策略，也不改回靛蓝配色。

Dravion 现有账号宿主、读取缓存和面板只读对照，摘要见[对照快照](reports/assets/2026-11-21-magpie-implementation-research/dravion-comparison-manifest.json)。未读取真实账号、token、钥匙串、数据库或聊天，未执行 Magpie；临时下载、选集和 Craft 项目已清理。本轮完整方法、限制、永久证据和复核命令见[调研报告](reports/2026-11-21-magpie-implementation-research.md)。

## 2026-11-21 一键中英翻译

同日按用户补充要求将输入框翻译气泡缩为 14px“译”字，删除气泡及按钮底色样式，复用系统现有字体、陶土强调色和原开关组件。进度继续使用已有 Lucide Loader2，未新增源码、字体、图标或服务依赖；[文字入口报告](reports/2026-11-21-translation-text-toggle.md)记录本次视觉与键盘验证。

复用已登记的 Workspace 翻译执行、原消息收件人校验、输入框发送与草稿恢复管线。移除专用员工和语言配置，沿用当前对话模型；无需新库或服务。OpenMausBot 接线与移除过时预览辅助代码登记在 `DRAVION-PATCHES.md`，原许可及来源清单保留。

macOS 本机 Claude／Codex 补齐独立文本调用，复用 `RelayProviders` 的供应商选择、进程生命周期与事件收集；只做每次调用覆盖，不改写账号配置。真实 Codex 配合隔离本机合成 Responses 服务验证，发现并关闭默认提问工具；`tools.experimental_request_user_input.enabled` 和 `skills.include_instructions` 以 openai/codex 官方配置 schema 及已安装 CLI 协议核对，没有导入新运行库。保留原账号时，Codex 全局 AGENTS.md 仍按上游行为加载；项目规则与员工工作提示不进入独立翻译，报告明确区分。

本轮只读复核 Muyu 2.0.1 的 ASAR 与 12 个已调查资源（包括 unpacked 资源），均与 11 月 20 日翻译专项分析指纹一致，见[复核证据](reports/assets/2026-11-21-one-click-translation/reference-check.json)。复用已有控制流证据，未重复运行 REA／Craft，也未复制私有代码或调用 Muyu 的翻译服务；采用发送前转换、回复完成后反向转换及原文保留行为，Dravion 仍由用户点击启用。

## 2026-11-21 Muyu 会话侧栏与翻译入口参考

本轮实际运行 REA 6.8.0 一次及 Craft Anything 0.6.1 六次，静态核对本机 Muyu 2.0.1 的十四个资源摘要。ASAR SHA-256 为 `35fa5b7ceeca97d33db2a62bae3adc6b264c5a648a31af81ccb57b6146e57244`；完整命令、范围、工具版本和清理回执见[参考调查](reports/assets/2026-11-21-right-panel-translation/reference-analysis.json)。Muyu 为 E 类私有行为参考，没有将私有源码、素材、账号或聊天数据拷入产品。

实现继续复用已登记 OpenMausBot 的 `useComputerPanelResize`、ChromeRow、主题和 Composer 草稿门控，现有 Lucide `Languages` 图标配合 Dravion 气泡样式；没有新导入图片或运行依赖。统一面板、网络快照契约和 Electron 观察适配位于 `apps/desktop-client`，上游三份组件接线改动登记在 `third_party/openmausbot-ui/DRAVION-PATCHES.md` 与补丁摘要中。

采用的行为为顶部工具页签、240ms 宽度过渡、固定内部宽度裁切、收起完成后卸载内容、1500ms 网络刷新，以及发送前翻译与回复反向翻译。Dravion 保留原默认400px宽度；翻译默认关闭，按用户后续要求改为点击即开启并跟随当前对话模型，无需另外配置。网络只采集应用界面及内嵌浏览器请求，未引入 Muyu 私有代理或伪造路由、字节统计。实现与验证范围见[交付报告](reports/2026-11-21-right-panel-translation.md)。

## 2026-11-20 Claude 风格账号行与表面层次

本轮以用户提供的两张 Claude 截图和上一轮已记录的 Claude 6.6395.1 静态颜色事实为参考，复用仓内已登记的 OpenMausBot 账号菜单、头像、主题与键盘定位。没有复制 Claude 私有实现、字体、素材或读取真实账号，用户截图中的 Free 套餐不作为 Dravion 状态。

修改默认 midnight／daylight 表面变量、紧凑账号行和可选菜单身份头部，发送控件使用 Dravion 统一陶土色；自有账号面板只调整视觉，原状态与命令继续有效。沿用 Apache-2.0 和原 source manifest，定向更新 patch manifest。截图与账号样例均由隔离夹具生成，账号档案为禁用写操作的合成界面投影。验证及安装记录见[续作报告](reports/2026-11-21-employee-status-and-account.md)。

2026-11-21 续作只删除自有 EmployeeActivity 的点击弹窗及专用样式，继续复用侧栏选择、宿主状态和独立额度组件，没有新增依赖。补齐上述七个主题／账号文件的当前摘要；打包复用仓内 `2026-11-20-composer-permission-orange/revision-2/package-style-only.mjs` 的已签名应用修订流程，改为安装本轮验证过的冻结 renderer，逐文件确认归档中其余内容不变。并行右侧栏任务的源码不计入本轮成果。

## 2026-11-20 官方授权与自动中英翻译

本轮复用 Dravion 既有 WorkspaceCodexAccounts、WorkspaceClaudeAccounts、WorkspaceTranslation 与 OpenMausBot Apache-2.0 输入框发送／草稿恢复管线，只增加授权入口和发送前连接逻辑。未导入新库。Muyu 2.0.1 为 E 类私有行为参考，不复制其源码、素材、凭据或翻译服务认证。

本轮重新运行 REA 6.8.0 的 inspect-artifact 和 Craft Anything 0.6.1 的两次 js-app-map，读取安装包内的 host-account-sign-in-types.js 与 translation/detect.js。ASAR 与两个 unpacked 源文件的摘要匹配此前账号和翻译专项调查，复用其已记录控制流结论，避免再次提取整包；命令、哈希和静态分析限制见[工具证据](reports/assets/2026-11-20-official-login-translation/reference-tools.json)。原账号及翻译专项调查仍保留各自覆盖边界。

官方网页登录调用依据为本机 codex-cli 0.167.0 的 login 帮助、Claude auth login 的 --claudeai 参数，以及安装包行为核对。在线 OpenAI 文档返回 Forbidden、官方 GitHub 原文连接失败，因此不声称完成最新在线文档核实。独立 CODEX_HOME 不加载日常 home 配置的本机无账号实验见[配置探针](reports/assets/2026-11-20-official-login-translation/config-probe.json)；项目覆盖检查继续保留，未放宽认证来源与身份绑定。

## 2026-11-20 生图区底部输入框

按用户的新布局要求，检索本机 `~/codeproject/OpenMausBot` 和仓内既有输入框。直接复用已登记 Apache-2.0 的 `MentionTextarea` 自动增高与 `SidebarPopoverMenu` 定位、焦点和键盘行为，沿用 Dravion `composer.css` 的聊天输入框外观；未导入新库、图片、外部源码或生成引擎。公开 GitHub 查询本轮没有返回可用内容，不作为新增设计依据；上一轮网页参考保留其原始记录。

`SidebarPopoverMenu` 增加可选多选无障碍角色，旧单选默认值不变；摘要与说明更新到原补丁清单。Dravion 胶水提取 `image-studio-composer.tsx`；原共享 schema 仅增加显式自动画幅，宿主与旧记录兼容。验证复用既有隔离 Workspace、离线 Codex RPC、浏览器及原生 Electron 脚本。来源与证据见[本轮报告](reports/2026-11-20-image-studio-composer.md)。

## 2026-11-20 生图区主页面重构

本轮检索本机 OpenMausBot 的主视图、图像设置与 Dravion 既有生图区，也读取 GitHub `invoke-ai/InvokeAI` 的公开仓库信息；直接复用仓内 OpenMausBot 的 `AppState.activeView`、页面切换、主题变量和原 Dravion 图片组件、命令及下载路径。没有引入新的库、执行引擎或外部源码；App 与 Store 接线延续 Apache-2.0，当前摘要登记到原补丁清单。

视觉参考为 2026-11-20 实际读取的 Adobe Firefly 官方 Text to Image 页面：借鉴明确的描述输入、提示词示例、画幅控制和结果浏览。仅参考交互，不复制官网图片、样式或私有代码。Midjourney 和 Ideogram 页面本轮未成功读取，不作为已验证来源。具体网址、内容摘要和请求结果见[设计参考记录](reports/assets/2026-11-20-image-studio-workspace/design-references.json)。

## 2026-11-20 侧栏统一账号菜单

检索本机 OpenMausBot 的 SidebarProfileMenu／SidebarPopoverMenu 及 GitHub 同仓来源后，本轮直接复用仓内已登记组件；公网搜索未获得新的可复用实现，未导入外部代码或依赖。账号菜单接收 Dravion 功能项，复用原子菜单定位、键盘、帮助、更新和资料头像；工作空间页面共用同一导航清单。四个上游接线文件保留 Apache-2.0 许可、原始摘要，并在原 patch manifest 登记当前改动。实现与证据见[账号入口归并报告](reports/2026-11-20-sidebar-account.md)。

## 2026-11-20 Claude 风格交互配色

按用户要求复用仓内 OpenMausBot 的 CSS 语义变量、十三套 skin、ThemeRow、SkinPicker 与原本地存储。Dravion 的交互配色在 `apps/desktop-client/renderer/interaction-palette.css` 统一表达；上游目录只改色卡的中英文说明，并登记当前摘要，不新增依赖。

视觉参考为本机 Claude 6.6395.1 的 `ion-dist.asar/assets/v1/c6a992d55-1jeRaqUi.css`，用已有 `@electron/asar` 只读核对 `accent-brand` 的 15° 陶土色及暖灰层次。只记录颜色事实和资源 SHA-256，没有复制私有实现、字体、素材或读取账号数据；[配色参考回执](reports/assets/2026-11-20-claude-interaction-colors/claude-palette-reference.json)可追溯。在线参考未返回正文，本项不宣称核对 Claude 最新在线界面。

## 2026-11-20 项目会话与工作空间选择

检索本机 codeproject、仓内 OpenMausBot 和 Electron 官方 GitHub 对话框接口后，本轮复用 Dravion 的 NativeProject、WorkspaceConversations、project.save、系统 chooseDirectory、EmployeeDialog、Form 及原始 Composer／Sidebar。仅补充项目归属、原子创建、投影和界面接线，没有新增第三方依赖或拷贝外部代码。OpenMausBot 保持原 Apache-2.0 许可证、原始清单和版权说明，两个接线文件的当前摘要更新在 patch-manifest.json。交付与证据见[项目工作空间报告](reports/2026-11-20-project-workspace.md)。

## 2026-11-20 主题入口与权限配色

本轮复用已登记的 OpenMausBot `ThemeRow`、`SkinPicker`、`skins.ts` 及其 13 套 CSS 主题；Dravion 只新增外观页面和既有导航接线。补丁为单一 Tab 停靠点、方向键选择以及系统主题变化时的色卡订阅修复，原始清单保留，定向哈希登记在 `third_party/openmausbot-ui/patch-manifest.json`。没有新增依赖或外部素材。

完全访问沿用用户此前参考的透明底、细线盾牌与金色文字风格；本轮采用浅色 `#946200`、深色 `#e5b95c` 作为 Dravion 色值。CUA 明确拒绝访问 `com.openai.codex`，未改用其他渠道绕过；没有实时取色证据，也未复制 Codex 私有源码。验证范围见[本轮报告](reports/2026-11-20-theme-permission-colors.md)。

## 2026-11-20 工作区清理

按用户要求移除 OpenMausBot 中没有产品、测试或构建入口引用的十个独立预览页面，并删除 App 的未使用导入。原始 `source-manifest.json`、LICENSE 和 NOTICE 保持，删除清单及修改摘要记录到 `patch-manifest.json`，详细依据见[清理报告](reports/2026-11-20-workspace-cleanup.md)。

仓库根 `test/` 是 Lancer 参考克隆，不是 Dravion 测试目录；核对固定提交、干净工作树、远端覆盖、无 stash 和无活动使用后移除。已经复用的 `third_party/lancer-*` 及 Swift 移植保留；历史来源记录里的 `test/` 表示当时导入位置，后续对照使用 SRC02 的固定提交。实际测试继续位于 `tests/` 和各模块的 `test/`。

## 2026-11-20 用户指定龙形应用图标

素材直接来自用户本轮附件 `codex-clipboard-2f4f598c-6db3-4296-84b7-d421a880abe9.png`，原图 1254 × 1254，SHA-256 为 `06d60ad4614a37f62377069ee3c84f562b17cd690a42c85408f5f2a0805281fd`。原字节保存为 `assets/brand/dravion-app-icon-source.png`；使用依据是用户明确要求“把这个作为 dravion 的应用图标”，不是第三方开源素材，未虚构许可文件或转让证明。

转换脚本复用本机已有 Pillow、macOS `iconutil`、仓内 1024／824 像素图标布局与既有 Widget 尺寸清单，未引入新依赖或调用图像生成服务。ICNS 使用 Apple 原生编码器生成，并分别核对图片内容与系统应用图标服务的实际显示，没有复制第三方源码。仅处理外侧白背景、透明阴影与等比缩放，不重绘龙形或改变本体配色；14 个导出文件用于 macOS 主应用／宿主、Widget、Windows ICO／PNG 和品牌预览。来源、尺寸、输出指纹及安装验证见[本轮报告](reports/2026-11-20-dragon-app-icon.md)。

## 2026-11-20 模型选择弹窗可用性

本轮直接复用仓内 OpenMausBot 的 `ModelPicker`、`pickerPlacement`、`model-menu-keys` 与 Dravion 的 `SourceModelMenu`、供应商解析和 Electron 隔离验收入口。完整选择器使用自身高度预算，搜索键盘处理读取当前输入框，不再依赖另一份搜索状态；备用模型选择器同步适配共享函数签名。没有新增依赖、模型调用、选择状态权威或外部素材。

OpenMausBot 原始提交与 Apache-2.0 许可不变，三个修改文件的原始及当前摘要登记于 `third_party/openmausbot-ui/patch-manifest.json`。截图与用量均来自合成夹具，旧安装包用同一目录复现列表仅剩 98 像素的问题，报告为[模型选择弹窗修复](reports/2026-11-20-model-picker-usability.md)。

## 2026-11-20 长程分批任务

外部行为参考为小石谈记（AI版）的公开作品 `https://www.douyin.com/video/7703863811018607882`（分享短链 `https://v.douyin.com/0WjBM061kGU/`）及 OpenAI Cookbook 的 `articles/codex_exec_plans.md`。已读取作品页、章节和分布采样画面，确认计划文件、分批新会话、实际验证与完成记录；没有完整听写音轨，不把外部提示词当成本仓指令。

未导入视频源码、提示词全文或第三方运行时。直接复用仓内 `RelayScheduler`、`RelaySessionPool`、`WorkspaceRuns`、阶段资料、上下文预算与原队列；新增代码仅为可选模式、计划投影、会话作用域和界面接线。OpenMausBot Composer 仍沿用已登记 Apache-2.0 固定来源，在任务模式挂载 Dravion 自有控件，当前摘要登记于原 patch-manifest。

视频与音轨仅用于临时分析；永久证据保存必要摘要、媒体指纹和少量画面，不保存签名媒体链接、Cookie、个人数据或整段原视频。具体范围见[本轮报告](reports/2026-11-20-long-task-batches.md)。

## 2026-11-19 底部可见范围与官方默认头像

员工默认重新使用 `assets/brand/providers/` 已登记的四家官方素材，不新增下载或图像生成。私人助手球球和显式自选角色继续复用原组件；删除仅用于 Q 版默认的 `ProviderMascot.tsx`，资源说明及摘要同步更新。

窗口边界复用本机 `/Users/dragonfly/codeproject/OpenMausBot/electron/window-state.cjs`（固定来源 `f9c25dd2400c62e7e322c894cef32b5203096cbf`，Apache-2.0／A 类）的尺寸及坐标限制算法，以不足 50 行的类型化胶水保存到 `apps/desktop-client/electron/window-bounds.ts`。沿用 Dravion 原窗口大小及最小大小，屏幕工作区由 Electron 提供；没有导入上游状态文件、用户数据、配置或依赖。原许可随现有 OpenMausBot 资源保留。原生验收扩展现有 `smoke-window-lifecycle.mjs`，聊天长错误沿用隔离 Electron runner，详见[本次报告](reports/2026-11-19-chat-bottom-official-avatars.md)。

## 2026-11-19 员工工作台交互复用

本批按用户确认的前三项建议实现状态卡、显式消息交接和账号额度。外部交互参考为 Dimo（`DimoADE/Dimo`，原 VibeX）及 Agent Frontdesk（`Phz-06/agent-frontdesk`）；没有复制其源码或引入其运行时和依赖。

直接复用仓内 OpenMausBot 的员工行、原会话导航和 Store；Dravion 的 assignment／progress、Runtime 消息队列、会话创建、发送去重、额度快照与连接绑定仍是唯一业务来源。`projection.ts` 原有调用状态判定抽到 `shared/assignment-activity.ts`，原账号与提供方映射抽到 `shared/quota-account.ts`，新界面与旧投影共用。外部交互启发与仓内源码复用的边界及验证见[本批报告](reports/2026-11-19-employee-workbench.md)。

## 2026-11-19 新工作区任务流水线与并行工作树

本批直接复用仓内现有实现，不新增第三方来源或依赖。`platforms/desktop/Sources/RelayCore/Scheduler.swift` 的依赖分批、单次负责人审查与有序合并规则，接入 `apps/desktop-client/host/workspace-runs.ts`；`ParallelWorkspace.swift` 的真实 Git 工作树、归属、基线与提交校验继续通过 Swift `--system` 调用，未复制 Git 实现。

计划校验、路径与子进程边界复用 `platforms/desktop-windows/electron/core` 中的现成实现；checkpoint、脱敏和轨迹继续调用原 `CheckpointStore` 与轨迹纯投影。任务、授权、预算、问题和恢复保存于原 Workspace 数据库并经固定 Super-agent Engine 的 outbox 派发，没有另造调度引擎、第二份任务库或原生业务写入者。

界面复用 OpenMausBot 0.1.151 固定提交 `f9c25dd2400c62e7e322c894cef32b5203096cbf`（Apache-2.0／A 类），仅在原 Composer 挂载 Dravion 的隔离选项，沿用草稿、发送和消息展示。原始来源摘要保留，改动和当前摘要记录在 `third_party/openmausbot-ui/DRAVION-PATCHES.md` 与 `patch-manifest.json`。

验收复用已有 HTTP／Chrome smoke、真实 Git／Swift 夹具和 `scripts/verify-dsh-desktop.py`，新增可参数化的任务 GUI 入口。证据只含合成项目与调用，不包含个人配置、凭据、数据库或真实用户材料。复用范围、最终指纹和未验边界见[交付报告](reports/2026-11-18-workspace-task-pipeline.md)。

## 2026-11-17 浏览器会话媒体取材与结构化学习提交

本轮继续复用本仓 Electron `BrowserController`、当前页面 session、Swift `RelayBrowserScript`、`MediaPipeline`、`RelaySourceLearning` 与 `KnowledgeStore` 单写者。`browser-media.ts` 仅为已授权、已观察到的当前媒体增加有界分块读取；分轨探测、合并、OCR 和转写沿用既有 ffprobe／ffmpeg、Vision、whisper.cpp 入口及本机已安装模型，没有复制日常浏览器 Cookie、凭据或新增下载器。

结构化 `learning_submit` 复用现有浏览器 MCP 工具声明和学习证据校验，暂存后仍由原 `KnowledgeEmployee.ingest` 保存。没有引入第二套存储或执行循环。验收复用现有 Electron、原生宿主、当前 DeepSeek 连接、知识回读及参数化签名安装脚本；永久证据只保存本次公开资料的必要摘要、少量画面及脱敏回执，不保存数据库或用户历史聊天。实现与复核范围见[本轮报告](reports/2026-11-17-browser-session-video-learning.md)。

## 2026-11-17 DSH 工作区迁移与按次能力租约

本批延续固定 Super-agent 内核和 DSH，没有引入第二套任务框架。离线迁移复用本仓 `scripts/desktop-data.py` 的备份与写锁；工作流图、触发与完成判定直接复用 `packages/core/src/workforce`。SQLite 适配和产品权限规则放在 `packages/workspace-core` 与 `apps/desktop-client/host/workspace-*.ts`。

技能的归属、版本、停用和记忆修订规则来自 `RelayCore/Workforce/EmployeeSkills.swift`；成功文件回执及阶段副本规则来自 `TurnChanges.swift`、`StageRecorder.swift`、`StageArtifactStore.swift`。知识卡沿用本仓 Markdown/frontmatter、来源和 tombstone 格式；Swift `--system` 继续使用原 Providers、凭据、终端与浏览器适配，不创建旧业务存储。

配置删除沿用 `RelayCore/Persistence.swift` 的 `deleteRole`、`deleteConnection`、`deleteProject` 依赖规则，适配新工作区的待回执、未知调用和冻结工作流；直接复用当前业务库事务与凭据写入端口。新增的是产品删除不变量与兼容胶水，没有另建配置存储或调度器。

员工多会话续作直接复用 11 月 15 日已登记的 OpenMausBot 前端、Host 协议、原 channel 对象和 `WorkspaceDatabase.atomic`。新增 `workspace-conversations.ts` 只承载私聊归属、旧索引转换与事务创建不变量；记忆范围沿用 `EmployeeMemory.swift` 的员工／频道／项目语义，并维持新工作区的群聊隔离。没有导入新第三方源码或会话框架；图形验收继续使用原 `smoke-employee-conversations.mjs`。

按次 MCP 入口直接使用已登记的官方 TypeScript SDK 1.32.2 的 Server 与 StreamableHTTPServerTransport，复用 Tool Gateway 的无状态传输边界；令牌只驻内存，每次读取重新校验当前权限。没有拷贝新外部源码、凭据或真实用户数据。依赖版本与许可证核对来自锁文件及本机已安装包；本批网页读取未取得正文，不宣称重新完成远端源码核验。

新增依赖是 `yaml` 2.9.1（ISC）与 `croner` 10.0.1（MIT），分别解析知识 frontmatter 和计算工作流 cron 触发。原 SDK 依赖扩展至桌面宿主；均由 npm 锁定、未修改包源码。完整实现及验证见[工作区迁移报告](reports/2026-11-16-dsh-workspace-migration.md)。

## 2026-11-15 员工多会话

本轮检索本机 `/Users/dragonfly/codeproject/OpenMausBot`、仓内固定前端和 GitHub 上的 `milind-soni/OpenMausBot` 会话选择实现，最终直接复用已导入的 OpenMausBot 0.1.151（`f9c25dd2400c62e7e322c894cef32b5203096cbf`，Apache-2.0）。沿用 `TaskPicker.filterTasks`、`SidebarThreadRow` 的排序与时间展示、`thread-navigation.openBot`、Store 的新建／切换动作与独立草稿。双栏页面右侧保持同一个 `ChatView`、历史分页与 Composer，界面接线留在 `apps/desktop-client/renderer`。

后端沿用 Dravion Host 的 `channel.create`、线程投影与 UI 偏好存储，仅按员工串行保存创建／选择并补齐上游已有的最近活动排序字段。没有导入新的依赖、执行器、数据库或上游用户数据。`Sidebar.tsx`、`SidebarTiles.tsx`、`store.tsx` 的选择行为调整及 `ChatView.tsx` 的页面挂点记入原目录 `DRAVION-PATCHES.md` 与 `patch-manifest.json`，原始摘要和许可证保持；验证见[本轮报告](reports/2026-11-16-employee-conversations.md)。

## 2026-11-15 DSH 工作区业务内核

按 R96／ADR-070 复用固定 Super-agent 的 `src/core`，原样导入 15 个领域源码文件及 MIT 许可证至 `third_party/dsh-superagent-core`。实际使用其 Engine 和 Repositories／Executor／Policy／Outbox 接口，由 Dravion 接入业务 SQLite、长期员工及执行约束；原型的 Ticket 不当作长期员工。

本机相关项目和既有导入目录已检索，没有找到该版本的领域内核副本。上游通过 GitHub API 按固定提交读取，逐文件 Git blob 摘要登记在 `DRAVION-UPSTREAM.json`。未导入上游 UI、GitHub／飞书服务、部署、用户数据或依赖缓存；包清单和编译配置为 Dravion 胶水。具体接线在 `packages/workspace-core`，阶段仍按 DSH0–DSH5 各自验收。

## 2026-11-15 DSH 桌面接入与生产资源

本批沿用固定 DSH 源码、公开 HarnessClient、Agent loop 和 SessionController，桌面接线复用现有 React／Electron、NativeRuntime、RelayCore Workforce 和 Swift MCP 租约。`apps/runtime-host/dsh/desktop-bridge.mjs` 只适配会话、执行事件与真实取消，不新增产品任务权威。

生产依赖直接复用该提交的 `dsh-python-runtime-closure` 部署入口，以及 `build-exe-for-python-sdk-staging.ts` 的链接实体化／去重和 `executable-packaging.ts` 的依赖检查；SDK client 以同版本 pnpm pack 加入闭包。自有 `runtime-layout.mjs` 在固定包内解析并拒绝越界，不修改上游源码。

Node 24.21.0 来自上游 `scripts/primary-runtime/lock.json` 固定的官方归档，下载与缓存均核对其 SHA-256。DSH 实际许可文件为 `LICENSE` 和 `THIRD_PARTY_NOTICES.md`，本批修正此前登记为 `NOTICE` 的文件名，并将原声明及 Node 许可随资源保存。GUI 验收复用现有 smoke runner 和上游 localhost 合成模型；代码、证据与实际平台范围见[桌面接入报告](reports/2026-11-15-dsh-desktop-integration.md)。

## 2026-11-14 DSH 本地源码运行底座

完整 DSH 系统来自下表固定的 `39163dd30f703a79079e2d2446545cff3c453738`，保存在 `platforms/agent-runtime`。原始文件指纹、归档摘要、排除项及 MIT／THIRD_PARTY_NOTICES.md 随源码保留；导入器校验归档并拒绝覆盖已有目录。Dravion 的配置、IPC 和启动接线位于 `apps/runtime-host/dsh`。

执行循环直接使用上游 Agent loop、SessionController、JSONL 会话持久化、模型适配与文件权限。客户端复用公开 HarnessClient 的进程与订阅生命周期，路径和单写者锁分别复用 `canonicalizeWatchPath`、`withFileLock`。运行回执只保存执行身份与确认状态；文件和目录 fsync 补足上游 `writeFileAtomic` 明确不提供的崩溃持久性。

服务端使用与 HarnessClient 兼容的有界 JSON-RPC 接线：上游通用 transport 会忽略畸形行、丢弃结构化错误数据，不能直接承担这处输入边界。自有代码保留错误编号、控制请求容量和取消通道，工具执行与会话推进仍交回原实现。

构建复用上游固定 pnpm、Typert 生成、Host 编译及 `clientBundle` 的 Node 配置；后者用于四个默认延迟到 Client 构建的共享 Node 入口。验证复用上游 llm-mock-server，用合成输入驱动真实 DSH 进程；现有用户配置与业务数据保持原归属。实施与验收范围见[本地首版报告](reports/2026-11-14-dsh-local-first-start.md)。

## 2026-11-14 学习与会话可靠性

本轮复用仓内 Codex App Server 协议、ProcessRunner、浏览器隔离世界、媒体管线、KnowledgeStore 单写者及既有验证／打包／安装脚本。新增会话服务商预检只读元数据，不引入第二套会话存储；浏览器继续使用原 Electron WebContentsView 和共享 RelayBrowserScript。

本地转写使用 [whisper.cpp 上游](https://github.com/ggml-org/whisper.cpp)的 Homebrew 1.9.5_2 bottle，以及 ggml 1.0.0、libomp 23.1.5 的已校验 bottle。重定位依赖与独立签名沿用仓内 macOS 打包方式；按 [ggml 的后端发现实现](https://github.com/ggml-org/ggml/blob/master/src/ggml-backend-reg.cpp)保留 CPU／Metal 后端，入口执行真实路径，原许可证随本机运行时保存。

Whisper 多语言 base 模型来自 [官方模型仓库](https://huggingface.co/ggerganov/whisper.cpp)，以该仓库 LFS SHA-256 校验。yt-dlp 2026.10.26 来自 [PyPI 发布元数据](https://pypi.org/pypi/yt-dlp/2026.10.26/json)，wheel 经 TLS 与 SHA-256 校验后离线安装到独立虚拟环境。本仓库仅保存安装程序、摘要与合成验收材料，不加入工具二进制、模型、用户视频、浏览器 Cookie 或凭据。详见[本轮报告](reports/2026-11-14-learning-robustness.md)。

## 2026-11-13 知识回执与全量本地验证

本轮复用仓内 KnowledgeStore 的修订与文件校验、OpenMausBot 的 Markdown 渲染、Dravion 文档预览、原生浏览器遮挡 Hook 和已有右栏布局。新增知识卡仅承担显示与只读接口接线；回执不成为另一份保存状态，原消息与正文继续由已有存储管理。未增加外部依赖或复制第三方执行器。

MCP 验收扩展既有官方 SDK 客户端脚本，使用临时文件、真实 Git 仓库、图片与已授权样例自动化。原生分组入口复用 `docs/reports/assets/2026-11-08-cindy-adaptation/run-native-shards.py` 的进程组超时和完整清单校验；界面继续使用已有 Electron／Playwright 流程。测试资料不来自私人聊天或业务数据库。

## 2026-11-13 本地插件与 MCP 安装（R95／ADR-069）

复用仓内 RelayCore 的 CapabilityDiscovery／RelayBrowserHTTP、每轮工具租约、RelayProcessRunner、PiSandbox 的 Seatbelt 约束方式、KnowledgeStore、LocalSkills、AutomationHost，以及桌面现有 Browser 与 AutomationBridge。安装状态写入原 Workforce 数据库。界面复用既有 OpenMausBot 导航状态、原生 dialog、Lucide 图标、共享样式和文字扫光；没有修改远程 GitHub 业务，也没有复制新的外部执行器或安装依赖。

本机检索与官方 MCP／MCPB 格式调研后，采用 Dravion 声明式宿主适配器包；没有复制 MCPB 的打包实现，不能将本包称为 MCPB。实际 MCP 验收使用仓内已经锁定的 `@modelcontextprotocol/sdk` 1.32.2（MIT）标准客户端，按原许可分发规则保留依赖声明。Git、图像解码和目录权限由 macOS 原有接口及既有运行器提供。

新增代码均是宿主接线、权限与内容校验，放在 `apps/desktop-client`；RelayCore 仅增加可撤销插件接口与原能力目录的接线。验证继续复用 Swift、Vitest、Electron／Playwright 脚本，数据和图像均为隔离夹具。没有复制账号、密钥、配置数据库、用户资料或第三方服务数据；详见本地插件报告。

## 2026-11-13 当前作品范围与视频证据修复

复用仓内共享 `RelayBrowserScript` 的 article／image／media／video_frame、浏览器解码、`RelaySourceLearning` 与知识库单写者证据体系。正文和视频共同使用当前作品范围，视频帧时间沿用 `RelayBrowserTool.video_frame.validate`；没有引入新的浏览器、Agent Loop、图片库或下载器。Mozilla Readability 的语义对话框过滤仅作调研参考，没有复制其源码或新增依赖。

回归复用 Swift 测试入口、Electron 真实浏览器夹具与仓内合成 WebM；AVIF 是本地生成的 12 × 8 测试图片，没有下载用户素材。打包与安装复用上一轮的签名、源码指纹、正常退出和只读业务摘要检查，并参数化保存到[本轮证据目录](reports/assets/2026-11-13-browser-source-learning-fix/)。为避开并行插件开发，独立构建副本按已验证摘要选择源码，变更文件只从摘要一致的已有备份恢复，不改原工作区，编译缓存只复用依赖，不复用原生编译输出。

## 2026-11-13 实际读图与 DeepSeek 学习工具连接

2026-11-14 续修：核对当前已安装 DSH `0.2.2-rc.3` 的 MCP client 和 Cordis `4.1.0`。MCP 状态单元按 `ctx.fiber` 归属，原适配对同一 ctx 连续直接调用 `client.apply` 会让第二个服务读到第一个服务未关闭的状态。改用现有 `ctx.plugin` API 为每个本轮服务建立独立子插件，原生管理其初始化和清理；没有修改、复制或捆绑 DSH 官方代码。实际安装版新建／续接／三服务／逐位置缺工具／撤权和清理测试通过，详见[续修报告](reports/2026-11-14-dsh-mcp-lifecycle.md)。

本轮复用已安装的 DeepSeek Harness 0.2.2-rc.1 的 `@deepseek-ai/dsh-mcp-client`、`tools/result`、附件 `imageHostPath` 和 `agent/created` 接口；从本次选择的 CLI 解析其安装目录，不复制或打包 DSH 官方源码。新增 `relay-dsh-tools.mjs` 仅适配当前调用的回环工具租约与最终图片回执，仍使用原有角色边界、知识验收和单写者。

读图展示复用仓内 OpenMausBot 的 `MarkdownImagePreview`、`AttachmentPreviewDialog` 与 `ToolActivity`；模型菜单沿用 `SourceModelMenu`。共享 Zod 图片回执、内容指纹检查和按会话读取接口放在 Dravion 自有目录，原生图片快照复用既有 `RelayImageGenerationOutput` 保存逻辑；没有引入新图片库、浏览器、数据库或 Agent Loop。上游三个文件的接线分别记入 `patch-manifest.json`，原始 `source-manifest.json` 不变。

验证复用现有 Swift 测试入口、Node 测试工具、Electron／Playwright 隔离流程，并增加安装版 DSH 的无模型 adapter 验收。完整 CLI 测试使用本地假资料及真实官方工具，不访问用户账号、不发送真实聊天、不将用户图片或数据库复制为证据；结果与范围见[本轮报告](reports/2026-11-13-model-menu-read-image-learning.md)。

## 2026-11-13 引用资料续读与旧应用清理

直接复用 RelayCore 的 `UserReadLinks`、持久化 `replyTo`／消息序号、`SourceLearning`、能力目录和 scheduler 已注入的自动化入口。统一解析原始用户阅读材料，同时提供 URL 与学习意图，不新增消息存储、浏览器执行器或调度程序。自动化仍由当前 `DravionDesktopHost` 转交既有 authority。

浏览器验证复用 `apps/desktop-client/test/browser-electron.fixture.ts`、Electron WebContentsView、共享 `RelayBrowserScript` 和仓内 `docs/fixtures/assistant-browser-learning.webm`；新增验证覆盖自动只读页面、实际时间点图像与释放临时页。未引入视频下载器、转码依赖或外部源码，未下载用户视频。安装脚本复用前一轮的签名、源码指纹、正常退出和只读数据摘要检查；仅调整本次构建及废纸篓目标，配置摘要对 `weekdays` 集合排序。

## 2026-11-13 员工续聊与本轮文件差异

续聊说明去重复用 RelayCore 既有 `RelayThread.knowledgeHash` 与能力判断模式；文件差异复用仓内 Lancer 来源的 before／after checkpoint 和成功编辑回执，没有新建消息或文件存储。右侧差异代码着色复用已导入的 OpenMausBot `CodeBlock.tsx` 内同一个 Shiki 实例、语法加载器与大小限制，新增共享函数仍保留在原目录；没有复制第二套高亮引擎。取色来自用户本轮提供的 Codex 截图，色值和尺寸保存在独立测试夹具，未复制 Codex 应用源码或用户聊天数据。

此前也检索了本机 `@pierre/diffs` 与 `@pierre/theme`，最终使用本仓已有依赖，没有导入这两个包。颜色、单列行号与本轮读取接口属于 Dravion 自有胶水；具体的 OpenMausBot 修改及 SHA-256 记录在其 `DRAVION-PATCHES.md` 与 `patch-manifest.json`。

## 2026-11-13 公开进度与生成文件预览

本轮复用既有 OpenMausBot 0.1.151 的消息列表、工具折叠和右栏遮挡 Hook，复用已登记的 `ShimmerLabel`、减少动态效果及窗口可见性控制。Markdown 继续使用仓库现有 `react-markdown` 与 `remark-gfm`，PDF 使用 Electron 内置查看器；没有引入新的组件库、图标库、Agent Loop 或外部源码。

文件证据直接来自 RelayCore 的成功工具回执与图片生成记录；新增胶水集中于 Dravion 宿主的会话授权、版本、冻结路径和受限读取。验收复用 `Scripts/test.py`、`RelaySmoke client`、原生宿主测试及 Electron 隔离验收入口，新增文件夹具实际写入 PNG、Markdown 和 PDF，不把合成工具成功当成文件存在证据。上游适配摘要见 `third_party/openmausbot-ui/DRAVION-PATCHES.md` 与对应 patch manifest。

## 2026-11-12 圆形 Bot 导航与项目群协作（R92／ADR-067）

界面继续复用本仓 OpenMausBot 0.1.151（本机 `/Users/dragonfly/codeproject/OpenMausBot`，固定提交 `f9c25dd2400c62e7e322c894cef32b5203096cbf`，Apache-2.0，A 类）现有 Sidebar、SidebarTiles、GroupView、头像及会话选择。新增的分类辅助函数留在 vendor 内，页签、圆形背景、群控件和共享设置是 `apps/desktop-client/renderer` 的 Dravion 胶水；不导入上游服务端、执行器、用户数据或凭据。原始来源摘要不变，修改后摘要与说明登记在 vendor 的 patch-manifest.json 和 DRAVION-PATCHES.md。

业务直接复用本仓 RelayCore 的 ConversationRouting、RelayChannel、RelayWorkAssignment、RelayWorkPolicy、AssistantInbox 和既有消息用量；新增 ProjectTeam 负责参数、项目和权限边界，不引入群聊框架、额外 agent loop、队列或账本。自动化验收复用现有 Electron fixture 和 Playwright；`happy-dom` 21.0.4（MIT，仅开发依赖）用于可重复的导航组件测试，不进入产品业务运行。

## 2026-11-12 浏览器与弹窗遮挡修复（R82／R59）

直接复用已导入的 OpenMausBot 0.1.151（提交 `f9c25dd2400c62e7e322c894cef32b5203096cbf`，Apache-2.0）原生视图遮挡检测。原件位于本机 `/Users/dragonfly/codeproject/OpenMausBot/src/components/LocalVmWorkspace.tsx`；从仓内对应组件提取为共用 Hook，保留原 VM 面板调用，并接入 Dravion 浏览器。补充整窗模态背景、HTML dialog 与隐藏状态检测，没有新增外部依赖或复制用户数据。

源文件原始摘要继续保存在 `third_party/openmausbot-ui/source-manifest.json`，本轮修改与新增 Hook 的摘要单列在 `patch-manifest.json`；具体补丁说明见该目录 `DRAVION-PATCHES.md`。Dravion 自有代码只负责转交可见状态、保留网页并撤销被遮挡页面的旧授权。

## 2026-11-12 Pi 原生 Agent 与 pi-acp（R85／R86／ADR-064）

桌面 Bot 复用 [earendil-works/pi](https://github.com/earendil-works/pi) 的官方独立发布版，而不是复制其 TUI 或另写 Agent Loop。固定版本为 1.5.2，提交 `b4afdddf44e059c67ccf5097e5317d913521b470`，MIT；macOS arm64 发布归档 SHA-256 为 `56b5e194d485ced555667b8ba3276157a8272e9ecde9e001e428af80985bdd9b`。源码归档、x64 归档及许可证摘要记录在 `third_party/pi/source-manifest.json`。

平台 ACP 入口复用 [svkozak/pi-acp](https://github.com/svkozak/pi-acp) 0.0.34，提交 `b0581c9c1d675e634234674484247008b03d69b4`，MIT。镜像仍按独立程序边界安装 Pi 与 `pi-acp`；桌面不使用 `pi-acp` 作为主路径，因为桌面需要逐调用注入 Dravion 的 HTTP MCP 和会话目录。Pi 源码与二进制没有复制进 `apps/` 或 `packages/`，`third_party/pi` 只保存许可证、来源清单和固定版本说明。

JSON 事件与工具字段按固定版本文档核对：`session`、`message_update`、`message_end`、`tool_execution_start`、`tool_execution_update`、`tool_execution_end` 和 `agent_settled`。Dravion 新增的 `PiAgent.swift`、React 工具投影与 OpenAI 兼容 mock 夹具为自有胶水；真实写文件测试使用 Pi 官方二进制，模型请求只连接本机临时 mock，不调用外部模型、不读取用户凭据。

2026-11-12 收尾新增 `PiSandbox.swift` 和 `docs/fixtures/pi-1.5.2-tool-events.jsonl`。前者是 Dravion 自有的 macOS Seatbelt 启动边界，不包含上游实现代码；后者只记录固定版 Pi 执行 bash 的渐进输出与文件写入时可公开核对的事件类型、参数和结果字段，不含凭据、用户消息或真实路径。夹具摘要为 `5ef8855b59c66b5e2a9a4712d6ce144386b8a4a4b723148192486e2be3829926`。

`CCSwitchConfiguration.swift` 是 Dravion 自有胶水，只读取本机 `~/.cc-switch/cc-switch.db` 中当前启用的 Codex 服务商配置。读取使用 SQLite 只读模式，不修改 CC Switch 数据库，不把地址、模型或密钥复制到 Dravion 状态；密钥只在单次 Pi 子进程环境中出现。桌面对话、写文件、连接检测和容器真实模型验收均使用同一来源。

## 2026-11-11 十二款机器人角色头像（R82／ADR-061）

先检索本机 `~/codeproject/` 与 GitHub，同类头像和动效直接复用本仓 OpenMausBot 的 BotAvatar、头像更新队列、body 校验及减少动态效果订阅。Dravion 的共享 AvatarGreetingFrame 复用已有单次招呼控制器，持续角色动作接入现有可见性策略；没有增加动效库、图像 API 或供应商依赖。

素材是本轮用户明确要求的本机外观资源，不是开源程序代码。奶龙取自 nailoong.com 官方角色页；布丁狗、玉桂狗、美乐蒂、库洛米、Hello Kitty、帕恰狗和可洛比取自 sanrio.co.jp 官方角色页。奶蛙和豆奶取自 Naiwa Hub 的非官方图库，豆奶采用黑短发黄身二创形象。

水豚噜噜直接复用本机 pipinew 的 `src/assets/themes/lulu/reference/avatars/lulu.webp`，对应小红书笔记 `https://xhslink.cn/o/9H17IWQCVQj` 第 3 张。经典墨镜猪猪侠取自小红书 Roy猪金刚《请选择你的idol猪》第 1 张（2026-01-13），笔记 ID 为 696593980000000021031117；按用户最后给出的圆脸与墨镜方向裁切，不采用现代装甲版。

原始下载字节保存在 `assets/avatars/characters/originals/`，应用成品在 `assets/avatars/characters/portraits/`。逐张网址、署名、裁切与尺寸参数见该目录 catalog.json，原图和成品摘要见 manifest.json；没有导入网页会话数据、用户截图或评论。按非开源美术素材保留原权利，商业再分发授权未提供；本机外观使用按本轮用户要求执行，详见 NOTICE.md。

处理仅含裁切、边界白底去除和等比重采样，未调用图片生成模型。素材声明由 `apps/desktop-client/scripts/prepare-resources.mjs` 随本地包携带；角色动画和头像目录接线属于 Dravion 自有胶水。完整预览、应用内保存验证与交付范围见 [报告](reports/2026-11-11-character-avatars.md)。

## 2026-11-11 新壳动效与窗口唤起（R38／R82／ADR-061）

本轮恢复本仓 RelayOrbInput.swift 与 RelayInteractionEffects.swift 已有的输入流光、聚焦环、空发送反馈、工作光环和文字扫光。新增发送箭头反馈、可见性与窗口活动门控、React 组件接线位于 apps/desktop-client/renderer/interaction-effects.tsx、interaction-effects.css 与 interaction-motion.ts，属于 Dravion 的界面胶水，继续使用当前依赖和已登记资产。

文字扫光使用已归档的 Preet Suthar／HextaUI Shining Text 作为依据，原件、MIT 许可和组件 SHA-256 保留在 third_party/21st-interactions。这里的组件版本仍以该目录 source-manifest.json 为准，本轮没有重新获取组件或新增收藏排名来源。

飞线、拖尾、落点环及工作边框直接复用 third_party/lancer-light-ui，来源为本机 test/packages/light-ui 的固定提交 4dd8fe7134cd663a85f9a815ad90bb2685760da9，MIT 许可保持。本轮仅扩展 geometry.ts、light-layer.ts 与 svg.ts 的可选 FlightGlyph、曲线切向朝向、直属 SVG 路径更新和完整作业清理；原件摘要保持不变，补丁说明、当前摘要及 NOTICE 单独登记在该目录。

轨迹纸飞机直接读取既有 Phosphor Icons 2.1.1 的 platforms/desktop/Sources/Relay/Icons/phosphor/paper-plane-tilt.svg，将原路径作为 FlightGlyph 传给 Lancer 图层。图标继续按 MIT 归属 Phosphor Icons，同目录 LICENSE-Phosphor-MIT.txt 保留；不把图标造型归为 Dravion 或 Lancer 原作。

Mac activate 的窗口恢复顺序参照本机 /Users/dragonfly/codeproject/OpenMausBot/electron/single-instance.mjs，固定提交 f9c25dd2400c62e7e322c894cef32b5203096cbf，Apache-2.0：先恢复已最小化窗口，再显示并聚焦。适配位于 apps/desktop-client/electron/main.ts，保留来源注释；隐藏态和窗口就绪门控由 Dravion 自有代码处理。OpenMausBot 的原 LICENSE 与 NOTICE 已随现有前端归档保留。

OpenMausBot 的 Composer.tsx、ComposerSendButton.tsx 与 TurnPresence.tsx 只增加上述胶水入口，现有头像补丁继续保留。该目录的 DRAVION-PATCHES.md 与 patch-manifest.json 记录具体修改和当前 vendor 摘要，source-manifest.json 继续保存原始导入值。

## 2026-11-11 Dravionbot 内嵌用量监控（R82／ADR-061）

本轮按用户要求缩小迁入范围：复用既有 APIUse 的 AgentLedgers、SpendSummaryCache、SpendSummary、UsageStore 和 RelayQuotaReading，保留原有解析、计价、未报告用量及剩余额度口径。Dravion 只增加有界统计投影、页面生命周期与 React 视图；没有另写日志解析器、计价表、账户存储或调度器，也没有引入新依赖。

新宿主不再实例化 APIUse 的完整设置窗口，旧的 quota.openSettings 命令从协议与 IPC 白名单删除。原源码中的设置、插件和兼容入口继续保留，不作为新壳迁入功能。Widget 复用现有数据发布器与 App Group，品牌改为 Dravionbot，统一从包内 URL scheme 返回相应宿主；没有读取或拷贝独立 DragonAPI 的用户数据。

APIUse 上游 Apache-2.0 许可、来源清单及随包声明保持原登记。本次真实验收只保留脱敏状态、计数和测试用消息的用量，截图使用隔离样例。代码、安装及验证范围见 [用量监控报告](reports/2026-11-11-mac-usage-and-install.md)。

## 2026-11-11 Mac 新壳功能续作（R82／ADR-061）

新宿主直接链接本仓 RelayDesktop 共享模块，复用既有 SwiftTerm PTY、APIUse 额度与账户设置、Relay 刘海面板及 Apple Speech 听写。旧 Relay 可执行入口通过独立 RelayLauncher 保留；没有复制第二份调度器、账户存储或桌面服务。APIUse 相关生命周期和缓存写入修改保留在原来源目录。

浏览器适配继续使用既有 RelayBrowserServing、RelayBrowserScript 与 Electron WebContentsView。私有回环桥只承接当前会话租约、原工具白名单和只读策略；WebContentsView 不获得主页面 preload 或宿主令牌。人工接管、导航及进程失联会撤销租约，视频帧继续走同一权限检查。

终端渲染导入 xterm.js 5.5.0 的固定提交，原始源码和 MIT 许可保留在 third_party/xterm，摘要见该目录 source-manifest.json。Dravion 只增加编译适配、输出回放与 React 挂点；原生 PTY 和进程回收继续由 SwiftTerm 负责。OpenMausBot 的新增挂点、修改摘要和版权说明同步记在其独立 patch-manifest.json 与 DRAVION-PATCHES.md。

Mac 资源准备复用 platforms/desktop/Scripts/bundle.py 的签名身份发现、Zstandard 校验及原资源复制方式。helper、系统小组件与外层应用使用动态发现的同一开发证书，保留原 App Group 数据协议；包内的 Sparkle、SwiftTerm、APIUse、刘海及其他实际依赖附带原许可。实现与隔离验证范围见 [Mac 功能续作报告](reports/2026-11-11-mac-desktop-features.md)。

## 2026-11-11 通用桌面与官方头像（R82／ADR-061）

2026-11-20 头像补充：豆包素材直接复用本机已签名 Doubao 2.36.8（`com.bot.pc.doubao`）公开应用资源 `app.icns`，转出 PNG 后只裁掉系统图标外侧留白并缩放；原始导出图、处理结果与 SHA-256 保存在 `assets/brand/providers/`。Claude 改用官方 CLI 2.1.319 的 `default` 字符姿势，以 Unicode 方块几何转成居中 SVG，字符素材保存于 `sources/claude-code-default-pose.json`；没有复制运行时代码或改画五官。来源、签名与处理记录见[素材证据](reports/assets/2026-11-20-provider-avatar-refresh/asset-origin.json)，品牌归属与原许可继续由该素材目录 NOTICE 说明；未读取豆包用户数据、凭据或私有接口。

用户在 2026-11-10 的迁移讨论中确认直接使用 OpenMausBot 当前前端，把 Dravion 的功能接进去，随后逐步删减；同轮追加官方客户端头像和基于 Dravion 标志的可爱助手。新前端从本机独立 OpenMausBot 仓库的固定提交导入，仍保留该独立研究仓库；下文“续验：研究仓库归位”的未导入结论仅描述当时的状态。

完整原始摘要在 third_party/openmausbot-ui/source-manifest.json，Dravion 补丁和修改后摘要另见 DRAVION-PATCHES.md、patch-manifest.json。运行时胶水在 apps/desktop-client；Mac 直接依赖既有 RelayCore，Windows 直接依赖既有 desktop-windows 核心，没有另起 Dravion 云服务或复制 OpenMausBot 执行器。自动化 CLI 通过受限回环转发到当前宿主，复用 RelayBrowserHTTP 与同一 Store；不创建第二个数据写入者。

头像的官方页面、素材地址、版本、原始归属和处理方式登记于 assets/brand/providers/NOTICE.md、source-manifest.json。Claude Clawd 来自已安装的官方 CLI 2.1.319；OpenAI、DeepSeek 和 WorkBuddy 来自官网素材。品牌素材属于识别用途，未将商标或受版权保护图片虚列为 Apache/MIT 许可。

Dravion 助手使用本仓既有 D 形、单龙眼与渐变色原创绘制，并复用 OpenMausBot 的统一动效时钟、状态曲线及减少动态效果支持。本机 Muse 仅作为交互与角色亲切感参考，未复制其源码、视频或图片；本轮没有调用图像生成 API。真实窗口截图和静态头像预览见 [通用桌面报告](reports/2026-11-10-universal-desktop.md)。

Windows 核心与既有 Relay 原生版均来自同一用户自有 agent-console 项目。2026-11-06 因没有项目 LICENSE，Windows 行曾按 E 类并限制为独立程序；本轮用户明确授权把其现有功能复用进 Mac／Windows 通用客户端，因此按本表既有 Relay“用户自有”的 A 类口径登记内部源码复用，不声称原项目新增了 MIT／Apache 等对外许可。实际 import 限定既有 core 与 shared；第三方代码仍保留各自来源、许可和边界，许可检查脚本没有新增豁免。

## 2026-11-10 OpenManus 全量回归遗留

本轮复用 Dravion 既有测试夹具的状态等待与 ContinuousClock，修正步骤、协作、会话恢复和悬停用例的观察条件；重启失败后的测试清理沿用已有可空宿主的处理方式，保留原始异常。只修改五个 Swift 测试文件，没有引入新的第三方实现、依赖或运行时，也没有改变生产调度和重试规则。

复验脚本复用前两份 OpenManus 报告的进程组硬超时和日志结构，补充构建输入核对。并行 R81 的生产修复在其来源登记内，本轮仅验证集成结果；准确本轮差异、最终完整回归和旧证据保留情况见 [完成报告](reports/2026-11-10-openmanus-regression-completion.md)。

## 2026-11-10 客户端能力评测、分工与异常接手（R81／ADR-059）

本轮复用 Dravion 当前提交 c83bdab4650eb18945bff7893c8540d0c3bbb83a 及已有未提交工作中的 RelayCore 宿主、单写者 SQLite、RelayCallRecord、RelayProcessRunner、会话池、项目锁和既有原生界面。新增实现位于 `platforms/desktop/Sources/RelayCore/Workforce/`、`platforms/desktop/Sources/RelayCore/Evaluation/` 与对应 SwiftUI 页面，仅扩展能力档案、分工、额度决定、评测及验收规则。

以下五项是已完成的 GitHub 方法研究，固定提交和许可证核对记录保存在[研究证据](reports/assets/2026-11-10-client-employee-routing-plan/research-sources.json)。它们用于参考题目组织与评测口径，本轮没有导入其源码、框架、题库或镜像。

| 参考项目与版本                                                                                                          | 已核对许可                                          | 本轮参考范围                       |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------- |
| [Promptfoo b3603fab85bb](https://github.com/promptfoo/promptfoo/tree/b3603fab85bb331da98a8b68ca442e1f4af7e368)          | MIT                                                 | 测试定义、断言、固定重复与结果比较 |
| [Harbor ec6618290a90](https://github.com/harbor-framework/harbor/tree/ec6618290a90aa4ba2cfd08bd91b2f8a1afa760a)         | Apache-2.0                                          | 说明、环境和外部验收器分别组织     |
| [Inspect AI 6d2b5264d987](https://github.com/UKGovernmentBEIS/inspect_ai/tree/6d2b5264d987697cb1868f238ca31e8ec49d8f9c) | MIT                                                 | 数据、执行与判分的职责划分         |
| [SWE-bench 02e7a74ffd0b](https://github.com/SWE-bench/SWE-bench/tree/02e7a74ffd0b707aab73d203fe87bdc7c76afc8e)          | 主仓 MIT                                            | 修复任务的行为验收与独立结果证据   |
| [EvalPlus 26d6d00bb1fd](https://github.com/evalplus/evalplus/tree/26d6d00bb1fd0fa37f39c99d5290da67891d1c5e)             | 主仓 Apache-2.0；eval 子目录保留 HumanEval MIT 条款 | 用边界及故障样例增强验收           |

实际评分使用本轮新编的内置合成题和原生外部验收器，未实现 Harbor 集成或 Promptfoo 只读适配器。没有新增第三方依赖或 AGPL 代码片段，也未复制用户配置、凭据、数据库或私人记忆。实现、验证范围及真实运行结果见[交付报告](reports/2026-11-10-client-employee-routing.md)。

运行环境修复复用本机 Codex 0.167.0-alpha.3.2 的官方外部沙箱接口、既有 RelayProcessRunner 的任务局部隔离及 Darwin／CryptoKit。CLI help 与同版本离线生成的 AppServer schema 见[接口证据](reports/assets/2026-11-10-client-employee-routing/native-external-sandbox-contract.json)；只保留接口摘录与哈希，没有导入其运行时代码。外层文件边界必须与实际请求一致，只读工作区仍由同一边界限制；执行器身份仅哈希可执行文件及已经核对的固定启动器，不读取账户配置、凭据或会话。

真实快测暴露出的预算续跑问题，在原 RelayEvaluationBudget、resumeEvaluation、inbox 和结果卡上修复。追加前后值继续存入同一评测记录，复用原版本校验和调度队列；没有新增调度器、存储写入者或第三方实现。

Claude 2.1.319 的临时目录、ICU 时区与认证兼容诊断使用本机原生 CLI、系统 ICU 及现有 Seatbelt 边界。生产修复只指定本题临时目录并只读公共时区数据；禁网认证探针仅保留状态，未复制凭据或放开生产钥匙串权限。原始诊断及未完成的认证适配见同份交付报告。

合成错误用量修复复用既有 RelayEventCollector、RelayResponseUsage、评测聚合与回复徽标。在原始回执之外派生有效用量，排除已确认的 synthetic 零值占位，保留此前实报计数；没有迁移生产记录或引入新依赖。

## 2026-11-10 续验：研究仓库归位与文件锁生命周期（R23／R29）

OpenMausBot 是先前用于评估的完整独立仓库，并非 Dravion 导入的库。本次核对来源为 [milind-soni/OpenMausBot](https://github.com/milind-soni/OpenMausBot/tree/f9c25dd2400c62e7e322c894cef32b5203096cbf)，本机提交 f9c25dd2400c62e7e322c894cef32b5203096cbf，跟踪工作区干净。根目录为 Apache-2.0，enterprise/ 为单独的源码可见企业许可；本轮只保留本机研究，不推断商业交付授权。

用户允许关闭其开发预览后，将原 third_party/openmausbot 同文件系统原子移动到 /Users/dragonfly/codeproject/OpenMausBot。90,456 个目录项的路径、inode、模式、大小及修改时间摘要相等，LICENSE、NOTICE、LICENSING.md 与 enterprise/LICENSE 摘要相等；没有复制、删除或改写该仓库内容。Dravion 产品无此路径引用，许可检查器与授权表未放宽，旧路径仍被忽略以防误提交。

文件锁修复复用 Dravion 既有 ParallelWorkspace.swift 中「局部描述符成功加锁后交给持有者」的方式，新建 RelayCore/FileLock.swift，统一协作数据库、知识库和媒体缓存的非阻塞文件锁释放。保留媒体锁的 O_NOFOLLOW、0600 权限与单写者报错，增加 O_CLOEXEC；未导入新的第三方实现。代码与核验见 [续验报告](reports/2026-11-10-openmanus-verification-followup.md)。

## 2026-11-10 OpenManus 步骤提示与纠偏（R68／R78／R80／ADR-060）

2026-11-10 先检索本机 ~/codeproject 与仓库已有实现，复用 RelayContextPacket、RelayKnowledgeRecall 的估算与裁剪、RelayWorkforceActivity、Scheduler／WorkforceHost 单写者及工具网关结果包装。短摘要、重复状态与一次性消费属于 Dravion 宿主不变量，保留原权限、持久化、预算和未知执行保护。

外部机制参考为 [FoundationAgents/OpenManus](https://github.com/FoundationAgents/OpenManus/tree/3309bf4e416fb1c74b008f3e86494439a31bad53)，固定提交 3309bf4e416fb1c74b008f3e86494439a31bad53，MIT，A 类。核对 [base.py](https://github.com/FoundationAgents/OpenManus/blob/3309bf4e416fb1c74b008f3e86494439a31bad53/app/agent/base.py) 的重复检测与 [toolcall.py](https://github.com/FoundationAgents/OpenManus/blob/3309bf4e416fb1c74b008f3e86494439a31bad53/app/agent/toolcall.py) 的 next_step_prompt、工具错误返回及结果裁剪。原实现按历史相等计数，Dravion 改为保守的连续三次完整结果，并只在已有下一次宿主调用纠偏一次；不照搬将提示加入 user message 的授权语义。

本轮没有复制第三方代码，没有新增 OpenManus 依赖、Python runtime、PlanningFlow 或工具执行程序；新增代码位于 RelayCore/Executor/RelayStepBrief.swift 与 apps/tool-gateway/src/tool-outcome.ts，接入既有 Swift／TypeScript 组件。复核用的 recheck.py 沿用仓库 R80 报告脚本结构，数据摘要脚本沿用 R80 的只读计数与内容哈希方式。实现与证据见 [报告](reports/2026-11-10-openmanus-step-guidance.md)。

首次验收时存在且由 gitignore 忽略的 third_party/openmausbot 是另一项目 OpenMausBot；本条不是它的导入或授权登记，不用 OpenManus 的 MIT 许可为其背书。首次失败保留在原报告，后续研究目录归位见上面的同日续验记录。

## 2026-11-10 会话 route、员工暂停与队列（R80）

复用已登记的 Relay 单写者 SQLite、assignment/thread、回环 MCP、调度器连接名额、会话池、项目锁与原生输入组件。参考本机 `AI_Project/deepseek-harness/packages/core/agent/src/inbox.ts`（提交 `47f943859bef60e4160492346772ded9b24f765a`）中先持久化再通知、认领与丢弃分离的设计，以及归档的 [Super-agent 学习记录](reports/2026-11-08-superagent-video-learning.md)；没有复制 TS 源码、移植整套框架或新增依赖。GitHub 定向搜索未返回可用正文，不作为已验证的外部依据。本轮新增 Swift 仅承载本机权限、状态机、调度与 UI 组合；原许可和第三方声明保持，证据仅使用合成数据。

## 2026-11-10 工程师会话切换渲染（R63／R65／R66）

继续复用已登记的 Relay 原生私聊、`RelayWorkbenchMessage`、`RelayFollowBottom`、原生测试宿主及隔离 UI 夹具。新增代码仅调整既有消息布局边界、增加回归场景及夹具入口，没有引入外部源码、下载或新增依赖；不将未取得有效结果的外部搜索作为实现依据。来源许可保持原状，证据使用合成消息，正式数据只保留计数与摘要。实现和验证见 [修复报告](reports/2026-11-10-session-switch-render.md)。

## 2026-11-10 工作台统一层级（R65／R66）

先检索本机 `~/codeproject` 的 Navigation／Sidebar／History Swift 实现和仓库既有导航，命中 api-use 设置导航及本仓会话列表、项目行、输入历史和品牌组件。GitHub 定向搜索 SwiftUI macOS back/forward sidebar 未返回可用结果；未把失败搜索当作源码依据。本轮直接复用已登记的 Relay 原生导航、群聊、Dashboard、项目操作、Phosphor 图标与品牌资产，仅增加窗口目标历史及层级编排，无新增外部依赖、下载或第三方代码许可。

## 2026-11-09 员工工作头像光效（R53）

沿用前序任务对本机与本仓头像组件的检索，复用 `RelayAvatar`、`RelayInteractionMotion` 及现有宿主调用记录。21st.dev 的 Border 分类在当日读取的 77 个示例中，Johuniq 的 Liquid Metal Button 为 3,519 收藏，位列该集合第一；不将该范围宣称为全站排名。来源与候选摘要见 `docs/reports/assets/2026-11-09-employee-working-glow/selection.json`。

原始 registry TSX、Johuniq MIT 许可（A 类）、NOTICE 存入 `third_party/21st-interactions/liquid-metal-button/`，源码保持原样并登记 SHA-256；本轮没有提交。原生界面只移植流动金属边缘的视觉形式为 SwiftUI 圆环与光晕，不引入 React、WebGL 或 shader 依赖。保留员工字母与原色，减少动态效果及非活动窗口使用静态边缘，减少透明度去掉光晕；许可和 NOTICE 随应用打包。未复制配置、凭据或用户数据。

## 2026-11-09 会话视频证据处理（R33／R71／G3）

检索本机 `test/` 中的 Lancer 视频学习实现后，固定用户 fork 提交 `4dd8fe7134cd663a85f9a815ad90bb2685760da9`，原样导入媒体探测、文件指纹和 Vision 文字识别参考源码。MIT 许可、原文 SHA-256、移植说明保存在 `third_party/lancer-video/`。新远端检索与官方网页读取未返回有效正文，本轮不声称重新核实远端版本。

Swift 适配复用本仓 `RelayProcessRunner`、`RelayCancellation`、`RelayBrowserHTTP`、WebKit 隔离页面和每调用 MCP 注入。OCR 使用系统 Vision；ffmpeg／ffprobe、yt-dlp、whisper.cpp 仅作为用户已安装的独立命令运行，不复制到应用，不导入其源码或链接库，不自动下载转写模型。不会复制用户凭据、Cookie 或配置。Lancer 视频许可及 NOTICE 已加入应用打包脚本。

## 2026-11-09 Codex 示例角色（R18／R26／R61／R71）

先检索本机项目及本仓的角色与 Codex 接入，继续复用 `RelayCodexNativeTools`、`RelayProviders`、原生 `config`／`-c` 参数通道和现有资源打包；没有可直接拷入的独立角色模块。官方文档 `https://learn.chatgpt.com/docs/agent-configuration/subagents` 已读取原文，六个名称来自其中 PR 审查和前端排错示例，不是额外模型或内置角色。

协议核对固定版本 `openai/codex rust-v0.167.0`：`codex-rs/core/config.schema.json` 的 `AgentsToml`／`AgentRoleToml`，`codex-rs/agent-roles/src/loader.rs` 的角色注册和文件解析，`codex-rs/core/src/agent/role.rs` 的权限继承边界，以及 `codex-rs/core/src/tools/spec_plan.rs`、`tools/handlers/multi_agents_spec.rs` 的 `agent_type` 暴露条件。该开源运行时为 Apache-2.0、A 类；源码只在临时目录查阅，没有复制或打包上游源码与二进制。

`platforms/desktop/Sources/RelayCore/Resources/CodexAgents/` 中六个 TOML 是按职责重新编写的中文适配，注册名加 `dravion_` 前缀。去掉官方示例的固定模型、等级、示例 MCP 和本机 Skill 路径，改用当前调用已经授权的工具；浏览器角色只使用 Dravion 现有页面能力。没有复制凭据、用户配置、用户数据、第三方提示词原文或私有宿主工具。来源摘要、哈希与验证边界见 [交付报告](reports/2026-11-09-codex-example-agents.md)。

## 2026-11-09 Codex 开源工具运行接入（G2／G3／R18／R26／R61／R71）

延续同日的事件接入，先检索本机 `~/codeproject/pipinew1/ai/ai_agent/`、本仓 `RelayProviders` 与 `RelayCodexConnector`，继续复用已有独立 Codex 进程，不引入第二套 Agent 调度器。上游为 `openai/codex`，Apache-2.0，许可类别 A；本轮仅参考公开协议、增加 Dravion 胶水代码，没有复制或随应用打包 Codex 源码、二进制、凭据或用户配置。

配置参考固定版本 `https://github.com/openai/codex/blob/rust-v0.167.0/codex-rs/core/config.schema.json`：`agents.enabled`、`features.multi_agent` 与 `tools.update_plan.enabled`；后者的上游默认值为 false，首轮真实调用确认未显式启用时计划工具不可用。适配位于 `platforms/desktop/Sources/RelayCore/CodexNativeTools.swift`，CLI 与 App Server 使用同一配置来源；CLI 真实验收使用安装包内的 0.166.0-alpha.6，系统命令另为 0.167.0。事实、成功范围和失败记录见 [交付报告](reports/2026-11-09-codex-open-source-integration.md)。

真实验收另复用本机官方程序生成的 `ThreadReadParams`／`ThreadReadResponse` 与既有 `RelayProcessRunner`，仅用 `thread/read` 读取本轮临时父子会话。实际记录确认新式 `subAgentActivity` 与旧式 `collabAgentToolCall` 的区别；验收按官方会话结果判断，不要求所有版本都提供 `close_agent`，不将 CLI 缺失活动事件解释为未创建子 agent。此只读辅助留在 Smoke，不加入生产调度路径。

真实命令验收暴露的 SIGCHLD 屏蔽继承问题，通过本仓 `ProcessIsolationTests` 的无模型子进程测试复现并修复。`RelayProcessRunner` 使用系统 `posix_spawnattr_setsigmask` 明确清空执行器的信号屏蔽；保留既有并行管道隔离与进程组，不复制第三方实现或新增依赖。

## 2026-11-09 Codex 原生子 agent 事件（G2／G3／R18／R26／R71）

先检索本机 `~/codeproject/` 的 Codex 协作实现与本仓现有连接器，复用 `RelayCodexConnector`、`RelayEventCollector` 和 `RelayWorkforceProgress`；没有复制新的第三方实现或引入运行时依赖。官方 `openai/codex` 的 Apache-2.0 根许可和 `codex-rs/exec/src/exec_events.rs` 仅用于确认开源边界及 CLI 的 `collab_tool_call` 字段，2026-11-09 读取 main，未作为固定源码依赖导入。

App Server 字段以本机 `codex-cli 0.167.0` 的 `app-server generate-json-schema --experimental` 输出为准：`collabAgentToolCall`、`subAgentActivity` 及枚举摘要、原文件 SHA-256 见 [协议核对](reports/assets/2026-11-09-codex-native-tools/protocol.json)。公开说明来自 `https://learn.chatgpt.com/docs/open-source`、`https://learn.chatgpt.com/docs/agent-configuration/subagents` 和 `https://learn.chatgpt.com/docs/app-server`。新增代码只负责原生事件接线与可读进度，不复制模型、客户端凭据、数据库或用户配置；不扩大 apps／plugins／MCP 权限。

## 2026-11-08 Bot 收件合批（R68／ADR-053）

先检索并复用本仓库 `PersonalAssistant.swift`、`WorkforceHost.swift`、`WorkforceDatabase.swift`、回执合批与 `RelayProcessRunner` 的事务、序号、调用准入和无输出监测。新的 `AssistantInbox.swift` 只承载 Bot 输入兼容性、批次归属与证据规则；没有新增第三方运行时或复制外部代码。

设计参考为 [已归档的 Super-agent 学习报告](reports/2026-11-08-superagent-video-learning.md) 及其中的官方原型资料 `deepseek-ai/dsh-superagent-prototype`。本次尝试重新获取 GitHub 架构页未返回正文，raw 请求报 `curl: (35) Recv failure: Connection reset by peer`，不声称重新核实了远端版本。

另读取本机 `~/codeproject/AI_Project/deepseek-harness/packages/core/agent/src/inbox.ts`，HEAD 为 `47f943859bef60e4160492346772ded9b24f765a`，文件 SHA-256 为 `561fabd8375728e93b94fe6f8361adfbe51fca32080bb1714c0540c75949ddd1`。参考其“先持久化、后发出通知、明确 claim 归属”的思想。该实现依赖 TypeScript session 事件运行时，未移植进 Swift，也不宣称支持其 next-step 注入；Dravion 采用已有 SQLite 事务和调用边界。

## 2026-11-07 Bot 排队操作（R62）

本轮检索本机桌面端与 `~/codeproject/test` 的排队、重试和调用预约实现，复用 `PersonalAssistant.swift` 的消息／设置、`RelayWorkforceHost.pump` 与 `RelayScheduler.blockage/reserveCall`，界面复用 `RelayPillMenu` 和原生按钮。GitHub 的 Swift TaskQueue／pending／cancel 检索未取得可直接复用的结果；本轮仅补现有宿主的状态不变量与入口接线，不新增队列模块或第三方源码。

## 2026-11-07 会话直接处理与员工启用（R61）

本轮沿用本机已检索到的 `RelayMentionPicker`、`RelayEmployeeCard`、`RelayWorkbenchComposer` 和原生 SwiftUI Toggle，修正现有布局与调用接线。执行复用 `RelayWorkforceHost`、`RelayScheduler`、`RelayProviders` 与检查点机制；不引入新的第三方源码、包或图标。原有来源和许可保持有效，新增代码仅是 Dravion 自己的状态和入口规则。

## 2026-11-07 本机工作树协作（R25／ADR-046）

本轮先查本机已有工作树实现与 E5 已登记的 Vibe Kanban、Agent Orchestrator、Paradev 来源。其 Rust／Go／TypeScript 运行时不适合为本次 Swift 调度接线直接整体引入；没有拷贝新的第三方源文件、凭据或配置。工作树操作复用系统 `/usr/bin/git` 独立进程与仓库已有 `RelayProcessRunner`、`RelayWorkspace`、`RelayScheduler`、会话池及上下文预算。

新增 `platforms/desktop/Sources/RelayCore/ParallelWorkspace.swift` 仅承载 Dravion 的归属、规范路径、仓库锁、固定审查提交、测试提交绑定和安全回收规则。工作树及合并算法仍由 Git 执行。新 UI 继续复用已有 Phosphor 图标、Lancer 曲线与原生 SwiftUI；无新增下载、依赖或第三方许可变更。

## 2026-11-06 会话实时浏览器（R59）

本次复用系统 WebKit 及本仓既有会话、执行器与权限模型，不引入第二套浏览器或 Agent 运行时。新代码是 SwiftUI 宿主、窄工具桥和会话授权规则。

| 核对来源         | 版本／路径                                                                                 | 用途与取舍                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple WebKit     | 本机 macOS SDK；`WKWebView.callAsyncJavaScript`、`WKContentWorld`、`takeSnapshot` 官方接口 | 直接使用系统框架；无源码导入                                                                                                                        |
| 本仓 REA         | `packs/rea/upstream/src/browser/`，既有 MIT 来源                                           | 已检索 Playwright 会话／截图模块；其独立 Chromium 页面不能与当前原生 WKWebView 共用，不导入第二实例                                                 |
| haplollc/Gepetto | GitHub `0148340cf801e12390a656c9406b7d8538ab5b4e`，MIT                                     | 核对 `Package.swift`、`Core/BrowserEngine.swift`；自带 Agent 循环和页面世界脚本，不符合本轮复用已有执行器与隔离脚本规则，未拷贝源码                 |
| MCP 官方规范     | `https://modelcontextprotocol.io/specification/2025-03-26/basic/transports`                | 按 Streamable HTTP 的 JSON 响应、202 通知、405 GET 实现有界本机端点；无第三方代码导入                                                               |
| OpenAI 官方文档  | `https://learn.chatgpt.com/docs/extend/mcp?surface=cli`，2026-11-06 核对                   | 复用现有 Codex 配置通道，限定 `mcp_servers`、`http_headers`、`enabled_tools` 与逐工具 `approval_mode`；已安装 App Server 确认解析，不改用户全局配置 |

目标：`platforms/desktop/Sources/Relay/Browser/`、`Sources/RelayCore/Browser/`。不导入账号、凭据、浏览器用户数据或外部构建产物。

规则见 `docs/development-guidelines.md` §4、§5。许可类别：A 宽松 / B 文件级弱 copyleft / C 强 copyleft / D 受限 / E 无许可证。

## 2026-11-01 已授权采纳计划（尚未导入的新模块）

授权记录 **`AUTH-20261101-USER`**：用户在本会话明确要求保留 Dravion、采纳本轮所有可借鉴能力，并表示“我都取得了相关的授权”。据此执行 ADR-030，不再把 OpenBot／Paradev 限定为仅设计参考，也不重复要求相同授权。此处记录的是用户授权声明，不是已查验某份未提供的合同；授权编号、文件与额外条款不编造。原始许可、版权和 NOTICE 继续保留。

| 来源 ID | 项目                                                                                                  | 版本基线                                   | 原始根许可                                      | 已纳入模块                                                  | 当前状态                                                                         |
| ------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| SRC01   | [nightly-labs/openbot](https://github.com/nightly-labs/openbot)                                       | `0406f1b99c09359483a4e62b31afd9d8b2f8b6bc` | PolyForm Noncommercial 1.0.0（D）＋本轮授权依据 | 员工／群聊／邮箱／移交、Routine、工作流、失败报告、文件交接 | 走图与图规则已导入（`third_party/openbot-workflow`）并移植到本机；画布 UI 未导入 |
| SRC02   | [Lancer 固定来源](https://github.com/cDragonFly69/test/tree/4dd8fe7134cd663a85f9a815ad90bb2685760da9) | `4dd8fe7134cd663a85f9a815ad90bb2685760da9` | MIT（A；素材分别处理）                          | 分支／回执／阶段／定时、checkpoint／review／Diff、窄桥接    | 已复用模块与 Swift 移植保留；2026-11-20 移除没有产品依赖的本机参考克隆           |
| SRC03   | [anomalyco/opencode](https://github.com/anomalyco/opencode)                                           | 现有 sidecar 1.19.5，sha512 固定           | MIT（A）                                        | 原生事件／结果／快照能力适配                                | 原 sidecar 已有；本轮扩展未实现                                                  |
| SRC04   | [BloopAI/vibe-kanban](https://github.com/BloopAI/vibe-kanban)                                         | `7c3807084daad0d9d315064f60fa869de254f027` | Apache-2.0（A）                                 | 工作树／锁／元数据／审查／PR                                | 已授权采纳；未导入                                                               |
| SRC05   | [OrchestratorInc/agent-orchestrator](https://github.com/OrchestratorInc/agent-orchestrator)           | `3671d4f7f83a2c48262cf62a408d643e5e96aa86` | Apache-2.0（A）                                 | 原生会话／能力接口、生命周期判据、PR／CI 反馈与去重         | 已授权采纳；未导入                                                               |
| SRC06   | [iOfficeAI/AionUi](https://github.com/iOfficeAI/AionUi)                                               | `11cd2a9a20d1e033157636efc570b41384c66d85` | Apache-2.0（A）                                 | MCP 能力、邮箱／任务板、审批、产物投影／预览                | 已授权采纳；未导入；AionCore 模块单独固定版本                                    |
| SRC07   | [aaif-goose/goose](https://github.com/aaif-goose/goose)                                               | `b23d21cabd9b4de0c045dcdd731821a3a15c2bfc` | Apache-2.0（A）                                 | Recipe／参数／Schema／子模板／重试、扩展与权限交互          | 已授权采纳；未导入                                                               |
| SRC08   | [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands)                                         | `80ddd49ef4fe6a58c1f8d5f9e9a8a5b2069c7262` | 本仓 MIT（A）                                   | Agent Canvas 后端选择／投影／运行边界                       | 已授权采纳；未导入；独立 SDK 按选中模块登记                                      |
| SRC09   | [ParadevAI/Paradev](https://github.com/ParadevAI/Paradev)                                             | `0dcd64a0a4054e57ec4ee736c47219e0d30b9a6a` | Elastic License 2.0（D）＋本轮授权依据          | 工作树／终端／开发预览／Changes／PR                         | 已授权采纳；未导入                                                               |

实现清单、目标目录规则与验收见 [E 开发文档](/Users/dragonfly/codeproject/Dravion/docs/milestones/E-digital-workforce.md)。实际导入时，在下方登记表追加逐模块的落点、文件 hash、授权引用和差异；原始许可类别与授权状态分别存储。E0 为边界检查增加限定来源／版本／模块／用途的授权记录，不全局放开受限来源，也不改变原有 AGPL 独立服务边界。

## 2026-11-02 设计参考：EvoFlow（未导入代码）

本节保留当日研究登记，星数与功能判断不是当前基线。2026-11-03 的固定提交、源码证据和纠错见下一节；这次复核不扩大既有复用授权。

EvoFlow 只作为 H 阶段的设计参考登记，没有任何源码、文档片段或素材进入本仓库。依据是 ADR-040 与调研文档 `docs/research/evoflow-2026-11-02.md`；这里不适用 `AUTH-20261101-USER`，那份授权声明只覆盖 SRC01–SRC09。

| 来源 ID     | 项目                                                          | 抓取                                             | 许可                                                                                 | 借鉴的设计点                                                                                                                                                                                                                                                  | 当前状态                                                                                                                                              |
| ----------- | ------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| REF-EVOFLOW | [EvovexAI/EvoFlow](https://github.com/EvovexAI/EvoFlow)       | 2026-11-02，`main` 分支当日最新提交              | PolyForm Noncommercial 1.0.0（D）；Required Notice：Copyright 2026 景银泰 (EvovexAI) | 员工岗位合同（自主档位、KPI、RRULE 心跳、每轮倡议上限）与倡议状态机、审批超时自动拒绝；Goal 控制器的出口语义、第 0 步不认自报完成、步数上限、插话抑制；启动对账、有界自动重试与 runner epoch；`eval/scenarios` 的跨模块不变量清单；员工级工具白名单           | 仅设计参考，未导入代码；Dravion 按自己的 Swift 模型重新实现。若要移植任何模块，须先取得用户的明确授权，再在本文件按来源、提交、模块、落点、差异补登记 |
| REF-T3CODE  | [pingdotgg/t3code](https://github.com/pingdotgg/t3code)       | 2026-11-02，`main` 当日有推送；★39,909           | MIT（Copyright 2026 T3 Tools Inc.），法律上可复用                                    | provider 能力矩阵（11 组能力按表查询，不按连接器字符串分支）；`AppThread → Run → ExecutionNode` 分层与 provider 原生会话 ID 的分层引用；命令-事件-副作用三段式（编排只串行化命令、事件与投影同事务提交、副作用延后）；权限四档；模型级 eval                   | 仅设计参考，未导入代码。调研见 `docs/research/t3code-2026-11-02.md`；本轮横向对比见 `docs/research/agent-teams-comparison-2026-11-02.md` §4           |
| REF-ORCA    | [stablyai/orca](https://github.com/stablyai/orca)             | 2026-11-02 历史登记；固定提交复核见下节          | MIT                                                                                  | 插件执行档位与校验、宿主兼容、来源标识；2026-11-03 补充授权内容指纹、更新扩权与运行前撤销检查。纠错：所引存储维护方案清理测试／构建缓存，保留源码、分支及工作树注册，不是自动删除工作树的依据                                                                 | 仅设计参考，未导入代码或 schema；当前结论见 `docs/research/agent-workspaces-quality-2026-11-03.md`                                                    |
| REF-CODEG   | [spacering-net/codeg](https://github.com/spacering-net/codeg) | 2026-11-02 读取，仓库最后推送 2026-10-31；★4,281 | Apache-2.0                                                                           | 以 ACP（Agent Client Protocol）作为执行器接入边界，20 个内置 agent 共用一套结构化对话渲染、任意 ACP agent 可加入；跨 agent 会话可导入、搜索、续接并移交；同一对话内 `@` 委派；待办在独立 worktree 无人值守运行；`codeg-cli` 供脚本与 CI 调用                  | 仅设计参考，未导入代码。ACP 是公开协议规范，实现按规范进行、不抄其适配层。调研见 `docs/research/agent-teams-comparison-2026-11-02.md` §2 轴 1         |
| REF-HIFOX   | [hifox.com](https://hifox.com/)（闭源商业产品）               | 2026-11-02 访问官网问答页                        | 闭源；官网称产品本身完全免费。**私有化部署条款未核实**                               | Task 作为主工作单元（目标、负责人、被指派 Agent/Crew、评论、执行状态、轨迹、结果）；Agent 作为保存的工作配置而非一次性 prompt；Crew 编队；Autopilot 按计划与事件触发；BYOC 执行主机可注册、按个人/空间/团队分配；与外部任务系统双向同步（**本轮判定不借鉴**） | **仅产品设计参照**：不反编译、不抓其前端资源、不复制文案。调研见 `docs/research/agent-teams-comparison-2026-11-02.md` §2 轴 5                         |

## 2026-11-03 六项目源码复核（本轮未导入代码）

本轮从固定提交选读 68 个文件，逐文件以 Git blob hash 校验内容，并记录 SHA-256；上游应用与测试未运行。HiFox 仅有官网证据，不能按开源实现认定。完整路径、许可证文件索引和核查类型见[来源清单](reports/assets/2026-11-03-agent-workspaces-quality/sources.json)。

| 来源               | 固定版本或访问范围                                                                                                               | 本轮核实的机制                                                             | 使用边界                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| REF-T3CODE         | [e1e520c93c997e07eebf135b12c89fad7fb35085](https://github.com/pingdotgg/t3code/tree/e1e520c93c997e07eebf135b12c89fad7fb35085)    | 运行时能力契约、命令／事件／投影／outbox 同事务、重放分类、上下文预算测试  | MIT；本轮仅设计参考，无新增源码导入                                              |
| SRC02／Lancer 上游 | [019b2f16f746df4160f2fa9937a4e6c50c13c6f4](https://github.com/raylee-ai/lancer/tree/019b2f16f746df4160f2fa9937a4e6c50c13c6f4)    | checkpoint 异常场景、逐级分支回执、摘要与完整报告                          | MIT；既有授权和已移植记录保留，本轮只复核                                        |
| SRC02／用户 fork   | [4dd8fe7134cd663a85f9a815ad90bb2685760da9](https://github.com/cDragonFly69/test/tree/4dd8fe7134cd663a85f9a815ad90bb2685760da9)   | 与上游文件内容差异 10 项；本轮六个关键机制文件 blob 相同，本机所查文件干净 | MIT；本机路径为仓库内 `test/`，不是外部同名目录                                  |
| REF-ORCA           | [aaf4a5d9539adda2c3c6dddcbf28f7083c444805](https://github.com/stablyai/orca/tree/aaf4a5d9539adda2c3c6dddcbf28f7083c444805)       | 授权内容指纹、更新扩权检测、执行前撤销检查、缓存回收实际边界               | MIT；本轮仅设计参考，hash 不等于作者认证                                         |
| REF-CODEG          | [c717cc5fba9b1d5c4c66aaea2a82578414ac84b9](https://github.com/spacering-net/codeg/tree/c717cc5fba9b1d5c4c66aaea2a82578414ac84b9) | ACP load／resume／fork 协商、早到事件归属、fork 上下文与委派竞态测试       | Apache-2.0；本轮未导入适配层或测试源码                                           |
| REF-EVOFLOW        | [0b012105fda3ea73443d299d3067391b043932d7](https://github.com/EvovexAI/EvoFlow/tree/0b012105fda3ea73443d299d3067391b043932d7)    | 值班与倡议、lease／共享 boot epoch 对账、重试清理旧终态、目标与跨模块场景  | PolyForm Noncommercial 1.0.0；沿用 ADR-040，只作设计参考，不引入源码或 LangGraph |
| REF-HIFOX          | 2026-11-03，[官网](https://hifox.com/)与[私有化说明](https://hifox.com/solutions/private-deployment/)                            | Computer 注册、本地服务执行、真实任务部署验收的产品描述                    | 非源码证据；未部署，私有化商业条款未核实                                         |

EvoFlow 的 Required Notice 为 `Copyright 2026 景银泰 (EvovexAI)`。本轮仅保存来源路径、哈希与独立分析，不保存其源码或文档摘录；`AUTH-20261101-USER` 仍只适用于 SRC01–SRC09。

本轮研究见[六项目质量复核](research/agent-workspaces-quality-2026-11-03.md)，报告见[交付报告](reports/2026-11-03-agent-workspaces-quality.md)。本节不把源码可读、测试文件存在或官网宣称等同于运行验收。

## 2026-11-03 源码复用实施计划（待导入）

用户在六项目研究后要求把可复制的模块写成开发文档，交给另一名 Agent 编码。下面记录拟导入范围，实际实现按 [Q 源码复用执行手册](milestones/Q-source-reuse-execution.md)推进；本表不代表已导入，也不新增商业授权声明。

| 计划模块                       | 固定来源                                                     | 计划目录                              | 实施方式                                                                                 |
| ------------------------------ | ------------------------------------------------------------ | ------------------------------------- | ---------------------------------------------------------------------------------------- |
| T3-CAP／T3-DURABLE／T3-HANDOFF | T3 Code `e1e520c93c997e07eebf135b12c89fad7fb35085`，MIT      | `third_party/t3-executor-contracts/`  | 选定原文、能力与预算算法、事务测试不变量；适配现有执行器和存储，不导入整个 Effect 控制面 |
| ORCA-TRUST                     | Orca `aaf4a5d9539adda2c3c6dddcbf28f7083c444805`，MIT         | `third_party/orca-module-trust/`      | 抽取执行档位、内容指纹、更新检测；平台直接复用适配模块，桌面按同一语义移植               |
| LANCER-DELIVERY                | 用户 fork `4dd8fe7134cd663a85f9a815ad90bb2685760da9`，MIT    | `third_party/lancer-delivery/`        | 回执批处理、报告摘要与快照异常测试，补强已存在的 Workforce 实现                          |
| CODEG-SESSION                  | Codeg `c717cc5fba9b1d5c4c66aaea2a82578414ac84b9`，Apache-2.0 | `third_party/codeg-session-protocol/` | 早到事件、分叉、有界委派和取消测试；移植到已有 ACP／原生适配层                           |

逐文件路径和证据状态见[源码计划](reports/assets/2026-11-03-source-reuse-handoff/source-plan.json)。执行 Agent 在首次导入时补实际文件、SHA-256、许可证／NOTICE、修改和移植映射，再把已完成部分登记为实际导入；不要整表预先改成已完成。

EvoFlow 的恢复、值班和评测仍按 ADR-040 使用独立实现，未列入上述导入目录。HiFox 没有本轮可复制的公开源码，仅保留官网产品参照。

2026-11-03 QR0 执行结果：T3-CAP 已按上面的固定提交导入（`third_party/t3-executor-contracts`，3 个文件 + LICENSE + `source-manifest.json`）。其余模块（T3-DURABLE／T3-HANDOFF／ORCA-TRUST／LANCER-DELIVERY／CODEG-SESSION）目前只完成逐文件哈希复核与内容阅读，源码尚未导入，按 QR2–QR5 的批次推进。EvoFlow 的 10 个文件仍只登记路径、blob 与哈希，不导入。QR2 与 QR6 借用了 EvoFlow `workflow_reconciler.py`／`task_reclaim.py`／`proactive/overlap.py`／`decision_gate.py` 的设计（值班周期身份、预算闸门、重叠判断），均为设计参照、未导入源码；QR2 的对账设计细节见下句。QR2 借用了 EvoFlow `workflow_reconciler.py`／`task_reclaim.py` 的对账设计（只有共享 boot epoch 才用 epoch 判死、改派前清掉上一次尝试的终态、自动重试有上限），本轮重新核对这 10 个文件的 git blob 与 SHA-256 全部一致，仍未导入任何源码。

## 已有导入与依赖记录

| 名称                                                         | 来源                                                                                                                                                                                     | 基于                                                                                                                                                                                                                    | 导入日期                        | 许可                                                                                  | 类别                              | 位置                                                                                                                              | 导入时排除                                                                                                                                 | 相对上游的修改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CodexHost                                                    | [BytePioneer-AI/codex-host](https://github.com/BytePioneer-AI/codex-host/tree/13212f78e6c7e07370607c4fb3db407c3ebbe2aa)                                                                  | 0.28.1，`13212f78e6c7e07370607c4fb3db407c3ebbe2aa`                                                                                                                                                                      | 2026-11-27                      | LGPL-3.0-only；内嵌第三方组件保留随附许可                                             | B                                 | `platforms/codex-host`                                                                                                            | Git 历史、大型文档媒体、PEM 测试材料、JSONL 会话夹具；[逐项清单](reports/assets/2026-11-27-codexhost-source/source.json)                   | 保留文件与链接原样，用于桌面及多 Agent 协作源码研究                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Orca                                                         | [stablyai/orca](https://github.com/stablyai/orca/tree/dc171e6797e40e66eca047dc355ec43eefae716c)                                                                                          | `dc171e6797e40e66eca047dc355ec43eefae716c`                                                                                                                                                                              | 2026-11-27                      | MIT                                                                                   | A                                 | 仓库根 `src/`、`config/`、`tests/` 等                                                                                             | Git 历史                                                                                                                                   | 当前唯一产品基线；按 R97 直接二开，许可证为 `LICENSE.orca`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| T3 Code                                                      | [pingdotgg/t3code](https://github.com/pingdotgg/t3code/tree/34846ca8d66b90e6da7323c447e24c2631e50cf9)                                                                                    | `34846ca8d66b90e6da7323c447e24c2631e50cf9`                                                                                                                                                                              | 2026-11-27                      | MIT                                                                                   | A                                 | 历史 `platforms/t3code`                                                                                                           | Git 历史；最终产品未集成                                                                                                                   | 归档比对无改动；按用户单一源码要求退出工作区                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Geist Sans variable                                          | 官方 vercel/geist-font 的 npm geist 包                                                                                                                                                   | 1.8.2                                                                                                                                                                                                                   | 2026-11-26                      | SIL OFL 1.1                                                                           | A                                 | `third_party/geist-font`                                                                                                          | 其他字体、Next.js 胶水、示例、npm 元数据；仅保留字体与许可                                                                                 | 字体字节不改；LICENSE.txt 命名为 OFL.txt；增加来源摘要；限定网络监控界面使用                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| CC Switch 用量展示函数                                       | `github.com/farion1231/cc-switch`                                                                                                                                                        | `99f4bae58531e72667cfd1ea9dd466933050cfac`；RequestLogTable blob `1d4725490f69287db1c07d63c615deab38eef64f`                                                                                                             | 2026-11-25                      | MIT；保留 LICENSE                                                                     | A                                 | `third_party/cc-switch-usage`                                                                                                     | 除六个实际使用的时间／缓存展示函数外全部源码、配置、数据和构建物                                                                           | 仅抽取纯函数、收窄 RequestLog 类型；source-manifest 保存原 blob 与摘要，无行为改动                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| EventSource Parser                                           | [rexxars/eventsource-parser](https://github.com/rexxars/eventsource-parser)；本机已安装 npm 原始源码逐文件匹配 Git blob                                                                  | 3.1.1，`346987da04f9b97514be1bbc6be433d081cac2ab`                                                                                                                                                                       | 2026-11-22                      | MIT；原 LICENSE 保留                                                                  | A                                 | `third_party/eventsource-parser`                                                                                                  | package.json、发行 bundle、测试、bench、脚本、node_modules、Git 元数据                                                                     | src、README 与 LICENSE 七文件原样保留；来源摘要见 source-manifest.json，DeepSeek 翻译协议／校验由 apps/desktop-client/host/deepseek-translation.ts 承担                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Emotion Ball 经典球球                                        | [sam70361/aora-bot](https://github.com/sam70361/aora-bot/tree/f793bb445ebad66a1a19bae75b4c27b306d2f95e/emotion-ball)                                                                     | `f793bb445ebad66a1a19bae75b4c27b306d2f95e`                                                                                                                                                                              | 2026-11-18                      | Emotion Ball Community License，角色视觉限个人技术学习研究，永久禁止商用              | D，个人学习 `AUTH-20261118-STUDY` | `third_party/aora-emotion-ball`                                                                                                   | 网站、其他角色、截图、npm 包                                                                                                               | 四个原版 JS 文件改为 ES 模块，附类型及原始许可声明。用户确认个人非商用，依据上游公开许可使用。                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| DSH Super-agent 领域内核                                     | [deepseek-ai/dsh-superagent-prototype](https://github.com/deepseek-ai/dsh-superagent-prototype)                                                                                          | `8c32a9dc5d72c033816c6a8110b37f40cf94fba4`                                                                                                                                                                              | 2026-11-15                      | MIT；原 LICENSE 随源码保留                                                            | A                                 | `third_party/dsh-superagent-core`                                                                                                 | src/core 以外的应用、界面、来源集成、部署、提示、测试及依赖文件                                                                            | 15 个核心源文件原样保留；另加 Dravion 包清单、编译配置、说明及来源清单                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| DeepSeek Harness 运行底座                                    | [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)；GitHub API 固定提交源码归档                                                                             | 0.2.2-rc.3，`39163dd30f703a79079e2d2446545cff3c453738`                                                                                                                                                                  | 2026-11-14                      | MIT；保留原 LICENSE、THIRD_PARTY_NOTICES.md 及嵌入依赖声明                            | A                                 | `platforms/agent-runtime`                                                                                                         | Git 元数据、依赖／构建缓存、环境／凭据／数据库／日志文件与大媒体；本次归档实际排除两份 .env 示例                                           | 原始 21,630 个文件／链接未修改，归档 SHA-256 与逐文件清单见 DRAVION-UPSTREAM.json；自有 profile、IPC 与启动接线放 apps/runtime-host/dsh，采用既有 dsh profile 和会话控制接口                                                                                                                                                                                                                                                                                                                                                                                              |
| Pi Agent Runtime                                             | [earendil-works/pi](https://github.com/earendil-works/pi)；[svkozak/pi-acp](https://github.com/svkozak/pi-acp)                                                                           | Pi 1.5.2，`b4afdddf44e059c67ccf5097e5317d913521b470`；pi-acp 0.0.34，`b0581c9c1d675e634234674484247008b03d69b4`                                                                                                         | 2026-11-12                      | MIT；保留两份 LICENSE                                                                 | A                                 | `third_party/pi`                                                                                                                  | Pi 完整源码树、TUI、构建产物、用户配置、会话、凭据和日志                                                                                   | 只保留来源 README、LICENSE、pi-acp LICENSE 与固定归档哈希；桌面直接运行官方独立二进制，平台镜像安装固定 npm 版本；Dravion 适配在 `RelayCore/PiAgent.swift`、`agents/pi` 与 React 工具投影                                                                                                                                                                                                                                                                                                                                                                                 |
| OpenMausBot 前端                                             | 官方 milind-soni/OpenMausBot；本机 /Users/dragonfly/codeproject/OpenMausBot                                                                                                              | `f9c25dd2400c62e7e322c894cef32b5203096cbf`，0.1.151                                                                                                                                                                     | 2026-11-10                      | Apache-2.0；嵌入依赖按各自原许可保留                                                  | A                                 | `third_party/openmausbot-ui`                                                                                                      | server、完整 Electron 主进程、enterprise、密钥、用户数据、数据库、node_modules、Git 元数据、构建产物                                       | 保留原始2190文件摘要；增加功能面板、手动浏览器状态和品牌头像偏好，逐文件修改见 DRAVION-PATCHES.md、patch-manifest.json；实际npm构建依赖许可随包归档                                                                                                                                                                                                                                                                                                                                                                                                                       |
| DSH 中文加粗解析                                             | 本仓已登记 `platforms/agent-runtime/packages/client/ui-primitives/src/markdown/cjkFriendlyStrong.ts`；deepseek-ai/deepseek-harness                                                       | 0.2.2-rc.3，`39163dd30f703a79079e2d2446545cff3c453738`                                                                                                                                                                  | 2026-11-25                      | MIT；原 LICENSE 随桌面包保留                                                          | A                                 | `third_party/openmausbot-ui/shared/dsh`                                                                                           | 仅复制解析扩展与 LICENSE，不带运行时、配置或用户数据                                                                                       | 两文件原样复制，摘要与已登记归档一致；来源见目录内 source-manifest.json。ChatMarkdown 接入 micromark 扩展，沿用缓存、HTML 转义和文件权限；没有字符串替换或新解析引擎                                                                                                                                                                                                                                                                                                                                                                                                      |
| xterm.js                                                     | 官方 xtermjs/xterm.js，先核对本机同类终端使用方式                                                                                                                                        | 5.5.0，`9ba6c00a195c95fcf8292a2b9084d91450e5daae`                                                                                                                                                                       | 2026-11-11                      | MIT                                                                                   | A                                 | `third_party/xterm`                                                                                                               | 测试、样例、其他 addons、node_modules、Git 元数据、构建产物                                                                                | 原样保留浏览器终端、common、fit addon、CSS 与公开类型；逐文件摘要见 source-manifest.json；通过 apps/desktop-client/scripts/build-terminal.mjs 编译，新壳只渲染旧 SwiftTerm PTY 的输出                                                                                                                                                                                                                                                                                                                                                                                     |
| Lancer 视频证据                                              | 本仓 `test/` 的用户 fork；上游 `raylee-ai/lancer`                                                                                                                                        | `4dd8fe7134cd663a85f9a815ad90bb2685760da9`                                                                                                                                                                              | 2026-11-09                      | MIT；保留 LICENSE 与 NOTICE                                                           | A                                 | `third_party/lancer-video`                                                                                                        | Electron、依赖、账户与模型配置、下载内容                                                                                                   | 原样保留 media.ts、io.ts、lancer-video.swift；SHA-256 见 source-manifest.json；Swift 适配在 RelayCore/Media，不运行原 TypeScript                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| SwiftTerm                                                    | 官方 `https://github.com/migueldeicaza/SwiftTerm`                                                                                                                                        | v1.20.0，`5d14406844143538cd8f8851d2d8a67c1fe443e5`                                                                                                                                                                     | 2026-11-09                      | MIT                                                                                   | A                                 | `third_party/swiftterm`                                                                                                           | iOS、示例、测试、文档、插件、外部依赖、Git 元数据、产物                                                                                    | 原样导入哈希见 upstream-sha256.json；离线 macOS 清单、固定版本标识、PTY 信号／文件描述符隔离、目录失败及进程回收修补见 NOTICE.md；终端视图与本机会话胶水在桌面端 Terminal 目录                                                                                                                                                                                                                                                                                                                                                                                            |
| Mermaid                                                      | 官方 `mermaid-js/mermaid`；本机 `AI_Project/deepseek-harness` 已安装的官方 npm 包                                                                                                        | 11.16.0                                                                                                                                                                                                                 | 2026-11-08                      | MIT（内嵌依赖声明保留）                                                               | A                                 | `third_party/mermaid`                                                                                                             | 只保留浏览器发行 JS、LICENSE；不带 node_modules、缓存、source map 或用户数据                                                               | JS 原样复制；新增来源 NOTICE；离线原生预览胶水在桌面端独立目录                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Codeg 会话协议（CODEG-SESSION）                              | [spacering-net/codeg](https://github.com/spacering-net/codeg)                                                                                                                            | `c717cc5fba9b1d5c4c66aaea2a82578414ac84b9`，逐文件复核 git blob 与 SHA-256                                                                                                                                              | 2026-11-03                      | Apache-2.0；保留 LICENSE                                                              | A                                 | `third_party/codeg-session-protocol`                                                                                              | Tauri 应用、Rust 运行时、构建配置                                                                                                          | 保留 4 个实现与 1 个上游测试原文，未改一字（Apache-2.0 未修改即无需标注改动）；事件归属与恢复协商重写为 TypeScript（`apps/runtime-host/src/session-attribution.ts`）；逐文件 blob、SHA-256 与实现映射见目录内 `source-manifest.json`                                                                                                                                                                                                                                                                                                                                      |
| T3 移交预算（T3-HANDOFF，与 T3-CAP 同目录）                  | 见上一行 T3 来源                                                                                                                                                                         | `e1e520c93c997e07eebf135b12c89fad7fb35085`                                                                                                                                                                              | 2026-11-03                      | MIT                                                                                   | A                                 | `third_party/t3-executor-contracts`                                                                                               | Effect 运行时、上游工作区                                                                                                                  | 补充 3 个原文文件（预算算法、预算测试、移交投递），`source-manifest.json` 改为按 `module_id` 分模块记录                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Lancer 交付回执（LANCER-DELIVERY）                           | 本仓 `test/`（Lancer 用户 fork）                                                                                                                                                         | `4dd8fe7134cd663a85f9a815ad90bb2685760da9`，逐文件复核 git blob 与 SHA-256                                                                                                                                              | 2026-11-03                      | MIT；保留 LICENSE 与 NOTICE                                                           | A                                 | `third_party/lancer-delivery`                                                                                                     | Electron 运行时、构建配置、node_modules                                                                                                    | 保留 3 个实现与 2 个上游测试原文用于对照，未改一字；批次选择规则与有界摘要重写为 Swift （`ReceiptBatches.swift`），快照覆盖状态补在既有 `CheckpointStore.swift` 上；逐文件 blob、SHA-256 与实现映射见目录内 `source-manifest.json`                                                                                                                                                                                                                                                                                                                                        |
| Orca 模块信任（ORCA-TRUST）                                  | [stablyai/orca](https://github.com/stablyai/orca)                                                                                                                                        | `aaf4a5d9539adda2c3c6dddcbf28f7083c444805`，逐文件复核 git blob 与 SHA-256                                                                                                                                              | 2026-11-03                      | MIT；保留 LICENSE（上游无 NOTICE）                                                    | A                                 | `third_party/orca-module-trust`                                                                                                   | Electron 应用、插件宿主、构建配置、node_modules                                                                                            | 只保留 4 个语义相关原文（执行档位、授权指纹、更新扩权、副作用边界检查），未改一字；语义分别由 Swift 的 `RelayModuleTrust` 与 TypeScript 的 `packages/pack-registry/src/trust.ts` 重写；逐文件 blob、SHA-256 与实现映射见目录内 `source-manifest.json`                                                                                                                                                                                                                                                                                                                     |
| T3 执行器契约（T3-CAP）                                      | [pingdotgg/t3code](https://github.com/pingdotgg/t3code)                                                                                                                                  | `e1e520c93c997e07eebf135b12c89fad7fb35085`，逐文件复核 git blob 与 SHA-256                                                                                                                                              | 2026-11-03                      | MIT；保留 LICENSE                                                                     | A                                 | `third_party/t3-executor-contracts`                                                                                               | 上游工作区、Effect 控制面、测试运行器、构建物                                                                                              | 只保留 3 个原文文件（适配器契约、线上契约、能力系统设计说明），未改一字；能力语义由 `platforms/desktop/Sources/RelayCore/Executor/` 的 Swift 重新实现，TypeScript 不参与本仓构建；逐文件路径、blob、SHA-256、用途与实现映射见目录内 `source-manifest.json`                                                                                                                                                                                                                                                                                                                |
| Lancer Light UI                                              | 本机 `test/packages/light-ui`；Lancer README 指向 `github.com/raylee-ai/lancer`                                                                                                          | `4dd8fe7134cd663a85f9a815ad90bb2685760da9`，导入时所选文件无未提交修改                                                                                                                                                  | 2026-11-02                      | MIT；保留 LICENSE、NOTICE                                                             | A                                 | `third_party/lancer-light-ui`                                                                                                     | 演示、截图、包管理配置、构建目录、账户与用户数据                                                                                           | 原始 5 个源码文件与 README 的摘要保留于 `source-manifest.json`；既有 `RelayLightGeometry.swift` / `RelayLightEffects.swift` 承载原生移植。2026-11-11 Web 新壳直接复用此包并扩展可选纸飞机与完整清理，当前修改另见 `DRAVION-PATCHES.md` 和 `patch-manifest.json`；许可随 app 打包                                                                                                                                                                                                                                                                                          |
| 21st.dev 高收藏交互（视觉参考）                              | [Spotlight Card](https://21st.dev/@jahed/components/spotlight-card) 9050 收藏；[Liquid Glass Button](https://21st.dev/@designali-in/components/liquid-glass-button) 6804 收藏            | 2026-11-06 公开页面 bookmarks 整数与同类排序；证据见 `docs/reports/assets/2026-11-06-desktop-ui-windows/selection.json`                                                                                                 | 2026-11-06                      | 两页均标 unknown；不导入其源码                                                        | —                                 | `platforms/desktop/Sources/Relay/RelayInteractionEffects.swift`                                                                   | 上游 React、Tailwind、演示与三维素材全部不引入                                                                                             | SwiftUI 与 Windows CSS 独立实现聚光与细微玻璃边缘；共用辅助功能／窗口活动门控。已有数字滚动、点阵与聚焦反馈不冒称本次最高收藏组件                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| HextaUI Shining Text                                         | [Preet Suthar / 21st.dev](https://21st.dev/@preetsuthar17/components/shining-text)；官方 HextaUI LICENSE                                                                                 | 组件 1685／demo 1865，1601 收藏；SHA-256 固定于 `third_party/21st-interactions/source-manifest.json`                                                                                                                    | 2026-11-06                      | MIT；保留 Copyright 与 LICENSE                                                        | A                                 | `third_party/21st-interactions`                                                                                                   | 账户页面、凭据、演示素材与运行时依赖                                                                                                       | 保留原组件，仅补文件末尾换行；Mac 原生渐变文字与 Windows CSS 适配，许可随客户端分发                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 21st.dev AI Prompt Box（管家视觉参考）                       | [Hossain Jahed / EaseMize](https://21st.dev/@jahed/components/ai-prompt-box)                                                                                                             | 组件 2192／demo 2321；3061 收藏；本日 AI Chats 的 Most bookmarked 核对与筛选见 `docs/reports/assets/2026-11-06-personal-butler-ui/selection.json`                                                                       | 2026-11-06                      | 页面许可为空；仅视觉参考，不拷贝源码                                                  | —                                 | `platforms/desktop/Sources/Relay/RelayAssistantView.swift` 与同目录管家视图                                                       | React、网页工具按钮、麦克风与附件能力、背景素材均不导入                                                                                    | 采用多行输入上方、工具与发送下方的一体式结构；复用本仓 `RelayPillMenu`、聚焦／聚光／发送／扫光、Markdown 消息及知识检索。更高收藏图片画廊不适合聊天；本机 AGPL 输入组件不跨边界复用，GitHub KokonutUI 作为较低收藏候选记录，不新增依赖                                                                                                                                                                                                                                                                                                                                    |
| 21st.dev AI Thinking Orb and Input（输入框视觉参考）         | 用户 2026-11-06 在对话中粘贴的组件源码（`ai-thiking-orb-and-input.tsx` 与关键帧 CSS）                                                                                                    | 用户提供的源码文本，未从网站下载                                                                                                                                                                                        | 2026-11-06                      | 未附许可；仅视觉参考，不拷贝源码                                                      | —                                 | `platforms/desktop/Sources/Relay/RelayOrbInput.swift`                                                                             | React、Tailwind、tw-animate-css、点阵光球、飞行轨迹与回答卡片动画全部不导入                                                                | 按用户要求“只作为输入框”，原生重写其空闲态药丸：内部流光、聚焦旋转渐变环与底部光晕、打字时环变亮、空发送抖动；色块用径向渐变代替模糊。用于会话与工作台的全部输入框，保留 @ 员工与附件                                                                                                                                                                                                                                                                                                                                                                                     |
| 21st.dev ShiningText（思考中文字视觉参考）                   | 用户 2026-11-07 在对话中粘贴的组件源码（`shining-text.tsx` 与 demo）                                                                                                                     | 用户提供的源码文本，未从网站下载                                                                                                                                                                                        | 2026-11-07                      | 未附许可；仅视觉参考，不拷贝源码                                                      | —                                 | `platforms/desktop/Sources/Relay/RelayInteractionEffects.swift` 的 `RelayShimmerLabel`                                            | React、motion 依赖全部不导入                                                                                                               | 原生重写其效果：淡色文字上一道宽光带 2 秒一轮线性扫过，光带亮向文字色以适配浅深色；用于所有 agent 思考、回复、执行与带文字的加载提示                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Dravion Windows 客户端                                       | 本机 `/Users/dragonfly/codeproject/test/agent-console` 的 Electron 系统（用户自有）                                                                                                      | 0.1.0 工作副本；无 Git revision；逐文件 SHA-256 见 `platforms/desktop-windows/source-manifest.json`                                                                                                                     | 2026-11-06                      | 用户自有；2026-11-11 用户授权通用桌面复用；未新增对外开源许可，第三方依赖许可独立保留 | A（用户自有）                     | `platforms/desktop-windows`                                                                                                       | `.git`、`native`、配置凭据、数据、日志、依赖目录和构建产物                                                                                 | Dravion 品牌、Windows 命令与路径、项目锁、进程树取消、凭据加密、21st 高收藏交互和 NSIS／ZIP 打包；R82 从 apps/desktop-client 直接复用 electron/core 与 src/shared，旧界面保留                                                                                                                                                                                                                                                                                                                                                                                             |
| scaffold-master                                              | 本机 `~/codeproject/scaffold-master`（上游 `github.com/wbr664393425-lgtm/scaffold-master`）                                                                                              | `577079e` + 31 处未提交修改（主要在 scaffold-vue：package.json、http.ts、auth.ts、data/index.ts 等）                                                                                                                    | 2026-10-28                      | MIT                                                                                   | A                                 | `platforms/admin`                                                                                                                 | `.git`、`node_modules`、`scaffold-vue/.npm-cache`、`mock-server/shots`（约 95M 截图）                                                      | 尚无；计划做改造 A/B/C（architecture §3.1）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| new-api（DragonFly API）                                     | 本机 `~/codeproject/new-api`（`github.com/cDragonFly69/new-api`，基于 `QuantumNous/new-api`）                                                                                            | `abb769eea` + 246 处未提交修改                                                                                                                                                                                          | 2026-10-28                      | AGPL-3.0（保留 NOTICE、THIRD-PARTY-LICENSES.md）                                      | **C**                             | `platforms/model-gateway`                                                                                                         | `.git`、`web/node_modules`、`web/dist`、`bin/`、`logs/`、`data/`（含 `one-api.db`）、**`.env`**、`.workbuddy/`                             | 创建令牌可按权限一次性 `return_key`；修复 guard monitor 仍拦截、审计摘要超过 512 字符；增加明确的令牌额度不足错误与选渠道前的错误审计；指标区分本地额度拒绝，并处理尚未选择渠道的失败。仅作为独立 HTTP 服务运行。导入时就存在的失败测试：`TestRelayKeepAliveDuringImagePreparation`、`TestRelayKeepAliveHonorsStreamSettings`                                                                                                                                                                                                                                             |
| REA                                                          | 本机 `~/codeproject/REA/rea`（上游 `github.com/morluto/rea`）                                                                                                                            | `1173c0a9d`（npm `rea-agents` 6.8.0），工作区无未提交修改                                                                                                                                                               | 2026-10-28                      | MIT（另有 `THIRD_PARTY_NOTICES.md` 与 `licenses/`，交付前需逐项核对）                 | A（第三方依赖待核）               | `packs/rea/upstream`                                                                                                              | `.git`                                                                                                                                     | 2026-11-14：`scripts/lib/browser-runtime-world-e2e.mjs` 的主帧隔离 world／evaluate 协议顺序复用于 `apps/desktop-client/electron/browser-script.ts`；增加类型校验和显式异常，使用现有 Electron 页面，无外部浏览器。仅此胶水随宿主交付并携带原 MIT；REA 工具仍未安装进员工能力目录。                                                                                                                                                                                                                                                                                        |
| Temporal compose（postgres）                                 | `github.com/temporalio/samples-server`（`compose/`）                                                                                                                                     | `dd5a3b5e8`                                                                                                                                                                                                             | 2026-10-28                      | MIT                                                                                   | A                                 | `infra/temporal/upstream`                                                                                                         | 其余 compose 变体与 TLS 文件                                                                                                               | 修复 `create-namespace.sh` 中的拼写错误 `$MAX_ATTdMPTS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Temporal TypeScript SDK                                      | npm 依赖（未拷贝源码）                                                                                                                                                                   | 1.25.0                                                                                                                                                                                                                  | 2026-10-28                      | MIT                                                                                   | A                                 | `node_modules`                                                                                                                    | —                                                                                                                                          | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| MCP TypeScript SDK                                           | `github.com/modelcontextprotocol/typescript-sdk`（npm，未拷贝源码）                                                                                                                      | 1.32.2                                                                                                                                                                                                                  | 2026-10-28                      | MIT                                                                                   | A                                 | `node_modules`；网关与 Agent 依赖                                                                                                 | —                                                                                                                                          | 未修改；复用客户端、服务端与 Streamable HTTP transport                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| yaml                                                         | `github.com/eemeli/yaml`（npm，未拷贝源码）                                                                                                                                              | 2.9.1                                                                                                                                                                                                                   | 2026-11-17                      | ISC                                                                                   | A                                 | `node_modules`；工作区内核依赖                                                                                                    | —                                                                                                                                          | 未修改；解析既有知识卡 frontmatter，保留未知字段                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Croner                                                       | `github.com/hexagon/croner`（npm，未拷贝源码）                                                                                                                                           | 10.0.1                                                                                                                                                                                                                  | 2026-11-17                      | MIT                                                                                   | A                                 | `node_modules`；桌面宿主依赖                                                                                                      | —                                                                                                                                          | 未修改；使用显式时区计算持久工作流触发时间                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| supergateway                                                 | `github.com/supercorp-ai/supergateway`（npm，未拷贝源码）                                                                                                                                | 4.2.1                                                                                                                                                                                                                   | 2026-10-28                      | MIT                                                                                   | A                                 | `node_modules`（Pack runner 镜像）                                                                                                | —                                                                                                                                          | 未修改；按 MCP session 启动 stdio 进程，显式配置会话超时                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| mcp-searxng                                                  | `github.com/ihor-sokoliuk/mcp-searxng`（npm，未拷贝源码）                                                                                                                                | 2.9.0                                                                                                                                                                                                                   | 2026-10-28                      | MIT                                                                                   | A                                 | `node_modules`（Pack runner 镜像）                                                                                                | —                                                                                                                                          | 未修改；配置 SearXNG 与 HTTP(S) 出网代理                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Playwright MCP                                               | `github.com/microsoft/playwright-mcp`（npm `@playwright/mcp`，未拷贝源码）                                                                                                               | 0.0.83                                                                                                                                                                                                                  | 2026-10-28                      | Apache-2.0                                                                            | A                                 | `node_modules`（Pack runner 镜像）                                                                                                | —                                                                                                                                          | 未修改；清单限制只读工具、隔离浏览器、强制代理；HTTP 4xx/5xx 在 Dravion 清单中声明错误模式                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| SearXNG                                                      | `github.com/searxng/searxng` 官方镜像                                                                                                                                                    | `sha256:0f48ffe2152f388f5eaede27f96b610449cebfc890d0ad457304475a54ad7b6e`                                                                                                                                               | 2026-10-28                      | AGPL-3.0                                                                              | **C**                             | `infra/searxng`（独立镜像的配置，未导入服务源码）                                                                                 | —                                                                                                                                          | 配置公开搜索和 Squid 代理，服务源码未修改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Squid                                                        | `squid-cache.org`，Debian 发行包                                                                                                                                                         | `6.13-2+deb13u3`                                                                                                                                                                                                        | 2026-10-28                      | GPL（镜像保留发行包版权与许可文件）                                                   | **C**                             | `infra/egress`（独立服务镜像及 Dravion 启动配置）                                                                                 | —                                                                                                                                          | 服务源码未修改；Dravion 从 PackManifest 生成 ACL，通过 HTTP 代理接口通信                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Fastify                                                      | `github.com/fastify/fastify`（npm，未拷贝源码）                                                                                                                                          | 5.12.7                                                                                                                                                                                                                  | 2026-10-28                      | MIT                                                                                   | A                                 | `node_modules`（apps/api）                                                                                                        | —                                                                                                                                          | 未修改；Dravion API 的 HTTP 框架                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| @fastify/swagger                                             | `github.com/fastify/fastify-swagger`（npm，未拷贝源码）                                                                                                                                  | 9.9.2                                                                                                                                                                                                                   | 2026-10-28                      | MIT                                                                                   | A                                 | `node_modules`（apps/api）                                                                                                        | —                                                                                                                                          | 未修改；生成 `/openapi.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| fastify-type-provider-zod                                    | `github.com/turkerdev/fastify-type-provider-zod`（npm，未拷贝源码）                                                                                                                      | 7.0.0                                                                                                                                                                                                                   | 2026-10-28                      | MIT                                                                                   | A                                 | `node_modules`（apps/api）                                                                                                        | —                                                                                                                                          | 未修改；zod 4 模式同时用于校验与 OpenAPI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| AWS SDK for JavaScript v3（client-s3、s3-request-presigner） | `github.com/aws/aws-sdk-js-v3`（npm，未拷贝源码）                                                                                                                                        | 3.1158.0                                                                                                                                                                                                                | 2026-10-28                      | Apache-2.0                                                                            | A                                 | `node_modules`（packages/artifacts）                                                                                              | —                                                                                                                                          | 未修改；访问 SeaweedFS 等 S3 兼容存储并生成预签名 URL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| SeaweedFS                                                    | `github.com/seaweedfs/seaweedfs` 官方镜像 `chrislusf/seaweedfs`                                                                                                                          | 4.51                                                                                                                                                                                                                    | 2026-10-28                      | Apache-2.0                                                                            | A                                 | `infra/compose.yaml`（独立服务，未导入源码）                                                                                      | —                                                                                                                                          | 未修改；启动时从 compose.env 渲染 S3 身份文件                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| OpenBao                                                      | `github.com/openbao/openbao` 官方镜像 `quay.io/openbao/openbao`；[KV v2](https://openbao.org/api-docs/secret/kv/kv-v2/) / [AppRole](https://openbao.org/api-docs/auth/approle/) 官方接口 | `v2.7.2`，提交 `9e0a0d3c3504a0a00b45e61355afac5e35c78379`；镜像 `sha256:5046911075e137e154ce49ab051502f4ec7cf367d484ae4a4dce665d9b90561f`                                                                               | 2026-10-28                      | MPL-2.0（已核对该 tag 的 LICENSE）                                                    | B                                 | `infra/openbao`（服务配置与初始化脚本）、`packages/secrets`（自有 HTTP 胶水）                                                     | 未复制服务源码、数据或密钥                                                                                                                 | 上游未修改；持久化 / 显式 dev 模式、按 workspace 的 KV 路径、读写与只读 AppRole、CAS 轮换、删除全部版本                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Steel Browser                                                | `github.com/steel-dev/steel-browser` 官方镜像 `ghcr.io/steel-dev/steel-browser-api`；核对 sessions / context / cast 相关源码                                                             | 固定镜像 `sha256:177f6a942dde0e796bb38297cd34df3e3c162533e931cac6430fa5f6d73318c4`，镜像内 `api/package.json` 为 **0.5.3**；源码参照 `v0.5.4-beta`（`3fe2410ad0861303cc06d4aabdb20d0a6a60d888`），不将 tag 当作镜像版本 | 2026-10-28                      | Apache-2.0（已核对参照 tag 的 LICENSE）                                               | A                                 | `infra/steel`、`infra/compose.yaml`（独立服务）；`apps/api/src/live-view-*`（自有代理）                                           | 未复制上游服务源码、浏览器 profile 或日志                                                                                                  | 上游未修改；隔离网络、临时存储、关闭日志、Squid 出网代理；代理只转发 JPEG 与允许的输入，不暴露 CDP                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ulid-creator                                                 | `github.com/f4b6a3/ulid-creator`（Maven，未拷贝源码）                                                                                                                                    | 5.2.3                                                                                                                                                                                                                   | 2026-10-28                      | MIT                                                                                   | A                                 | Maven 本地仓库（`scaffold-system` 依赖）                                                                                          | —                                                                                                                                          | 未修改；生成工作区 `ws_` + 26 位小写 ULID，服务端其余逻辑为 Dravion 自有实现                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Relay 原生版（桌面端）                                       | 本机 `~/codeproject/test/agent-console/native`（用户自有项目，由 Codex 开发；非 git 仓库，迁移前快照 `output/claude-baseline-20261029`）                                                 | 2026-10-29 快照                                                                                                                                                                                                         | 2026-10-29                      | 用户自有                                                                              | A                                 | `platforms/desktop`                                                                                                               | `.build`、Electron 版（`src/`、`electron/`）、`Vendor/Sparkle.xcframework`（改为 SwiftPM 依赖）、生成的 Widget Xcode 工程、OpenCode 二进制 | 显示名与主题改为 Dravion 品牌；子进程继承 macOS 系统代理；打包路径改到本目录；Sparkle 改用 SwiftPM；冒烟测试单次时限 90 秒                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| api-use（Pulse，显示名 DragonFly API）                       | 本机 `~/codeproject/api-use`                                                                                                                                                             | `0a66c2e`                                                                                                                                                                                                               | 2026-10-28（经 Relay 引入）     | Apache-2.0                                                                            | A                                 | `platforms/desktop/Sources/Relay/APIUse`                                                                                          | 原 `@main` 入口                                                                                                                            | 宿主生命周期、命名空间、更新渠道；2026-10-29 将 DSH 解码器适配为加载同证书签名的应用内 Zstandard，并显示具体错误。2026-11-05 的 R48 拖动继续使用已导入的 `PanelEdge`／`PanelScreen`，窗口事件捕获和显示帧弹簧改编至 `Sources/Relay/Notch/RelayNotchPanel.swift`，保留版权；按住时直接跟随鼠标，松手吸附四边。同日的贴边收起复用 `DockBerthShape`，参照 `DockLayout` 的 6 点厚、96 点长与 20 点命中区，尺寸集中在 `RelayNotchLayout`，不随额度组件的缩放设置改变停靠位置。原 `APIUse` 文件未改，导入时校验和保留在 `platforms/desktop/Vendor/api-use-source-manifest.json` |
| Relay API 协议夹具                                           | 本机 `~/codeproject/test/agent-console/scripts/api-fixture.mjs`                                                                                                                          | 2026-10-29 工作区快照；原文件 SHA-256 见下方                                                                                                                                                                            | 2026-10-29                      | 用户自有                                                                              | A                                 | `platforms/desktop/Scripts/api-fixture.mjs`                                                                                       | 只复制该脚本，不带配置、日志或会话                                                                                                         | 增加来源注释；夹具内容未改。配套 `smoke-api.mjs` 改用本目录导入、`.sidecars` 和 `.build`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| api-use 测试辅助函数                                         | 本机 `~/codeproject/api-use/Tests/PulseTests/StructuredLogReadersTests.swift`                                                                                                            | `0a66c2e` 工作区；原文件 SHA-256 见下方                                                                                                                                                                                 | 2026-10-29                      | Apache-2.0                                                                            | A                                 | `platforms/desktop/Tests/RelaySessionTests/RelaySessionTests.swift` 的 `frame(_:)`                                                | 仅复用 raw zstd frame 构造方法；不复制真实记录                                                                                             | 改为接收短 JSONL 文本并逐帧追加；回归数据均为临时生成的合成记录                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Zstandard                                                    | [facebook/zstd](https://github.com/facebook/zstd)，本机 Homebrew `zstd`                                                                                                                  | 1.5.7（Homebrew 1.5.7_1，arm64）；原库 SHA-256 见下方                                                                                                                                                                   | 2026-10-29                      | BSD-3-Clause                                                                          | A                                 | 打包时复制到 `Dravion.app/Contents/Frameworks/libzstd.1.dylib`；二进制不进 Git                                                    | 不导入源码、CLI 或其他库                                                                                                                   | 修改动态库 ID，与主应用使用同一 Apple Development 证书签名；随包保留 BSD LICENSE，不关闭库签名校验                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Sparkle                                                      | `github.com/sparkle-project/Sparkle`（SwiftPM，未拷贝源码）                                                                                                                              | 2.9.6                                                                                                                                                                                                                   | 2026-10-29                      | MIT                                                                                   | A                                 | SwiftPM 依赖（`platforms/desktop/Package.swift`）                                                                                 | —                                                                                                                                          | 未修改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| OpenCode                                                     | `github.com/anomalyco/opencode`（npm `opencode-darwin-arm64`，构建时下载，不提交）                                                                                                       | 1.19.5（sha512 固定）                                                                                                                                                                                                   | 2026-10-29                      | MIT                                                                                   | A                                 | 构建时下载（`platforms/desktop/Scripts/prepare-sidecars.sh`）                                                                     | —                                                                                                                                          | 未修改；作为 sidecar 打进应用                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Phosphor Icons                                               | `github.com/phosphor-icons/core`（npm `@phosphor-icons/core`）                                                                                                                           | 2.1.1                                                                                                                                                                                                                   | 2026-10-29                      | MIT                                                                                   | A                                 | `platforms/desktop/Sources/Relay/Icons/phosphor`                                                                                  | 只拷贝用到的 regular 和 duotone SVG，附 LICENSE                                                                                            | 未修改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Element Plus Icons                                           | `github.com/element-plus/element-plus-icons`（npm `@element-plus/icons-svg`）                                                                                                            | 2.3.1                                                                                                                                                                                                                   | 2026-10-30                      | MIT                                                                                   | A                                 | `platforms/desktop/Sources/Relay/Icons/element-plus`                                                                              | 只拷贝 `arrow-down`、`more-filled` 两个 SVG，附 LICENSE；用于下拉按钮                                                                      | 未修改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| openbot-workflow                                             | `github.com/nightly-labs/openbot`（`packages/contracts/src/ipc-workflows.ts` 前 230 行、`src/backend/workflows/workflow-walk.ts`）                                                       | `0406f1b99c09359483a4e62b31afd9d8b2f8b6bc`                                                                                                                                                                              | 2026-11-01                      | PolyForm Noncommercial 1.0.0（保留 LICENSE、NOTICE、版权头）                          | D，授权 `AUTH-20261101-USER`      | `third_party/openbot-workflow`                                                                                                    | 画布类型（笔画、尺寸、摘要）、Effect 与数据库代码                                                                                          | 见该目录 README：去掉内部 import，增加 `gate`／`wait` 节点，循环上限交给调用方 `maxIterations`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| OpenBot 刘海屏                                               | `github.com/nightly-labs/openbot`，8 个刘海屏源码文件与 LICENSE／NOTICE，逐文件清单见 `source-manifest.json`                                                                             | `0406f1b99c09359483a4e62b31afd9d8b2f8b6bc`                                                                                                                                                                              | 2026-11-05                      | PolyForm Noncommercial 1.0.0；保留原始声明                                            | D，授权 `AUTH-20261101-USER`      | `third_party/openbot-notch`                                                                                                       | Electron／SolidJS 运行时、构建物、配置、数据库、其他功能与素材                                                                             | 原文未改；原生移植在已登记的 `platforms/desktop/Sources/Relay/Notch/`，保留形状、两侧安全区、悬停展开、弹簧与状态优先级；使用 NSScreen 实测几何、Dravion 状态与原有导航，许可随应用打包                                                                                                                                                                                                                                                                                                                                                                                   |
| Lancer checkpoint（Swift 移植）                              | 本机 `test/apps/desktop/electron/workbench/checkpoint-store.ts`                                                                                                                          | `4dd8fe7134cd663a85f9a815ad90bb2685760da9`                                                                                                                                                                              | 2026-11-01                      | MIT                                                                                   | A                                 | 移植入已登记的 `platforms/desktop`（`Sources/RelayCore/Workforce/CheckpointStore.swift`）                                         | 维护／保留／增量缓存、Electron 依赖                                                                                                        | 只移植捕获算法（ls-files → hash-object → 临时 index → write-tree）与五种 Diff；非 Git 目录用受限遍历                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Lancer 豆包 App 桥                                           | 本机 `test/apps/desktop/native/doubao-bridge.swift`                                                                                                                                      | `4dd8fe7134cd663a85f9a815ad90bb2685760da9`（该文件最后改动于 `b942dba6`）                                                                                                                                               | 2026-11-01；2026-11-11 后台改编 | MIT（随包附 `Licenses/Lancer-LICENSE`）                                               | A                                 | `platforms/desktop/Helpers/DoubaoBridge/main.swift`（独立可执行目标 `DravionDoubaoBridge`，打包为 `sidecars/doubao-bridge`）      | Electron 侧绑定／视频下载流程、构建脚本                                                                                                    | 2026-11-11 增加 `background` 模式：不激活豆包，AX 写入、定向 Return、无焦点快照轮询；读取原生 `AXPlaceholderValue`，用 `U+2028` 保留后台多行。按 `suggest-list-item` 结构过滤界面推荐追问。绑定会话不在当前页时失败而不抢前台；锁屏时返回明确状态并停止 AX 遍历。其余 Lancer 代码和 MIT 声明保留                                                                                                                                                                                                                                                                          |
| Lancer 豆包桥的辅助功能部分（改编）                          | 同上 `test/apps/desktop/native/doubao-bridge.swift`                                                                                                                                      | `4dd8fe7134cd663a85f9a815ad90bb2685760da9`                                                                                                                                                                              | 2026-11-01                      | MIT                                                                                   | A                                 | `platforms/desktop/Helpers/WorkBuddyBridge/main.swift`（可执行目标 `DravionWorkBuddyBridge`，打包为 `sidecars/workbuddy-bridge`） | 豆包专用的对话解析                                                                                                                         | 改编 Node 树、激活／按键／点击、焦点检查、保留剪贴板的粘贴；WorkBuddy 的界面识别、新建／续接任务、打开文件夹为 Dravion 自写。2026-11-05 沿用既有桥及调度器的外部调用保护，补齐 5.9.3 项目分组、侧栏恢复、完整轮次核对和待接收状态持久化；未新增上游源码，见 WorkBuddy 严格适配报告                                                                                                                                                                                                                                                                                        |
| OpenBot 走图（Swift 移植）                                   | `github.com/nightly-labs/openbot` `src/backend/workflows/workflow-walk.ts`                                                                                                               | `0406f1b99c09359483a4e62b31afd9d8b2f8b6bc`                                                                                                                                                                              | 2026-11-01                      | PolyForm Noncommercial 1.0.0                                                          | D，授权 `AUTH-20261101-USER`      | 移植入已登记的 `platforms/desktop`（`Sources/RelayCore/Workforce/WorkflowWalk.swift`）                                            | 数据库、Effect                                                                                                                             | 与 `third_party/openbot-workflow` 同规则；增加 maxIterations 上限                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Phosphor 图标（追加）                                        | npm `@phosphor-icons/core`                                                                                                                                                               | `2.1.1`                                                                                                                                                                                                                 | 2026-11-01                      | MIT                                                                                   | A                                 | 已登记的 `platforms/desktop/Sources/Relay/Icons/phosphor`                                                                         | —                                                                                                                                          | 追加 user-circle、flow-arrow、tray、package 的 regular 与 duotone，原样拷贝                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Phosphor 图标（追加）                                        | npm `@phosphor-icons/core`                                                                                                                                                               | `2.1.1`                                                                                                                                                                                                                 | 2026-11-08                      | MIT                                                                                   | A                                 | 已登记的 `platforms/desktop/Sources/Relay/Icons/phosphor`                                                                         | —                                                                                                                                          | 追加 robot 的 regular 与 duotone，原样拷贝；用作 Bot 图标，与会话的 chats-circle 区分                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Phosphor 图标（追加）                                        | npm `@phosphor-icons/core`                                                                                                                                                               | `2.1.1`                                                                                                                                                                                                                 | 2026-11-09                      | MIT                                                                                   | A                                 | 已登记的 `platforms/desktop/Sources/Relay/Icons/phosphor`                                                                         | —                                                                                                                                          | 追加 ranking 的 regular 与 duotone，原样拷贝；用作“GitHub 榜单”页图标                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| GitHub 榜单抓取与集成                                        | 自写（复用前已检索 `~/codeproject`，没有可用的 Trending 抓取代码）                                                                                                                       | —                                                                                                                                                                                                                       | 2026-11-09                      | —                                                                                     | —                                 | `platforms/desktop/Sources/RelayCore/GitHub/GitHubRanking.swift`                                                                  | —                                                                                                                                          | 只读取 GitHub 公开页面与搜索接口；被集成的仓库按各自许可证使用，源码只下载到用户数据目录，不拷进本仓库                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Phosphor 图标（知识库入口）                                  | npm `@phosphor-icons/core`                                                                                                                                                               | `2.1.1`                                                                                                                                                                                                                 | 2026-11-01                      | MIT                                                                                   | A                                 | `platforms/desktop/Sources/Relay/Icons/phosphor`                                                                                  | —                                                                                                                                          | 追加 `books.svg` 与 `books-duotone.svg`（侧栏“知识库”入口用），原样拷贝，未手画                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| gitleaks 凭据形态（参考后自写）                              | `github.com/gitleaks/gitleaks` 的 `config/gitleaks.toml` 规则形态                                                                                                                        | 代码注释记 `5f6ec56c`（本轮未复核该提交号）                                                                                                                                                                             | 2026-11-01                      | MIT                                                                                   | A                                 | `platforms/desktop/Sources/RelayCore/Knowledge/KnowledgeCapture.swift` 的 `secretPatterns`                                        | 未拷贝 gitleaks 的任何源码或配置文件                                                                                                       | 只参照其私有密钥、AWS、GitHub、Slack、JWT、Bearer 的令牌形态重写为 Swift 正则；`key = value` 一条是 Dravion 自写，比其 generic-api-key 更窄                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Phosphor 图标（知识库类型与采集／空状态，复核）              | npm `@phosphor-icons/core`                                                                                                                                                               | `2.1.1`                                                                                                                                                                                                                 | 2026-11-02                      | MIT                                                                                   | A                                 | 已登记的 `platforms/desktop/Sources/Relay/Icons/phosphor`                                                                         | —                                                                                                                                          | 知识库使用的 `files`、`chats-circle`、`git-diff`、`folders`、`desktop`、`terminal-window`、`chart-bar`、`package`、`clock-countdown`、`paper-plane-tilt` 以及 `books` 的 regular／duotone 均与 npm 2.1.1 逐字节一致；本轮未新增或手画图标                                                                                                                                                                                                                                                                                                                                 |
| Phosphor 图标（知识库设置行）                                | npm `@phosphor-icons/core`                                                                                                                                                               | `2.1.1`                                                                                                                                                                                                                 | 2026-11-02                      | MIT                                                                                   | A                                 | 已登记的 `platforms/desktop/Sources/Relay/Icons/phosphor`                                                                         | —                                                                                                                                          | 新增 `folder`、`plus-square`、`sparkle`、`quotes`、`hard-drives` 的 regular 与 duotone，原样拷贝，`cmp` 与 npm 2.1.1 逐字节一致                                                                                                                                                                                                                                                                                                                                                                                                                                           |

| Lancer GitTree 与事件图例（原生改编） | 本机 `test/apps/desktop/src/features/conversation/lancer-process/`（`process-types.ts`、`relay-tree.ts`、`process-math.ts`、`process-surface.tsx`、`process-tree.tsx`、`process-palette.ts`、`process-surface.css`） | `4dd8fe7134cd663a85f9a815ad90bb2685760da9` | 2026-11-01；2026-11-02 增补图例 | MIT；应用内 `Licenses/Lancer-LICENSE` | A | `platforms/desktop/Sources/RelayCore/Trajectory/` 与 `Sources/Relay/RelayTrajectoryPanel.swift` | 不引入 TypeScript／CSS／React 运行时或 WebView；palette 和视频学习未移植 | 采用“列＝执行者、纵向＝记录顺序、节点＝事件、跨列贝塞尔连线”结构；会话与图共用 `RelayRunTimeline`。按 `process-tree.tsx` 的 16 类标记补齐图例，新增本机 6 类基础事件、类型／内容筛选和对话定位；没有实际记录的类型显示零，不伪造测试通过、分叉或合并。光线源码另见 Lancer Light UI 登记 |

桌面端 2026-10-29 补入来源的 SHA-256（修改和签名前的本机输入）：

- `agent-console/scripts/api-fixture.mjs`：`1b58a1b453f696e868e844a5d04dcbb36d323fbda15ddc8c0fb1641e4874329e`。
- `api-use/Tests/PulseTests/StructuredLogReadersTests.swift`：`b5fce13351e9776bfdcd3e5dc86226343a57d1c28f39850b2b2f3181bfb3f8ac`。
- Homebrew `zstd/1.5.7_1/lib/libzstd.1.5.7.dylib`：`e2847c4613b386683c234913ae3b7b04299254096caf7616e3b3cd9bb97a39ab`。此值记录本次构建输入；打包脚本校验版本和 arm64 架构，交付库经改 ID、重新签名后字节会变化。

桌面端 2026-10-30 的会话与界面增强继续复用迁入的 Relay 调度器、`RelayProcessRunner`、Phosphor 图标和 `GhosttyPalette`（已有 Ghostty 1.3.1 默认配色），没有再导入第三方 UI 框架。主窗口直接嵌入 api-use 的 `AccountLiveUsageGroup`，与原宿主共用 `UsageStore`、`AppSettings`，本轮未改其额度业务实现。客户端模型来源继续读取既有配置和 cc-switch 记录，不修改客户端数据库。

2026-11-05 的 R49 回答弹窗继续复用本仓库原生 `RelayAttention`、`RelayOverlay` 与问题提交路径。先检索本机 `AI_Project/deepseek-harness/packages/client/ui-user-questions/src/client/QuestionComposer.tsx` 和 GitHub OpenCode 的 `question-dock`，参考问题稳定标识和草稿保留方式；未复制这些 Web 组件或引入 React 依赖。客户端提问在 `RelayUserQuestion.fromToolInput` 统一保留标签及说明，界面由既有 SwiftUI 组件扩展。

`Sources/RelayCore/CodexConnector.swift` 是围绕原子进程生命周期编写的协议适配代码。依据为 [Codex App Server 官方文档](https://learn.chatgpt.com/docs/app-server) 和本机 `codex-cli 0.165.0-alpha.1.2` 的 `app-server generate-json-schema` 输出（本地证据 `.build/continuation-20261030/codex-schema`）；核对了初始化、持久线程、新轮次、事件、用量、提问和中断。没有复制 Codex 上游业务源码、二进制、凭据或会话数据库。测试使用新生成的 Python JSONL peer 和显式标识的 UI 夹具，无真实模型回复。

M3 幂等实现先检索了本机 ai_test 的 worksheet / async job 代码，以及 GitHub `heinsteinh/idempotency-api`、`YevhenMykhailenko/idempotency-express`；未复制其代码。工作区 RLS、Run 行锁、预算与审计须在同一事务内表达，属于 Dravion 自有不变量。

M3 鉴权核对采用 OWASP ASVS **5.0.0**、[Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) 与 [Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)：凭据不进入审计、Run JWT 有效期与归属由服务器校验、创建令牌取钥仍检查 scope、monitor 按已认证用户匹配而非请求头。回归覆盖伪造身份、未授权工具、工作区隔离和令牌释放；这是本次边界验证，未宣称完整 ASVS 合规。

## 私人管家与个人学习资料（2026-11-05，R50–R52）

管家功能继续复用已迁入本仓库的 `RelayWorkforceHost`、`RelayKnowledgeStore`、SQLite FTS5、知识卡修订与 Phosphor 图标。中文查询分词使用系统 NaturalLanguage。新增 Swift 代码只承载个人记忆校验、上下文预算和页面组合，没有导入 EvoFlow、Mem0 或新的向量运行时。EvoFlow 的已有设计参考边界仍按 ADR-040。

下列内容来自用户指定的微信文章，属于用户私人的学习资料，未复制进产品源码或安装包。原始快照、逐文档哈希和许可保存在本机 `RelayNative/knowledge-imports/2026-11-05-wechat-butler/`；仓库仅保留采集元数据与验收摘要。正文不执行，卡片由现有知识库单写者导入。

| 来源仓库                            | 固定提交                                 | 原文许可                                                                | 用途与范围                                                                 |
| ----------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| eternity4719/HowToLiveBetter        | e2edc2e2ea80635412aac1b0c4f5b465c0fa3133 | CC BY 4.0                                                               | 本人本机学习；保留出处与修改说明                                           |
| geekan/HowToLiveLonger              | 5637cbc7f6093d5556df9874855e3b7fc30cc120 | Unlicense                                                               | 原文及结构化证据资料转写；未独立核验外部论文                               |
| Anduin2017/HowToCook                | 308cc8b7dab1da84b20e7fafdf836a715437f582 | Unlicense                                                               | 菜谱、说明与图中文字                                                       |
| shengjidaguai-china/goutoujunshi    | 6db7354a4002dc7c448a9c87ffdad8132570c9d3 | MIT                                                                     | 项目内材料及参考索引；不代表已读引用的第三方书籍                           |
| kkk-bot/HowToGetAlong               | 0dc8d7e0ad260f2e1660f3f9d91a5606ba6a5eb8 | 个人非商业学习使用许可                                                  | 仅个人学习，不建设公开知识库或随产品再分发                                 |
| byoungd/up                          | ddc96d37a7bda35578e5dc0056cbe56df6c1bf5c | 内容 CC BY-NC 4.0；代码 MIT                                             | 仅个人学习，本轮没有复制其程序代码                                         |
| xuchonglang/investing-for-beginners | 70e26f38921769f94984ea58959764762eab95fc | Proprietary Content License v1.0（D）＋AUTH-20261105-INVESTMENT-PRIVATE | 用户已确认取得本人本地私人知识库用途的书面授权，按此范围导入；不随产品分发 |

授权记录 `AUTH-20261105-INVESTMENT-PRIVATE`：用户在2026-11-05回复“已有书面授权：允许导入本人本地私人知识库”。按该明确声明接受本次固定提交的个人本地知识库／RAG导入，不重复索取相同授权。此处未查验或保存授权文件，不编造合同编号、期限或额外权利；原始许可及版权声明照常保留，不授权商业使用、对外共享或随产品再分发。

导入器 `scripts/import-personal-knowledge.py` 为 Dravion 自写，校验路径、固定 URL、哈希与长度后分块；结构化转写引用原始数据文件，不能伪造不存在的 GitHub 路径。学习资料的可读说明与实际覆盖见私人管家交付报告。

## 原生聊天消息排版（2026-11-06，R55）

本次没有导入外部源码或新增依赖。复用本仓 `RelayCopyButton`、`RelayAvatar`、`RelayImageStrip`、`RelayAttachmentChip`，正文解析沿用现有 `RelayChatReportView.markdown` 使用的 Foundation `AttributedString` 能力，增加块级 `PresentationIntent` 到 SwiftUI 的显示投影。原生系统解析标题、列表、引用、代码和表格，Dravion 只负责排版与有界内存缓存。

选型前检索了本机 `~/codeproject/` 的 Swift Markdown 实现与 `test/agent-console`，并核对 GitHub 的 `gonzalezreal/swift-markdown-ui` README 和 Apple `PresentationIntent` 文档。现有报告渲染器只处理行内样式，不能表达表格和代码块；MarkdownUI 是可行的独立库，但此次需要的语法已有系统解析支持，因此未复制库代码或引入其依赖。原有报告与知识库渲染路径不变。

新胶水文件是 `platforms/desktop/Sources/Relay/RelayMessageDocument.swift` 和 `RelayMessageBody.swift`。样例与测试只放入隔离夹具，不修改真实聊天数据；外部资料未作为运行指令执行。

## 任务群消息响应（2026-11-06，R20、R29、R37）

本轮复用仓库已有 `RelayWorkforceHost` 的消息、assignment、持久会话与并发管理，`RelayMention` 的精确收件人解析，`RelayScheduler.reassignTask`／`addMember` 的任务调整入口，以及 `RelayFollowBottom`／`RelayCopyButton` 的交互。新增部分仅是现有任务与员工讨论之间的连接、状态校验和回归测试，没有导入第三方代码或依赖。

已检索本机 DeepSeek Harness 的 `steering-history.ts`，其运行时 steering 方式与已结束规划的独立任务讨论不相同，未拷贝；GitHub 检索尝试未得到可采用实现，不宣称外部候选已完成核验。既有许可和来源登记保持，证据见 [任务群消息响应报告](reports/2026-11-06-task-chat-response.md)。

## WorkBuddy 自动打开与派发（2026-11-06）

本轮沿用 Dravion 的 WorkBuddy 桥、Lancer 的既有 AX／剪贴板适配，以及本机 api-use `ConnectionRepairModel.swift` 已有的 `NSWorkspace.openApplication` 用法。已检索 `~/codeproject/` 和 GitHub，未发现可直接替代 WorkBuddy 专用页面适配的实现，不导入新依赖。新增代码是启动与就绪状态机、系统文件框控件读取和发送不变量。

Apple `NSWorkspace.openApplication(at:configuration:completionHandler:)` 文档确认回调在并发队列执行，因此结果转到主队列再由当前 run loop 读取；`NSRunningApplication.isFinishedLaunching` 只表示应用启动完成，不能代替页面和输入框就绪检查。GitHub 搜索结果包括 `adammcarter/annotate/docs/RESEARCH.md` 与 `es-kumagai/1070997ab15ee1e657c7d14c5434123a`，未拷贝其代码。已有 Lancer MIT 版权和许可继续保留。验收记录见 [自动化报告](reports/2026-11-06-workbuddy-automation.md)。

解锁后实机验收补齐系统文件框事件通道、UTF-16 剪贴板表示和回答作者／耗时标签适配，继续沿用既有桥，不引入依赖。并行测试中的管道继承缺陷复用原 `RelayProcessRunner` 修复：依据本机 Apple `posix_spawnattr_setflags(3)` 手册和 SDK `usr/include/sys/spawn.h`，启用 `POSIX_SPAWN_CLOEXEC_DEFAULT`。仅调用系统 API，未复制外部实现；网上检索未返回可用正文，依据为随 SDK 安装的官方手册及可复现测试。

## 输入历史与附件草稿（2026-11-07，R60）

已搜索本机 `~/codeproject/`、本仓库及 GitHub 的 Swift／SwiftUI 输入历史实现。外部候选 STTextView 是完整编辑器，替换现有输入框会扩大界面与焦点行为变化，因此未拷贝或安装。实现复用本项目的 SwiftUI `TextField`／`TextEditor`、`RelayMentionModifier`、`RelayAttachmentChip` 及 `RelayChatFeed` 附件协议，仅增加本机草稿存储、历史游标和原生粘贴路由。

按键签名、文本选区及剪贴板类型以本机 Apple SDK 为依据，中文组词边界核对 Apple `NSTextInputClient.hasMarkedText()` 文档。没有导入新的第三方代码、依赖或图标；新代码承担草稿隔离和持久化不变量。验证见 [输入历史报告](reports/2026-11-07-input-history.md)。

## DeepSeek 执行配置修复（2026-11-07，R18／R57）

本轮复用 `RelayProviders`、`RelayClientCatalog` 和原生 `Menu`，没有新增外部代码或依赖。对照本机 `AI_Project/deepseek-harness` 的 `apps/cli/src/profile-boot.ts`、`dump-config.ts`（提交 `47f943859bef60e4160492346772ded9b24f765a`）与安装版 `dsh --profile headless --dump-config` 核对配置分层。仅在本机 headless 配置添加用户已选服务商的模型声明及既有凭据引用，未导入桌面 MCP、凭据内容或用户配置文件到仓库。详情见 [修复报告](reports/2026-11-07-deepseek-headless-fix.md)。

## 会话键盘、右栏标签与启用状态（2026-11-07，R63）

已检索本机 `~/codeproject/`、既有输入历史／@ 选择器与 GitHub 的 SwiftUI Return／IME 处理。采用仓库已有 `RelayMentionModifier`、`RelayInputHistoryModifier`、`RelayTrajectoryPanel`、`RelayEmployeeEnabledToggle` 与 `RelayInteractionMotion`，补充原生字段编辑器的换行和发送后同步；没有复制外部代码或引入依赖。长历史继续读取既有 JSONL，后台快照与追加事件合并集中在 `RelayStore`，不增加持久化真相源。

按用户指定核对 21st.dev 的 Tabs 与 Toggle 类别。顶部标签视觉参考 Expandable Tabs（官方页显示 3.4K 收藏，前一日归档整数为 3400）和 Slide Tabs（1.1K，前一日整数为 1117），保留固定的三个中文标签；启停继续复用原生 Toggle，并参考 Switch 的状态对比。仅借鉴外观，不移植 React 源码；Switch 页未展示许可，未作为代码来源。候选链接、收藏口径及选择理由见 [参考记录](reports/assets/2026-11-07-session-interactions/component-references.json)，效果和验证见 [报告](reports/2026-11-07-session-interactions.md)。

## Bot 回车发送补齐（2026-11-07，R63）

从既有 `RelayMentionModifier` 提取 Return 处理为 `RelayComposerSubmitModifier`，让 Bot 与其他会话共用；原有 `RelayComposerKeys` 的中文组词、换行与字段同步实现不变。本轮全部复用仓库代码，没有复制外部组件或引入依赖。验证见 [修复报告](reports/2026-11-07-bot-enter-send.md)。

## 员工记忆导入（2026-11-07，R64）

本轮复用仓库的 `RelayMemoryNote`、`RelayEmployeeProfile`、`RelayWorkforceDatabase`、`RelayAgentMemory` 的段落／检索分词与限额，以及个人记忆的当前用户原话校验模式；没有新增第三方依赖或复制外部实现。先核对本机 Claude、Codex、WorkBuddy 的实际记忆 Markdown 文件位置，再按连接器匹配，DeepSeek Harness 本机源码中未找到可直接导入的记忆 Markdown 契约，因此后续笔记保存在 Dravion。

格式参考为 OpenClaw 官方仓库的 concepts/memory 文档（`github.com/openclaw/docs/blob/main/docs/concepts/memory.md`），其中 coding assistants 导入范围只包括 Codex 整理后的 MEMORY.md／memory_summary.md、Claude 项目 auto-memory，排除原始回放、项目指令与凭据。OpenAI 长任务文档（`developers.openai.com/blog/run-long-horizon-tasks-with-codex`）仅支持持续项目记忆的设计方向，不作为本机目录稳定契约的依据。上述网页均为格式或设计参考，未拷贝实现。

界面复用现有原生 Picker、Toggle、DisclosureGroup 和员工设置版式。证据与来源数量见 [员工记忆报告](reports/2026-11-07-employee-memory.md)；不保存真实记忆正文到仓库。

## 图片生成统一展示（2026-11-08，R69）

来源为用户在本会话直接提供并明确要求集成的 `ai-chat-image-generation-1.tsx` 与 demo；关联页面为 `https://21st.dev/@gonzalochale/components/ai-chat-image-generation-1`。所给代码未附许可证，按用户提供源码记录，不将既有 Shining Text／HextaUI 的 MIT 授权套用到该组件，也不声明已核验关联网页许可。

React 实现位于 `platforms/desktop-windows/src/components/ui/ai-chat-image-generation-1.tsx`，保留文字流光、圆角卡片与模糊揭示，移除 3 秒等待和 30 秒假完成计时器，以真实工具状态驱动。macOS 的 `RelayImageGeneration.swift` 为对应的 SwiftUI 实现，复用已有 `RelayShimmerLabel`、`RelayInteractionMotion`、`RelayImageGallery` 和任务／消息容器，不嵌入 WebView。原始示例的远程图片未下载；验证图由本机绘制。

新依赖通过 npm 安装并以 `package-lock.json` 固定完整性：Motion／motion-dom／framer-motion 14.10.1、motion-utils 14.7.0、Tailwind CSS／@tailwindcss/vite 4.3.5、clsx 2.1.1、tailwind-merge 3.7.0；许可均据实际安装包的 package.json 与 LICENSE 核对为 MIT，副本进入 Windows 客户端的 `LICENSES/`。React、TypeScript、Vite 及 Electron 沿用既有项目，不另建根级应用。

结构核对 shadcn 官方 Vite 安装文档（`https://ui.shadcn.com/docs/installation/vite`）和 Motion 官方减少动态效果文档（`https://motion.dev/docs/react-use-reduced-motion`）。Codex 图片事件字段以本机官方程序生成的 `ImageGenerationItem.ts` 为依据；生成协议只读，不发出模型请求。其他图片工具复用已有 Claude／Codex／OpenCode 事件，不扫描用户目录或获取远程图片。实现、验证口径与限制见 [图片生成报告](reports/2026-11-08-image-generation.md)。

## 会话排版设计预览（2026-11-08，R66）

复用 R65 预览的窗口结构、像素字形和品牌资源，图标取自仓库现有 Phosphor SVG（MIT，许可随证据保存）；更多和搜索控件使用系统字形。会话分组依据 `RelaySessionSidebarView`、`RelayWorkbenchSessions` 与用户截图，独立演示只存视图状态和示例内容，没有导入外部业务模块、网络依赖或用户数据。原生代码未修改，见 [方案报告](reports/2026-11-08-session-layout-proposal.md)。

## 左侧导航设计预览（2026-11-08，R65）

视觉结构参考用户提供的两张截图，复用仓库 `assets/brand/dravion-mark.svg`、`RelayStyle.swift` 的像素字形及 `platforms/desktop/Sources/Relay/Icons/phosphor/` 的既有 MIT 图标。预览为本轮编写的独立设计演示，没有复制外部组件实现或新增依赖；Phosphor 许可随证据保存。没有修改原生导航，完整取舍及证据见 [方案报告](reports/2026-11-08-navigation-proposal.md)。

## 左侧导航原生实施（2026-11-08，R65）

用户确认后，原生实施复用本仓 `RelayApp.swift` 的路由与共享模型，由 `RelayNavigation.swift` 和 `RelayRootView.swift` 接入窄图标栏与内容侧栏；项目、员工、会话、后台工作和收件箱继续使用既有列表与选择状态。并行 R66 的会话列表内部实现与验收由其独立报告负责。

“应用”复用 `RelayClientUpdates`、`RelayClientUpdatesCard` 和同一个 `RelayAppModel.clientUpdates`；平台注册修复复用 `DravionRunner`／`DravionClient`，只集中默认端点与错误呈现。品牌、像素字形、配色沿用 `RelayStyle` 和已有品牌资源，图标沿用仓库已登记的 Phosphor MIT 资源及原生系统控件。

本次没有引入外部源码、新依赖或凭据；既有源码的来源与许可继续保留。此条登记实施复用范围，不宣称原生验证或安装完成；方案与边界见 [R65 设计](design/2026-11-08-navigation-sidebar.md) 和 ADR-051，验证结果由实施报告另行登记。

## 会话排版原生实施（2026-11-08，R66）

用户确认的会话方案复用本仓已有 `RelayNavigationColumns`、`RelayDirectChatView`、`RelayChannelConversationView`、`RelayTaskGroupChat`、`RelayRunThread`、`RelayTrajectoryPanel`、`RelayEmployeeEnabledToggle` 与 `RelayChannelForm`。列表投影集中在 `RelayCore/RelaySessionList.swift`，读取既有 SQLite 消息索引，不迁移消息或新增业务 Store；原三组列表投影已由新分类投影替代。

原生排版沿用此前读取的 apple-design 技能指导、Dravion 中性配色、像素品牌和已登记的 Phosphor MIT 资源。未新增外部源码、图标包或依赖；没有需要再次从 GitHub 引入的实现。代码、原生交互证据及渲染结果见 [R66 实施报告](reports/2026-11-08-session-layout.md)。

## R71 Bot 执行过程与视频读取（2026-11-08）

本轮先检索本机 `~/codeproject` 的浏览器／视频／进度实现，复用仓库 R59 的 `RelayBrowserWorkspace`、固定脚本、短生命周期 MCP、R68 的调用权威及 R70 的右栏。没有引入新浏览器运行时、Agent 循环或第三方源码。

核对来源为 OpenAI 官方 App Server 协议（`https://developers.openai.com/codex/app-server/`，读取时重定向至 `https://learn.chatgpt.com/docs/app-server`）和官方 harness 说明（`https://developers.openai.com/blog/codex-as-a-platform`）。GitHub 检索对照 Microsoft `playwright-mcp` 的 snapshot／screenshot 模式；只作能力参考，没有拷贝或增加该依赖。实现为原生事件适配和 HTMLVideoElement 固定动作胶水，保留既有权限边界。

用户分享的抖音作品仅作学习与功能验收来源；永久证据仅含少量说明性画面、时间点和脱敏的检验结果，不导入完整视频、音轨、字幕全文、网页会话参数或任何个人数据。

## 2026-11-08：消息与任务用量（R77）

本轮先检索本机 `~/codeproject/` 和现有桌面端用量实现，并尝试公开源码搜索；没有取得需要引入的外部源码。最终复用仓库 `RelayTokenUsage`／`RelayCallRecord` 的互斥分项统计、`RelayTokens` 数字格式、`RelayStyle` 与已有 Phosphor `chart-bar` 图标，新增原生 popover 和消息持久化胶水。没有新增第三方依赖，也没有将用户参考图里的代码或聊天内容作为产品数据。

## Cindy 方案的原生适配（2026-11-08，R72—R76）

设计参考固定在 `makecindy/cindy@b6b668550e2cd276e047e666640ea3d727dac027`，来源路径及核对性质见 [调研索引](reports/assets/2026-11-08-cindy-reference/sources.json)。参考配置状态分离、按需能力发现、技能与事实记忆分工、受限结果展示和避免重复唤醒。本轮没有复制 Cindy 源码、客户端、服务端或素材，没有新增 npm／SwiftPM 依赖，不把参考设计登记为已获得其源码分发授权。

实现复用本仓 `RelayCallRecord`、Store 提交、`RelayBrowserHTTP` 回环 MCP、执行器能力表、Workforce 单写者数据库、员工记忆上下文版本、Foundation Markdown 解析、原生表格及图片／Mermaid 预览。本机 `Dravion-oss/Sources/Relay/RelaySkills.swift` 与当前共享 Skill 接入仅用于对照：旧客户端文件开关没有员工范围，因此保留原入口，另以现有数据库保存员工专属技能。

新增代码承载本轮请求与回执身份、配置异步代次、只读发现接口、员工技能命令和结果白名单。界面沿用 SwiftUI、`RelayStyle` 和既有 Phosphor 资源；这些资源的来源与许可维持原登记。MCP 协议版本与本仓浏览器服务保持一致，假 CLI 与真实回环 HTTP 用于边界验证，不声称已测得真实模型费用节省。实施记录见 [P 文档](milestones/P-cindy-adaptation.md)。

## 2026-11-09 参考缺口补齐（R78）

本轮复用本仓 `AssistantInbox`、`WorkforceProgress`、`ProcessRunner`、`RelayCodexProtocol`、原生界面夹具和既有完整分组回归脚本。检索本机 `~/codeproject/` 的 inbox／progress／watchdog 模块后，没有引入另一套调度运行时；新代码只表达消息身份投影、活动证据和验收入口。

设计参考仍固定为 [Super-agent 学习报告](reports/2026-11-08-superagent-video-learning.md) 中已核对的原型与视频；未复制第三方源码，许可不变。本轮 GitHub／官方网页工具没有返回可读结果，定向读取 `developers.openai.com/codex/app-server` 返回 HTTP 403，故没有将这些失败访问作为新协议依据。收件回执扩展复用既有 `turn.started`／有效 `turn/start` 处理路径，实际 CLI 与本机协议测试分别验证；非 Codex 执行器未伪造接收能力。

新增 `WorkforceActivity` 复用现有 CryptoKit 计算有界结果哈希，未引入外部依赖或转存原始工具内容。真实合批对照只留合成输入、输出和用量证据；不导入客户端配置、凭据、原始流日志或个人数据库。

## 2026-11-09 执行过程收纳与文件回执（R71／R78）

本轮复用现有 `RelayWorkforceProgressLog`、消息持久化、项目调用身份、`RelayArtifactPreviewState`、原生动效及 Phosphor 图标。参考用户截图的运行／结束层级，没有复制 Codex App 界面源码，没有新增依赖。

官方网页与 GitHub 读取未取得可用内容（证书校验失败或连接重置），未关闭证书验证。协议依据改用本机 ChatGPT.app 随附的 `codex-cli 0.166.0-alpha.6` 执行 `app-server generate-ts` 生成的 `MessagePhase`、`FileUpdateChange`、`PatchApplyStatus` 与 `PatchChangeKind`。这些生成类型仅用于核对字段；产品只新增 Swift 适配代码。协议摘要与二进制哈希保存在 [本轮证据](reports/assets/2026-11-09-turn-presentation/protocol-evidence.json)，未复制客户端配置、凭据或用户会话。

同日工具详情续作沿用该固定运行时生成的 `ThreadItem`、`CommandAction`、`WebSearchAction`、MCP 结果与进度、命令输出增量类型，补充原生调用 ID 归并、输入输出及失败状态；类型摘要见 [协议证据](reports/assets/2026-11-09-codex-activity/protocol-evidence.json)。界面复用本仓 `RelayAssistantActivity`、右侧预览与已登记的 Phosphor 2.1.1／MIT 图标，不引入新渲染库、不复制 Codex 客户端界面源码。交付及历史详情不可恢复的边界见 [报告](reports/2026-11-09-codex-activity.md)。

## 候选：Vue 3 对话流式渲染组件（M6 6.1）

调研日期 2026-10-28，只做选型，**未拷贝任何代码、未安装依赖**。版本、许可与 unpacked 体积取自 `registry.npmmirror.com` 的 `latest` 元数据；维护状态取自仓库与项目自述，未做逐提交审计。

| 候选                     | 仓库                                        | 版本 / 许可  | 体积（unpacked） | 依赖面                                                                                                                                                    | 维护状态                                                                                  | XSS 处理                                                                                                                            | 结论                                                                             |
| ------------------------ | ------------------------------------------- | ------------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `vue-stream-markdown`    | `github.com/jinghaihan/vue-stream-markdown` | 2.1.0 / MIT  | 209 KB           | 4 个依赖（`@markmend/parser`、`@stream-markdown/core`、`@floating-ui/dom`、`@vueuse/core`），peer 仅 `vue`                                                | 活跃，发布频繁，仍在 beta 尾巴，README 明确提示可能有破坏性变更                           | `packages/core/src/utils/harden.ts` 做 URL 校验与协议拦截（移植自 rehype-harden）；AST → Vue 组件渲染，非 `v-html` 拼串             | 体积与依赖最省的一个，适合只渲染对话正文；升级需锁版本                           |
| `markstream-vue`         | `github.com/Simon-He95/markstream-vue`      | 2.0.21 / MIT | 1.03 MB          | 4 个依赖（`markstream-core`、`stream-markdown-parser`、`@floating-ui/dom`、`@chenglou/pretext`），peer 含可选的 `katex`/`mermaid`/`stream-diffs` 等重型包 | 最活跃，star 约 3k，有 SECURITY.md 与活跃 issue 流程                                      | 自述「safe HTML policy」，默认不信任 HTML；Mermaid/KaTeX 等重块按需开启                                                             | 需要公式、图表、代码块增量渲染时选它；体积靠可选 peer 控制                       |
| `ant-design-x-vue`       | `github.com/wzc520pyfm/ant-design-x-vue`    | 1.6.0 / MIT  | 3.39 MB          | 7 个依赖，peer 需 `ant-design-vue` + `vue`                                                                                                                | 仓库有新提交，但 npm 最新发布停在 2026-01，与主分支相差约 9 个月；README 示例不可直接运行 | 上游 `@ant-design/x-markdown` 基于 marked + DOMPurify 且不使用 `dangerouslySetInnerHTML`；Vue 移植版是否已对齐 XMarkdown 需自行确认 | 只有页面本来就用 ant-design-vue 时才值得；否则为几个对话组件引入整套组件库不划算 |
| `@ant-design/x-markdown` | `github.com/ant-design/x`                   | 2.9.0 / MIT  | 5.7 MB           | peer 为 `react`/`react-dom`                                                                                                                               | 官方维护，活跃                                                                            | marked + DOMPurify，默认安全                                                                                                        | **不可用于本项目**：React 组件，列在此处只为说明 Vue 移植版的参照系              |

选型结论：**M6 不引入第三方渲染组件**。任务范围里的「对话」「实时事件」是运行事件列表（`agent-events` + `runEventSummary`），渲染的是单行摘要而不是 Markdown 正文，引入任何流式渲染器都只会增加体积与升级负担。等 6.2 之后真的需要渲染 Agent 的 Markdown 输出时，按下列顺序取：只渲正文 → `vue-stream-markdown`（体积、依赖最小）；需要 Mermaid/KaTeX/代码块增量 → `markstream-vue`；已在使用 ant-design-vue 的页面 → `ant-design-x-vue`。

无论以后选哪个，约束不变：Markdown 必须渲染成 Vue 组件树（AST → 组件），不能用 `v-html` 拼字符串；链接与图片协议走白名单；渲染器不构成 XSS 信任边界，服务端仍要对输出做长度与内容限制。引入时按 §4 补一行到上面的登记表。

## 2026-11-10 项目状态精简与图片悬浮预览

本轮直接复用仓库内 `RelayOverlayHost`／`RelayOverlayChrome`、`RelayImagePreviewPane` 与 `RelayArtifactPreviewState`，并检查本机 `~/codeproject/` 的同类 Swift 实现（含 Dravion-oss）；改动为现有组件的展示位置与布局胶水，没有引入新的通用模块、外部源码或依赖。图片选择保持单一来源，图表及差异继续复用原侧栏。

## 2026-11-12 资料学习流程（R91）

本轮复用仓库内 `RelayBrowserScript`、短期浏览器租约、`RelayPiAgent`、`RelayKnowledgeWrite` 和 `RelayKnowledgeStore`。已检索本机同类浏览器／MCP 图片代码；新增部分是原有工具与单写者之间的证据校验，不引入其他 Agent Loop、数据库、第三方运行库或外部 Skill。

Pi 图片编码参数按固定版本 1.5.2 的[官方文档](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/docs/models.md)核对，使用 `input` 与 `inputLimits.images.resize` 保留图像载荷。来源版本和 MIT 许可继续由 `third_party/pi/source-manifest.json` 登记；本次仅参考公开接口，没有复制新的上游源码。微信图片帖适配来自用户给定原页的实际观察，公开元数据与八张原图指纹见本次报告，不复制文章全文、完整配图或人物资料进仓库。

## 2026-11-12 Bot 主动使用技能与重复工作自动化

本轮直接复用仓库内 `RelaySharedSkills.sources`、个人技能库的 frontmatter 读取约定、`RelayCapabilityDiscovery` 的分页与版本校验、Pi Agent Loop、Seatbelt、工具回执合并器及现有自动化入口。共享 metadata 解析集中到 `RelayLocalSkills`；新增部分只承载技能目录、权限、版本、提示和展示不变量，没有增加 Agent Loop、调度引擎或运行库依赖。

实现前已检查本机 `OpenMausBot/shared/skill-md.ts`、`OpenMausBot/server/native-skills.ts`，以及 GitHub Pi 1.5.2 的 [skills.ts](https://github.com/earendil-works/pi/blob/b4afdddf44e059c67ccf5097e5317d913521b470/packages/coding-agent/src/core/skills.ts)。参考其目录规范化去重、发现技能后停止向下扫描、摘要与正文分开加载、相对资源路径及显式调用限制；没有将其 TypeScript 源码复制到 Swift。Pi 的既有 MIT 来源登记不变。

验证复用 `Tests/Fixtures/pi-openai-mock.py`、`Scripts/test.py`、`RelaySmoke` 和 Electron 隔离验收程序，并增加可重复执行的技能样例与回执回放。样例只处理隔离文本文件，不包含用户数据或凭据。Claude/Codex 的自动选择语义以官方文档核对，DSH 以本机已安装的 headless 有效配置及本机 `deepseek-harness/packages/skill/tool-skill/src/index.ts` 核对，没有导入新的第三方技能。

## 2026-11-12 思考等级死锁与未接入入口提示

本轮没有引入新的第三方来源。上游 `third_party/openmausbot-ui` 只改两处：`state/store.tsx` 把 501／`NOT_IMPLEMENTED` 的回答分流到已有 `notice` 通道，`state/chat-error.ts` 增加一个纯判定函数；`ChatView.tsx` 与 `GroupView.tsx` 在既有错误横幅之后挂载 Dravion 的 `EffortRepairNotice`，该组件位于 apps/desktop-client/renderer/effort-repair.tsx，不复制上游聊天或执行器代码。修改后的摘要记在 `patch-manifest.json`，原始导入摘要继续保存在 `source-manifest.json`；说明见该目录 `DRAVION-PATCHES.md`。实现与证据见[修复报告](reports/2026-11-12-effort-level-deadlock.md)。

## 2026-11-13 Bot 供应商、消息操作与协议验收

本轮复用仓库内 `RelayCCSwitchConfiguration` 的供应商解析、`RelayModelSources` 的模型目录、OpenMausBot 的 `MessageActions`／`pickerPlacement`／关闭与焦点逻辑，以及原生消息事务、线程偏好与工具回执。菜单使用已有 React DOM 的 portal；快照 Zod schema 从宿主原样移到共享目录，移除浏览器对 Node 模块的依赖，没有增加第二套校验或新的运行库。

签名包复测补齐共享位置算法的屏幕外锚点约束，继续复用同一菜单定位入口。集成测试复用现有 `scripts/integration-setup.ts`，增加显式进程环境来源供隔离脚本使用，避免读取正式 `.env`；回归使用 Node 内置测试工具，不新增测试依赖。

平台租约领取复用 `leaseCapabilityRefusal` 和既有数据库事务；隔离集成验收复用 Compose 的 PostgreSQL、OpenBao、SeaweedFS 配置及已有 Vitest 用例。桌面流程复用现有 Electron／Playwright smoke 和已登记的 Pi 1.5.2、MCP、Seatbelt 样例。没有导入外部源码、用户配置、凭据或新的 Agent Loop；AGPL 模型网关仍是独立服务。

协议核对使用 DeepSeek 官方 Responses API 文档与指南（`https://api-docs.deepseek.com/api/create-response/`、`https://api-docs.deepseek.com/guides/responses_api/`），并以官方 API 和当前 DeepSeek Harness 的真实隔离调用验证。菜单与模型选择的界面夹具不作为在线模型证据，完整范围见[本轮报告](reports/2026-11-13-bot-protocol-message-actions.md)。

## 2026-11-13 执行器日志与过程呈现

本轮继续复用本机已导入的 OpenMausBot `ToolActivity`、`ActivityRun`、`TurnNarrationRun`、聊天与群聊组件，以及仓库 `RelayEventCollector`、`RelayWorkforceProgressLog` 和 Electron／Playwright 隔离验收入口。新增代码仅负责标准错误分类、原始详情保留和展示，没有复制 Codex 桌面界面源码、导入新依赖或新增执行状态机。上游修改记录在 `third_party/openmausbot-ui/DRAVION-PATCHES.md` 与逐文件摘要清单。

协议含义按 [Codex 非交互模式](https://learn.chatgpt.com/docs/non-interactive-mode)、[网关兼容性](https://learn.chatgpt.com/docs/enterprise/gateway-compatibility)和 [GPT-5.6 Luna 模型页](https://developers.openai.com/api/docs/models/gpt-5.6-luna)核对。标准错误是执行器诊断，模型元数据回退不等于更换模型，缺失 `response.completed` 代表流未正常完成。界面颜色来自用户参考截图，隔离证据只包含合成日志及临时文件内容，不导入用户真实日志、对话或配置。

## 2026-11-14 FredTalk 借鉴计划与兼容修复

本轮任务续聊和工具目录修复直接复用仓库内 `RelayPlannedTask.acceptance`、`taskChatPrompt`、`RelayLocalPluginLease` 和 `RelayCapabilityDiscovery`。没有复制新第三方实现、引入依赖或替换运行底座。T3 与 OpenMausBot 沿用此前登记的来源。

新核对的项目只登记为设计参考，未安装、未导入、未做完整运行验收。具体文件和 hash 见[源码核对证据](reports/assets/2026-11-14-fredtalk-reuse-plan/upstream-source-review.json)。

| 参考来源                                                                                                   | 固定提交                                 | 许可与复用范围                                                                    |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------- |
| [ThinkRail](https://github.com/JetBrains/thinkrail/tree/64784f1f1979f4186d34caa94234f8b849f2ee85)          | 64784f1f1979f4186d34caa94234f8b849f2ee85 | Apache-2.0；参考 spec 服务、按需索引及模型上下文配置，不移植其静默失败规则        |
| [OpenMontage](https://github.com/OpenMontageInc/OpenMontage/tree/fecb9a1e3cc23ef84de30b272059457a427f16f8) | fecb9a1e3cc23ef84de30b272059457a427f16f8 | AGPL-3.0；参考阶段产物 schema 和制作流程，后续按既有仓库规则以独立 Pack／进程接入 |
| [Vorssaint](https://github.com/vorssaint/vorssaint-utils/tree/89d2626089d693bf0462ba29ea5d047d80c9da2e)    | 89d2626089d693bf0462ba29ea5d047d80c9da2e | GPL-3.0-or-later；参考按需加载与停止机制，未把其 Swift 代码复制到 RelayCore       |

DSH、Super-agent 和云电脑的候选版本仍见[整体方案](architecture/DSH_SELF_HOSTED_PRODUCT_PLAN.md)及原讨论的证据。本轮方案不是源码导入记录；未来导入时另记实际目录、排除项、修改和验证。

## 2026-11-15 DSH 原生插件、规格资料与兼容交付

本批继续使用已导入的 `deepseek-ai/deepseek-harness@39163dd30f703a79079e2d2446545cff3c453738`（0.2.2-rc.3，MIT）。直接调用其 `packages/boot/plugin-manager`、`packages/util/package-manifest`、bundle 加载器、pnpm 集成、profile patch 和 Fiber 状态；原源码、许可与第三方声明保留，没有复制另一个安装器或改变官方包格式。

新增的 `apps/runtime-host/dsh/plugin-profile.mjs`、`plugin-management.mjs`、`plugin-bridge.mjs` 只负责产品数据目录、进程租约与 IPC；桌面目录和启停界面属于 Dravion 胶水。官方 `LocalizedText` 的字符串／多语言对象、`Registry = string | null` 按固定源码契约接入，真实目录与本地包检查作为回归证据。官方 session-search 的加载和工具调用、MIT 本地样例包的真实 pnpm 安装／卸载由独立测试验证，不声称所有第三方插件或 DSH 专属页面已兼容。

正式包的 CLI 与 SDK client 另复用同版本 pnpm pack 产物；依赖解析仍由上游部署 closure 负责。CLI 的正式 manifest 让上游 `officialBundleInstallTarget` 正确返回固定版本安装目标，避免部署包残留 workspace 依赖被误判为源码 checkout。提取只写已物化的 staging 目录，原 DSH 21,630 个文件／链接在构建前后均通过校验。

用户追加清理后，四份误落仓库根目录、无产品引用的外部压缩代码已删除，未把它们登记为产品依赖。可重复的构建清理工具属于 Dravion 自有脚本；当前发布包和永久证据保留，具体删除摘要见[交付报告](reports/2026-11-15-dsh-plugins-and-compatibility.md)。

规格上下文、阶段副本、逐项人工验收和旧数据恢复复用既有 `RelayContextBudget`、Workforce 事务／写锁、Checkpoint、文件预览和 Python 标准库 SQLite backup。文件边界沿用描述符相对打开和 SHA-256；DSH 文件回执复用原 `RelayTurnChanges` 的成功结果归并，macOS 目录别名按既有 DSH 适配中的 `realpath(3)` 处理。没有引入新 Agent Loop、任务库、工作流引擎或额外运行依赖。

Temporal 测试继续使用原 SDK 和 `scripts/integration-setup.ts`，测试服务器改为显式准备的官方 Temporal CLI 1.10.0；下载归档和二进制摘要固定在 `scripts/temporal-test-server.mjs`。先核对仓库既有脚本及 SDK 可执行文件配置，再复用现成启动方式；没有用 mock 绕过工作流测试。其许可与下载来源保持可追溯，构建产物不作为新复制源码。

可复核命令、固定版本、真实 DeepSeek 样例与本地合成证据的区分见[交付报告](reports/2026-11-15-dsh-plugins-and-compatibility.md)和 [DSH 完成记录](milestones/DSH-local-first.md)。本批没有导入个人配置、密钥、数据库或真实用户材料。

## 2026-11-17 公开过程顺序与页面临时遮挡

本轮复用已导入的 OpenMausBot 消息父链、reducer 与工具折叠算法，以及本仓 Electron 浏览器租约、隔离视频夹具和 Playwright 验收脚本。没有导入新源码或增加依赖；宿主投影和临时遮挡等待留在 `apps/desktop-client`，上游定向修改、原始摘要与当前摘要分别记录于 `third_party/openmausbot-ui/DRAVION-PATCHES.md`、`source-manifest.json` 和 `patch-manifest.json`。验证范围及未取得的原网站复测见[修复报告](reports/2026-11-17-progress-order-and-browser-pause.md)。

## 2026-11-19 厂商原型 Q 版头像

本轮复用本机已登记的 `assets/brand/providers/` 官方素材与 `third_party/aora-emotion-ball` 固定版本。Clawd 以官方 CLI 2.1.319 附带角色为原型，DeepSeek 采用官网图标的蓝色鲸鱼轮廓，GPT 采用 Blossom 六瓣花结，WorkBuddy 采用官网双耳伙伴。Q 版画稿集中在 `EmployeePortrait.tsx`，十二个旧保存编号变为四种原型的三款装扮；原普通动物画稿已删除。原品牌素材、许可及来源摘要均保留，Q 版不宣称官方发布或背书。

`PortraitFace.tsx` 直接导入 Emotion Ball 的 `EMOTION_SEED` 和 `EB_RINGS.EXPRESSIONS`，只做眼形坐标适配及既有状态映射，不复制另一套表情常量或运行引擎。原个人技术学习限制及署名随包保留。重新打开用户抖音链接确认作品 `7698239828916624569` 与 aora-bot 来源；本轮播放器未加载媒体，动画依据前次实际读取及已导入源码，没有把网页文字当成本轮观看证明。

本轮没有新增第三方依赖、外部源码或视频资产；引用与访问结果见[厂商头像报告](reports/2026-11-19-provider-mascots.md)。

## 2026-11-17 Claude 账号与定时使用观察

本轮按迁移中的 R96／ADR-070 实现 Workspace 账号胶水。复用既有 Workspace 数据库、Engine 的冻结绑定与 occurrence、原 Workflow 图解析和触发器，以及 `platforms/desktop-windows/electron/core/process.ts` 的跨平台子进程与取消实现；没有引入第二套业务库、调度器或新的依赖。

账号目录、官方登录流程参考本机 `/Users/dragonfly/codeproject/OpenMausBot/server/claude-accounts.ts`、`server/drivers/claude-login-auth.ts`。认证 JSON 的小段解析改编自同项目 `server/drivers/claude-auth-status.ts`，固定提交 `f9c25dd2400c62e7e322c894cef32b5203096cbf`，来源为 `https://github.com/milind-soni/OpenMausBot`，Apache-2.0／A 类，日期 2026-11-17。改编位于 `apps/desktop-client/host/claude-launch.ts`，已附来源和修改说明；许可沿用 `third_party/openmausbot-ui/LICENSE`。

本地修改增加严格失败、订阅认证来源校验、身份摘要和脱敏显示，不接收上游的默认账号回退。界面复用已导入的 OpenMausBot 设置页和现有控件；运行、工作流和账号的 UI／后端状态仍共享同一权威。排除了配置、凭据、数据库、真实用户材料和会话；测试只有独立目录与明确标注的合成 CLI。

能力依据为本机官方 Claude Code 2.1.319 的版本、help 和隔离未登录 `auth status --json`，以及官方 CLI reference。GitHub 固定源码的联网读取未成功，复用依据为上述本地 checkout 与已有来源清单，不声称成功抓取远端源码。真实双账号登录与模型调用未执行，证据范围见[实施报告](reports/2026-11-17-claude-accounts-implementation.md)。

## 2026-11-19 Muyu／Muse 行为参考与开发期分析工具

本轮按用户指定先安装 Craft Anything，再与本机已有 REA 实际分析两个应用。工具用于开发期调查；Muyu／Muse 仅作行为与界面参考，没有把其源码或素材导入 Dravion，也没有新增产品内的通用外部 MCP 安装器。

| 来源                                                | 固定版本与使用范围                                                                                                                                                                 | 许可与引入边界                                                                                                             |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `storytold/craft-anything` 官方 macOS universal CLI | 0.6.1；安装至 `~/.local/share/craft-anything/0.6.1/`，入口为 `~/.local/bin/craft-anything-cli`；实际运行 doctor 与两次 `js_app_map`                                                | 上次一手源码核对为 MIT OR Apache-2.0／A 类；仅安装本机开发工具，本轮没有把上游引擎或二进制纳入产品分发                     |
| 已登记 REA                                          | 本机 6.8.0；`inspect_desktop_application` 检查 Muyu／Muse，`extract_artifact` 提取 Muyu ASAR；执行会话另完成 Muse 原生窗口观察                                                     | 既有 MIT／A 类来源保持；本轮复用现成工具，不新增另一份 REA 源码或员工工具权限                                              |
| `/Applications/Muyu.app`                            | ASAR SHA-256 `13aa70be8610e4f3fc4a368b280fe215cb6a702bfcf09fc5d26644b3a99c12f2`；参考 Claude 目录隔离、Codex 登录状态和双向翻译行为                                                | 本机只读研究，产品代码不复制；静态图部分覆盖，不宣称完整反编译或运行验证                                                   |
| `/Applications/Muse.app`                            | 原生窄竖栏与交互观察；Craft 分析范围仅为 `Contents/Resources/hatch/index.html`                                                                                                     | 仅作视觉与行为参考；不复制素材，动效时长和曲线是本轮设计，非测量所得                                                       |
| 既有 OpenMausBot 来源                               | `shared/device-sign-in.ts`、`server/drivers/codex-device-auth.ts` 的设备登录解析思路，小段改编在 `apps/desktop-client/native/Sources/DravionDesktopHost/CodexAuthentication.swift` | Apache-2.0／A 类，沿用已登记固定提交 `f9c25dd2400c62e7e322c894cef32b5203096cbf` 与现有 LICENSE；文件注释保留来源及改编说明 |

Craft 下载 ZIP 的 SHA-256 为 `ddbae05f52a5526e149f656b0b44cf73a60ad9ec0a33d718f330bf231b988c2f`，本地再次计算与执行会话记录的官方校验值一致。实际二进制 SHA-256 为 `025da1b7ca4c7e63b0d845ffab744131cc3c92dbea799b1ddd23cee4033f0091`。安装和分析摘录保存在[工具证据](reports/assets/2026-11-19-muyu-muse-integration/tool-analysis-summary.json)。

登录参数依据还包括本机官方二进制：Claude 中的 `https://claude.com/cai/oauth/authorize?code=true` 用于补齐官方登录地址白名单，Codex 的 `login --help` 确认 `--device-auth`。本轮官方网页查询未取得可用正文，直接请求返回 403，因此没有把这些本机接口证据写成最新在线文档核实结果。

产品实现复用 Dravion 的账号、执行器、Workspace 队列、权限及用量记录，以及已获许可的 OpenMausBot 前端。没有导入 Muyu／Muse 的认证实现、私有源码、配置、数据库、会话、凭据或完整窗口 JSON。提取副本与原始工具大文件只在临时／构建目录，随该目录清理；永久证据只保留脱敏摘要，实际验证状态见[实施报告](reports/2026-11-19-muyu-muse-integration.md)。

## 2026-11-20 聊天文件引用与原生过程反馈

本轮从本机 OpenMausBot 的 `server/message-file.ts` 抽取文件引用解析，新增 `third_party/openmausbot-ui/shared/message-file-references.ts`，供 Dravion 消息文件入口复用。来源沿用 `milind-soni/OpenMausBot` 固定提交 `f9c25dd2400c62e7e322c894cef32b5203096cbf`，Apache-2.0／A 类；本机 HEAD 已复核，来源文件 SHA-256 为 `1f6cac19840260554649a002b1a19dc9a57084c299a685f755f54edf1a490c08`。

新文件保留来源注释与原 `third_party/openmausbot-ui/LICENSE`，只抽取引用识别部分。宿主入口继续使用 Dravion 的消息身份、冻结工作目录、真实产物回执与 `serveArtifact` 访问边界；没有另建文件权限来源。预览复用已导入的图片、HTML／Markdown 组件及现有对话框，过程和阶段资料共用归一化回执。

Muyu 2.0.0 只作行为参考。REA 完成 ASAR 提取，Craft 0.6.1 分别静态分析附件上传、产物链接动作与原生输入组件；另定向检查五个支持模块。八个源文件与四份工具记录的指纹、五条事实及覆盖限制保存在[安全摘要](reports/assets/2026-11-20-chat-native-feedback/reference-analysis.json)，没有复制 Muyu 源码或素材，也没有读取其账号、用户配置、数据库或聊天记录。

本轮实现与验收状态见[聊天反馈报告](reports/2026-11-20-chat-native-feedback.md)。本条登记源码复用和静态调查，不把参考应用的预览功能等同于 Dravion 执行器已经具备图片输入能力。

## 2026-11-20 Codex／Claude 输入区与原生子 agent 静态参考

本轮按用户要求复用已安装的 REA 6.8.0 与 Craft Anything 0.6.1，调查本机 Codex、Claude 的权限、排队、引导、文件差异和原生子 agent 展示。两款应用只作行为参考，私有源码、素材及二进制均未导入 Dravion；产品继续修改已登记的 OpenMausBot 前端，并使用既有 Workspace 队列、权限与文件回执。

| 来源                                                      | 固定版本与指纹                                                                                                                                                                                 | 使用范围                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `/Applications/ChatGPT.app`，bundle id `com.openai.codex` | Codex 26.1111.71025，构建 28661；app.asar SHA-256 `8e84a27e1cade4406a60854d2ae850e330d1de5c3dab5627b2a95c76fe685284`                                                                           | 所选权限、排队编辑、原生 steer、文件差异与子 agent 事件分支 |
| `/Applications/Claude.app`                                | Claude 6.6395.1；app.asar SHA-256 `a20c7f9fa75bcd01dd7e34751ad1e25181977f477f0e5e5df145e375f87ff656`，ion-dist.asar SHA-256 `97fb4267a09f515dbe7e5fcfa7ac71d20e106f6df44f3aad18f0a60ad1f32b06` | 所选队列、网络权限范围、文件跳转与 Agent／Task 生命周期分支 |
| 既有 REA 与 Craft 开发工具                                | 既有许可登记保持；本轮没有新增产品分发内容                                                                                                                                                     | REA 三份容器清单；Craft 八次单文件静态映射                  |

选定资源由独立有界 ASAR 偏移读取器读取，并非 REA extract-artifact。31 个资源的声明哈希已核对，11 个定向阅读分支作为事实依据；没有宣称完整人工理解两个应用。Codex／Claude 主包另有 7／8 项原生扩展完整性差异，按 observed-untrusted 保留且未推定原因；Claude ion 包无此差异。REA complete 限于清单子步骤，Craft complete 各限于单个输入。

子 agent 的触发说明同时区分任务意图、工具是否开放、实际原生派生事件。Dravion 适配器快照显示，部分 Codex 子 agent 事件能作为活动展示，Claude 订阅路径的工具表尚未开放 Agent／Task；这些静态发现不作为真实调用或配置已启用的证明。本机事件名称与公开文档的差异在摘要中保留。

[脱敏调查摘要](reports/assets/2026-11-20-codex-composer-reference/native-app-analysis.json)包含容器、工具记录与定向源码的指纹，以及官方协议参考和覆盖限制。Codex／Claude 静态调查没有启动参考应用或模型调用，没有读取账号、配置、会话、数据库和凭据；31 个提取资源与 8 个 Craft 项目已清理。原始大清单和工具输出只在临时构建目录随目录清理，永久交付以可独立阅读的脱敏摘要为准。当前开发与安装状态见[实施报告](reports/2026-11-20-codex-composer-reference.md)。

同轮追加参考本机 Muyu 2.0.1 的侧栏底部，执行会话通过 CUA 进行只读窗口观察，没有点击、登录或修改账号。参考内容限于浅灰连接卡、截断标识与状态，以及下方用户和版本／更新状态的布局；Dravion 改用自身真实连接、工作区和已知版本。没有留存参考应用截图、个人账号值或终端内容，也没有复制私有源码和素材。

[Muyu 观察记录](reports/assets/2026-11-20-codex-composer-reference/muyu-sidebar-observation.json)固定当前 app.asar SHA-256 为 `35fa5b7ceeca97d33db2a62bae3adc6b264c5a648a31af81ccb57b6146e57244`。它与 11 月 19 日 REA／Craft 分析的 `13aa70be8610e4f3fc4a368b280fe215cb6a702bfcf09fc5d26644b3a99c12f2` 不同，旧工具覆盖明确不适用于当前包；本次依据是只读窗口布局观察。

对应产品代码复用既有 MuseActivityRail、useDesktopSnapshot 与账号菜单，新底部组件为 `apps/desktop-client/renderer/DravionSidebarFooter.tsx`，共享连接状态判断为 `apps/desktop-client/shared/connection-status.ts`。侧栏测试与实际包内 renderer 的五组隔离浏览器验收已通过；最终构建 `20261120153038` 的 renderer 与已验收包字节一致，见[最终包关联记录](reports/assets/2026-11-20-codex-composer-reference/packaged-20261120153038/package-reference.json)。Dravion 0.1.0 已完成安装和重新打开，严格签名及数据保留核对通过，见[安装后复核](reports/assets/2026-11-20-codex-composer-reference/installed-app-verification.json)和[实施报告](reports/2026-11-20-codex-composer-reference.md)。本段登记行为参考和仓内复用，不据窗口观察扩大执行器权限或认定真实登录成功。

<a id="dsh-completion-reuse-20261120"></a>

## 2026-11-20 DSH 知识、记忆、值班、路由与系统适配

本批优先复用仓内旧业务规则与新Workspace唯一写入者，没有另建调度器、记忆数据库或Agent loop。仓库基线为 c83bdab4650eb18945bff7893c8540d0c3bbb83a 加本轮未提交改动；精确输入以各专项manifest的SHA-256为准。以下登记复用关系，不把接口存在等同于全部验收完成。

| 来源与许可                                                                                                                          | 本轮使用位置                                                                                                                                    | 改编范围及边界                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 仓内RelayCore KnowledgeStore.swift、KnowledgeQuery.swift及既有WorkspaceKnowledge；沿用本仓Apache-2.0／A类                           | apps/desktop-client/host/workspace-knowledge.ts、workspace-knowledge-query.ts、workspace-knowledge-history.ts、workspace-knowledge-reconcile.ts | 保留来源、修订、过滤、merge／undo、reconcile和墓碑；在原事务／文件权威上建立可重建trigram索引，不复制第二个Swift业务库，也不宣称FTS5排序数值等价                  |
| 仓内Knowledge/{AgentMemory,PersonalMemory}.swift、Workforce/{EmployeeMemory,WorkspaceMemory}.swift；本仓Apache-2.0／A类             | apps/desktop-client/host/workspace-memory*.ts及RelayCore的WorkspaceMemory只读系统适配                                                           | 复用员工／Bot不同白名单、记忆协议、上下文预算与旧native身份；Workspace保存授权、修订、撤权和会话续接；原生只读文件，拒绝链接、超限和扫描变化，不回写外部Agent记忆 |
| 仓内SourceLearning、SourceLearningVideo、UserReadLinks及KnowledgeEmployee；本仓Apache-2.0／A类                                      | native/Sources/DravionDesktopHost/WorkspaceLearning.swift、host/workspace-learning.ts与captureEmployee                                          | 复用用户原消息授权、浏览器实际交付和知识写入解析；Swift仅提供读取证据，TS验证并写入同一知识权威，普通学习不取得私人memory权限                                     |
| 仓内Workforce/{Duty,Initiative,WorkforceHost}.swift、WorkspaceTranslation及Host／Engine；本仓Apache-2.0／A类，Engine保留既有MIT来源 | host/workspace-duty.ts、workspace-duty-adapter.ts、employee-duty.tsx、duty-work.tsx                                                             | 保留心跳时区／槽位、occurrence、审批／预算和未知保护；复用已有croner、共享Host admission与WorkspaceRuns，不新增timer、模型入口或名额权威                          |
| 仓内Scheduler.swift与Workforce/WorkRoutingScheduler.swift、WorkRouting规则；本仓Apache-2.0／A类                                     | host/workspace-run-routing.ts、workspace-runs.ts、workspace-admission.ts及对应测试                                                              | 复用blockage／standIn／nearingStop和时段规则；候补受原允许名单、身份与额度scope冻结约束；用户／审批／预算暂停不自动恢复，unknown不重放，R92两协作者四调用不扩限   |
| 已登记OpenMausBot固定提交 f9c25dd2400c62e7e322c894cef32b5203096cbf；Apache-2.0／A类，原LICENSE保留                                  | third_party/openmausbot-ui/src/components/TriggersPage.tsx、DravionExtension导出及现有DutyWork                                                  | 现有工作流列表挂「待处理」，复用原snapshot与select／switchGroupTask，审批动作只有原DutyWork一处；没有新页面或上游运行时导入                                       |
| 仓内GitHub API／Tools／Credentials／Keychain、GitHubRepositories；本仓Apache-2.0／A类                                               | native/Sources/DravionDesktopHost/WorkspaceGitHub.swift、共享repository verification与host/workspace-github.ts                                  | 原生保存deviceCode／token、提供单次poll／refresh及错误信封，TS保留状态与写入审批；不打开旧业务库，不向TS返回token                                                 |
| 已登记DSH 0.2.2-rc.3／39163dd30f703a79079e2d2446545cff3c453738及Super-agent 8c32a9dc5d72c033816c6a8110b37f40cf94fba4；MIT／A类      | 原platforms/agent-runtime、third_party/dsh-superagent-core、Workspace及系统工具桥接                                                             | 继续复用会话、工具与任务事务契约，未新增第二份上游源码；Pi／OpenCode沿用既有sidecar与许可，本轮补适配、事件回执和取消，不改为另一套业务权威                       |

表中未带完整根目录的host、renderer与native路径均相对apps/desktop-client；原始来源位于platforms/desktop/Sources/RelayCore。现有Zod、croner、Node／ICU及Python标准库继续使用，没有为本批功能新增第三方运行依赖。滚动修复复用原RelayFollowBottom和SwiftUI／AppKit；安装器回滚复用原备份、应用身份及进程验证，模拟测试不冒充真实安装。

复用过程中没有导入个人配置、密钥、凭据、数据库、聊天或日志作为产品源码。模型质量测试使用合成项目；迁移另在已授权的日常备份副本上演练，永久材料保留计数、指纹及结果，不把真实数据复制到源码。记忆来源白名单不包含credentials、session、数据库和日志。

[知识／memory说明与清单](reports/assets/2026-11-20-dsh-completion/knowledge/README.md)、[值班适配](reports/assets/2026-11-20-dsh-completion/knowledge/duty-adapter-README.md)、[routing证据](reports/assets/2026-11-20-dsh-completion/model-quality/regressions/run-routing/manifest.json)和[待处理UI](reports/assets/2026-11-20-dsh-completion/model-quality/regressions/duty-workflow-entry/manifest.json)记录具体修改和验证。最终构建、模型、迁移与安装状态见[本轮报告](reports/2026-11-20-dsh-completion.md)。

收尾复用既有WorkspaceHost待执行effect，在claim前读取本机记忆，再以同一事务复核原授权、导入和更新冻结上下文；没有新增模型入口或另建队列。准备结果按effect／assignment版本缓存，同一员工串行，重启重新验证，旧授权失效时显式阻塞。暂停期间接收的请求在首次准备后记录上下文已准备，避免重启重复添加记忆。对应[22项边界](reports/assets/2026-11-20-dsh-completion/knowledge/memory-preclaim-restart-project-v2.json)及[综合回归](reports/assets/2026-11-20-dsh-completion/workspace-final/verification.json)。

知识页复用原knowledge.cards／search、类型过滤和索引，以60＋1条探测下一页；未另建搜索服务。查询隔离过期响应，快照变化刷新列表，筛选／分页保留未保存编辑。[21项UI测试](reports/assets/2026-11-20-dsh-completion/knowledge/knowledge-external-refresh-final.json)使用合成数据。GUI验收沿用仓内Electron runner，修正现有菜单和导航入口定位；迁移逐条核对、GUI批量验收及旧应用清理复用现有脚本与Python标准库，辅助程序保存在报告证据目录。

最终使用既有记忆协议增加一次性信息、不保存指令与严格输出格式的约束，57项回归后重建，四入口真实模型及七组最终包GUI全部通过。已授权的日常目录随后正式迁移，构建20261120153038安装完成；永久材料只留计数、指纹和结果，不包含私人数据正文。最终[安装](reports/assets/2026-11-20-dsh-completion/package-final-v2/install.json)与[清理审计](reports/assets/2026-11-20-dsh-completion/cleanup/final-state-v2.json)保留源码／包身份及数据保持证据；没有新增第三方源码或依赖。

<a id="employee-management-reuse-20261120"></a>

## 2026-11-20 员工管理目录与资料页复用

本轮先检查本机已有 OpenMausBot `ManageMembersPanel` 并检索 GitHub，最终复用已登记的仓内组件和契约，没有新导入第三方源码、素材或依赖。OpenMausBot 固定来源与原许可继续沿用已有登记；本轮不是一次新的上游导入。

目录与资料页复用 `apps/desktop-client/shared/employee-activity.ts`、employee-status、employee-directory、employee-availability，以及现有 BotAvatar、EmployeeAccountQuota、DutyWork 和 EmployeeEditor。原会话导航继续使用 OpenMausBot 的 openThread；新增布局位于 `apps/desktop-client/renderer/employees.tsx` 与 `employee-management.css`，已有表单在 `people.tsx` 按标签组织，保存仍由原宿主命令和 bots PATCH 处理。

渲染测试复用既有 Vitest、happy-dom、员工工作台夹具及值班测试配置，以十一项实际交互替换旧静态页面断言，保留原三十三项值班测试。新增员工分组写入失败时，同一表单重试复用既有员工 ID 和 role.patch，避免重复创建。隔离浏览器脚本 `apps/desktop-client/scripts/smoke-employee-management.ts` 沿用本仓 WorkspaceRuntime、host、Playwright 与临时目录清理方式，另适配五份既有 smoke 脚本的导航入口，没有新增测试平台。

改版前界面从旧 Dravion 安装包提取 renderer，指纹见[对照记录](reports/assets/2026-11-20-employee-management/baseline-checks.json)；新版截图和浏览器验收均已使用最终签名包 renderer 与合成员工重跑，不复制用户业务数据，不调用真实模型。44 项渲染交互、类型检查和整库验证通过，[包内实现关联](reports/assets/2026-11-20-employee-management/package-inclusion.json)确认 4,048 个构建输入一致。

Dravion 0.1.0、构建 `20261120163905` 已安装并重新打开，复用共享签名包及另一聊天的[永久安装记录](reports/assets/2026-11-20-sidebar-bot-appearance/package-final/install.json)，本会话未重复安装或跨聊天发消息。[安装后核验](reports/assets/2026-11-20-employee-management/installed-verification.json)确认签名、运行进程、界面指纹及业务数据保留；范围与证据见[改版报告](reports/2026-11-20-employee-management.md)及 [U 阶段完成记录](milestones/U-universal-desktop.md#employee-management-20261120)。

<a id="desktop-performance-translation-reuse-20261120"></a>

## 2026-11-20 桌面读取性能与翻译进度复用

本轮继续复用仓内 WorkspaceDatabase、WorkspaceDesktopData、WorkspaceKnowledge、原 HTTP／EventSource 通路和翻译组件，没有引入第三方源码、素材、运行依赖、搜索服务或调度器。来源与许可沿用本仓既有登记；读取缓存是由原数据库版本失效的可丢弃投影，不取得写入权威。

`packages/workspace-core/src/database.ts` 提供分类写入、回滚及外部提交的读取版本，`apps/desktop-client/host/workspace-data.ts` 复用它缓存解析结果并返回独立副本。知识查询保留仓内已登记 RelayKnowledgeStore 的字面匹配、排序、过滤与分页行为，最终以原生字符串匹配替换 JavaScript trigram 图构建；这是已有实现的性能修正，不复制另一份知识业务库。

`host/workspace-read-commands.ts` 为 Runtime 和 HTTP 提供同一份只读命令规则，消除知识读取与翻译轮询引发的全局刷新。`renderer/translation.tsx` 复用原请求、结果 ID、错误与取消状态，增加显式重读进度；失败恢复不创建新模型任务。以上 host／renderer 路径均相对 `apps/desktop-client`，专项验证继续使用仓内 Vitest 与合成夹具。

行为调查对象为本机 Muyu 2.0.1，`site.pansent.muyu`，当前 ASAR SHA-256 为 `35fa5b7ceeca97d33db2a62bae3adc6b264c5a648a31af81ccb57b6146e57244`，不同于 11 月 19 日的旧包。REA 6.8.0 实际执行严格容器检查，本轮未调用其提取；独立有界 ASAR 读取核对 11 个选定资源及其声明指纹，另有 1 处直接静态阅读，Craft Anything 0.6.1 实际完成 6 次单文件分析并人工核对相关分支。REA 清单 complete 与 Craft 单文件 complete 都不能扩大为整包或动态覆盖。

本轮仅登记翻译行为、协议、缓存及保护规则的事实，不导入 Muyu 私有源码或素材，不读取账号配置、数据库和聊天，不执行目标代码或真实服务请求。11 个提取资源、6 个临时 Craft 项目均已清理；永久[调查摘要](reports/assets/2026-11-20-desktop-performance-translation/reference-analysis.json)保留命令、工具版本、选定来源哈希及限制。旧调查工具确已使用，但其有限覆盖不足以证明当时完成了翻译专项分析。

读取性能证据只保留计数、耗时及实现指纹，没有复制用户业务数据。`apps/desktop-client/scripts/smoke-desktop-performance.ts` 复用仓内 WorkspaceRuntime、HTTP、SQLite 和 Playwright，以 3,000 条合成知识、39 个会话及 314 条消息验证最终包 renderer；实际 Electron／Swift 继续使用既有 workspace-authority 隔离验收，未增加真实模型调用或第二套测试平台。

最终[构建](reports/assets/2026-11-20-desktop-performance-translation/package-final/build.json)的 4,054 个源码输入前后一致，组合 SHA-256 为 `0d2e71c6fddf474d9e5eb248f2fcac4c04651c2b130a650178596f33bed4a3df`。首次输出目录误入输入扫描后候选被拒绝，原源码未变；调整到既有忽略目录后通过，不放宽来源校验。专项、整库和包内界面验收通过，Dravion 0.1.0／`20261120175949` 已[安装并重新打开](reports/assets/2026-11-20-desktop-performance-translation/installation.json)，原数据保留。

复用原安装器和清理方式，包内提取、失败候选与调试夹具已清理，旧应用仅移入废纸篓，共享构建缓存保留。完整证据、实际启动观察与静态调查限制见[交付报告](reports/2026-11-20-desktop-performance-translation.md)及 [U 阶段完成记录](milestones/U-universal-desktop.md#desktop-performance-translation-20261120)，不将所测读取改善扩大为端到端启动加速。

<a id="account-image-studio-reuse-20261120"></a>

## 2026-11-20 Codex 多账号与生图区复用

本轮按用户要求实际使用 REA 6.8.0 容器检查和 Craft Anything 0.6.1 的十次有界静态分析，核对本机 Muyu 2.0.1 的十九个资源。ASAR SHA-256 为 `35fa5b7ceeca97d33db2a62bae3adc6b264c5a648a31af81ccb57b6146e57244`；[调查记录](reports/assets/2026-11-20-account-image-studio/muyu-account-reference.json)保存命令、版本、各文件哈希、覆盖与清理结果。Muyu 为私有行为参考，未确认开放许可（E 类），无私有源码或素材进入产品，也未读取账号、凭据、聊天或钥匙串。

复用点为独立 Codex home、Claude profile、显式选号与会话身份分离。Muyu 的部分 Claude 配置和历史共享不能扩大为完全隔离；Dravion 采用自身既有 `WorkspaceClaudeAccounts`、Portable 进程组管理、Workspace 队列／冻结授权／事务与只读图片服务实现。Codex 新模块只增加官方 CLI 与 app-server 的胶水代码，没有新建调度器、引入运行依赖或复制第三方客户端实现。

官方协议依据本机 `codex-cli 0.167.0` 生成的 app-server schema，和 OpenAI 官方认证／app-server 文档及公开 `openai/codex` 的 exec 协议源码。普通 exec 仅返回文本错误，生图区因此单独消费 app-server 的 `imageGeneration.savedPath` 与结构化终态错误，不以聊天文本猜测额度。这里只引用协议，未导入上游源码；不将 schema 存在当成真实 Free 账号生图资格或质量证明。

界面复用已登记的 OpenMausBot、现有账号面板／表单／主题变量与 R69 用户指定图片揭示语义；图库实现位于 `apps/desktop-client/renderer/image-studio.tsx`、`studio-image.tsx`。验证复用 Vitest、原 `smoke-muyu-muse.ts` 的本地 HTTP／SQLite／Playwright 方式及 `scripts/verify-dsh-desktop.py` 的 60 秒进程组上限。合成 CLI 不联网、不读取真实凭据；测试图片明确作为固定夹具。

## 2026-11-21 Codex 思考等级与执行提示修复

继续复用已登记的 OpenMausBot `ModelPicker`、弹窗位置、关闭与动效 Hook，以及 RelayCore 的 Codex `model/list`、CC Switch 只读配置和进程适配器。新增的等级浮层与来源刷新胶水位于 `apps/desktop-client/renderer`；第三方目录只接线 `ModelPicker` 与 `ChatView`，保持原许可与来源版本。交互参考用户提供的 Codex 截图，陶土颜色来自既有 Claude 风格主题，没有复制 Codex 私有 UI 或导入新的依赖。

执行提示复用既有 progress 投影，按调用与重连次数合并明确重复，保留原文和失败恢复入口。原生等级缓存补供应商作用域，不将其他来源的能力混入所选来源。修改范围、隔离验证和截图见[修复报告](reports/2026-11-21-codex-model-effort-fix.md)。

## 2026-11-20 侧栏主题与 Bot 中性提醒修复

本轮继续复用已登记的 OpenMausBot 主题变量与 `third_party/aora-emotion-ball` 经典表情引擎，没有导入新的第三方素材或依赖，原来源、版本和许可保持不变。MuseActivityRail 的背景、图标、选中圆盘、分隔线及提示框改用现有主题变量；Dravion 的 alerting 映射复用经典 13 号中性提醒，替换 34 号永久红色、左倾的出错表情。

DravionMascot 统一管理可见性、鼠标跟随和静止归位；引擎 `clearGaze` 新增可选立即归位，用于暂停时清除剩余平滑偏移。`ball.js` 增加可选 `centerFace`，按当前眼环的双眼质心水平居中，去除源素材烘焙的左偏坐标；Dravion 显式开启，形状、间距和主动视线动画保留。包内头像 smoke 沿用已有 Electron 隔离夹具，补浅深色对比度、两处球球外观及双眼居中、静止／离窗／失焦／减少动态后的归位检查。构建指纹纳入实际引用的表情引擎目录，确保本次引擎修改也受构建前后一致性核对。交付与永久证据见[修复报告](reports/2026-11-20-sidebar-bot-appearance.md)。

## 2026-11-22 手动聊天队列与权限核对性能修复

本轮复用原 WorkspaceEngine 的来源、冻结配置、认领与一次性继续入口，以及 WorkspaceDatabase.readVersion 的写入、回滚和外部变更失效机制。手动来源分类与知识修订指纹复用均位于 Dravion 自有胶水；没有引入新的执行器、数据库或第三方运行依赖。知识指纹计算公式保持，只有相同数据版本下的重复核对复用结果。

队列显示直接修改已登记的 OpenMausBot ComposerQueuedMessages 和 store，使用原 BotQueuedMessages.why，保留 Apache-2.0 许可与原始清单。三份文件的当前摘要更新到 patch-manifest.json。窗口验证复用本仓 smoke-electron 的隔离工作区、原生系统进程、截图和清理程序，新增可重复执行的 queue-response 专项；不接入 Muyu 私有接口或源码。

范围、回归和 macOS 交付记录见[队列响应修复报告](reports/2026-11-22-queue-response.md)与 [U 阶段](milestones/U-universal-desktop.md#manual-chat-response-20261122)。

## 2026-11-23 Claude／Codex 简洁账号登录页复用

先检索本机 OpenMausBot 的 AccountMenu、Claude 账号驱动与本仓已登记实现，再核对公开 OpenMausBot 提供方文档、OpenAI Codex 官方额度协议和 Anthropic 登录文档。沿用本仓 WorkspaceClaudeAccounts、WorkspaceCodexAccounts、官方 CLI、身份版本和进程占用；两个账号面板共用 SubscriptionAccountsPanel，不新增认证服务或可写状态库。

视觉仅参考用户提供的 Muyu 截图，未复制其私有代码、接口或登录数据。品牌标志复用已登记 OpenMausBot 固定版本的 ProviderIcons（Apache-2.0／A 类），保留原许可；浏览器验收改写本仓 smoke-claude-accounts.ts，继续使用原 HTTP、隔离 SQLite、Playwright 和清理流程，原翻译验收同步适配新入口。

macOS 交付复用既有打包、签名核对和事务安装脚本。对自动探测时间造成的安装校验误报，仅规范化连接的 probedAt；真实配置及探测结果继续参加摘要比较，并补充正反回归。两个校验脚本不进入应用包，构建后的精确变更另行记录。

Codex 额度字段按[官方 GetAccountRateLimitsResponse](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/schema/json/v2/GetAccountRateLimitsResponse.json)核对，仅保存经过校验的非秘密窗口读数。Claude 官方授权继续按[认证文档](https://code.claude.com/docs/en/authentication)使用原 CLI 与可选授权码回填；没有导入新的第三方源码或凭据。交付与来源核对见[报告](reports/2026-11-23-account-login-simple.md)。

## 2026-11-23 账号额度与黑白主题复用

同日侧栏额度悬浮继续复用已导入的 OpenMausBot `ProviderIcons` 中 `CodexMark`／`ClaudeMark`、`SidebarPopoverMenu.submenuPosition` 与 `usePopoverDismiss`。不修改上游源码或新增素材、依赖；品牌图标通过 Dravion 局部样式使用主题前景色。悬浮卡与原账号页共用 `AccountQuotaReading` 和本地到期重算，账号读取集中在 `account-usage.ts`，既有来源提交、Apache-2.0 许可和来源清单保持。实施见[侧栏额度悬浮报告](reports/2026-11-23-provider-quota-hover.md)。

本轮沿用已登记的 OpenMausBot `SidebarProfileMenu`、`ThemeRow`、`SkinPicker`、`SettingsSimplePages` 与 `skins.ts`，账号圆形入口复用原头像、菜单定位和焦点行为；主题选择收为 daylight／midnight，旧主题按明暗迁移，实际中性色由 Dravion 的 `interaction-palette.css` 统一提供。原 Apache-2.0 许可、来源提交和 `source-manifest.json` 保留，五个文件的修改摘要登记在 `patch-manifest.json`。

账号额度页复用 Dravion 原连接管理、账号绑定、`accountReadings`、客户端 `SpendMonitor` 和桌面协议，不增加账号或用量的第二套存储。Codex 独立刷新复用既有 app-server 读取与身份核对；失败保留旧值并标出错误，登录与认证状态不随额度刷新改写。原生 `RelayDesktopUsage` 将页面可见和额度轮询分开，继续使用原 `RelayDesktopSpend` 读取客户端记录。

验证继续采用仓内 Vitest、Swift Testing 和离线合成夹具；本轮未导入新的第三方源码、素材或运行依赖。页面截图、完整验证范围与交付状态统一见[账号额度与黑白主题报告](reports/2026-11-23-account-quota-monochrome.md)，不以合成读数证明真实账号额度。

<a id="app-update-bot-sessions-reuse-20261124"></a>

## 2026-11-24 应用更新与 Bot 会话入口复用

本轮继续复用已登记的 OpenMausBot SettingsPrimitives、SettingsSimplePages、ChatView、TaskPicker 过滤排序及原 store 线程操作。第三方目录只修改头部挂载、更新入口及相应测试，不新增第三方源码、素材或依赖，原 Apache-2.0 许可及来源提交保留。

实际查阅本机 OpenMausBot 提交 f9c25dd2400c62e7e322c894cef32b5203096cbf 的 electron/updater.mjs、updater-coordinator.mjs 与构建配置，其自动下载和安装流程未导入。Dravion 只增加桌面壳版本检查胶水，使用现有 NetworkService、trusted IPC、Zod 与打包元数据；没有复用 RelayClientUpdates 的外部客户端更新或 Pulse 更新身份。

会话控件沿用既有 EmployeeConversationWorkspace、WorkspaceConversations 与线程归属，不增加会话存储。验证复用 Vitest 与原 smoke 脚本，公开 Releases／Tags 的只读调查已记于[设计记录](research/2026-11-23-bot-session-update-design.md)，不把空发布列表当作正式更新源。来源、最小补丁和验证边界见[报告](reports/2026-11-24-app-update-bot-sessions.md)。

## 2026-11-25 输入框设备与工作区入口复用

本轮复用已导入 OpenMausBot 0.1.151（提交 f9c25dd2400c62e7e322c894cef32b5203096cbf，Apache-2.0）的 Composer 与 SidebarPopoverMenu，后者的定位、portal、键盘和焦点恢复直接复用。会话目录选择与保存、消息导航书签沿用 Dravion 自有实现，不增加第二套设备或目录存储。

视觉仅参考用户提供的 Muyu 截图，没有复制私有代码、账号或设备信息，没有导入新源码或依赖。Composer 当前摘要由 record-vendor-patches.py 更新，原始导入摘要与许可保留；验证沿用既有 Vitest、Electron 和消息导航隔离脚本，见[报告](reports/2026-11-25-composer-environment.md)。

## 2026-11-25 桌面响应与右侧消息导航复用

本轮复用已导入的 OpenMausBot 消息窗口、历史分页、搜索定位和滚动锚点，调整初次挂载量；沿用本仓消息导航组件，把刻度移到右侧、去掉轨道底色并向左展开预览。视觉方向来自用户截图与“像 DeepSeek 一样”的要求，没有获取或复制 DeepSeek 私有实现。

宿主优化复用 WorkspaceDatabase 的事件序号、只读版本和事务回滚失效机制，把进度、文件和图片的全历史遍历集中成有界增量投影，SQLite 仍是唯一业务权威。复用原 HTTP 事件流、快照、Vitest、Playwright 性能脚本及打包安装入口；无新源码供应商、框架或运行依赖。上游原始摘要与 Apache-2.0 许可保留，当前补丁摘要更新到 `third_party/openmausbot-ui/patch-manifest.json`，验收口径见[交付报告](reports/2026-11-25-desktop-responsiveness.md)。

## 2026-11-26 多会话标签复用

复用本仓 `right-panel-tabs.tsx` 的键盘、溢出、关闭与焦点处理，参数化标签名称、焦点返回位置与状态槽；复用已导入 OpenMausBot 的 `openBotThread`、`openRoomThread`、会话切换版本控制及草稿存储。新增内容仅为标签标识的本地偏好和界面组合，不导入新依赖，不复制消息或建立调度器。

同日按用户修订，将标签呈现和操作限定为当前 owner kind／owner ID，继续使用原本地标签集合与会话状态；不增加第二份当前会话或模型配置。只调整 Dravion 组合层及对应测试，没有新第三方导入，见[按 Bot 隔离标签报告](reports/2026-11-26-bot-scoped-tabs.md)。

本机检索已导入 UI 和原 OpenMausBot；GitHub 查询 VS Code 与 Radix 的标签实现没有返回可核验结果，因此没有复制其代码。Muyu 仅参考用户所附截图，不取得或使用其私有源码。上游 Apache-2.0 声明与原始摘要保留，补丁清单记录 Shell、私人 Bot 入口及输入框焦点规则，见[报告](reports/2026-11-26-conversation-tabs.md)。

## 2026-11-26 机器人创建与群聊详情复用

先检索本机 OpenMausBot 的 NewBotDialog、new-bot、create-configured-bot、RoomHeader、ManageMembersPanel 与 room-panel，再核对本仓 EmployeeDialog、模型目录、右侧标签栏和 WorkspaceRuntime。GitHub 查询 OpenMausBot GroupView／NewBotDialog 未返回可核验来源；本轮未引入新的第三方代码或依赖。

复用已导入 OpenMausBot 0.1.151 的创建入口、原机器人身份和会话导航、头像与聊天组件；只将未接入的原版创建表单与群详情替换成 Dravion 已支持字段。保留 Apache-2.0 许可、原始导入摘要，并更新四个生产文件及对应导入测试的补丁摘要。新增群设置与有效角色解析属于 Dravion 胶水，仍由既有 SQLite、模型校验、冻结调用和权限核对执行；不建立第二个成员或调度数据库。

验证复用本仓 Vitest、隔离 WorkspaceRuntime、smoke-electron 的实际窗口与清理流程、签名构建和保护安装脚本。设计参考用户提供的群聊截图，不复制其他客户端的私有实现。交付状态与证据见[报告](reports/2026-11-26-bot-group-settings.md)。

## 2026-11-26 翻译设置布局复用

复用本仓 TranslationSettingsPage、TranslationModelPicker、Field、Form 和已导入 OpenMausBot 的统一设置容器、主题变量与内容宽度查询。仅调整组件组合与局部 CSS；模型目录、凭据保存及翻译来源仍使用原命令。没有导入第三方代码或新增依赖，验证扩充既有 Electron 设置回归脚本，见[布局报告](reports/2026-11-26-translation-settings-layout.md)。

## 2026-11-26 模型目录与供应商铭牌复用

本轮复用本机与已导入 OpenMausBot 的 ModelPicker、菜单焦点和键盘行为，以及仓内 SourceModelMenu、RelayProviders、RelayModelSources 与供应商缓存。模型目录增加独立原生 ID 成员信息，避免将 API 专有模型和官方目录混为一谈；二级切换与小铭牌为现有组件内的排版调整，没有导入新源码或依赖。原始 Apache-2.0 许可和导入摘要保留，两个上游文件的当前摘要记录在 patch-manifest.json。

验证扩展原有模型组件测试、原生 ModelSourcesTests 与 smoke-codex-layout 隔离窗口；原安装与签名流程继续复用。见[模型目录报告](reports/2026-11-26-model-catalog-tabs.md)。

## 2026-11-26 摘要内容卡片

沿用本仓 SourceOverview、AttachmentPreviewDialog、Counts 与现有文件、差异和右栏状态；将来源行提取成同一个 SourceRows，避免摘要和完整来源各自维护列表。弹层复用已导入 OpenMausBot 的 anchoredMenuPosition、nextMenuIndex、usePopoverDismiss 和 useMenuMotion，没有修改上游组件或增加依赖。

本机检索覆盖 `~/codeproject/OpenMausBot` 和仓内弹层；GitHub 搜索未返回可核验的新结果，没有复制新的外部源码。用户提供的三张截图仅作视觉参考，列表符号以 SVG 重画。卡片按参考图采用 300px 宽、18px 圆角、13px 字号、30px 行高和 16px 缩略图，复用现有主题与增删颜色。实现和真实窗口验收见[本轮报告](reports/2026-11-26-summary-preview-card.md)。

## 2026-11-26 摘要与右栏内容选择复用

基于用户两张截图调整布局，复用本仓 PanelTabs、SidebarPopoverMenu、SourceOverview、WorkEvidencePanel、SideChat、BrowserPage、TerminalWorkspace 及原有预览状态。新增内容仅为选择页、摘要记录投影和同一右栏状态机的 launcher 状态；不引入第二份会话选择、浏览器或终端宿主，也没有新增第三方依赖。

本机检索已覆盖原 OpenMausBot 和仓内侧栏实现；GitHub 查询未取得可核验的新来源，未复制外部代码。Codex 仅作为用户截图中的视觉与交互参考，没有取得其私有源码或声称实机逐项一致。原 OpenMausBot 的 Apache-2.0 声明、xterm 的既有许可均保留，未改导入文件。验证复用现有 Electron 隔离窗口、真实 PTY、回环网页、fixture 和清理流程，见[交付报告](reports/2026-11-26-summary-panel-launcher.md)。

## 2026-11-26 新会话时段欢迎页复用

本机检索后复用已登记的 OpenMausBot BotAvatar、Composer、草稿接口、greetingName 和 useRelativeNow；沿用原姓名来源、30 秒可见窗口时钟和卸载清理。ChatView 仅增加空白完整会话入口，时段文案与样式位于 apps/desktop-client/renderer/conversation-greeting.ts 和 conversation-welcome.tsx／css。没有新增输入框、会话状态、运行依赖或后端接口。

用户提供的 Claude 截图用于头像与衬线标题、输入框、话题按钮的排版参考；没有复制 Claude 私有源码。GitHub 查询未获得可核验的新实现，未导入外部代码。ChatView 的当前摘要登记于第三方补丁清单，原许可与原始摘要保留。验证复用现有 Electron 隔离窗口、合成执行器、Vitest 与 60 秒进程组上限，见[时段欢迎页报告](reports/2026-11-26-conversation-welcome.md)。

## 2026-11-26 完整账号名称显示

继续复用 claude-launch 中已登记的 OpenMausBot 有界身份解析与 codex-launch 中现有官方 account/read 解析，仅移除结构化身份标签的缩写；身份哈希、凭据处理和执行协议不变。共用账号 Schema 支持已验证邮箱的254字符上限，Codex额度刷新在相同身份下更新显示名称，账号面板复用原check命令和useAction处理旧缩写记录。

额度浮卡沿用原组件与主题，只把账号文字改为完整换行；没有新增依赖、源码导入或第三方修改。回归复用原Claude／Codex合成CLI、账号面板测试与provider-quota隔离窗口脚本，详见[完整账号报告](reports/2026-11-26-complete-account-names.md)。

## 2026-11-26 网络发起者名称与说明

复用本仓库 `apps/desktop-client/shared/network.ts` 的来源名称映射和 `renderer/network-panel.tsx` 的紧凑详情列表，将 executor 展示为 Dravion，并补充其 AI 执行与终端通道说明。底层来源、代理及进程环境注入沿用原 `electron/network-service.ts`，未新增依赖、外部源码或进程识别能力。

验证复用 `network-monitor.test.ts` 的真实 curl 子进程与注入代理环境，覆盖 executor 通道归属；扩展既有网络界面用例，并以真实 NetworkPanel 组件、原 CSS、Tailwind preflight 及合成连接检查中文说明和浅深色换行。隔离终端按设计不继承代理，首次测试路径不成立的证据保留；未改变该隔离规则。安装包回归继续使用原 `scripts/smoke-network-live.mjs`，导航前的可见状态与标签就绪等待复用 `smoke-right-panel.mjs`。实现与证据见[报告](reports/2026-11-26-network-initiator.md)。

## 2026-11-26 工作空间文件入口复用

本机检索 OpenMausBot 和仓内已登记实现后，复用 PanelTabs、ArtifactContent／ArtifactSourceCode、右侧工具栏、composer.workspace、宿主文件流和 sensitiveWorkspacePath。GitHub 查询未取得可核验的新实现，本轮未导入第三方源码或依赖。Muyu 用户截图仅作为右侧目录、中央文件标签的布局参考。

新增胶水负责把当前会话绑定解析为只读目录、分批展示文件和打开中央标签；工作空间仍由既有项目关联保存，上次会话使用宿主既有 UI 存储。验证复用 skillsFixture、原 HTTP 服务、Vitest 和 Electron smoke-window-lifecycle 隔离流程，见[工作空间文件报告](reports/2026-11-26-workspace-files.md)。

## 2026-11-26 会话标签操作复用

本轮先检索本机 OpenMausBot、仓内 PanelTabs、ConversationActions、SidebarPopoverMenu、SideChat、TerminalWorkspace、Workspace 账号绑定及 RelayDesktopTerminals。复用原菜单视觉、弹层定位和子菜单定位、任务 PATCH、剪贴板、线程投影和 SwiftTerm PTY；截图仅作为布局参考，未导入新的第三方源码或依赖。

Codex `fork --help` 和 Claude `--help` 在本机只读核对恢复分支参数；GitHub／官方搜索没有取得可用于新增复用的内容。本轮自己的胶水负责线程作用域、标签偏好、账号校验、参数化原生启动与测试，不复制 Codex／Claude 客户端实现。菜单与终端验证记录见[会话标签操作报告](reports/2026-11-26-conversation-tab-actions.md)。

## 2026-11-26 Claude Fast 开关与执行参数

按 Anthropic 官方 Claude Code Fast mode 文档的非交互调用协议接入，核对日期为 2026-11-26，来源为 `https://code.claude.com/docs/en/fast-mode` 及其 Markdown 版本。文档仅作参数、版本、计费和能力边界参考，没有复制 Anthropic 客户端源码或新增依赖；核对摘要保存于[官方参考记录](reports/assets/2026-11-26-claude-fast-mode/official-reference.json)。

界面复用仓内 ComposerEffortSlider、SourceModelMenu、OpenMausBot 的模型保存队列和无障碍菜单；宿主复用 role.patch、冻结调用、现有 Claude CLI 进程与状态通知。TypeScript 规则集中在 packages/contracts/src/claude-fast-mode.ts，Swift 使用原 RelayCore 模型、Codable 与调用结构。两个平台均显式传入 --settings 的 fastMode 布尔值，思考等级独立保存。

OpenMausBot 的 shared/wire.ts、shared/thread-model.ts 与 src/state/store.tsx 仅扩展可选协议和共用比较函数，原 Apache-2.0 许可及原始摘要保留，当前摘要进入已有补丁清单。离线浏览器验收复用本轮生图区的隔离 HTTP／SQLite 工具和既有 Claude CLI 夹具，不读取真实认证；实现、截图和限制见[交付报告](reports/2026-11-26-claude-fast-mode.md)。

## 2026-11-26 欢迎图标与输入区精简

复用本仓库欢迎页、BrandAvatar、OpenMausBot 的 Composer／ModelPicker 和 Dravion SourceModelMenu，移除欢迎品牌头像背景及输入框供应商铭牌，统一空白和已发送会话的输入区宽度，增加三行可编辑高度。沿用既有字号、主题、动画和保存路径，没有新增依赖、图标或外部源码。

OpenMausBot 仅修改 ModelPicker 的输入框触发按钮呈现，保留 Apache-2.0 许可、原始导入记录和非输入框的供应商显示，当前摘要更新于原 patch-manifest.json。实际窗口验证扩展已有 conversation-welcome 和 codex-layout 脚本，并复用 composer-motion；详情见[输入区优化报告](reports/2026-11-26-composer-layout-cleanup.md)。

## 2026-11-26 底部翻译工具栏与编辑高度

复用仓内 Composer 已有的 Claude 底部翻译入口，移除按执行器区分位置的 inlineTranslation 参数，让所有桌面会话共用权限旁的翻译开关；紧凑布局继续复用同一翻译组件。输入区高度沿用既有 CSS 与文本自动增长逻辑，没有新增依赖或外部源码。

Composer、ChatView 的修改登记到原 OpenMausBot 补丁清单，保留原 Apache-2.0 来源。实际窗口验证扩展既有 conversation-welcome 几何检查，继续使用 composer-motion 的翻译保存及发送测试，见[底部翻译工具栏报告](reports/2026-11-26-composer-translation-toolbar.md)。

## 2026-11-26 文件查看平铺与输入框高度

本轮检索本机 OpenMausBot 的文件及输入组件，继续复用仓内 ArtifactContent、ArtifactSourceCode、FileRail、WorkspaceFilePreview 与 Composer。Muyu 截图及用户指定 VS Code 仅作为排版参考，没有复制外部源码、引入编辑器依赖或改变文件读取权限。源码高亮继续复用已登记的 Shiki 和 CodeBlock；卡片边框与多层滚动统一从共享查看器样式中移除。

验证扩展现有工作空间文件、内容工作区及欢迎输入框脚本，共享真实几何检查辅助函数；已有 fixture 提供文件、模型回复和隔离数据。仅调整 Dravion 自有样式及生成文件正文类型标记，未修改第三方源码或许可。实现与证据见[本轮报告](reports/2026-11-26-file-editor-layout.md)。

同轮 Claude 头像按用户图二改为放射星标：`assets/brand/providers/claude-starburst.svg` 直接复用已登记 OpenMausBot `ProviderIcons.tsx` 的 ClaudeMark 路径和颜色，与既有模型菜单相同；品牌标志归属及本轮来源记录位于 providers/NOTICE.md，新增资源和更新说明的摘要写入原 source-manifest.json。没有下载或重绘另一版图标。实际验收发现源码复制直接调用受限网页接口，改为复用原 copyText 兼容路径，继续明确报告失败且不放宽浏览器权限。

后续提问交互复用已登记的 OpenMausBot `AskCard`、`AskChoices`、`AskReply` 和 `openThread`。结构化问题沿用 Relay 的 Codex 与 Claude 事件解析，回答接入现有工作区的分工、尝试及问题标识。文件确认继续经过 Electron 原生对话框和已有消息文件读取接口。[上游补丁记录](../third_party/openmausbot-ui/DRAVION-PATCHES.md) · [交付报告](reports/2026-11-26-file-editor-layout.md)

## 2026-11-27 Orca Code 工作台原型

本轮先检索本机 Orca／Monaco 实现，再核对 CodinGame 与 Microsoft 上游。直接依赖 `@codingame/monaco-vscode-api` 及配套 Workbench、Explorer、Working Copy、文件、搜索、主题、语言和对话服务，所有 Codingame 包固定为 40.1.0。实机检查后补齐 Explorer 与 Working Copy 官方包，分别提供真实目录树和脏文档状态。独立子包位于 `src/code-workbench/`，使用自身 `package-lock.json` 固定传递依赖；没有修改上游包，也没有复制微软发行版或私有扩展。

来源为 [CodinGame/monaco-vscode-api](https://github.com/CodinGame/monaco-vscode-api) 与 [Microsoft/VS Code](https://github.com/microsoft/vscode)，包声明为 MIT，归入 A 类。已从 GitHub 核对双方 LICENSE 原文及版权声明，保留来源文件 blob SHA；声明随工作台静态资源复制，见 `src/code-workbench/public/THIRD_PARTY_NOTICES.txt` 与[来源证据](reports/assets/2026-11-27-orca-code-workbench-prototype/sources.json)。依赖、构建产物、用户文件及数据库均不纳入源码导入。

Orca 胶水复用原 runtime 文件读写、搜索、文件观察器、磁盘内容签名、主机身份和窗口关闭协调器。新增内容仅负责隔离 iframe、版本化消息协议、项目绑定、条件保存、工作台入口和快捷键归属；没有新增 Agent 执行器或数据库服务。实现范围和尚未通过的真实窗口验收见[原型报告](reports/2026-11-27-orca-code-workbench-prototype.md)。

2026-11-27 的 Code 模式修正继续复用同一版本依赖，没有增加第三方源码。文件夹入口复用 Orca 的系统目录选择器、仓库登记和工作树目录；顶栏复用 `TitlebarLeftControls` 与共享产品名称；刷新和菜单入口调用上游 TextFileService、CommandsRegistry 与 OpenFolderWorkspaceSupportContext。未修改依赖目录，来源和 MIT 声明沿用本节记录。[修正报告](reports/2026-11-27-code-mode-refinement.md)

<a id="network-muyu-design-20261129"></a>

## 2026-11-29 Muyu 网络追踪与代理设置参考

用户指定参考本机 Muyu 1:1 设计网络追踪。本轮通过原生窗口查看 Muyu 2.0.6 的连接详情及网络设置，辅以只读查看安装包中四张合成网络夹具图片；参考 ASAR SHA256 为 `d712c17dcc527ae01557957d998305a22323d2b304aa36184a67256775fcfc8d`。Muyu 仍归 E 类私有行为参考，原始临时夹具在观察后删除，没有私有代码或素材导入产品，也没有保存实际账号、聊天或流量值。

设计原型复用仓内 Geist 字体和 Tavro 标识，颜色角色与现行主题变量一致，验证方式参考仓内先前的 Code 方案验收并使用既有 Playwright；没有新依赖或外部代码导入。本轮只交付方案、离线原型和证据，不改变现有网络服务。[方案](reports/2026-11-29-network-muyu-design.md) · [参考范围](reports/assets/2026-11-29-network-muyu-design/reference-observations.json)

## 2026-11-30 厂商模型菜单与思考等级

复用 Orca 原有 Codex app-server 执行选项、CC Switch 型号目录、会话设置保存、Command／Popover／Radix Slider 与 Fast/serviceTier 路径。DeepSeek、Z.ai、Qwen、Kimi、Mistral 图标复用本机 Dravion-oss 的 `Sources/Relay/APIUse/Resources` 资产，并保留 MIT 声明，见 `resources/licenses/model-provider-icons/`。用户提供的滑动器源码用于交互参考；因 canvas 和 motion 配套模块缺失，以仓内 Slider 和局部 CSS 适配，无新增依赖。[报告](reports/2026-11-30-provider-effort-picker.md)

## 2026-12-01 官方默认型号目录

本轮复用仓内 CC Switch 的有界 HTTP 读取、现有主进程网络客户端、Popover／Command 与会话路由保存。未引入新依赖或执行远端代码；仅解析各家公开发布的模型 ID、标签、思考等级及弃用信息，运行时没有向目录服务发送执行供应商凭据。

OpenAI 从官方 `openai/codex` 的 `codex-rs/models-manager/models.json` 读取；Claude 从 `anthropics/anthropic-sdk-typescript` 的 `Model` 类型和 `DEPRECATED_MODELS` 读取；Gemini 从 `google-gemini/gemini-cli` 的 `VALID_GEMINI_MODELS` 读取。三者使用 GitHub Contents API 的公开响应，按当前官方声明解析，不复制官方客户端实现。

DeepSeek、智谱、Kimi、MiniMax、Qwen 使用各自官方机器可读文档中的型号表、Chat API schema 或推荐型号段。完整 URL、读取日期、响应摘要和抽取结果见 [真实来源回执](reports/assets/2026-12-01-subscription-model-catalog/live-brand-catalogs.json)；文档正文不随产品分发。默认目录不等同于任何账号或网关授权列表，边界见 [交付报告](reports/2026-12-01-subscription-model-catalog.md)。

### 2026-12-01 目录缓存与 xAI

本轮先复用仓内 `AtomicSnapshotWriter`、主进程 HTTP 客户端与 React 外部状态订阅，未引入新的文件写入器、调度引擎或依赖。HTTP 校验使用来源返回的 ETag／Last-Modified；不支持校验标识的文档按内容比较，已有型号保持可用。

xAI 来源为官方 `xai-org/xai-sdk-ts` 的 `src/models.ts`，经 GitHub Contents API 读取。生成脚本说明它来自 `docs.x.ai/developers/models.md`，本次快照标注 2026-11-24，读取时有 9 个语言型号。只解析 `KnownModelId` 字符串声明，不执行或分发远端实现；图片与视频类型不进入聊天目录。[来源、生成脚本摘要和读取证据](reports/assets/2026-12-01-model-catalog-stability/official-source-discovery.json)

Mistral 的官方 API／Vibe 目录未核实存在完整无凭据来源，SDK 示例要求认证。Vibe 的两个默认型号只是客户端子集，未冒充完整目录加入菜单；保持明确的未接入说明和手工输入。该边界及实际构建验证见[本轮报告](reports/2026-12-01-model-catalog-stability.md)。

同日针对重启仍显示加载页的反馈，复用上述生产解析器生成 9 个品牌共 84 个型号的初始数据，附带官方 URL、抓取时间及原始响应 SHA-256。数据快照位于 `src/shared/cc-switch/cc-switch-official-catalog-snapshot.generated.json`，刷新入口为 `config/scripts/cc-switch/refresh-official-catalog-snapshot.mjs`；仅包含型号事实及能力元数据，不分发文档正文或官方 SDK 实现。初始快照只补充空目录，现有有效本机目录优先。[生成回执](reports/assets/2026-12-01-model-catalog-stability/bundled-official-sources.json)

### 2026-12-01 Antigravity 官方 CLI 额度

先查本机既有额度服务和 `/Users/dragonfly/codeproject/api-use`。参考 Pulse 的 `Sources/Pulse/Providers/AntigravityCLIUsage.swift`、`AntigravityUsageService.swift` 与 `Tests/PulseTests/Fixtures/antigravity-cli-usage.json`，来源仓库为 `cDragonFly69/DragonFly-API-use`，固定提交 `0a66c2e9893e2d538ecb148705fd8bc13deb02b9`。其 Apache-2.0 许可证与 qunqin24（2026）归属保留在 [LICENSE](../resources/licenses/pulse/LICENSE) 和 [NOTICE](../resources/licenses/pulse/NOTICE)。

迁为 TypeScript 官方响应校验和分组额度转换，接入 Tavro 现有进程执行、账号切换、队列及退避。版本检查确保旧 CLI 不会把 `/usage` 当生成提示；真实返回、合成解析及 UI 证据分开记录。没有导入上游应用、账号库或调度器。[交付报告](reports/2026-12-01-antigravity-quota-catalog.md)

2026-12-12 将既有额度响应契约迁入 `native/tavro-rust/crates/tavro-usage/src/antigravity_quota.rs`，沿用上述版权和许可证，无新增第三方源码。账号调度继续使用 Tavro 现有服务。

### 2026-12-02 官方彩色品牌图标

聊天模型选择器的左侧品牌栏与提供商下拉菜单需要展示各厂商官方彩色图标。复用 `@lobehub/icons-static-svg@1.107.0`（MIT 许可证，来源 `https://unpkg.com/@lobehub/icons-static-svg@1.107.0/icons/`）中的 SVG：`deepseek-color.svg`、`qwen-color.svg`、`kimi-color.svg`、`zhipu-color.svg`、`mistral-color.svg` 拷贝至 `src/renderer/src/assets/connector-brands/`，`anthropic` 与 `xai` 的官方标志路径内联至 `NativeChatModelIcon.tsx`，Google 彩色标志直接复用仓内既有 `google.svg`。

### 2026-12-02 复用 T3 Code 提供方状态分类

模型选择器的提供商下拉列表复用 `pingdotgg/t3code`（固定提交 `34846ca8d66b90e6da7323c447e24c2631e50cf9`，MIT 许可证，[许可证](../resources/licenses/t3-code/LICENSE)）的 `apps/web/src/components/settings/providerStatus.ts` 中的状态分级与圆点样式（`PROVIDER_STATUS_STYLES`、`ProviderStatusKey`），移植至 `src/renderer/src/components/native-chat/session/options/controls/t3-provider-status.ts`，用于区分已就绪、未登录、未识别与不可用的账号和 API 来源。左侧品牌栏改为仅按已登录账号与已配置的 API 提供商动态出现，不再硬编码展示全部未接入厂商。

### 2026-12-02 复用 T3 Code 用量弹窗、配额限制与智能体提供方界面

在 `pingdotgg/t3code` 固定提交 `34846ca8d66b90e6da7323c447e24c2631e50cf9`（MIT 许可证，[许可证](../resources/licenses/t3-code/LICENSE)）基础上，继续移植并接入以下源码与 UI：

- `packages/shared/src/usageLimits.ts` 与 `apps/web/src/components/usage/UsageLimits.tsx`：移植配额剩余率与时间窗口均匀消耗进度算法（`remainingPercent`、`elapsedShare`、`paceRemainingPercent`、`paceOf`）及带配速刻度的进度条组件至 [usage-limits.ts](../src/renderer/src/components/stats/t3-code/usage-limits.ts) 和 [UsageLimitsPanel.tsx](../src/renderer/src/components/stats/t3-code/UsageLimitsPanel.tsx)。
- `apps/web/src/components/usage/UsagePage.tsx`：移植顶部面包屑筛选（用量 / 范围 / 提供方）、时间窗切换与 `费用 | token | 限制` 分段弹窗外壳至 [T3UsageModal.tsx](../src/renderer/src/components/stats/t3-code/T3UsageModal.tsx)，并挂接到主界面底栏、左侧 App Rail 及配额浮层。
- `apps/web/src/components/settings/ProviderSettingsPanel.tsx`、`ProviderInstanceCard.tsx` 与 `providerStatus.ts`：移植双栏主从式「智能体提供方」面板与状态圆点分类至 [T3AgentProvidersPanel.tsx](../src/renderer/src/components/settings/accounts/t3-providers/T3AgentProvidersPanel.tsx) 和 [provider-status.ts](../src/renderer/src/components/settings/accounts/t3-providers/provider-status.ts)，接入 Tavro 既有 CLI 检测、实时配额与 CC Switch 来源管理。交付记录见 [交付报告](reports/2026-12-02-composer-buttons-t3-usage-providers-folders.md)。
  <a id="performance-optimization-20261204"></a>

## 2026-12-04 性能实施复用记录

本轮延续 R97 和上一轮性能调查，复用仓内 Orca MIT 的 BoundedMap、既有用量聚合／provider lifecycle／worker transport、修订索引、空回合折叠结果、Code iframe 消息归属校验、生产 fixture 和 Electron 隔离诊断。没有导入新的外部算法、运行依赖、GPL／AGPL 片段或用户数据。

新增 `usage-snapshot-cache.ts`、`usage-scan-projection.ts`／`usage-scan-projection-encode.ts`、`usage-daily-event-rollup.ts`、`code-workbench-observer-lifecycle.ts` 和 `observe-owned-code-frame.ts` 均扩展既有边界；代码与来源关系、限制和可复现实验见[报告](reports/2026-12-04-performance-optimization.md)。基准前版本和依赖按事前 SHA256 验证后保存为文本，清单位于 [baseline-source-manifest.json](reports/assets/2026-12-04-performance-optimization/baseline-source-manifest.json)。

Code 自动释放审计读取本机固定 code-server 4.146.0／VS Code 1.146.0 运行包及上游生命周期／调试服务公开接口，仅作可行性证据，没有拷入或修改其压缩 runtime；[审计](reports/assets/2026-12-04-performance-optimization/code-mode/runtime-audit.json)记录包哈希、精确能力与未启用原因。Grok Build 外部资料沿用上一轮登记，不将 Rust CLI/TUI 源码作为桌面重构来源。

### 2026-12-05 复用 Pulse 双层圆环额度指示器

参考本机 `~/codeproject/api-use/Sources/Pulse/Panel/UsageRingView.swift`（Pulse，Copyright (c) 2026 qunqin24，Apache-2.0 许可证）的双层同心圆环几何比例、外环主限额 / 内环次限额分层与耗尽满红环规则，以 React + SVG 移植至 `src/renderer/src/components/status-bar/usage/ProviderQuotaRing.tsx` 与 `src/renderer/src/components/status-bar/usage/ProviderQuotaRingRail.tsx`，并挂载于左侧栏与经典侧边栏的设置图标上方。

### 2026-12-06 后端部署入口复用

账号镜像复用仓内 `cloud/apps/relay/Dockerfile`、`cloud/apps/push/Dockerfile` 的固定 Node 镜像、冻结 pnpm 安装、普通用户运行及移除包管理器约定；沿用 `cloud/apps/auth/` 的 WorkOS、Hono、SQLite 与云令牌实现。根 MIT 许可证随新镜像保留，依赖许可证随生产 node_modules 保留。没有引入新 npm 依赖或复制外部应用源码。

部署配置检索了本机 `OpenMausBot/relay/deploy/` 的 Compose/Caddy 方式，并检索 Hono 官方 `honojs/node-server` 的 `server.close` 使用方式（检索版本 `3c196345fe048ee219a4ff05ea616488858fbdfb`）。只参考配置与关闭行为；Tavro 的持久卷、预检、真实服务冒烟和有界停止以现有账号模块为实现基础，不导入上述项目的业务逻辑、配置、凭据或数据库。

### 2026-12-07 账号部署脚本复用

用户指定的本机 `~/codeproject/pipinew1` 实际指向 `Kernex/plugins/project/PipiMeow/application`。核对其 `scripts/03-publish-from-local.sh`、`scripts/04-deploy-release-on-target.sh` 与 `scripts/lib/deploy-release.py`（Kernex HEAD `66b4ca9a46fd07a7a59fd23eba1afdd0b27f1b6d`，工作区现状）；仅参考交互填写、分阶段预检、部署后验收和保留数据的流程，没有复制其脚本代码、AGPL 根许可证下的实现、目标主机、环境配置或凭据。

实现直接扩展 Tavro 仓内 MIT 的 `cloud/deploy/auth/compose.yaml`、`Caddyfile`、Auth Dockerfile、服务端 `deployment.mjs`/`check-deployment.mjs` 和容器冒烟流程。Caddy 使用已有验收记录中的固定镜像摘要，未新增运行依赖。GitHub 检索 `docker/awesome-compose` 的部署脚本未返回适合本项目的代码，未导入外部实现。具体入口、验证范围与限制见[交付报告](reports/2026-12-07-auth-deploy-script.md)。

同日清理增量继续复用上述私有状态、原子写入和进程锁。检索仓内 `config/scripts/performance/fleet-gate/fleet-gate-builds.mjs` 的保留策略及 pipinew 的清理流程，只参考归属标记、成功后清理和在用保护，不复制 AGPL 代码。GitHub 核对 `docker/buildx` 的 `docs/reference/buildx_rm.md` 与 `commands/rm.go`（检索提交 `c50d72e5c7474323ce579173263956fafa6921de`），沿用官方 `docker-container` 临时构建器及删除缓存行为，没有导入外部实现。[清理验证报告](reports/2026-12-07-auth-deploy-cleanup.md)

### 2026-12-06 Google 登录账号头像内部复用

复用 Tavro 现有 `src/main/antigravity/google-userinfo-identity.ts`、原生账号服务与加密账号库，以及 `src/shared/tavro-profiles/profile-avatar-url.ts`、`TavroProfileAvatar` 和 component-fixtures 验证设施。基于 `tavro-main` 当前工作区扩展可选头像元数据与按需补充资料，未建立第二套 OAuth 登录或账号存储。改动前后差异与文件哈希保存在[本轮证据](reports/2026-12-06-google-account-avatar.md#4-证据)，沿用仓库已有许可证和归属。

协议参考核对 Google OpenID Connect 的 `picture` 字段及官方 `google-gemini/gemini-cli` 的 OAuth userinfo 使用方式，仅作资料参考，未复制外部源码、图片或新增依赖。截图头像是本地合成 SVG；真实账号验证只保存脱敏结果，不导入凭据、完整头像地址或用户图片。

同日按用户要求恢复额度外圈品牌显示，直接复用 `src/renderer/src/components/status-bar/usage/provider-usage-panel.tsx` 的 `ProviderIcon`，保留原有 Gemini 与 OpenAI 素材，删除圆环接收账号头像的路径。悬浮验证扩展既有 fixture，未新增外部素材、源码或依赖。[显示调整报告](reports/2026-12-06-quota-provider-icons.md)

### 2026-12-08 额度环弹层二级导航

直接复用本仓库的 `provider-quota-card-groups`、额度账号投影、倒计时、头像与品牌图标，账号操作沿用 `ProviderQuotaRingRail` 的现有回调。紧凑额度行替换旧 `ProviderQuotaMetricsGrid`，界面使用仓内 Tabs、Select、Button、Popover，并为已确认设计增加显式可选变体，默认外观不变。未导入外部源码、素材或依赖。

参考仅为用户提供的截图和已确认额度环草图；验证使用现有 component-fixtures 与 Playwright，数据和邮箱均为合成样例。实现差异、截图和可复查脚本见[交付报告](reports/2026-12-08-quota-ring-popover.md)。

### 2026-12-08 知识读取快照与兼容验证

生产修复复用 `native/tavro-rust/crates/tavro-knowledge/src/store.rs` 的搜索读事务与显式回滚，不新增存储或依赖。验证延续本仓库 RUST-02 的知识对照脚本和真实 SQLite authorizer 用法；旧生产基线固定为 Git `972794430564d141f0a714001d9f06db35613d0b`，12 份实际打包源码与 SHA-256 随[报告](reports/2026-12-08-knowledge-snapshot-compatibility.md)保存。沿用 crate 的 Apache-2.0 许可证和既有 NOTICE，没有导入新的外部项目、凭据、用户数据或数据库。

### 2026-12-13 复用 T3 Code 设置弹窗外壳与全局字体栈

从 GitHub 拉取最新 `pingdotgg/t3code@6d4264cdb8f3f19e0e4ca8f1b53cfffc1d3fb53e`（MIT 许可证，Copyright 2026 T3 Tools Inc.，许可证保留在 [LICENSE](../resources/licenses/t3-code/LICENSE)），参考并移植以下样式与交互布局至 Tavro：

- `apps/web/src/index.css`（`--font-sans`、`--font-mono`）：将 Tavro 全局默认字体栈与字距（[main.css](../src/renderer/src/assets/main.css)、[app-font-family.ts](../src/renderer/src/app-shell/appearance/app-font-family.ts)）对齐为系统优先的无衬线栈 `-apple-system, BlinkMacSystemFont, 'Inter Variable', 'Segoe UI', system-ui, sans-serif` 与 `letter-spacing: normal`。
- `apps/web/src/components/AppRouteModal.tsx`、`apps/web/src/routes/_chat.settings.tsx`、`SettingsSidebarNav.tsx`、`SettingsGroup.tsx`、`settingsLayout.tsx`：将 Tavro 设置页外壳重构为居中浮层弹窗（模糊背景遮罩、点击外部关闭、保持底层工作区不卸载）、`w-60` 紧凑侧边栏（顶部内嵌搜索框与快捷键提示、去大写追踪分组标题）、面包屑顶栏及轻量圆角分组卡片。交付记录见[报告](reports/2026-12-13-t3code-settings-modal-and-typography.md)。

### 2026-12-14 T3 Code 模型与供应商选择器

参考 [pingdotgg/t3code 的 chat 组件](https://github.com/pingdotgg/t3code/tree/6d4264cdb8f3f19e0e4ca8f1b53cfffc1d3fb53e/apps/web/src/components/chat) 中 ModelListRow、ComposerControl、ComposerModelEffort 的字号、字重与字距。布局与滑动器沿用 Tavro。保持原 [MIT 许可](../resources/licenses/t3-code/LICENSE)，Copyright 2026 T3 Tools Inc. 见[组件验证](reports/2026-12-14-t3-picker.md)。

### 2026-12-15 T3 Code 排版令牌与图标默认描边补充

继续沿用 `pingdotgg/t3code@6d4264cdb8f3f19e0e4ca8f1b53cfffc1d3fb53e`（MIT，Copyright 2026 T3 Tools Inc.，许可证保留在 [LICENSE](../resources/licenses/t3-code/LICENSE)）。核对 `apps/web/src/index.css` 后，把其 `--text-4xs`（8px / 行高 1）与 `--text-5xs`（7px / 行高 1）字号阶梯、`:where(svg.lucide[stroke-width="2"]) { stroke-width: 1.75; }` 默认图标描边规则移植至 [main.css](../src/renderer/src/assets/main.css)，并在 [class-names.ts](../src/renderer/src/lib/class-names.ts) 注册新字号。核对中同时确认既有全局 sans/mono 字体栈、`letter-spacing: normal` 与 `antialiased` 已与上游一致。Claude.app 默认窗口 1200×800 仅从本机安装包只读观察，未复制其任何源码。交付记录见[报告](reports/2026-12-15-window-size-and-t3code-typography.md)。

### 2026-12-15 OpenIDEA 源码替代 TCode 模式

从 GitHub 拉取 [l0ng-ai/openidea](https://github.com/l0ng-ai/openidea) 提交 `f8e74a247bd29f74810b8e9efe436a04b23ab167`（Apache License 2.0，许可证见 [LICENSE](../src/renderer/src/vendor/openidea/LICENSE)，Copyright 2026 OpenIDEA contributors）。核对上游根许可证与 NOTICE，不含 AGPL/GPL 代码；上游 NOTICE 与 THIRD_PARTY_LICENSES 原样保留在 `src/renderer/src/vendor/openidea/`，并在 NOTICE 末尾追加 Tavro 修改说明。

实际复用并修改的文件位于 `src/renderer/src/vendor/openidea/`，修改文件顶部均带 `OpenIDEA (Apache-2.0), modified for Tavro` 标记：

- `src/editor/core/cm/setup.ts`、`caretRow.ts`、`gutterDrag.ts`、`horizontalScrollHold.ts`、`selectionMatches.ts`、`src/editor/core/model/tabs.ts`、`tabTitles.ts`：CodeMirror 扩展组合、缩进检测、行号拖选、横向滚动保持、选区匹配、标签页状态机与重名标签目录提示，精简掉 Tavro 不用的 IDE 平台能力并接入 Tavro 主题变量。
- `src/ui/Tree.tsx`、`match.ts`、`src/workbench/EditorArea.tsx`：目录树虚拟滚动、键盘模型与模糊匹配，以及空编辑器快捷键引导，替换为 Tavro 组件与设计 token。

渲染层新增 CodeMirror 依赖 `@codemirror/autocomplete`、`commands`、`language`、`language-data`、`search`、`state`、`view` 与 `@lezer/highlight`（均为 MIT，版本固定于 `package.json` / `pnpm-lock.yaml`），替代被移除的 `src/code-workbench/` 独立子包与基于 code-server iframe 的旧 TCode 视图；旧 code-server 主进程后端暂留但不再由渲染层启动。交付与验证记录见[报告](reports/2026-12-15-tcode-openidea-integration.md)。

## 2026-12-18 思考图标静态样张

仅在文档截图中展示 Phosphor、Lucide 和 Tabler 的图标，未引入运行时依赖。见[逐项源文件与修改说明](reports/2026-12-18-thinking-icons.md)及[许可原文](reports/assets/2026-12-18-thinking-icons/LICENSES.txt)。

## 2026-12-18 Claude 与 Codex 思考动效

Claude 的内联 SVG 与 CSS 参考 [Circle Loaders 的 Orbit](https://circleloaders.dominikakissi.com/)，页面结构化数据标注 CC0 1.0。保留三条轨道的角度、压缩比、反向补偿与周期，针对小尺寸加粗，使用主题前景色。

2026-12-29 起改为全部 24 个 Circle Loaders，几何与动画参数取自原稿，仅去掉轨迹线、外框和底色，扫描线的出发时间另作调整。见[交付报告](reports/2026-12-29-circle-loaders-bare.md)。

Codex 使用 [Thinking Orbs](https://www.thinkingorbs.com/) 的官方 [orb.json](https://www.thinkingorbs.com/r/orb.json) SVG 移植实现（`thinking-orbs-engine.ts`、`ThinkingOrb.tsx`，覆盖全部 9 种状态与 23 种外观，并在离屏/隐藏窗口时暂停 `requestAnimationFrame`）。保留 [MIT 许可和署名](reports/assets/2026-12-18-agent-orbs/Thinking-Orbs-LICENSE.txt)。

## 2026-12-18 T3 Code 正文层级与行内文件芯片风格

继续复用已登记的 T3 Code `92101d640217c40f0f7f32e76836700deb173ac5`（MIT）中 `apps/web/src/index.css` 的 `.chat-markdown` 标题/正文/行内代码规则，以及 `ContextChip.tsx`、`MarkdownFileLink.tsx`、`PierreEntryIcon.tsx` 的行内文件芯片视觉规范，结合仓内既有 `FileLanguageIcon` 扩展至全部 Agent；原 MIT 许可保留在 `resources/licenses/t3-code/LICENSE`，未新增依赖。见[交付报告](reports/2026-12-18-t3-markdown-and-worklog-plan-b.md)。

2026-12-21，侧栏 Codex 图标来自本机 OpenAI ChatGPT 26.1215.41732 的 Contents/Resources/icon-codex-light.png 和 icon-codex-dark-color.png。使用 macOS sips 缩放至 64 像素用于本地构建，品牌权利归 OpenAI，未核实再分发授权。
