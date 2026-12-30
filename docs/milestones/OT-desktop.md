# OT　Orca 原生桌面与指定能力迁入

## 2026-12-29 极简顶栏与侧栏

对应 [R97](../requirements.md)。聊天工具和 Bot 返回入口并入顶栏，保留多标签模式。见[双主题截图与验证记录](../reports/2026-12-29-simplify-chrome.md)。

## 2026-12-29 极简顶栏与会话行操作

对应 [R97](../requirements.md)。默认显示活动标签和切换菜单，外观设置可恢复标签栏。单会话与多会话行共用分支、菜单和固定入口，按目标分别移除工作区或关闭标签。见[交互验证与明暗截图](../reports/2026-12-29-kettu-topbar-sidebar-polish.md)。

## 2026-12-29 Claude 出口跳变与稳定恢复

对应 [R97](../requirements.md)。完成出口跳变截断、稳定复测、手动恢复和环境体检轨迹。见[验证报告](../reports/2026-12-29-claude-jump-hard-cut.md)。

## 2026-12-29 Claude 联网防护与账号代理

对应 [R97](../requirements.md)。新增官方客户端、终端设置和系统时间检查，支持按账号指定代理、机房 IP 拦截和同 IP 切换提醒。实机操作与测试边界见[验证报告](../reports/2026-12-29-claude-stability-p1.md)。

## 2026-12-29 Claude 跨国广播出口

对应 [R97](../requirements.md)。同一 IP 的国家标注变化不再触发地区跳变，DNS 校验保留受限地区及无关国家拦截。见[回归报告](../reports/2026-12-29-claude-broadcast-egress.md)。

## 2026-12-29 右侧栏标签与实时网络波形

对应 [R97](../requirements.md)。顶栏按宽度保留图标与文字，网络面板用共享动画帧滚动可见行。隐藏 Electron 中实测连续 120 帧均向左移动，明暗主题、窄栏与文件视图见[实机验证报告](../reports/2026-12-29-muyu-right-sidebar-network.md)。

## 2026-12-29 右侧底栏日期与时区

对应 [R97](../requirements.md)。底栏按所选时区显示年月日，随可用宽度收起偏移、年份和月日。已在隐藏 Electron 中验证两种主题、拖拽和跨日切换，见[验证报告](../reports/2026-12-29-statusbar-clock-date.md)。

## 2026-12-28 手动与自动压缩的回合显示（#328）

对应 [R97](../requirements.md)。聊天记录与 Bot 群聊共用压缩回合判定。空回复完成后只留压缩分隔，正文、工作结果和失败信息仍可查看。专项和四视图冒烟通过，隐藏 Electron 在五个智能体下验证了两种主题。扩展测试与仓库门禁未全绿，详见[验证记录](../reports/2026-12-28-compact-silent-ui.md)。

## 2026-12-28 Bot 主会话输入量治理

对应 [R97](../requirements.md) 和 [BUG-119](../bug-checklist.md)。主会话按水位压缩，重开复用静态指令与提醒回执，兼容邮件合并投递，记忆整理限制失败重试。实测口径与验证边界见[完成报告](../reports/2026-12-28-bot-token-budget.md)。

<a id="wave70"></a>

## 2026-12-28 1.4.250 聊天、侧栏和文件面板合入与安装

对应 [R97](../requirements.md) 和 [BUG-114 至 BUG-116](../bug-checklist.md)。从 `047ee6d7a` 依次合入 `e4b64972a`、`4f9319d84`、`51d2e9698`、`d97936391`、`a5e4f5f00`。加固提交 `26b733c1a`，构建提交 `92d564480`。两种语言的变更值逐项核对一致，运行时英文目录同步后仍为 3223 项。

Node 24.24.0、pnpm 12.18.0，设置 `TAVRO_BACKGROUND_LAUNCH=1`。以下命令在仓库根目录执行，测试清单及结果见[验证摘录](../reports/assets/2026-12-28-wave70-chat-sidebar-files/verification.txt)。增量门禁有 14 项失败，未绕过或调整检查规则，详见[本轮报告](../reports/2026-12-28-wave70-chat-sidebar-files.md)。

```sh
export TAVRO_BACKGROUND_LAUNCH=1 DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
timeout 900 pnpm run sync:localization-runtime-catalog
files=$(git diff --diff-filter=ACMR --name-only 047ee6d7a 92d564480 | grep -E '\.(tsx?|m?js|cjs|css|json)$')
printf '%s\n' "$files" | xargs timeout 900 pnpm exec oxlint --deny-warnings --format=json
printf '%s\n' "$files" | xargs timeout 900 pnpm exec oxfmt --check
printf '%s\n' "$files" | grep -E '\.test\.tsx?$' | grep -v workbench-render-smoke | xargs timeout 60 pnpm test structured-agent-session-prewarm.test.ts use-native-chat-composer-prewarm.test.tsx NativeChatSessionOptionPickers.native-sync.test.tsx --maxWorkers=2
timeout 900 pnpm tc:node
timeout 900 pnpm tc:web
timeout 900 pnpm check:changed --base=047ee6d7a --maxWorkers=2
timeout 60 pnpm test workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
timeout 900 pnpm run build:mac --arm64
codesign --verify --deep --strict dist/mac-arm64/Tavro.app
timeout 60 pnpm test workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
codesign --verify --deep --strict /Applications/Tavro.app
```

84 个文件静态检查无诊断，97 个文件格式通过。Node 与 Web 类型检查通过，定向 126 项通过，构建前后各 4 项通过。安装版本 `1.4.250-local.1798420289647.92d564480219`，arm64，深度签名通过。安装包内 `app.asar` SHA-256 为 `1f6cfa308b9a6e76214546d5e67cd1ef2d81cd22022442d54452f23d9c56e519`。

## 2026-12-28 项目新建会话与空白草稿切换工具

对应 [R97](../requirements.md)。项目铅笔和新建快捷键直接打开原生会话，右键与更多菜单保留指定工具和隔离工作树。空白草稿切换工具时沿用原标签和会话，已有对话继续使用历史保护路径。见[交互截图与验证记录](../reports/2026-12-28-direct-new-chat.md)。

## 2026-12-27 左下角额度环按会话收放

对应 [R97](../requirements.md) 和 [BUG-116](../bug-checklist.md)。Bot 与首页保留多环，普通聊天和终端只显示当前智能体，弹窗保留完整账号列表。Node 24.24.0、pnpm 12.18.0 下，5 个文件共 51 项通过，含四视图冒烟 4/4。Web 和 Node 类型检查、改动源码静态检查与 Electron 构建通过。

Electron 在 1440×900 视口、300px 侧栏实测 Bot 群聊 4 环、Codex 1 环，5 个样本均为 24px 外环和 14px 图标，横纵中心偏移均为 0px。复核命令与截图见[验证报告](../reports/2026-12-27-sidebar-rings-context.md)。

<a id="avatar-menu-merge"></a>

## 2026-12-28 侧栏账号与设置统一入口

对应 [R97](../requirements.md)。头像菜单接管原齿轮的六项操作，保留独立额度环和按需出现的更新状态。账号选择器直接读取已连接的云端资料，菜单和底栏共用同一份身份与更新数据。见[报告与三张截图](../reports/2026-12-28-avatar-menu-merge.md)。

Node 24.24.0、pnpm 12.18.0 下，六个组件测试文件通过 54 项，耗时 4.21 秒。工作台冒烟通过 4 项，耗时 4.95 秒，覆盖 Bot 首页、文件夹、普通项目和代码视图。浅深主题共 18 组底栏布局、6 组账号显示和 6 组更新中心检查通过。

`pnpm tc:web`、`pnpm tc:node`、`oxlint --deny-warnings` 和 `oxfmt --check` 通过。另跑 `pnpm check:changed --base=HEAD` 时，仓库的外链、定时器、三项翻译、测试收集、导入边界和 React Compiler 检查仍报错。例如 `scripts/install-macos-app-safely.test.mjs` 没有测试运行器，`chatTranslation.confirmRemove` 缺少英文翻译。这些问题不涉及本次菜单修改。

使用 `VITE_EXPOSE_STORE=true pnpm build:electron-vite` 生成测试构建，通过 `--user-data-dir` 指定临时目录，开发版路径设为同一目录，传入 `--password-store=basic --use-mock-keychain`。启动后核验子进程 HOME 未变、窗口不可见、实际用户数据目录与指定路径一致。

Playwright 在 1180 × 760 像素视口点击头像，登录菜单为 288 × 410.5 像素，未登录为 288 × 312 像素。两种状态下按钮均未裁切，滚动高度差和底栏横向溢出均为 0 像素。实点宠物开关后设置先关闭再开启，Electron 输入事件 `⌘,` 打开设置。页面异常、错误边界和 React #185 均为 0 次。

## 2026-12-28 右侧文件面板

对应 [R97](../requirements.md)。右侧文件树采用内嵌搜索切换、彩色图标与文件夹状态点。文件面板测试 24 项、工作台四视图 4 项通过，Electron 实测行高 28 像素、两种主题均无页面异常。命令、截图与验证范围见[交付报告](../reports/2026-12-28-kettu-files-tree.md)。

## 2026-12-22 侧栏额度微环

对应 [R97](../requirements.md)。品牌微环替换底部额度胶囊，速览与切号面板跟随目标供应商置顶。见[验证结果与明暗截图](../reports/2026-12-22-sidebar-footer-plan-b-micro-rings.md)。

## 2026-12-22 Shield 三期完成记录

对应 [R97](../requirements.md)。极限隔离接入本地 Linux 容器、受管代理和运行时探测，后端停机时阻止启动。真机运行验收范围见[交付报告](../reports/2026-12-22-tavro-shield-phase3-vm-isolation.md)。

## 2026-12-21 聊天阅读与左侧栏

对应 [R97](../requirements.md)。统一正文文件链接，调整段落、滚动遮罩、回底入口、输入卡片与左侧栏配色。详见[交付报告](../reports/2026-12-21-t3code-typography-file-links-and-palette.md)。

## 2026-12-16 工作日志与经典时间线

对应 [R97](../requirements.md)。按本次要求更新原生聊天的活动呈现，Antigravity 恢复 Wave 4 折叠条与星光，其余 Agent 使用 T3 工作日志，取代下方历史记录中的 Canvas 动画。见[报告与证据](../reports/2026-12-16-timeline-t3code-orca-and-antigravity-classic.md)。

## 2026-12-16 顶栏、子会话和聊天提及

对应 [R97](../requirements.md)。模式切换移入第一行，返回区固定宽度，工具文件使用低对比底色，输入与消息共用提供商品牌芯片。见[明暗对照与复核命令](../reports/2026-12-16-ui-chrome-and-worker-mention-polish.md)。

Node 24.24.0、pnpm 12.18.0 下，Vitest 9 个文件共 35 项通过，Web 类型检查和改动文件格式、静态检查通过。Chromium 生成 8 张截图，验证 24px 点击区、窗口拖动排除区、40px 子会话顶栏和 Worker 链接样式。

## 2026-12-16 会话思考动画

对应 [R97](../requirements.md)。普通与 Bot 会话按模型显示四种 Canvas 动画，后台、离屏及减少动态效果时取消帧请求。见[实测与截图](../reports/2026-12-16-xhs-120fps-ai-thinking-animations.md)。

<a id="network-sidebar-20261216"></a>

## 2026-12-16 网络面板宽度与停靠状态栏

对应 [R97](../requirements.md)。网络页初始宽度为 300 至 360 像素，手动拖拽独立于其他标签。无头组件实测最小宽度下四个常用入口仍靠左可见，右键显隐正常。见[报告与截图](../reports/2026-12-16-network-pane-width-and-statusbar-align.md)。

<a id="codex-provider-label-20261215"></a>

## 2026-12-15 Codex API 会话的提供商副标题

对应 [R97](../requirements.md) 和 [BUG-025](../bug-checklist.md)。原生 Codex 身份为 `api-key`、托管订阅与 API 均为当前项时，原版 Rust 返回 `account:managed` 和 `owner@example.test`。修复后同一输入返回 `xsj-1000`，没有 `accountId`。官方账号继续显示邮箱。

执行 [报告中的复核命令](../reports/2026-12-15-fix-api-provider-shows-account-email.md) 后，Vitest 8 个文件共 38 项通过（13.00 秒），Rust 有效路由单测 3 项通过。Web 和 Node 类型检查均退出 0。验证仅用隔离工作区的二进制与合成身份，未打包或安装。

<a id="runtime-memory-20261215"></a>

## 2026-12-15 长聊天与空闲会话内存优化

追溯 [R97](../requirements.md#r97-quota-continuation-performance-20261204)。增量折叠用不可变树替代历史操作链，空闲扫描按会话防重。三轮固定两条消息改写 2,000 次，回收后堆增量中位数由 63.39 降至 0.18 MiB。阻塞一路时到期扫描后六个测试子进程保留两个，忙碌任务未中断。[报告](../reports/2026-12-15-runtime-memory-footprint.md)和[原始数据](../reports/assets/2026-12-15-runtime-memory-footprint/measurements.json)区分已安装应用采样和组件实验。

<a id="proxy-and-server-connection-20261215"></a>

## 2026-12-15 代理及远程服务器连接完成记录

追溯 [R97 网络设置与观测](../requirements.md#r97-network-observation-brand-20261130)及[后台更新](../requirements.md#r97-background-update-waits-for-work-20261130)。本轮统一代理与 SSH 设置校验、补齐子进程代理、修复配对地址与协议判断，区分保存失败和列表刷新失败。

已验证局域网密码登录、加密配对和重配、限制直连后的 GitHub 访问、隔离目录内 CLI 升级及代理下载校验。远端缺少可写主目录，真实发布源缺少 macOS 清单，未部署远端组件或安装更新。见[验证报告](../reports/2026-12-15-proxy-and-server-connection-hardening.md)。

<a id="bot-page-panel-20261215"></a>

## 2026-12-15 Bot 主聊天和右侧任务详情

追溯 R97 与 ADR-078。按第二版交互稿接入活跃派发、会话搜索、待确认提醒和紧凑任务详情。定向测试 33 项通过，234 个明暗主题预览渲染成功。真实会话发送、停止与桌面拖拽未实测。见[报告与截图](../reports/2026-12-15-bot-page-and-right-panel-ui.md)。

## 2026-12-15 子工作者路由显示和 Bot 提及复用

追溯 [R97](../requirements.md) 与 [ADR-078](../decisions.md)。桌面会话选择器依照实际账号目录或显式绑定显示提供商、模型和思考等级。Bot 输入框的 Workers 分区按最近派发时间列出直接工作者，按已知读数显示额度。

发送和派发时重新读取当前会话，沿用现有聊天树、额度和结构化启动逻辑。验证范围及明暗主题截图见[交付报告](../reports/2026-12-15-worker-display-and-mention-reuse.md)。

<a id="thinking-styles-20261215"></a>

## 2026-12-15 原生聊天按提供商区分思考时间轴

追溯 R97 与 ADR-076。沿用现有模型品牌识别和工具链折叠。Claude、GPT、DeepSeek 各用一套小图标和状态文字，Gemini 与 Antigravity 保持原样，未知提供商使用中性灰。详见[报告与截图](../reports/2026-12-15-thinking-timeline-and-file-icons.md)。

Node 24.24.0、pnpm 12.18.0 下，Vitest 14 个文件共 89 项通过，含 25 项解析和渲染回归。首次收集依赖达到 60 秒上限，单文件通过后整组耗时 41.33 秒。Web 类型检查、16 个前端文件格式和 13 个 TS/TSX 文件 lint 通过。

Playwright 在 1280 × 900 视口核对浅深主题下 40 组状态。对照原 `NativeChatAntigravityPhase1:phase1` 两张 768 × 678 基线，ImageMagick `compare -metric AE` 检查 `768x52+0+93` 与 `768x40+0+505`，四次结果均为 0。验证后关闭浏览器和夹具服务，未打包或推送。

`pnpm check:changed --base=HEAD --maxWorkers=2` 的关联单测和类型检查通过。全仓检查还报告焦点读取、布局写入、路径引用、定时器、渲染期翻译、主进程阻塞调用、工作区记录读取、React 编译、导入边界及本地化覆盖、目录、提取问题。新增五个翻译键经仓库提取器核对，中英文齐全，英文默认值与目录一致，启动目录无需增加条目。

<a id="queued-tray-and-pet-drop"></a>

## 2026-12-15 已排队托盘和像素伙伴

对应 [R97 像素伙伴](../requirements.md#r97-optical-chat-20261206)。托盘与输入框共用边界，列表最多显示三行。通过监听真实高度移动整个舞台，复用现有落地反馈，保留拖动排序、快捷键和减少动态效果设置。

审查后恢复内联编辑器的高度上限，全文预览期间保持列表展开，短窗关闭预览时先将焦点交给标题再自动折叠。新增消息在首帧前滚到底部，独立托盘补齐底角。Vitest 四个文件共 24 项通过。无头 Chrome 验证单行 34 像素、三行 102 像素，检查了队列逐项减少、折叠、清空、关闭伙伴和三种宠物数量。复核命令、验证范围与截图见[交付报告](../reports/2026-12-15-queued-tray-and-pet-drop.md)。

<a id="empty-session-and-reply-translate-20261215"></a>

## 2026-12-15 新建会话与回复翻译

追溯 [R97](../requirements.md#r97-empty-session-and-reply-translate-20261215)。空会话在 828 和 360 像素宽度下均显示四个快捷操作和全部 252 个热图格。手动翻译只传会话、条目、版本和请求标识，宿主仍在翻译前后检查已完成的回复，手动请求不改自动开关。

两种主题下，扫光与高度过渡均为 900 毫秒。光带宽 48 像素，斜边上下各偏移 18 像素，450 毫秒时距中点不足 1 像素。浅色高光与边缘不透明度为 78% 和 95%，深色为 9% 和 22%。快速切换后临时图层清除，减少动态效果时直接切换。

Node 24 下翻译专项 Vitest 3 个文件共 13 条通过。首次准备 Rust 依赖触及 60 秒，单独准备依赖后重跑通过。`npm run tc:web`、`pnpm exec tsc -p config/tsconfig.node.json --noEmit`、改动文件的 `oxfmt --check` 和 `oxlint` 通过。复现入口和验证边界见[报告](../reports/2026-12-15-empty-session-and-reply-translate.md)。

`TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD` 以 `e992b8b500` 为基线，42 项通过 26 项，改动质量、类型、格式、静态检查与关联单测通过。其余 16 项的失败输出未点名本次改动的源码或新增翻译键。

未通过的检查包括 daemon-blocking-call、focus-read、layout-writer、main-sync-fs、main-sync-spawn、path-literal、main-blocking-api、recurring-timer、render-path-translate、workspace-record-read、main-blocking-helper、react-compiler-compat、import boundaries 和 localization 的 coverage、catalogs、extraction。例如 Rust 移动桥的阻塞调用、GitHub CLI 登录的焦点读取和侧栏更新文案复用。没有修改这些模块。

<a id="github-cli-rust-sign-in-20261211"></a>

## 2026-12-11 GitHub CLI 登录入口（Rust）

追溯 [R97](../requirements.md#r97-github-cli-rust-sign-in-20261211)。在设置的 GitHub 集成里启动官方 CLI 的设备授权、显示可复制设备码并跳转；Rust 管理进程及取消，Tavro 复用认证状态检查。桌面本机之外保留现有登录引导。

代码已接入。macOS 上验证了 Rust 构建、官方 CLI 取码，以及隐藏桌面窗口的设备码、授权跳转和认证刷新。安装包验收另行记录。见[报告与复现脚本](../reports/2026-12-11-github-cli-rust-sign-in.md)。

<a id="quota-ui-proposal-20261208"></a>

## 2026-12-08 额度界面交互设计预览

追溯 R97 的额度入口与账号切换需求，基于当前工作区的圆环、账号详情和模型菜单生成独立交互稿。两个窗口分别展示剩余比例和恢复时间；账号展开、切换及模型摘要同步，覆盖正常、低额度、耗尽、未知和刷新失败。仅为合成数据设计预览，没有修改生产组件或接入真实账号。

最终独立无头 Chrome 共 20 项检查通过，覆盖六种视口宽度、明暗主题、键盘选择和无脚本异常，浏览器已关闭。截图、源码、复核脚本与结果位于 `docs/reports/assets/2026-12-08-quota-ui-proposal/`，完整说明见[设计报告](../reports/2026-12-08-quota-ui-proposal.md)。小红书参考短链及公开笔记均重定向到登录页，未取得视频画面，不能把该方案标成视频复刻。

## 2026-12-07 智能压缩建议

追溯[R97 本轮需求](../requirements.md#r97-context-compaction-advice-20261207)。上下文接近已上报的压缩阈值或实际窗口、或近期增长表明下一轮可能触及边界时，在空闲会话显示“压缩／暂不”。复用原有命令链，保留官方自动压缩策略；不调用模型做建议，不推算费用收益。

会话重新挂载保留“暂不”，主机、模型和上下文阶段分别处理；压缩后等待新的用量，提交期间防重复，失败可重试。Antigravity 按运行中会话公布的命令开放入口，只发裸 `/compact`，未知结果不标成功。定向测试、真实组件交互、构建和门禁结果见[交付报告](../reports/2026-12-07-context-compaction-advice.md)。本轮没有向真实会话发送模型请求、执行实际压缩或替换安装版。

建议状态机 3 项和 ACP 子任务 18 项定向测试通过，真实组件 27 项检查、明暗窄屏布局和生产资产构建通过；验证浏览器与服务已关闭。最终整仓门禁 46 项中 27 项失败，关联测试 197 过、2 败、1 跳过，失败及类型诊断来自其他路径，不标记发布就绪。

## 2026-12-07 工具与技能安装入口

追溯[R97本轮需求](../requirements.md#r97-agent-addons-20261207)。agy-fast 固定版本进入主机 MCP 工具目录并直接添加；gemini-frontend-design 原文进入随包技能源，在技能页提供安装、状态和调用提示。沿用现有本机、远端和 WSL 目标解析，不新增配置真相源。原版工具调用及技能安装、API 隔离目录读取已通过，构建、门禁与安装结果以[报告](../reports/2026-12-07-agent-addons.md)为准。

当前本机版本 `1.4.215-local.1796640589113.972794430564` 已包含两项能力；隐藏窗口验证技能已安装、工具直接添加、零页面错误通过。中断后保留更新构建，未重复替换或重启；整仓门禁仍有其他路径失败，详细回执见同报告。

<a id="usage-log-width-accounts-20261207"></a>

## 2026-12-07 使用日志宽度与账号显示

对应 [R97 本轮需求](../requirements.md#r97-usage-log-width-accounts-20261207)。日志弹窗上限从 1280px 增至 1536px，内部内容使用全宽；表头与数据单行，账号列不截断，小窗口单独横向滚动表格。账号优先原始记录，没有记录时读取所选主机当前身份并标明“当前”；读取失败明确显示且移除旧值，远程日志不使用本机 CC Switch 名称。

真实组件和合成账号的 1668 × 900、1100 × 820、390 × 844 明暗六组布局检查通过，宽屏弹窗 1536px、表格 1486px、行高 41px，页面无水平溢出。刷新当前账号、保留历史已记录账号及账号读取失败两组交互通过，页面异常为零；无头 Chrome 和回环服务已关闭。[原始断言](../reports/assets/2026-12-07-usage-log-width-accounts/layout-results.json)和[复跑脚本](../reports/assets/2026-12-07-usage-log-width-accounts/verify-layout.mjs)保留在仓库。

主进程、预加载、renderer 生产构建及沙箱预加载校验通过，定向 lint 通过。本轮夹具类型错误已修复；整仓增量门禁仍失败，具体计数、命令、诊断及源码 SHA-256 见[执行摘要](../reports/assets/2026-12-07-usage-log-width-accounts/verification-summary.txt)与[门禁摘要](../reports/assets/2026-12-07-usage-log-width-accounts/changed-gate-summary.txt)。触及弹窗已有的样式规则诊断继续披露，不宣称发布就绪。

历史 Antigravity 读取链路没有账号邮箱，未据当前账号补写历史归属；未验证真实账号联网或远程实机，未替换安装版、提交或推送。面向用户的说明和截图见[交付报告](../reports/2026-12-07-usage-log-width-accounts.md)。

## 2026-12-07 聊天认证归属

追溯[R97认证提示需求](../requirements.md#r97-chat-auth-ownership-20261207)。聊天登录strip和Bot就绪判断复用会话已有ownLogin归属，不再订阅无关的统一Google登录状态；本机认证标签移除固定oauth-personal推断及错误切换菜单。六组明暗夹具渲染、定向lint、桌面资产构建、7097文件比对、签名与隐藏启动通过；整仓42项检查26项失败，含其他路径类型错误，不能标记发布就绪。安装结果以[报告](../reports/2026-12-07-chat-auth-ownership.md)和同名证据目录为准。

最终版本 `1.4.215-local.1796630593199.972794430564` 已替换并重启，ASAR SHA-256 `caa1895b2230c0c323945cdefa88d6ff34831290eb88e7a09a6fa3e25255c5b6` 与候选一致；安装后签名复核通过，旧包备份及成功回执保留，一次性安装任务已移除。未主动发起真实API请求，不以夹具证明用户账户认证成功。

<a id="update-chat-context-20261207"></a>

## 2026-12-07 更新入口、聊天收纳与官方上下文

对应 [R97 本轮需求](../requirements.md#r97-update-chat-context-20261207)。更新菜单去掉版本号，侧栏复用额度上方的下载入口和环形进度；主进程按用户请求的目标版本保存下载安装意图，沿用原安装、退出与组织策略。

计划和文件摘要归到每个回合的开头，移除底部计划浮层并抑制工具过程内的重复计划；无用户提示的回合也保留摘要。运行与结束分别管理展开状态，节点下一次开始会重新展开。真实组件明暗主题验证覆盖唯一计划、完成收起、展开文件差异、下载进度与重试、窄宽度 Claude 和无提示回合；完整断言结果及浏览器、服务清理记录见[交互证据](../reports/assets/2026-12-07-update-chat/interaction-results.json)。

上下文检查确认 Tavro 读取 Codex／Claude／Pi／ACP 客户端的真实窗口，未发现启动代码或核对配置中的窗口与压缩覆盖值。保留官方默认；Antigravity 不套用 Gemini CLI 0.5 的设置。来源、核对范围和不能确定的运行时阈值见[核对记录](../reports/assets/2026-12-07-update-chat/context-audit.json)，不声称进行过真实 token 压缩实测。

更新目标版本、一次性安装和组织策略的定向状态机测试 2 文件、6 项通过。最新源码的真实组件交互 10 组全部通过，页面错误为零，浏览器和回环服务已关闭；主进程、预加载与界面生产构建通过，沙箱预加载校验通过。两次界面复验自动审批超时未执行后，经用户允许重试成功。

最终 `timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2` 覆盖当时 172 个改动文件，用时 52.2 秒；44 项检查中 18 项通过、26 项失败，关联测试 63 过、3 败。本轮文件无新增类型、代码风格或设计规则错误，整仓仍有旧接口、旧更新策略测试及并发改动阻塞，不宣称发布就绪。

删除重复组件触发的检查脚本读取已删除文件问题已修复，UpdateCard 编译退化基线从 10 降为实测 8。完整命令、逐项结果、源码哈希与证据见[交付报告](../reports/2026-12-07-update-chat.md)及[最终执行记录](../reports/assets/2026-12-07-update-chat/verification-summary.json)。本轮未替换安装版，未提交或推送。

## 2026-12-07 侧栏账号入口

用户要求左下角显示登录身份而非设置齿轮。确认原实现未登录分支直接渲染Settings图标并标记为设置，现统一为账号入口：未登录使用CircleUserRound，已登录继续使用云端avatarUrl，设置留在原账号菜单。六张明暗真实组件渲染无页面异常；构建、检查与安装结果见[报告](../reports/2026-12-07-account-rail.md)，不以夹具身份声称真实GitHub登录成功。

版本 `1.4.214-local.1796573334002.da337b1a0415` 已原子替换并重启；实际ASAR SHA-256 `a109cf3cd06001a4632fe8aa50a79225cdd9d084170173e6e62214831617aefe` 与候选一致，签名校验通过。7092包内文件比对、隐藏启动、定向lint及完整资产构建通过；整仓54项检查中28项失败，未标记发布就绪。旧包备份保留、一次性安装任务已移除，见报告同名证据目录。

## 2026-12-06 本机AGY社区插件安装

用户要求先给本机AGY安装antigravity-tools话题中的插件，本轮不继续修改Tavro视觉实现。实际API取得117仓库，发现26个标准插件清单并补装Tavern、官方推理滑条及此前指定的Prism，共29项；最终全局列表31项，另两项属于其他并发安装。29项均通过AGY原生清单校验，侧栏依赖和构建补齐；未重载AGY，运行效果及外部服务尚未验收。原版滑条安装器已修改AGY应用加载入口，完整命令、兼容修正、警告及卸载路径见[本机安装报告](../reports/2026-12-06-agy-topic-install.md)。

<a id="optical-chat-20261206"></a>

## 2026-12-06 光学聊天适配完成记录

续接核查：`tavro-main` / `da337b1a0415fe055571f804b9e86a3881adceac`。用户已明确允许复用现有 Playwright CDP 隐藏验证，缺少 `$electron` 技能不再阻挡本轮。液体瓶补充高光、刻度与双层悬浮波动，明暗液位、空满边界、空闲停止及减少动态效果验证通过。它仍非上游 WebGL 浅水物理复刻。

统一版本 `1.4.214-local.1796556434308.da337b1a0415` 完成桌面资产、CLI、Web 与移动网页构建；签名、7096 文件比对、34 源文件哈希、隐藏启动、开关持久化及主题应用通过。证据为同目录 `package-result.json`、`packaged-runtime.json`、`vial-interaction.json`，定向 lint 通过。第一次替换被 Tavro 正常退出连带中断，不能将重启视为替换成功；独立安装流程结果以 `installation.json` 和 `installed-final.json` 为准。

最终重启复核已通过：实际安装版本与上述统一版本一致，ASAR SHA-256 `6fea4e7093e5d7b53277d1de15e9364c41e5581af1db2db4dde22bea00094f1a` 与候选一致，`codesign --verify --deep --strict /Applications/Tavro.app` 退出0。旧包备份存在，独立安装任务已移除，无遗留测试进程。完整最终门禁100.1秒结束，49项中27项失败，未标记发布就绪；真实模型链路与公网部署限制不变。

指定头像线程链路核查与聊天生产交互验证已完成，见[头像报告](../reports/2026-12-06-google-avatar-app-install.md)及[聊天报告](../reports/2026-12-06-chat-interaction.md)。八组聊天生产检查通过，浅色仍观察到57–63毫秒长任务；真实模型暂停继续和公网 OAuth 登录未验收。全仓门禁仍失败，不标记发布就绪。

本项追溯 R97 的[光学聊天补充需求](../requirements.md#r97-optical-chat-20261206)。四款原创 data 主题已通过校验及本机运行时安装；上下文液体瓶、模型按键材质与动效、已有像素伙伴开关接入原生聊天与外观设置。没有复制上游 GPL 实现，没有将上下文容量或额度写成固定演示值。

证据位于 `docs/reports/assets/2026-12-06-optical-chat/`：`theme-validation.json` 保存安装回执及最低 4.56:1 对比度；`fixtures.json` 保存明暗组件截图及交互渲染结果；`checks.json` 保存增量门禁结果；候选打包与隐藏窗口验证另见同目录结果文件。组件数据为演示样例，不证明账号在线消费或远端主机行为。

`pnpm check:changed --base=HEAD --timeout=1` 的四组类型检查通过，但整仓 49 项中 27 项失败，涉及既有重命名路径基线、格式、阻塞调用、边界与本地化等；相关测试进程限制为 60 秒。本轮修改的针对性设计系统 lint 通过。未以整仓门禁通过或已替换用户运行中的 App 交付，状态以[报告](../reports/2026-12-06-optical-chat.md)为准。

<a id="electron-probe-startup-20261206"></a>

## 2026-12-06 临时头像验证脚本启动报错

对应 R97 桌面验证与本次用户截图。原 `/private/tmp/tavro-google-avatar-of9fzart/live-profile.cjs` SHA-256 为 `bb9c984314261fda0a23640d7116d9e699a38e3f9b5aa3f9ac83d11d1696ffbc`，保留的工作区外部依赖在临时目录解析失败。仅执行模块解析复现 `MODULE_NOT_FOUND`，没有运行原账号请求。[诊断](../reports/assets/2026-12-06-electron-probe-startup/original-diagnosis.json)

新入口完整打包工作区源码并拒绝残留非内置外部依赖，后台引导在模块加载前建立错误边界，stderr 与非零退出保留原始失败。复用现有进程宿主，限制 45 秒并在结束后清理独立临时目录。2026-12-06 的真实 Electron 检查用时 0.653 秒、受检四文件哈希一致；完整依赖退出 0、窗口 0、凭据读取 false、Google 请求 false；故意缺依赖退出 1，无超时。格式、lint 通过，原故障与本轮进程均无残留。[运行与源码回执](../reports/assets/2026-12-06-electron-probe-startup/startup-smoke.txt) · [失败路径](../reports/assets/2026-12-06-electron-probe-startup/startup-results.json) · [进程检查](../reports/assets/2026-12-06-electron-probe-startup/process-check.json)

增量门禁 `timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2` 用时 83.899 秒、退出 1、未超时、四文件源码哈希一致。全工作区 4,024 个变化文件触发 49 项检查，其中 27 项失败；桌面类型检查通过，关联测试 295 项通过、1 项失败，失败为 Bots 启动错误文案的句末标点差异，另有产品格式、文案、导入边界等失败。本次四文件定向格式与 lint 通过，没有扩改其他产品文件。未执行账号联网验证、未更新安装版、未提交或推送。[门禁回执](../reports/assets/2026-12-06-electron-probe-startup/changed-gate.result.json) · [完整输出](../reports/assets/2026-12-06-electron-probe-startup/changed-gate.txt) · [交付报告](../reports/2026-12-06-electron-probe-startup.md)

<a id="code-workspace-trust-20261205"></a>

## 2026-12-05 Code 工作区信任只确认一次

对应 [R97](../requirements.md#r97-code-workspace-trust-20261205) 与 [ADR-077](../decisions.md#adr-077)。首次实际回环端口在公开编辑器前以不覆盖的原子发布保存到项目 profile，重开复用地址，原生信任和撤销继续使用 Code 浏览器持久化存储。没有自动授信、关闭保护或迁移旧随机 origin 的授权；损坏记录、首次竞争和端口冲突明确拒绝。

最终针对性 2 文件 5 项通过，3.826 秒；覆盖真实文件并发发布、损坏记录及零端口拒绝，格式及 lint 通过。真实 Code 最终复验 24.132 秒，首开受限、原生确认、浏览器与服务器完全重启、同端口另一目录隔离、撤销后重启、占用保存端口共六项通过。1440 × 960、Chromium 151.0.7922.34，首次及重启 origin 均为测试端口 55212；受检源码哈希一致，临时目录及本轮进程清理完成。[测试](../reports/assets/2026-12-05-code-workspace-trust/targeted-delivery.txt) · [运行结果](../reports/assets/2026-12-05-code-workspace-trust/runtime-result.json) · [运行回执](../reports/assets/2026-12-05-code-workspace-trust/runtime-smoke-delivery.result.json)

最终主进程生产构建 6.889 秒通过，受检源码哈希一致；尚未打包或替换安装版，未覆盖完整 Tavro Electron 窗口、Windows/Linux 或远程实机。最终 `timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2` 用时 86.757 秒，覆盖全工作区 1,152 个变化文件，49 项中 27 项失败；桌面类型检查通过，关联测试 60 项通过、环境事务相关 16 项失败。本轮类型写法及证据脚本规范问题已修正，最终输出未定位到本轮文件。运行中资源 404 与 TypeScript 扩展诊断原样保留，不将信任流程通过等同全部扩展健康。[构建](../reports/assets/2026-12-05-code-workspace-trust/main-build-delivery.result.json) · [最终门禁](../reports/assets/2026-12-05-code-workspace-trust/changed-gate-delivery.txt) · [核验摘要](../reports/assets/2026-12-05-code-workspace-trust/validation.json) · [交付报告](../reports/2026-12-05-code-workspace-trust.md)

<a id="gemini-usage-fix-20261205"></a>

## 2026-12-05 Gemini 回合用量修复

对应 [R97 Antigravity 用量需求](../requirements.md#r97-antigravity-usage-log)。ACP `PromptResponse.usage` 通过 Antigravity 方言归一化，绑定发送时已确认模型并以具名 `turn.usage` 写入既有回合修订；迟到响应保留原回合归属，重复上报不累计，未知历史不补造。费用未知时保留提供方和模型行，总览、时间明细及合计显示“未定价”。

最终五文件 13 项定向测试通过（Vitest 857 ms，外层 `timeout 60`）；真实 SQLite 验证停止回合收到重复迟到用量后仍保持停止状态，下一回合无污染，记录仍为两条。实际 agy 1.5.24 / Gemini 4 Neon 两轮最终复验为 9,549 与 9,657 token，第二轮 7,466 缓存读取，归一化总量均与服务端一致；实测确认输出已经包含思考 token。[测试输出](../reports/assets/2026-12-05-gemini-usage-fix/targeted-tests.txt) · [真实调用](../reports/assets/2026-12-05-gemini-usage-fix/live-smoke.json)

1280 × 900 的五状态明暗共十张组件截图通过，截图浏览器与服务已关闭。主进程 / preload / renderer 构建分别 7.65 秒 / 41 ms / 14.99 秒通过，四个桌面类型工程通过，定向 21 文件格式与 lint 通过。最终 `timeout 900 pnpm check:changed --base=HEAD --timeout=1` 覆盖当前工作区 1,166 个变化文件，49 项中 27 项失败，耗时 55.8 秒；环境事务相关 16 项测试失败，其余关联测试 61 项通过。原有视图行数豁免和品牌字面量仍被规则命中；未将全仓门禁标为通过。[最终门禁](../reports/assets/2026-12-05-gemini-usage-fix/changed-checks-final.txt) · [构建](../reports/assets/2026-12-05-gemini-usage-fix/desktop-build.txt) · [源码指纹](../reports/assets/2026-12-05-gemini-usage-fix/source-manifest.json)

此前 28 条缺少原始用量的记录仍未知；本轮未改 Tavro 的真实会话数据库、未替换安装版、未提交或推送，安装包更新后新调用才启用采集。[交付报告](../reports/2026-12-05-gemini-usage-fix.md)

<a id="gemini-usage-diagnosis-20261205"></a>

## 2026-12-05 Gemini 用量缺失排查

R97 Antigravity 用量只读核验：统计已启用，3 个当前配置为 Gemini 的会话共 28 个终态回合，全部没有持久化请求级 `tokenUsage`，其中 26 个仅有上下文占用估算。源码确认 ACP `PromptResponse.usage` 尚未写入回合账本，费用始终为 `null`，前端按未知计量规则隐藏分组。未拿到历史原始响应，不将缺失归因于服务端，也不补造历史用量。本轮没有产品改动、模型调用或应用替换；[排查报告](../reports/2026-12-05-gemini-usage-diagnosis.md)与[聚合回执](../reports/assets/2026-12-05-gemini-usage-diagnosis/source-audit.json)保留证据。

## 2026-12-04 Codex 额度竞态与等级保留

账号读取期间收到更新通知时自动重新校验，最多三次，旧账号结果仍被隔离；同来源换模型时保留目标支持的显式思考等级。针对性测试 11 项与隔离生产构建通过，未安装替换运行中应用；全仓门禁 46 项中 26 项失败，完整限制与证据见 [报告](../reports/2026-12-04-codex-quota-effort-recovery.md)。

<a id="antigravity-usage-log"></a>

## Antigravity 用量与使用日志

Antigravity 托管会话接入用量总览，新增近 48 小时使用日志；可见时每 5 秒读取，扫描最短间隔 15 秒，按会话序列复用结果。未知计量与费用不显示为零，不将上下文占用计为消耗。最终定向七项测试、明暗截图及自动更新断言通过，构建成功，完整门禁仍有失败；系统安装包尚未替换。[需求](../requirements.md#r97-antigravity-usage-log) · [报告](../reports/2026-12-03-antigravity-usage-log.md)

<a id="performance-language-audit-20261204"></a>

## 2026-12-04 性能实测与语言边界评估

对应 [R97](../requirements.md#r97-performance-language-audit-20261204)。本轮增加可复现诊断与评估报告，没有修改产品行为。Node 24.22.3、Apple M4 Max 下重跑用量日志旧／新生产实现，280 组结果相同；10 万条乱序取 200 条中位 385.85／11.62 ms，采样临时堆增量 49.27／3.33 MiB。模块基准 15 组、快照 12 组完成；完整源码哈希、计时和口径见[报告](../reports/2026-12-04-performance-language-audit.md)及[原始证据](../reports/assets/2026-12-04-performance-language-audit/)。

只读当前缓存路径集：Codex 789 文件约 1.69 GB，空来源缓存扫描 3,536.06 ms、已有缓存 116.46 ms、刚完成的缓存 16.14 ms；两个来源文件增长，不做跨轮稳定数值证明。Claude 194 文件 589,729,055 字节，分别为 712.15／2.97／2.95 ms，稳定输入聚合一致。两类缓存修改数均为零。实际 Codex 缓存 6,895 个事件的快照生成中位 5.382 ms，没有复现秒级 UI 延迟。

10 万条合成记录解析中位 309.29 ms；返回投影对应 JSON 41.96 MiB，一次 structuredClone 87.01 ms、保留堆增量 34.30 MiB；完整图表快照生成 335.17 ms，函数末堆增量 103.84 MiB，输出约 13 KiB。会话 8,192 组工具的纯投影首次 12.71–20.88 ms，同输入重复 2.57–3.05 ms。不把这些模块压力数据换算成全 App RSS 或界面延迟。

Grok 2026-11-30 公告确认重写 Agents Window、重计算移至 worker、脱离 VS Code 内部结构；3 倍响应性为官方声明。公开 Grok Rust CLI/TUI 仓库固定到 `2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8`（2026-09-29），不代表新版桌面源码。研究增量 FTS5、后台 top-K 等实现，但未引入第三方代码或另建索引。

三份诊断脚本格式和语法检查通过，最终门禁没有本轮脚本的 lint／类型风格报错。`timeout 900 pnpm check:changed --base=HEAD --timeout=1` 用时 52.906 秒，覆盖当时全工作区 562 个改动文件，46 项中 26 项失败；桌面 Node／Web／CLI／Bot 类型检查通过，关联测试 112 过、1 个既有 Bot 句号断言失败。其他改动和全仓基线问题未扩大修复。[脚本检查](../reports/assets/2026-12-04-performance-language-audit/script-checks.json) · [门禁日志](../reports/assets/2026-12-04-performance-language-audit/gate-final.txt) · [结果](../reports/assets/2026-12-04-performance-language-audit/gate-final-result.json)

签名候选包的隐藏启动与进程内存采样两次自动权限审核超时返回拒绝，命令未执行；全 App 启动、RSS、长期泄漏和真实输入延迟未测。脚本与[阻塞回执](../reports/assets/2026-12-04-performance-language-audit/desktop-blocker.json)保留，无测试应用、浏览器或 daemon 留驻。本轮未提交、推送或安装。

<a id="cua-permission-guide-20261204"></a>

## 2026-12-04 CUA 辅助功能与屏幕录制引导

对应 [R97](../requirements.md#r97-cua-permission-guide-20261204)。单个及批量添加 Cua Driver 共享同一成功回调，在 Mac 上显示权限引导；详情页保留设置入口。复用 `developerPermissions.openSettings`，仅本机桌面 Mac 显示两项跳转，远程及 Web 说明到执行主机授权。新增七项中英文文案，连同关闭及失败提示共九项加入受保护文案索引，没有权限探测或自动修改系统开关。

最终无头验证 25.283 秒通过，十张截图包含 1280×900、360×640 和 360×320 CSS 像素视口；添加后自动弹出、已有入口再次打开、两项设置参数、等待时禁用按钮、打开失败提示、远程与 Web 无本机跳转均通过。设置及添加 RPC 被夹具拦截，未写真实配置或打开系统设置，不证明已获系统授权。浏览器及夹具服务均已关闭。[结果](../reports/assets/2026-12-04-cua-permission-guide/ui-results.json) · [命令](../reports/assets/2026-12-04-cua-permission-guide/ui-final.txt)

最终 `timeout 900 pnpm check:changed --base=HEAD` 用时 57.217 秒，受检源码未变，46 项中仍有 26 项失败；桌面 Node/Web/CLI/Bot 类型检查通过，关联测试 112 过、1 个既有 Bot 提示句号断言失败。已修复本轮文案索引和证据脚本 lint，未修改其他会话的门禁问题。代码尚未提交；独立 App 构建状态见[报告](../reports/2026-12-04-cua-permission-guide.md)。[完整门禁](../reports/assets/2026-12-04-cua-permission-guide/gate-final.txt)

JavaScript 发布构建 39.153 秒通过，54 个受检文件哈希不变，7,085 个生成文件已记录冻结清单。沙箱外独立打包的自动审批两次超时；受限环境尝试在选择固定证书时失败，报 `No unique stable macOS signing identity`。尚无本轮可安装新包，等待用户明确允许沙箱外本机签名；没有覆盖、启动或重启 Tavro。[构建](../reports/assets/2026-12-04-cua-permission-guide/build-javascript.result.json) · [打包失败](../reports/assets/2026-12-04-cua-permission-guide/package.txt) · [交付状态](../reports/assets/2026-12-04-cua-permission-guide/delivery-state.json)

<a id="native-codex-cua-ego-20261204"></a>

## 2026-12-04 Codex 原生行为与 CUA、EgoLite

对应 [R97](../requirements.md#r97-native-codex-cua-ego-20261204)。CUA 复用现有主机 MCP，目录同时支持 HTTP 与命令，桌面/移动共享预填；原 MCP 默认关闭改为发布启用，保留环境变量显式退出。EgoLite 采用官方 CLI 与按需加载 Skill，两份技能复用随包生成与安装器。Codex 的 app-server、子代理和压缩继续原生处理，模型元数据完整保留，没有新增预算或调度器。

本机 CUA 0.45.4 与 EgoLite 0.6.4.28 均已安装并验签，CUA 真实 MCP 握手返回 62 工具，26 项范围/禁用边界/文件同步/模型目录测试通过。三平台命令解析、Skill 安装幂等、元数据保留及明暗四张夹具截图通过。CUA 系统授权与 EgoLite onboarding 待用户完成；运行中 Tavro 未重启，配置供新构建读取。完整状态和持久证据见[交付报告](../reports/2026-12-04-native-codex-cua-ego.md)。

最终 JavaScript 发布构建 45.819 秒通过，受检源码哈希不变；独立 macOS ARM64 包 `1.4.214-local.1796367488644.8e3e73da8efe` 严格验签和固定身份核对通过，7,085 个冻结文件一致，包内 CLI 返回两份新 Skill，EgoLite 许可证一致。没有覆盖或启动新 GUI，未公证。[构建](../reports/assets/2026-12-04-native-codex-cua-ego/build-javascript.result.json) · [包验证](../reports/assets/2026-12-04-native-codex-cua-ego/package-result.json) · [包内 CLI](../reports/assets/2026-12-04-native-codex-cua-ego/packaged-tools.json)

最终门禁 46 项中 26 项失败，其他模块及全仓基线未修；桌面 Node/Web/CLI/Bot 类型检查通过，关联测试 112 过、1 个既有句号断言失败。已补齐本轮 CUA 的桌面/移动随包英文索引并验证通过。移动完整类型检查的 7 条错误不在本轮文件中。本轮未提交，夹具服务已关闭，模型请求为零。[完整门禁](../reports/assets/2026-12-04-native-codex-cua-ego/gate-final.txt) · [验证汇总](../reports/assets/2026-12-04-native-codex-cua-ego/validation.json)

<a id="quota-continuation-performance-20261204"></a>

## 2026-12-04 额度恢复选择、模型切换提醒与用量日志优化

对应 [R97](../requirements.md#r97-quota-continuation-performance-20261204) 与 [ADR-084](../decisions.md#adr-084)。复用原额度 continuation，按 cut 保存自动或手动选择，新增 capability 协商；GPT 1% 保护必须看到有效新额度才解除，手动 Pause 不自动恢复。未知 reset 的原始身份与五次链计数修复完成；旧读数不能解除同账号的新额度限制。模型/API 配置与提醒同事务持久化，重复或失败不写分隔，仅说明后续消息的新配置。

额度状态、恢复、发送和持久化 8 文件 64 项通过；模型路由与历史 17 项通过、规范修复后追加持久化 3 项通过；未知 reset 链专项 3 项通过，已包含在 64 项内。7 种恢复状态、220/320/600 CSS 像素明暗共 14 张截图通过，无页面/控制台/资源错误，手动选择无溢出；模型分隔 340/720 像素明暗共 4 张通过，浏览器及 fixture 服务均关闭。[测试](../reports/assets/2026-12-04-quota-continuation-performance/recovery-invariants.txt) · [模型持久化](../reports/assets/2026-12-04-quota-continuation-performance/model-selection-gate-fixes.json) · [截图结果](../reports/assets/2026-12-04-quota-continuation-performance/quota-fixtures.json)

日志有界候选堆与原函数 280 组输出一致，3 项回归通过。Node 24、10 万条乱序事件返回 200 条的三次中位耗时 353.16 ms 至 11.99 ms；采样堆峰值增量 49.27 MiB 至 3.64 MiB。输入生成、预热不计时，内存另测；不是全 App 内存。原函数、新源码、脚本哈希及后续守卫复用的小样本校验均保留。[基准](../reports/assets/2026-12-04-quota-continuation-performance/usage-event-log-benchmark.json) · [验证](../reports/assets/2026-12-04-quota-continuation-performance/usage-event-log-validation.json)

最终独立快照的 JavaScript 发布构建通过，46.438 秒，前后源码哈希一致，核对 45,968 个输入和 7,085 个包内文件；既有门禁中桌面 Node/Web/CLI/Bot 类型检查通过，关联测试 114 过、1 个既有 Bot 句号断言失败，44 项中 26 项失败。移动完整类型检查的 4 个报错文件相对 HEAD 没有修改，本轮额度与模型文件无类型错误。[构建](../reports/assets/2026-12-04-quota-continuation-performance/build-javascript.result.json) · [门禁](../reports/assets/2026-12-04-quota-continuation-performance/gate-final.txt) · [移动类型](../reports/assets/2026-12-04-quota-continuation-performance/typecheck-mobile-final.txt)

用户要求由 Agent 完成构建安装后，已分步骤解决签名权限阻塞，并复用仓内快照流程隔离并行修改。候选版本 `1.4.214-local.1796367744022.8e3e73da8efe` 的固定证书、严格签名、架构与包内容校验通过。随后三次后台启动验证的自动权限审核超时，沙箱启动也失败；测试临时目录已清理，旧 App 未关闭或替换。安装入口会在实际替换前再次拒绝活跃任务或不完整列表，不要求用户输入命令或重复授权。原 64 项恢复回归最后一次通过用时 14.305 秒。[签名包](../reports/assets/2026-12-04-quota-continuation-performance/package-result.json) · [最终回归](../reports/assets/2026-12-04-quota-continuation-performance/recovery-final.txt) · [权限阻塞](../reports/assets/2026-12-04-quota-continuation-performance/permission-blocker.json) · [交付报告](../reports/2026-12-04-quota-continuation-performance.md)

<a id="codex-quota-reserve-20261204"></a>

## 2026-12-04 GPT 账号 1% 额度保护

对应 [R97](../requirements.md#r97-codex-quota-reserve-20261204)。复用官方 app-server 的账号和额度报告、窗口分类、原生停止及目标/子任务取消。已用达到 99% 时共享同账号暂停，最终发送边界同步检查，禁止过期读数或旧 RPC 回复解锁；首轮恢复只允许手动继续，API 来源独立。继续方式现按[同日追加需求](#quota-continuation-performance-20261204)扩展为自动或手动选择，以下保留首轮验证与安装记录。

定向验证为额度读取与发送竞争 6 项、账号隔离及目标/子任务/journal 状态 4 项，另有暂停继续 3 项；全部通过。未耗尽真实账号验证，通知延迟与在途请求意味着不能承诺精确保留 1%。源码、命令、门禁、桌面构建和安装回执统一见[报告](../reports/2026-12-04-codex-quota-reserve.md)与[证据目录](../reports/assets/2026-12-04-codex-quota-reserve/)。

2026-12-04 完成整合交付：桌面、CLI、Web、Mobile Web 构建退出 0，冻结的 7,081 个包内文件逐项一致；固定签名与独立用户目录下的 1440 × 960 后台启动通过，无渲染异常，测试进程与临时目录清理完成。已安装 `1.4.214-local.1796355401221.8e3e73da8efe` 到 `/Applications/Tavro.app`，ASAR SHA-256 为 `565d477a6d5f6f464d964cc4123a78fd2a343b9167f7a9716265407fe9dd15e2`。旧进程正常退出，新进程后台稳定运行 10.33 秒，本次被替换的旧包核验后删除。[安装回执](../reports/assets/2026-12-04-codex-quota-reserve/installation.json)

最终门禁 42 项中 24 项失败，保留既有迁移基线、其他模块与翻译约束问题；类型检查通过，关联单测 86 过、1 个既有 Bot 文案断言失败。本轮新增代码的规范问题已修正；原来源模块同步边界数量未增加，[前后计数](../reports/assets/2026-12-04-codex-quota-reserve/existing-provider-boundaries.json)与[门禁原始输出](../reports/assets/2026-12-04-codex-quota-reserve/gate-delivery.txt)可复核，没有更改基线来消除报告。

<a id="chat-pause-resume-20261203"></a>

## 2026-12-04 完成同会话暂停继续

对应 [R97](../requirements.md#r97-chat-pause-resume-20261203)。确认停止后原按钮显示继续，复用发送槽和 journal 身份，保留草稿并禁止重复发送。状态机 3 项通过；600 CSS 像素视口下五状态、双主题共 10 项真实组件交互截图通过，fixture 服务和 Chromium 已停止。截图证明前端反馈和草稿保留，不代表真实模型逐个外部操作恢复成功。[报告](../reports/2026-12-03-chat-pause-resume.md)

<a id="agent-model-protocol-20261203"></a>

## 2026-12-04 完成 Claude/Codex 跨模型协议验证

对应 [R97](../requirements.md#r97-agent-model-protocol-20261203) 与 [ADR-079](../decisions.md#adr-079)。共用来源目录，保留官方订阅身份，修复 Claude 用户设置覆盖与 Codex 固定协议问题。通过本机受鉴权桥转换三类协议，签名和加密思考状态持久回放，来源私钥留在主进程。

协议/持久化/鉴权 27 项与目录 7 项定向验证通过。真实 Claude 2.1.335 和本机 Codex 默认工具集的六组合全部成功执行工具并回传结果；默认 Codex 内置搜索曾造成非 Responses 全请求失败，复现后在生产启动配置禁用，并提供来源能力说明。[失败回执](../reports/assets/2026-12-03-agent-model-protocol/codex-chat-completions-default-before-fix.json)与[六组合结果](../reports/2026-12-03-agent-model-protocol.md)均保留。未调用真实付费供应商，不宣称所有模型能力可用。

<a id="context-quality-experiment-20261203"></a>

## 2026-12-03 压缩质量与 6a 三等级运行时对照

对应 [R97 压缩质量实验](../requirements.md#r97-context-quality-experiment-20261203)。统一 xsj-1000、gpt-6-astra 与同一模型目录，比较 Codex App 所带 0.171.0-alpha.13.2 和 Tavro 使用版本的本机 0.173.0 官方 CLI。基础两题、三个等级、压缩前后共 24 个结果、600 项检查全部通过；追加历史追问的两版三个等级均由未压缩 25/25 降到压缩后 17/25，丢失的是 8 条后问历史事实，代码仍正确。

压缩后基础答题输入减少约 39%，但计入压缩本身，当轮总输入增加约 42%。真实 Tavro 标识的 app-server 请求被 xsj-1000 以 HTTP 403 拒绝，因此不宣称完成完整客户端界面对比；全局窗口、压缩阈值及子代理策略未调整。实验脚本、脱敏证据、用量口径、限制和省配额讨论见[报告](../reports/2026-12-03-context-quality-experiment.md)。

用户追加并确认使用 ChatGPT Plus/Pro 订阅和低消耗模型实测。沿用本机既有代理刷新 Plus 登录后，以 gpt-6-luna low 完成共享资料读取及两版 CLI 的压缩对照，共 8 条独立响应，输入 104,082（缓存 37,760）、输出 1,075 token。每步与最后北京时间 23:50:12 延迟复查均为 5 小时已用 0%、周已用 16%，不足以分辨实际扣减或给客户端排序；没有为跨过显示刻度追加消耗。

两版未压缩答题均 25/25；实验的非常早压缩阈值为 11,133 token，压缩后分别为 1/25 和 8/25，不能推广为默认压缩或客户端质量排名。四份答案独立重评分一致，临时订阅凭据和运行目录已清理，正常刷新后的原账号凭据已保存，系统 API 配置及全局策略未改。初次未使用环境代理的 403、随后探测关闭等待异常及正式调用成功分别留证，见[追加报告](../reports/2026-12-03-subscription-quota-probe.md)和[完整脱敏结果](../reports/assets/2026-12-03-subscription-quota-probe/results.json)。

2026-12-04 按用户“不用 Luna、不要高档”要求改用 Plus 订阅的 gpt-6-astra low。本机官方 CLI 0.173.0 在北京时间 00:07:02–00:09:33 完成共享资料读取、未压缩和压缩答题，共 5 条独立响应；两份答案独立重评分均 25/25。输入合计 68,270（缓存 44,288、非缓存 23,982）、输出 1,293 token；原生压缩阈值为实验专用的 11,700 token，压缩加答题输入 27,190，高于直接答题的 14,722，不能据此认定省订阅额度。

账号 5 小时已用读数按三阶段从 0% 至 1%、1% 至 1%、1% 至 2%，周已用均为 16%。累计增加 2 个百分点触发 `Observed quota stop threshold reached`，进程按预算停止以退出码 1 结束；计划五阶段只完成三阶段，第二版 CLI 未运行。导出增加显式 `--allow-incomplete` 与完成元数据，默认模式对本次不完整矩阵明确拒绝。

最后只读额度 GET 在北京时间 10:52:35 返回 HTTP 200，读数为 0%／16%；距实验结束 38,582.477 秒，原 5 小时窗口在 04:43:31 已重置，因此不与测试结束时的 2% 作同窗口比较。审批并发失败及超时的两次 GET 均未执行，随后允许的重试成功。临时运行目录与凭据已删除，刷新后的原账号凭据匹配，未修改产品策略。复核入口、门禁结果及可比性边界见[本轮报告](../reports/2026-12-04-astra-low-quota.md)、[脱敏结果](../reports/assets/2026-12-04-astra-low-quota/results.json)和[校验摘要](../reports/assets/2026-12-04-astra-low-quota/validation.json)。

同日重置后再次获授权测试，11:01:00–11:03:00 先运行 Codex App 内置 CLI 0.171.0-alpha.13.2 的 gpt-6-astra low，共 5 条响应、两份答题均 25/25；输入 69,246、缓存 49,664、输出 1,241 token，5 小时读数 0% 至 2%、周 16% 不变，11:10:11 同窗口复查一致。用户进一步要求区分 CLI 与两个真实客户端，并在保留正常任务中转站配置的前提下追加单子智能体。

Tavro 已安装包 1.4.214-local.1796287662718.c276d0b22a8a 在独立 profile、账号目录及隐藏窗口中完成一个短样本，原生 originator=tavro_desktop、model_provider=dravion_openai_https、gpt-6-astra low、CLI 0.173.0；1 条响应、输入 10,800、输出 19、缓存 0、无工具调用，答案正确。配置及认证文件前后哈希一致。首次创建因旧安装包参数不兼容而拒绝，未调用模型；采用既有空会话创建及单会话账号选择后通过。

Tavro 样本后读数为 3%／17%，触及新增实验的周增量 1 个百分点停止线，未启动子智能体。11:27:00 同窗口最终复查仍为 3%／17%，距 Tavro 进程结束 357.84 秒；两阶段共 6 条响应、输入 80,046、缓存 49,664、输出 1,260。Codex App 界面控制被工具禁止，聊天工具又无单会话账号选择且未列低档，未改全局登录或伪称已测客户端。四个临时目录、账号及测试进程已清理，证据、预算检查与门禁见[重测报告](../reports/2026-12-04-astra-low-quota-reset.md)和[校验摘要](../reports/assets/2026-12-04-astra-low-quota-reset/validation.json)。

客户端短提示已包含期望 JSON，只作为路由、模型档位和基础输出 smoke test，不证明独立解题质量。脚本返回值改为运行时校验后，已保存记录的离线回放通过且拒绝错误工作状态类型。最终 `timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2` 在 46.9 秒内以 1 退出：42 项中 24 项失败，类型检查通过，关联单测 82 过、5 失败；本轮文件未被报错。完整失败摘要及日志 SHA-256 保存于上述校验摘要，没有为验证新增模型请求。

2026-12-04 继续只读审计昨日 18:46:27–19:09:41 的主会话和两个子线程：187 条独立响应按请求 turn_id 核对均为 gpt-6.1-sol high；继承历史内的 max 未误计。两次 spawn 仅有 task_name/message，各子线程首条输入 280,702／281,003 token，合计 121 响应、输入 38,510,322、输出 56,665，占三线程输入 64.47%。主线程收到的同窗口额度读数由 2%／0% 至 100%／16%，保留账号级归因限制。可复用审计脚本与此前各线程及汇总全部一致，不调用模型；策略方案及官方单价口径见[审计报告](../reports/2026-12-04-subagent-quota-audit.md)。

同日继续核对三线程原生 cli_version=0.173.0 与官方 rust-v0.173.0 源码：V1 的 fork_context 默认 false，V2 的 fork_turns 默认 all；内置 explorer.toml 为 0 字节，上游对应测试明确保持现有模型和档位，default/worker 无专用配置。原生模型解析顺序与角色覆盖分别核对，工具字段可能受运行配置限制。昨日两次派发字段、任务路径、agent_role=null 与实际 fork 记录互相印证为未选专用角色的 V2 调用；不能据此推断所有客户端子代理同模型或都复制历史。版本化来源、调用行号与验证边界保存在[来源证据](../reports/assets/2026-12-04-subagent-quota-audit/official-sources.json)，没有新增付费模型调用或运行上游测试。

按用户随后提出的“按照 Codex 的方式做，不人工设置预算”修订方案：官方文档确认原生负责派发、续发、等待与回收，列出的全局子代理设置均为可选。Tavro 启动源码已使用 app-server；撤回额外单任务预算等作为必做修复的建议，保留现有 1% 余量保护。报告明确原生 V2 本身具有此次完整历史默认值，尚未证明存在 Tavro 额外消耗或客户端扣额差异；本轮只修订文档及依据，不修改运行配置或追加模型实验。

<a id="deepseek-harness-chat-20261203"></a>

## 2026-12-03 官方 DeepSeek Harness 原生聊天 Agent

对应 [R97 补充需求](../requirements.md#r97-deepseek-harness-chat-20261203)。新增官方 `dsh --profile acp` 启动描述，注册原生聊天、权限和安装提示；macOS 搜索官方桌面包内 CLI，账号沿用主机 `DSH_HOME`。系统指令使用官方 Cordis 插件追加独立段，模型发现使用临时 JSONL 存储。新建智能体栏复用主机菜单，删除固定三 Agent 名单。

真实官方 0.2.2-rc.5 进程与 Tavro ACP 客户端验证新建、回复、模型、思考等级、跨进程恢复、停止、权限拒绝、指令原文及 persona 保留通过。实际 `readSessionModels` 发现模型成功；探测会话只写临时目录，主账号会话文件列表不变；没有社区 TUI 时菜单仍有聊天入口。[协议回执](../reports/assets/2026-12-03-deepseek-harness-chat/live-verification.txt)

两处真实组件在 1280 × 900 视口明暗主题共 4 项验证通过，无页面异常或缺失资源；测试浏览器与服务已关闭。桌面 main/preload/renderer 构建退出码 0，preload 沙箱与 452 个 renderer chunk 启动图校验通过；CLI、Web、Mobile Web 构建及 Electron 原生运行库、Skills CLI 检查通过。整仓 gate 状态、已知基线错误与源码证据见[验证摘要](../reports/assets/2026-12-03-deepseek-harness-chat/verification.json)及[报告](../reports/2026-12-03-deepseek-harness-chat.md)。

早期签名打包两次因审核服务超时及并发限制未执行，历史状态保存在[审核回执](../reports/assets/2026-12-03-deepseek-harness-chat/package-execution.json)。2026-12-04 已随 `1.4.214-local.1796355401221.8e3e73da8efe` 整合包安装、后台启动并删除被替换旧应用，证据见[安装回执](../reports/assets/2026-12-04-codex-quota-reserve/installation.json)。未验证 Windows/Linux/远程实机或真实模型计费调用。

<a id="antigravity-quota-refresh-20261203"></a>

## 2026-12-03 Antigravity 额度刷新版本缓存

对应 [R97 额度刷新优化](../requirements.md#r97-antigravity-quota-refresh-20261203)。版本检查改为异步文件身份校验；同一执行器复用通过验证的 CLI，文件改变或验证过程中替换均不能沿用旧结果。取消、旧版拒绝、账号切换和错误路径保留。

定向测试 2 文件、11 项通过，目标文件 lint 通过。真实官方 CLI 两次额度查询成功，仅一次版本探测（57 ms）；额度调用本身仍为约 8–9 秒，未将网络波动计为优化收益。共享工作区增量门禁 42 项中 24 项因既有更新器类型、迁移基线及其他并行改动失败，本次文件没有失败定位。代码已提交 `051ee1f45770`；新版 `1.4.214-local.1796303603318.051ee1f45770` 后台打包、深度严格签名及包内代码核验通过，尚未安装或启动。产物和共享工作区指纹见[交付报告](../reports/2026-12-03-antigravity-quota-refresh.md)。

<a id="antigravity-models-and-icon-20261203"></a>

## 2026-12-03 对齐 Antigravity 实时模型目录并落地 Antigravity 图标

对应 [R97 需求](../requirements.md#r97-antigravity-models-and-icon-20261203)。实测本机 `agy 1.5.23` 已返回完整 20 项实时模型（含 `Gemini 4 Neon/Carbon/Hydrogen`、`Orchestrator`、`Claude Opus/Sonnet 5.5`）；更新 `NativeChatSessionOptionPopover.tsx`、`NativeChatModelRoutePicker.tsx`、`use-native-chat-model-browser.ts` 与 `use-cc-switch-providers.ts`，将 Antigravity 会话接入 `canBrowseSources` 与 `usesAntigravityCatalog`，放通会话内直接切模型并加固数组容错，同时将 `NativeChatModelIcon.tsx` 的 `antigravity.png` 图标全链路打包生效。

改动文件通过 `oxfmt`、`oxlint`（0 错误 0 警告）、全量 `pnpm tc:web`（0 错误）、7/7 单元测试与明暗双主题展开截图核验。新版 `1.4.214-local.1796287484983.c276d0b22a8a`（ASAR SHA-256 `8b2f333596976e9c2bcca6c5762f4f570f8b9acbb360a2b272207643156b3fa8`）已通过深度严格签名校验并安装运行（前台 PID `44854`），临时构建目录已清理。[安装回执](../reports/assets/2026-12-03-antigravity-models-and-icon/installation.json) · [交付报告](../reports/2026-12-03-antigravity-models-and-icon.md)

<a id="desktop-cursor-cleanup-20261203"></a>

## 2026-12-03 清理桌面残留虚拟鼠标

用户要求确认桌面鼠标图标的用途并去除无用显示。系统窗口列表与单窗口截图确认来源为 `com.openai.sky.CUAService`（ChatGPT Computer Use）的 `Software Cursor`，辅助程序 PID 18311、窗口 107783、置顶层级 102。系统隐藏请求未被接受，正常退出辅助程序后 `quitAccepted: true`、`cursorVisible: false`；Tavro 保持 PID 26299 与窗口 111461。本次为本机维护，不修改 Tavro 产品代码，也不将当前窗口清理视为永久禁用电脑操作功能。[报告](../reports/2026-12-03-desktop-cursor-cleanup.md) · [处理前](../reports/assets/2026-12-03-desktop-cursor-cleanup/before.json) · [退出回执](../reports/assets/2026-12-03-desktop-cursor-cleanup/after-quit.json)

独立复查确认 `helperPids: []`、`cursorVisible: false`，Tavro 可见窗口仍存在（复查时为 PID 44854、窗口 111510，本次未重启该应用）。JXA 操作脚本通过 Node 语法检查，四份 JSON 可解析，`git diff --check` 通过；`timeout 900 pnpm check:changed` 退出码 1，仍因 `git merge-base origin/main HEAD` 失败。[复查](../reports/assets/2026-12-03-desktop-cursor-cleanup/verification.json) · [门禁输出](../reports/assets/2026-12-03-desktop-cursor-cleanup/gate.txt)

<a id="question-card-app-install-20261203"></a>

## 2026-12-03 询问卡片修复后重建应用，安装被权限审核超时阻塞

用户明确要求重建、打开新版并删除旧 app。JavaScript 发布构建成功，询问卡片相关58个源码哈希未变；本机固定签名包版本为 `1.4.214-local.1796285059503.c276d0b22a8a`，7074个包内文件及源码核对通过，深度严格签名、arm64架构和打包原生PTY检查通过。ASAR SHA-256 为 `f0389b6257c5d92f74e0ca4fd054b27529a43da1f49c73a4e1d30fe175008eef`。

完整原生编译受Swift模块缓存权限限制，后续发布构建复用未修改的原生组件。系统应用替换的自动权限审核连续超时，安装命令未执行，旧版 `1.4.214-local.1796283009273.c276d0b22a8a` 未替换、未删除。仓内已准备安装、稳定窗口验证及按哈希删除旧包的一条命令，需在本机终端执行；未改动用户数据。[报告](../reports/2026-12-03-question-card-app-install.md) · [签名与包校验](../reports/assets/2026-12-03-question-card-app-install/package-result.json) · [阻塞记录](../reports/assets/2026-12-03-question-card-app-install/installation-pending.json)

<a id="question-card-reference-20261203"></a>

## 2026-12-03 询问与选择卡片参考图还原

对应 R97 参考图还原要求。复用 `NativeChatQuestionCard` 和相关部件实现编号选项、悬停箭头、一体式输入与操作栏、蓝色聚焦边框和窄栏自适应。复用 `NativeChatDictationButton` 与 `useNativeChatDictation`。实际回传发现单选附言被主机按两个答案拒绝，在 `structuredQuestionAnswers` 中将选项文字与附言转换成一条自由回答，经过现有校验与旧版编码。[需求](../requirements.md#r97-question-card-reference-20261203) · [报告](../reports/2026-12-03-question-card-reference.md) · [源码差异](../reports/assets/2026-12-03-question-card-reference/source-changes.patch)

最终组件验证 20 个明暗状态和 12 组交互通过，单行文字与铅笔中心偏差为 0 CSS 像素。选项附言回传与既有 Claude 回复的 3 项回归测试通过。定向格式与 lint 通过，生产 JavaScript 构建通过。最终 Web 类型检查受到其他文件 `NativeChatPaneHeader.fixture.tsx` 三处缺少 `truncated`／`target` 的错误阻挡，整仓门禁在 `git merge-base origin/main HEAD` 失败。[组件记录](../reports/assets/2026-12-03-question-card-reference/input-check.json) · [回归测试](../reports/assets/2026-12-03-question-card-reference/answer-roundtrip.txt) · [类型](../reports/assets/2026-12-03-question-card-reference/typecheck-web.txt) · [门禁](../reports/assets/2026-12-03-question-card-reference/changed-check.txt)

签名候选包为 `1.4.214-local.1796281091854.c276d0b22a8a`，ASAR SHA-256 为 `a357c5f58b7d2edd5c8339c8a9785bdb3e34642e43f353d85c1fda4d891d6cc6`。固定身份与严格深度签名通过，1758 个发行文件及源码哈希一致，`.vite` 构建元数据按既有配置排除。1280 × 800／800 × 800 的明暗隐藏桌面共 4 场景通过，两步答案与选项附言完整回传，页面错误、资源请求失败和测试进程残留均为 0。[桌面回执](../reports/assets/2026-12-03-question-card-reference/desktop.json) · [包校验](../reports/assets/2026-12-03-question-card-reference/package-result.json)

用户已明确授权再次安装。本轮两次替换尝试均因自动审批超时而未执行，安装版仍为 `1.4.214-local.1796279145953.c276d0b22a8a`。候选包与备份安装命令已在报告中提供，组件浏览器、夹具服务和桌面测试进程均已关闭。[安装状态](../reports/assets/2026-12-03-question-card-reference/installation-pending.json) · [夹具关闭](../reports/assets/2026-12-03-question-card-reference/fixture-stop.txt)

<a id="question-card-response-20261203"></a>

## 2026-12-03 询问卡片响应与单层输入边框

对应 [R97 需求](../requirements.md#r97-question-card-response-20261203)。问答发送继续使用现有 `buildAskAnswerKeys`、`buildCodexAskAnswerKeys`、`sendNativeChatObservedWrites` 与 PTY 串行队列；控制步骤间隔改为 50ms，文本后的回车保留 500ms，移除末尾固定等待。队列完成只由显式确认驱动，取消后迟到确认不能改写结果；`sendAnswer` 返回是否启动，卡片同步进入忙碌态，不以估算时长判断成功。停止的第二次 Escape 保留原有 1000ms 间隔。

真实队列四项状态机测试通过，修复前同组为三失败、一通过。合成传输七项检查通过；Claude 单选 502.53ms 降至 0.96ms，自由输入 2503.97ms 降至 552.43ms，多选三项 4506.90ms 降至 203.12ms；Codex 第三项加备注 4505.36ms 降至 652.54ms，每步确认额外50ms时 4772.72ms 降至 905.84ms。数字不包含真实网络和模型生成，原始字节、ack时间及源码哈希均保留。[发送脚本](../reports/assets/2026-12-03-question-card-response/verify-delivery.mjs) · [修改前](../reports/assets/2026-12-03-question-card-response/delivery-before.json) · [修改后](../reports/assets/2026-12-03-question-card-response/delivery-after.json) · [队列测试回执](../reports/assets/2026-12-03-question-card-response/tests.txt)

Claude Code 2.1.335 的真实 PTY 隔离试验未进入问答：bare 模式返回 `No such tool available: AskUserQuestion`；完整模式首启检查 `api.anthropic.com` 报 `ENOTFOUND`，本机合成服务请求数为零。因此不声称50ms间隔通过真实TUI兼容验证。完整模式文件读取屏障检查通过，两次试验的PTY、服务和临时目录全部清理，进程不存在。[bare回执](../reports/assets/2026-12-03-question-card-response/claude-tui-bare.json) · [完整模式回执](../reports/assets/2026-12-03-question-card-response/claude-tui-full.json) · [完整模式最终屏幕](../reports/assets/2026-12-03-question-card-response/claude-tui-full-final-screen.txt)

组件验证固定1000×850视口，覆盖明暗、400/560/720/860宽度、多行、20px字号、中文候选Enter保护、附言与选项共同提交、确认前禁止重复发送、拒绝保留草稿、接受后收起。textarea无边框与outline，外框1px；69次输入反馈中位1.6ms、P95为14.6ms，修改前同样未出现秒级停顿，因此不宣称完整桌面输入问题已复现。pageerror为0，本轮browser和server关闭。[UI回执](../reports/assets/2026-12-03-question-card-response/after-ui.json) · [报告与截图](../reports/2026-12-03-question-card-response.md)

Node24.22.3/pnpm12.18.0生产构建exit0，preload与renderer启动图验证通过，本轮源码lint通过。`pnpm check:changed`因`git merge-base origin/main HEAD`失败，`tc:web`在未修改的`NativeChatPaneHeader.fixture.tsx`283/289/295行报TS2739（缺少truncated、target），未改基线或无关文件。未安装、提交或推送。[构建](../reports/assets/2026-12-03-question-card-response/build-summary.txt) · [类型](../reports/assets/2026-12-03-question-card-response/typecheck-web.txt) · [门禁](../reports/assets/2026-12-03-question-card-response/gate.txt)

<a id="code-mode-chat-ui-and-perf-20261203"></a>

## 2026-12-03 优化 Code 模式右侧会话 UI 与模式切换性能

对应 [R97 需求](../requirements.md#r97-code-mode-chat-ui-and-perf-20261203)。更新 `main.css`、`CodeConversationPanel.tsx`、`NativeChatTurnDiffRollup.tsx`、`CodeModeHost.tsx`、`AppWorkspaceShell.tsx`、`code-server-runtime.ts`、`code-server-install-bridge.ts` 与 `code-server-session.ts`：右侧停靠会话顶栏改为独立 `2rem` 细底线操作条彻底消除浮动图标遮挡正文，窄栏更改文件列表隐藏冗余绝对路径并左对齐文件名；模式切换改用 `visibility: hidden + inert` 保留 iframe 布局树，空闲预加载 `CodeModeHost`，过滤重复 dock 状态写入，并缓存不可变运行时/桥接校验且并行化主进程启动阶段。

9 个改动文件通过 `oxfmt`、`oxlint`（0 错误 0 警告）、全量 `pnpm tc:web`（0 错误）、7/7 单元测试与明暗双主题截图核验。新版 `1.4.214-local.1796279145953.c276d0b22a8a`（ASAR SHA-256 `d3cb5d2ea4bb7ddd6d35094f98e07cbb366153e5c40ef433df22a985336a6bb4`）已通过深度严格签名校验并安装运行（前台 PID `64126`），临时构建目录已清理。[安装回执](../reports/assets/2026-12-03-code-mode-chat-ui-and-perf/installation.json) · [交付报告](../reports/2026-12-03-code-mode-chat-ui-and-perf.md)

<a id="sidebar-icon-alignment-20261203"></a>

## 2026-12-03 修复侧栏嵌套仓库连接线与展开会话图标裁切

对应 [R97 需求](../requirements.md#r97-sidebar-icon-alignment-20261203)。更新 `project-header-identity.tsx`、`main.css` 与 `worktree-card-compact-agent-row.tsx`：为嵌套 Git 仓库行补充 `pl-3` 缩进并将 L 形树连接线对齐至父图标中心（`-left-0.5 w-2 rounded-bl-[5px]`），消除连接线压住 `FolderGit2` 图标的问题；在扁平渐进卡片内将 `[data-compact-agent-list='true']` 的左外边距归零并采用 `px-2` 内边距，彻底消除选中态灰底与左侧头像被 `overflow-hidden` 裁切的现象。

3 个改动文件通过 `oxfmt`、`oxlint`（0 错误 0 警告）、全量 `pnpm tc:web`（0 错误）与明暗双主题截图核验。新版 `1.4.214-local.1796278181364.c276d0b22a8a`（ASAR SHA-256 `7fbd15b9a02a87e6e6fc3fed9d6d528bd569a7b8f0a2b8740130ec838f4e53ad`）已通过深度严格签名校验并安装运行（前台 PID `41427`），临时构建目录已清理。[安装回执](../reports/assets/2026-12-03-sidebar-icon-alignment/installation.json) · [交付报告](../reports/2026-12-03-sidebar-icon-alignment.md)

<a id="question-input-alignment-20261203"></a>

## 2026-12-03 询问卡片输入文字居中修复

对应用户截图中的单行回答偏上，移除 `NativeChatQuestionAnswerField` 的 `focus:min-h-[2lh]` 和仅服务于聚焦增高的滚动逻辑，单行输入行使用现有 `py-2.5` 对称留白。默认字号文字与勾选中心偏差由约 11.5 像素降至 0.0078125 像素。[需求](../requirements.md#r97-question-input-alignment-20261203) · [报告](../reports/2026-12-03-question-input-alignment.md)

`NativeChatQuestionCardInput.fixture.tsx` 提供聚焦、失焦、空输入、窄屏长文本、多行、附言、20 像素大字号和提交中八种状态。明暗共 16 张截图通过，焦点高度、粘贴换行归一化、组合输入与 Enter、选项附言共同提交、多行编辑操作通过。格式、lint、Web 类型检查和 `build:release:javascript` 通过，整仓门禁在 `git merge-base origin/main HEAD` 失败。[组件记录](../reports/assets/2026-12-03-question-input-alignment/fixtures.txt) · [输入验证](../reports/assets/2026-12-03-question-input-alignment/input-check.json) · [构建](../reports/assets/2026-12-03-question-input-alignment/build.txt) · [门禁](../reports/assets/2026-12-03-question-input-alignment/changed-check.txt)

签名包 `1.4.214-local.1796274252301.c276d0b22a8a` 在隔离 HOME 和资料目录、合成提供方下通过明暗主题与 1280 × 800／800 × 800 四项隐藏桌面检查，两步回答回传内容完全匹配，页面错误、失败请求与残留测试进程均为 0。1746 个源文件与 renderer 哈希验证通过，固定身份与深度严格签名通过，ASAR SHA-256 为 `49fdf570be764ee28d252082ac766550ebf474bbb0761686223c1faf1c03f05f`。[桌面结果](../reports/assets/2026-12-03-question-input-alignment/desktop.json) · [签名核验](../reports/assets/2026-12-03-question-input-alignment/package-result.json)

该中间包安装因自动审批超时而未执行。用户随后已授权再次安装，并补充参考图还原要求，输入居中修复已纳入新版。最终候选包及当前安装状态见新版报告，原记录作为历史证据保留。[原安装记录](../reports/assets/2026-12-03-question-input-alignment/installation-pending.json) · [参考图新版](../reports/2026-12-03-question-card-reference.md)

<a id="usage-refresh-performance-20261203"></a>

## 2026-12-03 用量刷新扫描性能修复

对应 [R97 需求](../requirements.md#r97-usage-refresh-performance-20261203)。根因为扫描器 `UsageScanReadBudget` 按 32 MiB/s 人为等待；删除读取预算，检查点逻辑移至 `usage-scan-checkpoint.ts`，保留原流式解析、并发边界、去重及续读。按固定 T3 UsageService 的后台持久化顺序，将报告写盘与遥测移出扫描等待路径，未完成工作由 shutdown flush 等待，写盘失败保留日志。[报告](../reports/2026-12-03-usage-refresh-performance.md) · [源码差异](../reports/assets/2026-12-03-usage-refresh-performance/source-changes.patch)

前端移除按钮先 setRange 再 refresh 的重复操作，统一分钟截止时间；读取阶段直接提升强刷优先级，同窗口已有结果时省略扫描前读取。投影函数提取后继续校验 scope、range、untilTime 和主机 epoch，没有改图表渲染源码。[文件与哈希](../reports/assets/2026-12-03-usage-refresh-performance/changed-files.json)

只读生产扫描比较固定来源缓存路径集：Codex 710 文件约 1.483 GB，空缓存 44030.49 ms / 2864.84 ms，已有缓存 522.90 ms / 45.06 ms；Claude 191 文件 589583429 字节，空缓存 17549.29 ms / 644.65 ms，已有缓存 5.38 ms / 2.91 ms。前后值按“修改前 / 修复后”排列；不含目录发现和缓存读写，未清 OS 文件缓存。Claude 稳定输入数值哈希相同；Codex 每轮有一个活跃文件增长，不宣称真实数据跨轮等价。缓存及报告写入数为零。[Codex 原始回执](../reports/assets/2026-12-03-usage-refresh-performance/codex-before.jsonl) · [Codex 当前回执](../reports/assets/2026-12-03-usage-refresh-performance/codex-benchmark.jsonl) · [Claude 原始回执](../reports/assets/2026-12-03-usage-refresh-performance/claude-before.jsonl) · [Claude 当前回执](../reports/assets/2026-12-03-usage-refresh-performance/claude-benchmark.jsonl)

合成 Codex 输入使用生产扫描器验证重复去重、缓存复用、追加续读与全扫一致；前后投影哈希一致，初始 110 token、追加后 165 token。定向回归 6 文件9项通过，投影提取后2文件3项重跑通过，最后持久化日志修改后1项通过，各进程 timeout 60。[合成修改前](../reports/assets/2026-12-03-usage-refresh-performance/synthetic-codex-before.json) · [合成当前](../reports/assets/2026-12-03-usage-refresh-performance/synthetic-codex-current.json) · [回归](../reports/assets/2026-12-03-usage-refresh-performance/tests.txt) · [最终相关测试](../reports/assets/2026-12-03-usage-refresh-performance/tests-final.txt) · [最终持久化测试](../reports/assets/2026-12-03-usage-refresh-performance/tests-persistence-final.txt)

组件夹具固定1616×780、zh-CN、Asia/Shanghai与2026-12-03T04:32Z，真实按钮和store slice配可控API等待，验证1次force scan、1次最终snapshot、忙碌反馈及完成恢复。pageerror为0，browserClosed及serverStopped均true。这是合成数据组件验证，不是Electron IPC或远程主机端到端证据。[交互回执](../reports/assets/2026-12-03-usage-refresh-performance/ui-refresh.json) · [截图](../reports/assets/2026-12-03-usage-refresh-performance/refresh-completed.png)

格式、lint、Web类型通过，Node24.22.3/pnpm12.18.0执行 `TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm build:electron-vite` 成功，main/preload/renderer均构建，preload与451 chunks、11617.1 KB启动图验证通过。最终 `timeout 900 pnpm check:changed` 仍在git merge-base失败；Node仍有更新器TS2416一项、TS2339两项，位置与前轮相同。未改基线、未安装、未提交或推送。[构建](../reports/assets/2026-12-03-usage-refresh-performance/build-summary.txt) · [Web类型](../reports/assets/2026-12-03-usage-refresh-performance/typecheck-web.txt) · [Node类型](../reports/assets/2026-12-03-usage-refresh-performance/typecheck-node.txt) · [最终门禁](../reports/assets/2026-12-03-usage-refresh-performance/gate-final.txt)

<a id="workspace-board-tab-clearance-20261203"></a>

## 2026-12-03 工作区面板与完整标签栏对齐

针对用户截图中的 tab 底部遮挡，复现确认旧共享偏移为 36 像素，实际标签栏高 48 像素。`workspace-chrome-metrics.ts` 改为引用现有 `--app-header-height`，工作区板与智能体仪表盘在普通指针下对齐 48 像素，在触控尺寸下对齐 52 像素。[需求](../requirements.md#r97-workspace-board-tab-clearance-20261203) · [报告](../reports/2026-12-03-workspace-board-tab-clearance.md)

格式、lint、Web 类型检查及生产构建通过。两种面板、明暗主题、正常及窄窗口和触控尺寸共 12 项隐藏桌面检查通过，标签底部及关闭按钮命中正确，实际关闭标签和 Escape 开关操作通过，页面错误、失败请求与测试进程残留为 0。整仓门禁因 Git 基线缺少共同祖先退出。[桌面回执](../reports/assets/2026-12-03-workspace-board-tab-clearance/desktop.json) · [测量](../reports/assets/2026-12-03-workspace-board-tab-clearance/tab-clearance.json) · [门禁](../reports/assets/2026-12-03-workspace-board-tab-clearance/changed-check.txt)

版本 `1.4.214-local.1796270175245.c276d0b22a8a` 已通过固定证书深度严格验签并原子安装，ASAR SHA-256 为 `1c45cdc423e192a10502ad989ed77e08b481e366a450e6ad1f2447faafece28b`，1,745 项源码及渲染资源哈希与构建一致。Tavro 正常退出后完成安装，用户重新打开即可使用。[安装](../reports/assets/2026-12-03-workspace-board-tab-clearance/installation.json) · [签名与内容](../reports/assets/2026-12-03-workspace-board-tab-clearance/package-result.json)

<a id="t3-usage-source-parity-20261203"></a>

## 2026-12-03 恢复 T3 原版用量界面与图表源码

对应 [R97 需求](../requirements.md#r97-t3-usage-source-parity-20261203)。固定 `pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9`，保留 MIT 版权。将完整 `UsageProviderChart`、总览视图、容器、统计明细、菜单和八个品牌图形迁入 `src/renderer/src/components/stats/t3-code/`；删除旧 `UsageChartPlot.tsx`、`usage-chart-series.ts`、`UsageBreakdown.tsx`。桌面上限为 1280 × 960 像素，正文容器 1024 像素，左右列和间距遵循原件。[报告](../reports/2026-12-03-t3-usage-source-parity.md) · [来源](../source-provenance.md#t3-usage-source-parity-20261203)

源码证据包含固定原件及哈希。图表 Git blob 为 `b19c479ccd4a3d036be8b1f87cc276e10fbe3c4e`；11 个函数 AST 严格相同：`valueFor`、`buildPeriodColumns`、`monotoneTangents`、`smoothCurve`、`curvePath`、`areaPath`、`niceScale`、`chartScale`、`valueToY`、`buildChart`、`UsageChartPlot`。图表／提示／占比条的字面布局类一致，容器除导入外结构一致，八个图形的路径、主题填充、渐变及 Antigravity 内嵌图像一致。总览检查显式排除宿主 Tooltip trigger 与未接入的 ChatGPT shared usage 控件，未声明整页业务 AST 相同。[检查脚本](../reports/assets/2026-12-03-t3-usage-source-parity/verify-source.mjs) · [17 项源码对照](../reports/assets/2026-12-03-t3-usage-source-parity/source-parity.json)

数据层为 Claude、Codex、OpenCode、Muse 接入统一 `untilTime`、24 小时窗口、小时桶与每模型 daily／hourly。事件保留在现有缓存内，不新增账本；Claude／Codex／OpenCode 缓存版本为 8，Muse 为 3，Claude 投影为 3，旧缓存保留 enabled 后重扫。scope、range、untilTime、host epoch 共同约束响应写回。OpenCode 只有会话累计数据时报告小时覆盖不足；类型费用和缓存节省只聚合已知值。[56 个数据文件](../reports/assets/2026-12-03-t3-usage-source-parity/data-files.txt) · [数据验证与来源](../reports/assets/2026-12-03-t3-usage-source-parity/data-verification.txt)

定向测试为 `usage-window-accounting.test.ts`、`usage-cost-accounting.test.ts`、`rolling-usage-resume.test.ts`、`rolling-message-usage.test.ts`、`usage-window-consistency.test.ts`，5 文件 6 项通过，用时 1.27 秒；最后 OpenCode 调整后的窗口与消息测试 2 项重跑通过，用时 244 毫秒。每次进程由 Python subprocess 硬限制 60 秒。最终 93 个现存相关文件格式检查、89 个 TypeScript 文件 lint 和 Web 类型检查退出码均为 0。[静态检查](../reports/assets/2026-12-03-t3-usage-source-parity/static-checks.json) · [Web 类型](../reports/assets/2026-12-03-t3-usage-source-parity/web-typecheck.txt)

Renderer 构建命令为 `TAVRO_BACKGROUND_LAUNCH=1 TAVRO_ELECTRON_VITE_TARGET=renderer timeout 900 pnpm run build:electron-vite --config config/electron-vite-target.config.cts`，退出码 0，用时 13.59 秒，启动图为 451 chunks、11616.6 KB minified。[构建摘要](../reports/assets/2026-12-03-t3-usage-source-parity/renderer-build.txt)

真实组件夹具固定 `2026-12-03T04:32:00.000Z`、Asia/Shanghai、zh-CN，明暗主题各检查 1616 × 780、1920 × 1080、1024 × 768、768 × 720、390 × 844，共 10 种组合。1616 视口下弹窗 x=168、y=40、宽1280、高700，内容宽976、左列288、右列664、SVG宽600高224。多选、原始图标、hover、模型独立曲线、24行小时明细、token切换、滚动、限制空状态和关闭均通过。pageerror=0、failedResources=0，browserClosed=true、serverStopped=true。[脚本](../reports/assets/2026-12-03-t3-usage-source-parity/verify-layout.mjs) · [布局及交互回执](../reports/assets/2026-12-03-t3-usage-source-parity/layout-results.json)

完整门禁未通过：`pnpm check:changed` 退出码1，报 `git merge-base origin/main HEAD` 失败。Node 类型有范围外诊断：`updater-install-execution.ts(24,11)` 的 TS2416 `macStagedInstallAttempt`，以及 `updater-mac-install-preflight.ts(30,41)`、`(51,12)` 的 TS2339 `isMacStagingDeferredToInstall`。没有修改基线、安装或提交。本轮界面证据为合成数据；速度价格、四类新增扫描源、跨环境聚合、价格覆盖和共享用量仍未接入。[门禁输出](../reports/assets/2026-12-03-t3-usage-source-parity/changed-check.txt) · [当前文件与哈希](../reports/assets/2026-12-03-t3-usage-source-parity/changed-files.json)

<a id="workspace-board-icon-refinement-20261203"></a>

## 2026-12-03 看板图标小尺寸优化

按用户再次优化图标的要求，`WorkspaceBoardIcon.tsx` 调整为圆角完整面板和高低错落的三列卡片，继续使用主题颜色与 0.2 填充层。原图形与修改图形均有来源记录。2 个文件的格式及 lint、全量 Web 类型检查和生产 JavaScript 构建通过，4 张工具栏组件截图已目视核对，其中首张记录一个未注明地址的 404。[报告](../reports/2026-12-03-workspace-board-icon-refinement.md) · [需求](../requirements.md#r97-workspace-board-icon-refinement-20261203) · [截图回执](../reports/assets/2026-12-03-workspace-board-icon-refinement/fixtures.json) · [构建](../reports/assets/2026-12-03-workspace-board-icon-refinement/build.txt)

用户授权继续后，核实并行任务更新的安装版 `1.4.214-local.1796267104588.c276d0b22a8a` 已包含新版图标。独立副本在 1280 × 800 隐藏窗口通过浅深主题、图形路径、悬停提示、鼠标与键盘开关及定位交互检查，页面错误、失败请求和测试进程残留均为 0。副本与安装版的 18,290 项文件、链接及权限记录完全一致，ASAR SHA-256 为 `f4ec908d62ff7db7ac066ec336cc5ceb4f88a4536bd83bf2e0cae9006b0fd665`。两者均通过系统深度严格签名验证，固定 Team 为 `GLW4LC32UW`。[桌面回执](../reports/assets/2026-12-03-workspace-board-icon-refinement/desktop.json) · [安装回执](../reports/assets/2026-12-03-workspace-board-icon-refinement/installation.json) · [签名](../reports/assets/2026-12-03-workspace-board-icon-refinement/signatures.json)

整仓门禁仍因 `git merge-base origin/main HEAD` 缺少共同祖先退出。此前审批超时和沙箱签名失败记录作为历史证据保留，当前交付状态已更新。[早期打包失败](../reports/assets/2026-12-03-workspace-board-icon-refinement/package.txt) · [增量门禁](../reports/assets/2026-12-03-workspace-board-icon-refinement/changed-check.txt) · [交付状态](../reports/assets/2026-12-03-workspace-board-icon-refinement/delivery-state.json)

<a id="workspace-phosphor-icons-20261202"></a>

## 2026-12-03 完成工作区底栏 Phosphor 图标替换

对应 12 月 2 日的 [R97 需求](../requirements.md#r97-workspace-phosphor-icons-20261202)。侧栏「工作区板」采用 Phosphor Kanban Duotone，相邻「显示当前项」采用 Crosshair Simple Duotone。固定官方 `@phosphor-icons/core@2.1.1`，核验下载完整性与图形路径，保留 MIT 许可证、版权和来源。图标使用 `currentColor`、20 像素图形与既有 36 像素按钮。[报告](../reports/2026-12-02-workspace-phosphor-icons.md) · [来源](../reports/assets/2026-12-02-workspace-phosphor-icons/source.json) · [几何核验](../reports/assets/2026-12-02-workspace-phosphor-icons/source-geometry.json)

最终 Web 类型检查、5 个源码文件及桌面脚本的格式和 lint 通过。生产 JavaScript 构建及签名候选包生成成功。`timeout 900 pnpm check:changed` 因 `git merge-base origin/main HEAD` 缺少共同祖先退出。早期类型检查中的并行夹具错误已在最终重跑时消失。[类型检查](../reports/assets/2026-12-02-workspace-phosphor-icons/typecheck-web.txt) · [格式](../reports/assets/2026-12-02-workspace-phosphor-icons/source-format.txt) · [lint](../reports/assets/2026-12-02-workspace-phosphor-icons/source-lint.txt) · [构建](../reports/assets/2026-12-02-workspace-phosphor-icons/build.txt) · [门禁](../reports/assets/2026-12-02-workspace-phosphor-icons/changed-check.txt)

签名安装包的独立副本在 1280 × 800 隐藏窗口完成浅深主题核验。检查两枚图标的官方路径、透明层、无障碍属性及尺寸，工作区板鼠标打开、Enter 打开与 Esc 关闭，定位展开当前项目，空状态定位禁用，以及首次位置提示正常消失。最终页面错误、失败资源请求和测试进程残留均为 0。[桌面回执](../reports/assets/2026-12-02-workspace-phosphor-icons/desktop.json) · [浅色底栏](../reports/assets/2026-12-02-workspace-phosphor-icons/desktop-toolbar-light.png) · [深色底栏](../reports/assets/2026-12-02-workspace-phosphor-icons/desktop-toolbar-dark.png)

交付核验安装版为 `1.4.214-local.1796264691530.c276d0b22a8a`，由并行任务的安装包包含本次图标替换。测试副本与 `/Applications/Tavro.app` 的全部 18,288 个文件或链接条目一致，差异为 0。ASAR SHA-256 为 `b0baa7414b030871fbd56c8360e364a3a2c232c2c424cf864a46318106550a0c`，条目清单 SHA-256 为 `6bdba9a35d248daf1f7b167eff8d58b89c73672556d953549a0baf8174e6cf89`。两枚图标均位于 `App-BHeHa0Es.js`，资源 SHA-256 为 `31f05f649ea129a47d960d419e42e5b976330455a396b73eaf9c1a72fbd84bb0`。深度严格签名校验退出码 0，Team 为 `GLW4LC32UW`。[安装回执](../reports/assets/2026-12-02-workspace-phosphor-icons/installation.json) · [签名](../reports/assets/2026-12-02-workspace-phosphor-icons/signatures.json)

<a id="compact-unified-model-trigger-20261203"></a>

## 2026-12-03 统一全部对话智能体模型与思考等级触发器并校准 Kernex 等宽

对应 [R97 需求](../requirements.md#r97-compact-unified-model-trigger-20261203)。更新 `main.css`、`NativeChatPickerTrigger.tsx`、`NativeChatSessionOptionPickers.tsx`、`NativeChatSessionOptionPopover.tsx`、`use-native-chat-model-effort.ts`、`native-chat-model-settings.ts`、`native-chat-session-option-set.ts`、`native-chat-model-brand.ts`、`NativeChatModelIcon.tsx` 与 `NativeChatComposerActions.tsx`：全量真实对话智能体统一渲染「品牌图标 + 模型名 / 来源 · 思考等级 + 信号格」触发器，支持 `category: 'thought_level'` 非 `effort` 键名、自定义 API 网关回退五档、Antigravity 已登录账号展示与无多档模型 `Standard` 轮廓信号格；触发器文字区统一固定为 `4.5rem`（与 `Kernex` 一致），来源区弹性收缩且超长文字自动渐隐轮播。

12 个改动文件通过 `oxfmt`、`oxlint`（0 错误 0 警告）、全量 `pnpm tc:web`（0 错误）、8/8 单元测试与明暗五场景截图核验。新版 `1.4.214-local.1796267104588.c276d0b22a8a`（ASAR SHA-256 `f4ec908d62ff7db7ac066ec336cc5ceb4f88a4536bd83bf2e0cae9006b0fd665`）已通过深度严格签名校验并安装运行（前台 PID `1410`），临时构建目录已清理。[安装回执](../reports/assets/2026-12-03-compact-unified-model-trigger/installation.json) · [交付报告](../reports/2026-12-03-compact-unified-model-trigger.md)

<a id="effort-blue-tiers-20261203"></a>

## 2026-12-03 重设思考等级低档蓝系色阶

对应 [R97 需求](../requirements.md#r97-effort-blue-tiers-20261203)。更新 `main.css`、`effort-slider.module.css`、`NativeChatPickerTrigger.tsx` 与 `effort-slider.fixture.tsx`，将 `Low / Medium / High` 的信号格、输入框等级文字、滑杆档位名、轨道渐变、滑块外圈与切档波纹由灰色重设为 `sky` 浅蓝、`blue` 经典蓝与 `indigo` 靛蓝微光，平滑衔接 `Extra High` 与 `Max` 的 `--lumesec` 紫色光效，并对真实禁用滑杆增加降饱和区分；同步收口 `NativeChatCcSwitchControl` 可选 `currentClientApp` 类型使全量 `pnpm tc:web` 零错误通过。

改动文件通过 `oxfmt`、`oxlint`（0 错误 0 警告）、全量 `pnpm tc:web`、`effort-tier.test.ts`（2/2）与明暗五档组件截图核验。新版 `1.4.214-local.1796264170327.c276d0b22a8a`（ASAR SHA-256 `604ec132e1af79ec21202b6300380383b32814120e3352671038f3964d8b1411`）已严格签名并安装运行（前台 PID `29604`），临时构建目录已清理。[安装回执](../reports/assets/2026-12-03-effort-blue-tiers/installation.json) · [交付报告](../reports/2026-12-03-effort-blue-tiers.md)

<a id="gemini-provider-and-question-card-20261203"></a>

## 2026-12-03 接入已登录 Gemini / Antigravity 提供商并落地新版「询问卡片」

对应 [R97 需求](../requirements.md#r97-gemini-provider-and-question-card-20261203)。新增 `use-antigravity-provider-sources.ts` 接入 `accounts.antigravityList` / `Select`，扩展 `NativeChatModelSources.tsx`、`use-native-chat-model-browser.ts`、`use-native-chat-cc-switch.ts`、`NativeChatProviderField.tsx`、`NativeChatSessionOptionPopover.tsx` 与 `open-model-route-chat.ts` 支持 `antigravity` 客户端分组与新会话发起；同步按 Tavro 原生主题令牌重构 `NativeChatQuestionCard`、`NativeChatQuestionCardHeader`、`NativeChatQuestionOption`、`NativeChatQuestionAnswerField`、`NativeChatQuestionCardParts` 与 `NativeChatPromptCollapse`，实现多步直跳胶囊、一键采纳推荐、选方案与附言共存、按需预览与收起提醒条。

20 个文件通过 `oxfmt`、`oxlint`（0 错误 0 警告）及定向 Web 类型检查，12 项单元测试与明暗共 4 张组件截图均已通过。新版 `1.4.214-local.1796263657434.c276d0b22a8a`（ASAR SHA-256 `2fbbbf6ad335babb1d57b09c7f8e40389908f47d22e5426ba255129e297f67ce`）已严格签名并安装运行（前台 PID `12167`），临时构建目录已清理。[安装回执](../reports/assets/2026-12-03-gemini-provider-and-question-card/installation.json) · [交付报告](../reports/2026-12-03-gemini-provider-and-question-card.md)

<a id="codex-provider-switch-fallback-20261203"></a>

## 2026-12-03 修复 Codex 切换官方账号后 `tavro_cc_switch` 未配置报错

对应 [R97 需求](../requirements.md#r97-codex-provider-switch-fallback-20261203)。在 `codex-resume-provider-configuration-missing.ts` 与 `codex-structured-thread-open.ts` 中扩展缺失提供方识别至 `thread/fork`，当用户已明确切换至新 `modelProvider` 且 Codex 对 `thread/resume` 与 `thread/fork` 均报旧提供方未配置时，自动标记 `supersededThreadId` 并在新提供方上启动续接线程并校验最终来源。3 个文件通过 `oxfmt`、`oxlint`（0 错误 0 警告）及定向 Node 类型检查，`codex-route-thread-open.test.ts` 12 项单测全部通过。新版 `1.4.214-local.1796262153780.c276d0b22a8a`（ASAR SHA-256 `dc2eb54f573f638405ea0b76c811e3ce793b8b2d3c7310c684ea464690c8992e`）已严格签名并安装运行（前台 PID `70991`），临时构建目录已清理。[测试输出](../reports/assets/2026-12-03-codex-provider-switch-fallback/tests.txt) · [安装回执](../reports/assets/2026-12-03-codex-provider-switch-fallback/installation.json) · [交付报告](../reports/2026-12-03-codex-provider-switch-fallback.md)

<a id="provider-picker-selectable-20261203"></a>

## 2026-12-03 修复「选择提供商」弹窗无法选择账号

对应 [R97 需求](../requirements.md#r97-provider-picker-selectable-20261203)。在 `NativeChatModelSources.tsx` 移除会话运行中对当前客户端账号列表的整组禁用，并将锁定提示固定展示在标题栏下方；在 `use-native-chat-model-browser.ts` 与 `NativeChatSessionOptionPopover.tsx` 区分空闲直接切换与运行中点选浏览，同步更新选中高亮与左下角提供方标签。4 个文件通过 `oxfmt`、`oxlint`（0 错误 0 警告）及定向前端类型检查，明暗两张组件截图已归档。新版 `1.4.214-local.1796261643278.c276d0b22a8a`（ASAR SHA-256 `c719b90674ab1e9adadc67e018d84b314cb487d97ad3896ad57d04e634344aac`）已严格签名并安装运行（前台 PID `58269`），临时构建目录已清理。[安装回执](../reports/assets/2026-12-03-provider-picker-selectable/installation.json) · [交付报告](../reports/2026-12-03-provider-picker-selectable.md)

<a id="effort-fallback-marquee-tiers-20261203"></a>

## 2026-12-03 思考等级目录回退、触发器账号悬浮轮播与五档特效升级

对应 [R97 需求](../requirements.md#r97-effort-fallback-marquee-tiers-20261203)。在 `native-chat-model-settings.ts`、`use-native-chat-model-effort.ts` 与 `NativeChatSessionOptionPopover.tsx` 中移除目录不可达时的阻塞错误提示，自动回退至可滑动的五档选项；在 `NativeChatPickerTrigger.tsx` 与 `main.css` 实现 `96px` 账号名上限与悬浮平滑轮播，保持右侧思考等级永不截断；新增 `effort-tier.ts`，在保持现有布局外观不变的前提下，为 `ModelPickerEffortMeter` 与 `EffortSlider` 接入五档色阶（灰白常亮、白色常亮、淡紫色微光、紫色呼吸光与光晕）及 `--lumesec` 粒子、波纹、呼吸光与流光动画。

12 个修改文件通过 `oxfmt`、`oxlint`（0 错误 0 警告）与定向前端类型检查，4 项新增单测与深浅两张组件截图均已验证通过。新版 `1.4.214-local.1796260818799.c276d0b22a8a`（ASAR SHA-256 `6243ccb318a67c2b0fca9be8a2c2f3baaf755a4e28f15bf3b42bd62842c2c4c7`）已通过深度严格签名校验并安装运行（前台 PID `39251`），临时构建目录已清理。[安装回执](../reports/assets/2026-12-03-effort-fallback-marquee-tiers/installation.json) · [交付报告](../reports/2026-12-03-effort-fallback-marquee-tiers.md)

<a id="usage-modal-size-20261203"></a>

## 2026-12-03 使用量弹窗加宽、加高

对应 [R97 尺寸需求](../requirements.md#r97-usage-modal-size-20261203)。`T3UsageModalHost` 的宽度上限从 960px 调整为 1280px，高度上限从 736px 调整为 896px；沿用 Dialog 组件，并显式保留左右至少 16px、上下至少 28px 的窗口边距。产品源码仅变更一行尺寸类名。[本轮差异](../reports/assets/2026-12-03-usage-modal-size/source-changes.diff)

Node 24.22.3、pnpm 12.18.0 下，目标文件格式与 lint 通过；renderer 构建退出码 0，耗时 13.54 秒，启动图校验覆盖 450 个 chunk。`timeout 900 pnpm check:changed` 退出码 1，失败于 `git merge-base origin/main HEAD`，未改动仓库的分支或基线。[验证记录](../reports/assets/2026-12-03-usage-modal-size/verification.json)

真实组件在无头 Chrome 中使用已有合成夹具渲染，明暗两种主题、四种视口共八组尺寸断言通过。1920 × 989 下弹窗为 1280 × 896；1440 × 900 下为 1280 × 844；1024 × 768 下为 992 × 712；768 × 720 下为 736 × 664。六项交互检查覆盖内容滚动时顶部固定、Esc 关闭、限制页打开及关闭按钮。最终页面错误和失败资源请求均为 0。[尺寸与交互回执](../reports/assets/2026-12-03-usage-modal-size/layout-results.json)

首次布局脚本在窗口尺寸过渡结束前采样而失败；改为等待实际尺寸稳定后通过，原失败保留在证据目录。源码与前端构建已交付，系统安装版未替换。[完整报告与截图](../reports/2026-12-03-usage-modal-size.md)

<a id="sidebar-session-status-indicators-20261202"></a>

## 2026-12-02 侧栏会话全状态标识与多会话渐进分组重构

对应 [R97 需求](../requirements.md#r97-sidebar-session-status-indicators-20261202)。在 `CompactAgentBrandAvatar.tsx` 与 `compact-agent-status-presentation.ts` 中落地 11 种会话状态的双通道呈现（20px 品牌头像旋转绿弧 / 脉冲微标 + 右侧语义胶囊），覆盖进行中、监控中、待确认、待输入、未读/已读完成、待审、失败、待核实、已中断与空闲，并在 `zh` / `en` / `zh-Hant` 补齐词条。

同步修复多会话工作区卡片的四项布局回归：新增 `WorktreeCardMultiSessionGroup.tsx` 以无边框三层渐进树替代重边框大盒子与 `2 个智能体` 第四层，在 `option-dom.ts` 与 `main.css` 拦截命令式导航对渐进卡片外层绘框，在 `default-workspace-card.json` 隐藏项目组内重复的目录胶囊与主分支房屋图标，并移除 `worktree-card-compact-agent-row.tsx` 标题后的 `- Codex` 品牌回退后缀。9 个文件 `oxfmt` / `oxlint`（0 错误 0 警告）、定向 Web 类型检查、3 个测试文件 12 项单测与 4 张深浅色组件截图全部通过。已安装至 `/Applications/Tavro.app` 的版本为 `1.4.214-local.1796228638948.c276d0b22a8a`（ASAR SHA-256 `463b35655349d42bb8cd882563965f8e2e6355f8516e8587c5405068bbb2e1e8`），前台 PID `57893`，严格签名通过且临时构建目录已清理。[安装回执](../reports/assets/2026-12-02-sidebar-session-status-indicators/installation.json) · [交付报告](../reports/2026-12-02-sidebar-session-status-indicators.md)

<a id="sidebar-agent-delete-folder-hover-20261202"></a>

## 2026-12-02 侧栏删除智能体与文件夹悬停分隔线

智能体行右键菜单增加「删除智能体」，按被点击行的 pane key 固定聊天、所属主机与远端配对版本，复用既有聊天删除确认流程。子智能体、终端和不属于当前工作区的行无法解析成其他聊天的删除目标。仓库与文件夹组标题悬停时使用侧栏边框色显示 1 像素底线。另修正侧栏活动筛选的类型引用和 `item` 行标记。[R97 需求](../requirements.md#r97-sidebar-agent-delete-folder-hover-20261202) · [交付报告](../reports/2026-12-02-sidebar-agent-delete-folder-hover.md)

完成记录包含 3 个文件的 9 项定向检查、Web 类型检查、13 个源码文件的格式与 lint，以及 11 个语言文件格式检查。均通过。`timeout 900 pnpm check:changed` 因 `git merge-base origin/main HEAD` 缺少共同祖先而退出。[定向检查](../reports/assets/2026-12-02-sidebar-agent-delete-folder-hover/targeted-tests.txt) · [类型检查](../reports/assets/2026-12-02-sidebar-agent-delete-folder-hover/typecheck-web.txt) · [增量门禁](../reports/assets/2026-12-02-sidebar-agent-delete-folder-hover/changed-check.txt)

签名安装版的独立副本在 1280 × 800 隐藏窗口中完成实测。两个合成聊天中，激活第一个、右键第二个后，取消保留两者，确认只删除第二个。第一个历史仍含原始提问，第二个查询返回 `not-found`。浅深主题的仓库、文件夹组悬停线均为 1 像素，标题高 36 像素，悬停前后位置与高度一致，移到子项后清除。测试进程残留为 0。[桌面回执](../reports/assets/2026-12-02-sidebar-agent-delete-folder-hover/desktop.json) · [完整菜单](../reports/assets/2026-12-02-sidebar-agent-delete-folder-hover/delete-menu.png) · [文件夹组](../reports/assets/2026-12-02-sidebar-agent-delete-folder-hover/group-hover-light.png)

安装版 `1.4.214-local.1796215752510.c276d0b22a8a` 与测试副本全部 18,289 个文件或链接条目一致，包含 ASAR 外 renderer 资源。ASAR SHA-256 为 `41761d28786446ee614f48489017981978a231638614f8378d3e8aec2bd1dfc8`，整个包的条目清单 SHA-256 为 `e8a08de18d9ad0507c3390d4d5da491d15c8f01974dc9eb4203a5364a49dc385`。系统环境的 `codesign --verify --deep --strict` 退出码 0。[安装与签名回执](../reports/assets/2026-12-02-sidebar-agent-delete-folder-hover/installation.json)

<a id="usage-overview-loading-20261202"></a>

## 2026-12-02 用量总览加载状态与真实数据核对

确认弹窗与图表移植自 T3 Code，数据来自 Tavro 的本地扫描服务。真实宿主已返回 Codex 632 个会话、28,135 条事件，最近扫描耗时约 42 秒。设置页与弹窗复用同一反馈组件，加载、扫描、失败与空结果不再共用“尚未找到”提示。22 张明暗夹具截图、11 项界面断言、已有聚合测试、定向 lint 与 renderer 构建通过；整仓检查仍有失败，提示修复尚未更新到系统安装包。[R97 需求](../requirements.md#r97-usage-overview-loading-20261202) · [报告与证据](../reports/2026-12-02-usage-overview-loading.md)

<a id="english-thinking-levels-20261202"></a>

## 2026-12-02 模型与思考等级英文规范显示

统一聊天输入区触发器、思考滑杆、Bot 模型选择器和源代码管理设置中的全部思考等级显示为标准英文（`None`、`Off`、`Minimal`、`Low`、`Medium`、`High`、`Extra high`、`Max`、`Ultra`、`Ultracode` 及简写 `Min`、`Med`、`XHigh`），并在选项标签解析中增加大小写归一化。2 项新增单测、Oxlint（0 错误 0 警告）及深浅色组件截图验证通过。已安装版本 `1.4.214-local.1796215752510.c276d0b22a8a`（ASAR SHA-256 `41761d28786446ee614f48489017981978a231638614f8378d3e8aec2bd1dfc8`），前台 PID `88570`，临时构建产物已清理。[R97 需求](../requirements.md#r97-english-thinking-levels-20261202) · [安装回执](../reports/assets/2026-12-02-english-thinking-levels/installation.json) · [交付报告](../reports/2026-12-02-english-thinking-levels.md)

<a id="composer-buttons-t3-usage-providers-folders-20261202"></a>

## 2026-12-02 发送/暂停按钮、T3 Code 用量弹窗与智能体提供方及侧栏文件夹徽标

本轮同步完成四项桌面端界面升级与 T3 Code MIT 源码复用，并完成 macOS ARM64 签名安装。输入区发送与停止按钮拆分为 `composer-send` 与 `composer-stop` 变体，空草稿柔和、就绪高对比、运行中双环脉冲、停止中旋转加载；T3 Code 用量总览与实时配额限制弹窗直接挂载至底栏「用量」按钮、左侧 App Rail 与配额浮层；T3 Code 双栏主从式「智能体提供方」面板直接落地在设置与 App Rail 入口；侧栏 Git 项目与文件夹项目组统一改用 20px 双色圆角文件夹徽标。

5 组组件夹具的深浅色共 10 张截图均经目视核验，15 项定向单测与回归测试、26 个修改文件 Oxlint（0 警告 0 错误）及对应前端类型检查全部通过。已安装至 `/Applications/Tavro.app` 的版本为 `1.4.214-local.1796215005001.c276d0b22a8a`（ASAR SHA-256 `ff3366c73c4ea12c548ca16e38d7f27f7a342c80068fdfa8a26e13617f191987`），深度严格签名校验通过，前台主进程 PID `65595` 与同版本守护进程 PID `65955` 运行正常，旧包及 `dist/`、`out/` 已清理。[R97 需求](../requirements.md#r97-composer-buttons-t3-usage-providers-folders-20261202) · [来源登记](../source-provenance.md) · [安装回执](../reports/assets/2026-12-02-composer-buttons-t3-usage-providers-folders/installation.json) · [交付报告](../reports/2026-12-02-composer-buttons-t3-usage-providers-folders.md)

<a id="antigravity-auth-proxy-20261202"></a>

## 2026-12-02 Antigravity 普通图标登录与 Tavro 代理

独立版从 macOS 普通应用入口重开后，后台在 16:28:05 确认账号有效。Tavro 登录、额度、聊天及两种本地终端启动路径已接入同一代理处理，官方 agy 1.5.22 用现有账号查到额度。七个运行时源文件对应的构建代码与已安装的签名包一致。45 项定向测试和主进程构建通过，整仓增量检查仍有失败。[R97 需求](../requirements.md#antigravity-auth-proxy-20261202) · [验证报告](../reports/2026-12-02-antigravity-auth-proxy.md)

<a id="chat-link-hover-model-selection-20261202"></a>

## 2026-12-02 聊天链接悬停目标与订阅型号手选

旧安装版缺少「9000 入口」的悬停提示。最终签名版显示包含端口、查询串和片段的完整目标。294 字符网址折为四行，文件提示带工作区绝对路径。三种链接均能用 Tab 显示、Esc 收起，悬停请求数为 0。点击打开后服务收到一次 GET，打开报告后编辑器光标在第 7 行。[旧版实测](../reports/assets/2026-12-02-chat-link-hover-model-selection/links/before/result.json) · [签名版实测](../reports/assets/2026-12-02-chat-link-hover-model-selection/links/fixed/result.json)

同一签名包使用两个合成订阅账号，验证只选账号时显示文字，手选当前型号后显示紫边，再次选择及同型换号后继续保留。关闭应用再开，聊天和 Code 侧栏均恢复选中态。两条合成旧记录中，只有带成功手选回执的那条恢复为胶囊。[初次选择](../reports/assets/2026-12-02-chat-link-hover-model-selection/model/after/result.json) · [重开聊天和 Code](../reports/assets/2026-12-02-chat-link-hover-model-selection/model/reopen/result.json) · [迁移输入](../reports/assets/2026-12-02-chat-link-hover-model-selection/model/seed/result.json)

安装位置 `/Applications/Tavro.app` 的版本为 `1.4.214-local.1796196739314.c276d0b22a8a`，ASAR SHA-256 为 `74c860f8aea44b01d6240841bd4e45ed95cb2eb7a3461d8bb14d51dafd220e51`。安装内容与两支桌面实测相符，深度签名检查通过。24 项定向测试和 Web 类型检查通过。整仓增量检查缺少共同祖先，Node 类型检查在更新器报告三个既有错误。[安装核验](../reports/assets/2026-12-02-chat-link-hover-model-selection/checks/installation.json) · [包内核验](../reports/assets/2026-12-02-chat-link-hover-model-selection/checks/installed-content.json) · [R97 需求](../requirements.md#r97-chat-link-hover-model-selection-20261202) · [交付报告](../reports/2026-12-02-chat-link-hover-model-selection.md)

<a id="sidebar-project-folders-20261202"></a>

## 2026-12-02 侧栏项目文件夹标识

工作区侧栏的仓库行使用项目色文件夹标出展开状态，名称后可见仓库头像或自选图标。项目组沿用树形图标及目录层级。离屏验证覆盖 4 个场景、两种主题，包含同一头像的两个仓库，以及窄侧栏的内层 Git 仓库。[折叠项目](../reports/assets/2026-12-02-sidebar-project-folders/sidebar__worktree-list__rows__ProjectHeaderIdentity--siblingProjectFolders.light.png) · [窄侧栏](../reports/assets/2026-12-02-sidebar-project-folders/sidebar__worktree-list__rows__ProjectHeaderIdentity--nestedFolderRepositoryNarrow.dark.png)

项目外观 4 个测试、Web 类型检查、7 个文件的格式和 lint、Electron 生产构建均通过。整仓增量检查在查找当前分支与 `origin/main` 的共同祖先时退出。[R97 需求](../requirements.md#r97-sidebar-project-folders-20261202) · [交付报告](../reports/2026-12-02-sidebar-project-folders.md)

<a id="selected-model-t3-source-20261202"></a>

## 2026-12-02 手选模型胶囊与 T3 Code 用量源码

普通聊天和 Code 共用模型按钮。默认值、运行时上报和只选来源时显示文字，手选型号保存后显示紫边胶囊。参考画布为 264 × 53，胶囊位于 (18, 6)，大小为 214 × 36。品牌、副标题、五柱和箭头边界吻合。同文案组件的标题和闪电边缘最多相差 1 像素；桌面目录使用带连字符的型号，标题右缘差 7 像素。[参考对比](../reports/assets/2026-12-02-model-button-t3-usage/model-button-comparison.png) · [组件测量](../reports/assets/2026-12-02-model-button-t3-usage/model-button-checks.json) · [桌面测量](../reports/assets/2026-12-02-model-button-t3-usage/packaged/full-status/reference-bounds.json)

签名包在 1440 × 960 隐藏窗口中，从聊天输入框手选模型，再进入 Code 核实选中项。两处胶囊均为 214 × 36，默认态保留纯文字。测试时发现的 32 个自有进程已全部退出。[聊天默认](../reports/assets/2026-12-02-model-button-t3-usage/packaged/chat-default.png) · [聊天选中](../reports/assets/2026-12-02-model-button-t3-usage/packaged/chat-selected.png) · [Code 选中](../reports/assets/2026-12-02-model-button-t3-usage/packaged/code-selected.png)

同一签名包另用五档测试目录，从真实模型菜单选择 Max 并开启 Fast。保存的档位为 `max` 和 `fast`，五根强度柱的不透明度均为 1，闪电显示开启。此轮 23 个测试进程均已退出。[桌面按钮](../reports/assets/2026-12-02-model-button-t3-usage/packaged/full-status/chat-max-fast-button.png) · [完整状态回执](../reports/assets/2026-12-02-model-button-t3-usage/packaged/full-status/packaged-ui.json)

用量显示直接移植自 T3 Code 提交 `34846ca8d66b90e6da7323c447e24c2631e50cf9`，保留 MIT 许可。签名包在「设置」的「统计和使用情况」扫描出 4 条合成会话，共 112,000 Token、12.50 美元。两个模型分别为 7.25 和 5.25 美元。另通过服务与 preload 检查 Claude、Codex、OpenCode 的每日费用，覆盖零费用、部分缺价与整天无价。[按日明细](../reports/assets/2026-12-02-model-button-t3-usage/packaged/usage-tokens-days.png) · [桌面实测](../reports/assets/2026-12-02-model-button-t3-usage/packaged/packaged-ui.json) · [每日费用](../reports/assets/2026-12-02-model-button-t3-usage/daily-cost.json)

安装包 ASAR 的 SHA-256 为 `5fa7aefe5289787dd108d27257d02d0709314050ef8b95e83acdbcdbe6ddbac2`。已将安装内容与桌面实测、源码构建逐一比对。[包内文件](../reports/assets/2026-12-02-model-button-t3-usage/packaged/installed-content.json) · [源码登记](../source-provenance.md#t3-usage-source-20261202) · [R97 需求](../requirements.md#r97-selected-model-t3-source-20261202) · [交付报告](../reports/2026-12-02-model-button-t3-usage.md)

<a id="provider-retry-route-20261202"></a>

## 2026-12-02 失败后切换提供方重试

旧版实测显示，直接用户消息被提供方明确拒收时，日志保存了 `providerRejected` 与 `neverReachedAgent: true`，却没有生成重试卡。实时处理和旧会话恢复现共用同一套建卡逻辑。结果不明、已有接收证据或已由同正文后续发送替代的记录不会从旧会话恢复成卡。普通排队消息保留入队时的选项。[旧安装版复现](../reports/assets/2026-12-02-provider-retry-routing/before-fix/result.json) · [SQLite 恢复回归](../../src/main/native-chat/agent-session-journal/journal-domain-input-recovery.test.ts)

最终签名包在隔离资料和两个本机 HTTP 提供方上实测，提供方一收到一次 `gpt-5.4 / low` 并返回 403。切换来源后，点击原卡「重试」，提供方二收到一次 `gpt-5.5 / high` 并返回 200。两次完整正文哈希相同，日志中 `rejected` 和 `accepted` 关联同一卡号，界面原文恰好一条。26 个测试进程均已退出。[切换时](../reports/assets/2026-12-02-provider-retry-routing/signed-ui/02-provider-two-selected.png) · [重试成功](../reports/assets/2026-12-02-provider-retry-routing/signed-ui/03-provider-two-replied.png) · [请求与日志回执](../reports/assets/2026-12-02-provider-retry-routing/signed-ui/result.json)

本次 8 个文件的 46 项测试全部通过。主进程、preload、renderer 及移动 Web 资源均完成构建。ARM64 本机开发签名版 `1.4.214-local.1796187067299.c276d0b22a8a` 已安装，深度签名校验通过。旧版 `1.4.214-local.1796182280377.c276d0b22a8a` 已移入系统废纸篓。[定向测试](../reports/assets/2026-12-02-provider-retry-routing/signed-ui/targeted-tests.txt) · [构建及签名](../reports/assets/2026-12-02-provider-retry-routing/signed-ui/build.txt) · [安装回执](../reports/assets/2026-12-02-provider-retry-routing/signed-ui/installation.json)

默认整仓门禁因没有共同 Git 基线而退出。独立 Node 类型检查复现更新器的三个既有诊断。真实账号和外部提供方未参与本次发送验证。[增量检查](../reports/assets/2026-12-02-provider-retry-routing/signed-ui/check-changed.txt) · [类型检查](../reports/assets/2026-12-02-provider-retry-routing/signed-ui/node-typecheck.txt) · [R97 需求](../requirements.md#r97-failed-provider-retry-20261202) · [交付报告](../reports/2026-12-02-provider-retry-routing.md)

<a id="tavro-cloud-sign-in-client-20261201"></a>

## 2026-12-01 Tavro Cloud 登录客户端兼容

用户在 Tavro 登录时收到 `unauthorized_client`。回调地址仅表示授权服务把拒绝结果带回 Tavro，失败发生在此前的 OAuth 授权阶段。

对比本机 Orca 1.4.278 和 Tavro 1.4.214 安装包的主进程 OAuth 配置后，发现品牌迁移将 production client ID 从 `orca-desktop` 改成了 `tavro-desktop`。`unauthorized_client` 与授权服务未登记新客户端 ID 的情况一致；没有证据表明品牌改名时服务器端也登记了新 ID。Tavro 默认配置现恢复为 `orca-desktop`；本机开发构建仍可由 `TAVRO_CLOUD_CLIENT_ID` 显式覆盖，authorize URL 与 PKCE 实现不变。

安装包标识对照确认 Orca 包含 `orca-desktop`，原 Tavro 包仅包含 `tavro-desktop`。客户端配置定向测试 3 项通过，格式与 Oxlint 通过。

隔离增量门禁对 2 个改动文件运行 28 项检查，15 项通过、13 项失败；失败诊断没有命中 OAuth 配置文件。失败涉及 updater 类型和仓库其他 ratchet。真实 Git 索引保持不变，临时索引已清理。

修改后的 Electron 主进程、preload 和 renderer 构建成功，启动图 444 chunks 校验通过，编译 bundle 中包含 `orca-desktop`。未发送真实登录请求，也没有替换 `/Applications/Tavro.app`；更新安装包后还需重新发起登录确认授权服务接受该客户端。[报告](../reports/2026-12-01-tavro-cloud-sign-in-client.md) · [安装包配置对照](../reports/assets/2026-12-01-tavro-cloud-sign-in-client/installed-client-id-comparison.json) · [构建回执](../reports/assets/2026-12-01-tavro-cloud-sign-in-client/electron-vite-build.result.json) · [门禁](../reports/assets/2026-12-01-tavro-cloud-sign-in-client/scoped-gate-result.json)

<a id="chat-translation-settings-repair-20261201"></a>

<a id="agent-environment-20261201"></a>

## 2026-12-01 Agent 环境检测与可回滚系统配置

对应[R97环境检测](../requirements.md#r97-agent-environment-20261201)。聊天和Agent设置共用检测Sheet，跟随真实执行主机读取持久报告；首次没有报告或手动重检才联网。显示出口、定位服务、时区、地区、首选语言与官方匿名接口响应，HTTP401不表示账号可用。

macOS一键配置显示精确原值／目标值，使用host-admin RPC提交服务端计划ID。报告限制15分钟，要求当前路线和系统原值一致；主机用户共享一份带指纹的恢复记录，先持久保存再修改，复用活进程锁。重启、部分失败与切换Agent后保留还原入口；后来的手改值不覆盖，冲突记录保留。其他平台只读，定位服务不自动修改。

4项网络边界测试通过；真实临时文件service测试2项通过，验证不联网重开、原始null值恢复、缓存损坏仍能还原、陈旧报告／路线变化／异宿主拒绝。首次沙箱进程身份查询被阻止，获准重跑后通过。26张最终生产fixture截图覆盖13状态及浅深色，0页面错误；320px英文恢复按钮与变更预览复核通过，fixture服务及浏览器关闭。[测试](../reports/assets/2026-12-01-agent-environment/verification/service-persistence-tests-authorized.result.json) · [界面回执](../reports/assets/2026-12-01-agent-environment/renderer-verification.json)

系统事务17项通过，额外覆盖管理员授权后对原进程identity、锁和journal指纹的复核，旧授权在进程消失／锁释放／记录改变后拒绝；守卫只执行printf等无害命令。真实macOS适配器仅只读读取，配置／还原测试不写用户系统；当前目录只有Claude／Codex可见入口，Gemini共享契约不等于已接入Agent。[事务回执转录](../reports/assets/2026-12-01-agent-environment/verification/system-environment-transaction-tests.txt) · [只读脱敏摘录](../reports/assets/2026-12-01-agent-environment/verification/system-environment-adapter-readonly.txt)

最终限定39文件的门禁42项中26通过、16失败，耗时45.2秒（外层66.763秒），每项60秒／总900秒上限未触发。本轮5处类型断言和5处提前schema创建已修复；格式、lint、代码质量、关联测试、RPC目录与导入边界通过。16项失败均在此前网络任务出现，包含更新器3错、迁移及阻塞基线、本地化、runner和其他工具页React Compiler。新增59个受保护键齐全，清单剩余陈旧警告由此前58处排序差异造成。真实Git索引SHA256保持`a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`，临时仓库清理。[门禁](../reports/assets/2026-12-01-agent-environment/scoped-gate-result.json) · [归属对照](../reports/assets/2026-12-01-agent-environment/scoped-gate-analysis.json) · [保护清单](../reports/assets/2026-12-01-agent-environment/protected-copy-verification.json)

最终e2e模式桌面构建成功18.84秒，源码不变，保存2668个编译产物指纹；并非签名安装包。安装核对仍为`1.4.214-local.1796110244153.c276d0b22a8a`，ASAR为`519373ceea32e48ade4c118798729f7e0ab95c5a3eb7a5667c9a2a99068b29ab`，未替换旧App；此前签名自动审批超时和稳定签名身份问题仍保留。[构建回执](../reports/assets/2026-12-01-agent-environment/verification/desktop-build.result.json) · [报告](../reports/2026-12-01-agent-environment.md)

<a id="network-muyu-routing-20261201"></a>

## 2026-12-01 Muyu 网络侧栏与目标代理路线

对应 [R97 网络路线要求](../requirements.md#r97-network-muyu-routing-20261201)。网络侧栏改为 Muyu 双行布局：36px 标题、39px 行高、12px 域名、11px 元数据和14px路线标签，整行展开详情，独立标记，AI 解释只追加当前聊天草稿。默认显示 Tavro 连接，整机采样和搜索仍保留在设置；长域名和代理端点不挤出窄栏。

普通应用与内置浏览器的请求通过现有 Electron 就绪门禁和浏览器 webRequest 单一所有者进入原 NetworkMonitor。受管代理保留实际转发路径与字节，普通观察只携带会话代理解析和空字节；重定向、缓存和生命周期退出隔离迟到解析。多个 PAC 候选不猜测实际路径，系统 VPN 不作绕过承诺，严格保护及代理设置语义保持原权威。

7 项定向测试通过，覆盖凭据脱敏、迟到解析与重定向隔离、缓存不误报、500 条观察上限及受管连接保护。真实无窗口 Electron 用本地服务器验证应用直连、应用代理、浏览器代理及重定向、扩展释放后的持续观察、Claude 受管代理：6 条记录无重复，实际代理端点一致，服务器与临时资料清理。[运行回执](../reports/assets/2026-12-01-network-muyu-routing/network-runtime.json) · [测试](../reports/assets/2026-12-01-network-muyu-routing/verification/network-invariants-final.result.json)

基础组件样式归属调整前，20 张合成 fixture 覆盖 349px／280px、浅深色、代理／直连／未知／缓存／候选、展开、键盘与减少动态效果；草稿验证保留原文并且不发送。首次冷启动资源404保留，后续截图无页面异常、独立页无失败资源，浏览器和 fixture 服务已停止。[组件回执](../reports/assets/2026-12-01-network-muyu-routing/renderer-verification.json)

最终规范修复将39px行、14px标签及标记状态的相同样式移入 Collapsible、Badge、Button 专用变体，显式处理 null 路线并删除7个废弃翻译键；9个 TypeScript 文件的普通 lint、类型感知 lint、设计系统及 Web 类型检查通过。修后 fixture 复验和完整应用隐藏验收各两次自动审批超时，均未启动，停止重试；旧截图不代表修后复验。本次收尾未构建、未安装或替换应用。[前端检查](../reports/assets/2026-12-01-network-muyu-routing/renderer-checks.json) · [权限记录](../reports/assets/2026-12-01-network-muyu-routing/validation-environment.json) · [报告](../reports/2026-12-01-network-muyu-routing.md)

最终限定门禁覆盖27文件，42项中25项通过、17项失败，耗时75.9秒；外层103.534秒、940秒硬超时未触发，内部使用timeout900。格式、lint、变更代码质量、关联测试、导入边界通过，本轮24项新增规范问题已消除。17项失败均在前一轮出现，最终诊断未点名这27个文件；问题属于更新器3处类型错误、迁移／阻塞基线、生成目录、本地化、runner登记及其他工具页React Compiler，不标为通过。真实Git索引SHA256仍为`a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`，临时验证仓库已清理。[门禁回执](../reports/assets/2026-12-01-network-muyu-routing/scoped-gate-result.json) · [完整输出](../reports/assets/2026-12-01-network-muyu-routing/scoped-gate-output.txt) · [失败对照](../reports/assets/2026-12-01-network-muyu-routing/scoped-gate-analysis.json) · [执行记录](../reports/assets/2026-12-01-network-muyu-routing/verification/final-scoped-gate.result.json)

同日环境检测收尾已完成包含该网络改动的统一e2e模式构建（18.84秒），没有重试此前被拦截的网络侧栏完整应用截图。环境检测新增对既有出口策略的只读查询，覆盖同一`http-client`、Electron client和network service；对应补丁和产物以环境报告记录为准，旧网络截图仍保持原证据时间。[后续构建](../reports/assets/2026-12-01-agent-environment/verification/desktop-build.result.json)

## 2026-12-01 聊天翻译设置页崩溃修复

对应 [R97 聊天翻译设置需求](../requirements.md#r97-chat-translation-settings-repair-20261201)。翻译供应商菜单用 `SelectLabel` 显示异步状态和读取错误，但分组标签需要位于 `SelectGroup` 内。菜单关闭时内容也会挂载，首次加载即可触发设置页错误，无需缺少 CC Switch 配置。翻译模型目录的等待和失败状态也存在相同的标签误用。

通用 Select 新增带同样菜单标题样式的 `SelectMessage`，错误与状态消息不再消费分组选项标题。供应商下拉可显示读取错误并保留手动配置；模型目录失败显示明确错误，已配置模型仍可选择。聊天内错误的设置入口回到同一配置页，离开设置后原草稿保持，失败原文不发送。[修复报告与渲染证据](../reports/2026-12-01-chat-translation-settings-repair.md)。

修复前的独立隐藏 Electron 窗口两次记录到 `SelectLabel must be used within SelectGroup`；修复后同一窗口验证聊天设置、手动 API 表单、翻译开关、聊天错误跳转、草稿保留，以及模型目录模拟 HTTP 503 后继续选择本机已配置型号。页面异常和设置边界崩溃均为 0，Electron 进程正常结束，临时资料清理。E2E 构建成功。定向门禁 31 项中 21 项通过、10 项失败；类型检查报错位于更新器，其他失败为既存迁移／定时器基线、本地化仓库和其余页面 React Compiler 项，没有指向三项 UI 修改。真实 API 翻译调用及安装包替换不在这次验证范围，详情见[报告](../reports/2026-12-01-chat-translation-settings-repair.md)。

<a id="chat-translation-auth-diagnosis-20261201"></a>

## 2026-12-01 聊天翻译 HTTP 401 诊断修订

对应 [R97 翻译授权拒绝要求](../requirements.md#r97-chat-translation-auth-diagnosis-20261201)。用户截图中的提示来自翻译传输层对 HTTP 401 的分支。只凭状态码无法区分密钥错误、账号权限或服务端策略，因此改为报告“授权被拒绝（HTTP 401）”，并提示核查所选 API 的密钥、接口地址和权限，不展示任何凭据。

继续检查发现协议错配：`DeepSeek-company` 的 Codex CLI 配置使用 `wire_api=responses`，翻译层把它原样带到 DeepSeek，构造了 `/responses` 请求。现在翻译路径对 `api.deepseek.com` 使用 DeepSeek Chat Completions；显式 Anthropic 配置仍保留 `/messages` 协议，其他供应商沿用各自的协议。改动只影响翻译请求，不改 Codex CLI 的模型调用设置。

DeepSeek 协议路由及既有聊天翻译服务的定向测试 2 个文件、5 项通过，覆盖 `/chat/completions`、Codex Responses 配置和显式 Anthropic 路由。

隔离增量门禁覆盖 5 个变更文件，28 项中 15 项通过、13 项失败；格式、Oxlint、变更代码质量、单元测试和导入边界通过。失败诊断未命中这 5 个变更文件，主要为 updater 类型错误、迁移／运行时 ratchet、测试 runner 登记和本地化目录。全仓 SQLite ratchet 另列未修改的 `translation-store.ts` 19 处同步 SQLite 调用，作为独立既存存储层问题记录。

随后用 Node 24.22.3 / pnpm 12.18.0 完成 `pnpm run build:electron-vite`：主进程、preload 和 renderer 构建成功，preload 契约及 444-chunk renderer 启动图校验通过；主进程 bundle 含 DeepSeek `/chat/completions` 路由。临时 Git 索引清理后，真实索引保持不变。

真实密钥值未读取或输出，也没有发送外部 API 请求；没有生成签名 macOS 包或替换安装版。构建、门禁回执和复核边界见[诊断报告](../reports/2026-12-01-chat-translation-auth-diagnosis.md)。

<a id="tavro-menubar-icon-20261201"></a>

## 2026-12-01 菜单栏模板图改用 Tavro T 标志

对应 [R97 Tavro 菜单栏品牌要求](../requirements.md#r97-tavro-menubar-icon-20261201)。根因是此前品牌同步只更新应用图标资源，系统托盘导入的两张 `resources/tray/tavro-menu-barTemplate` 位图仍是旧 Orca 图形；文件名已经改成 Tavro，不代表图形也更新。现由标准 `assets/brand/tavro-mark.svg` 裁切生成 22×14 及 44×28 模板图，再由 `pnpm build:icons` 同步到菜单栏资源目录。

PNG 尺寸、透明蒙版和 T 标志像素检查通过；浅深色预览分别确认模板形状由系统反色显示。限定变更门禁 53 项中 32 项通过、21 项失败，问题来自既有更新器类型、迁移与阻塞操作 ratchet、本地化目录和旧 README 链接；本轮脚本格式、Oxlint 与变更质量检查通过。真实 Git 索引未改变，临时索引和仓库已移除。[报告、预览和完整门禁输出](../reports/2026-12-01-tavro-menubar-icon.md)。本轮没有构建签名应用或替换 `/Applications/Tavro.app`，因此现有安装仍会显示旧菜单栏图，安装更新需另行授权。

<a id="network-connections-clarity-20261201"></a>

## 2026-12-01 整机连接分组与受管连接切换反馈

对应 [R97 整机网络可读性要求](../requirements.md#r97-network-connections-clarity-20261201)。macOS 系统采样在 500 条上限内优先保留已报告远端地址的连接；未绑定固定远端的套接字归到可展开分组，搜索会打开分组，用户仍可收起。采样达到上限时保留“已采样总数”口径，代理路线和空字节数仍按系统实际报告显示。

整机列表为空和受管代理无记录分别给出明确状态。两种范围切换保留原 IPC 和采样边界；受管范围只表示经过本机 Tavro 受管代理的记录，不把整机进程列表冒充为代理流量。[可读报告](../reports/2026-12-01-network-connections-clarity.md)

数据回归确认 500 个无固定远端套接字不会挤掉随后报告的远端连接。隐藏 Electron 界面用合成 IPC 数据和真实鼠标、键盘事件验证分组、过滤及切换，并保存两张裁剪截图；这不代表记录了真实用户流量或验证了 `nettop` 在所有 macOS 环境中的权限表现。[测试、构建、安装和门禁证据](../reports/assets/2026-12-01-network-connections-clarity/)

网页类型检查、源码格式、Oxlint、关联单测和隐藏 Electron 用例通过。限定变更门禁中 42 项有 24 项通过、18 项失败；剩余失败涉及现存更新器类型、迁移／阻塞操作基线、本地化目录、测试 runner 和其他文件的 React Compiler 基线，没有网络列表文件报错。React Compiler 检查不再报告本组件原有的 `try/finally` bailout。当前已安装包与此前签名安装回执的版本和 ASAR 指纹一致，其内容含本轮主要分类与空状态；最终源码改动尚未重打包。自动审批拒绝使用有效证书生成新的 arm64 签名候选包；需取得用户对本次签名构建和替换安装的明确批准后再继续。[门禁结果](../reports/assets/2026-12-01-network-connections-clarity/scoped-gate-summary.txt) · [安装内容核对](../reports/assets/2026-12-01-network-connections-clarity/installed-content.json) · [审批回执](../reports/assets/2026-12-01-network-connections-clarity/signed-build-review.json)

<a id="model-picker-fidelity-20261201"></a>

## 2026-12-01 原版菜单还原与模型目录修复

对应 [R97](../requirements.md#r97-model-picker-fidelity-20261201)。直接核对 21st.dev 实际组件预览和用户原稿，恢复 Model Picker 的尺寸、排版、品牌切换与分段指示动画，嵌套思考入口保留 Effort Slider 原尺寸及到达最大真实档位的扩散圈、闪光、弹跳、光晕和粒子；实际模型档位不增加演示权限。

最终组件复核在 800×600、DPR 1 下确认菜单 416×292.078125px、胶囊 185.78125×44px、品牌栏 56px、模型行高 53.125px、搜索输入 314×24px、分段栏 245.015625×31px。浅深主题、搜索与键盘、320／375／1440px 宽度、嵌套等级同步、到达动画和实时减少动态效果通过，页面异常为零。[原版测量](../reports/assets/2026-12-01-model-picker-fidelity/reference-measurements.json) · [组件回执](../reports/assets/2026-12-01-model-picker-fidelity/verification.json)

模型接口 hook 修复初次打开不请求的问题，来源切换隔离迟到结果；空客户端可浏览明确标注的 current API，点击型号才保存来源。不同官方账号目录不混用。真实只读目录请求：当前 Codex 网关 HTTP 200 返回 4 个型号，DeepSeek 官方 HTTP 401，Claude API 连接失败；Claude 客户端实际返回 7 个，Codex 实时客户端探测受 SQLite 初始化权限限制。证据仅保存主机、状态和型号，不保存凭据。[真实接口](../reports/assets/2026-12-01-model-picker-fidelity/live-model-catalog.json) · [客户端目录](../reports/assets/2026-12-01-model-picker-fidelity/client-model-catalog.json)

完整 release 构建通过，最终 JavaScript 构建 35.125 秒、固定证书签名打包 28.383 秒。版本 `1.4.214-local.1796101928393.c276d0b22a8a`，arm64，固定证书 SHA1 `A77F94A409470DB39D17639678DDAC3DB1BE6FDE`，CDHash `77bfb2ced39372e5c946d2f59e534ff61197e54e`。474 个 main、1 个 preload、1,740 个 renderer 与 5 个许可文件符合冻结构建清单；ASAR SHA256 `e6703264e26362fa959ae74850ce609b1f130f712961ae981cb745d5778314a0`。共享 out 曾被其他任务重建，最终逐项对照本轮构建时清单，不用新的共享目录替代证据。[包校验](../reports/assets/2026-12-01-model-picker-fidelity/package-result.json)

最终增量门禁 37.7 秒，31 类中 22 通过、9 失败。本轮 format、lint、代码质量、设计系统、CSS 作用域、导入边界通过；单独前端类型通过。失败为既有更新器 Node 类型、迁移基线、本地化及其他页面 React compiler，错误文件与本轮修改文件无交集。检查准备曾遇到并发删除测试文件，原失败留档后重跑；没有放宽规则。[最终门禁](../reports/assets/2026-12-01-model-picker-fidelity/scoped-gate-output.txt) · [回执](../reports/assets/2026-12-01-model-picker-fidelity/scoped-gate-result.json)

最终签名包隐藏验收 15.191 秒通过：打开来源自动通过真实 IPC 请求本机 HTTP `/models`，接口独有型号可搜索；保存来源／模型／最大真实档位，Code 打开同一状态。使用合成账号和模型，线上目录另行验证；页面异常 0，临时资料和已跟踪进程清理完成。[包内回执](../reports/assets/2026-12-01-model-picker-fidelity/packaged-ui-frozen/result.json)

旧版 PID 59466 正常退出，原子替换 `/Applications/Tavro.app` 并经桌面入口打开新版 PID 43144，1 个可见窗口稳定 10.38 秒。旧包保留 `.dravion/model-picker-fidelity/previous-Tavro.app`，用户资料未清理；安装后严格签名和 ASAR 再次核验。真实 Git index SHA256 保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`，未提交或推送。[安装回执](../reports/assets/2026-12-01-model-picker-fidelity/installation.json) · [可读报告](../reports/2026-12-01-model-picker-fidelity.md)

<a id="chat-activity-dots-20261201"></a>

## 2026-12-01 回复等待三点动画

对应 [R97 回复等待动效](../requirements.md#r97-chat-activity-dots-20261201)。聊天与 Code 的共用活动行将 12 步／秒旋转圈替换为固定占位、随主题字号缩放的三点呼吸。仅改变透明度，复用既有 2 秒点阵波动及文档时钟；3 点错开 0/200/400ms。共享离屏观察器、虚拟行离屏标记、文档可见性和减少动态效果均能移除动画；原有状态文字、优先级、aria-live 与思考展开逻辑保持原路径。

真实浏览器组件验证 23.728 秒通过，覆盖浅深色、等待／思考／工具活动／停止、Enter/Space 展开、完成卸载、离屏恢复、虚拟行标记、动态减少动画、模拟窗口隐藏与 320px 窄窗。页面异常和资源失败均为 0，独立浏览器与 Vite 已关闭。[原始回执](../reports/assets/2026-12-01-chat-activity-dots/verification.json) · [复核脚本](../reports/assets/2026-12-01-chat-activity-dots/verify-activity.mjs)

同一浏览器约 2 秒、121 次 requestAnimationFrame 采样，原圈出现 12 种角度、新点阵 97 种透明度组合，容器边界只有 1 种。独立 2.2 秒空闲 CDP 测量中两者布局数均为 0；新点阵脚本时间 0.131ms、任务时间 4.749ms，旧圈脚本时间 0ms、任务时间 0.724ms。该证据证明视觉连续性及稳定布局，不声称 CPU 降低、整窗 FPS 或模型延迟改善。

完整 release 构建 49.897 秒通过。原生签名脚本的 `isMacRelease` 先读后初始化导致 ReferenceError，本轮将常量初始化放在身份解析前，保留原签名策略；使用命令级完整 Xcode。构建期间仅补齐 dev fixture 的 `source/blocks` 字段，生产源码保持不变。[构建回执](../reports/assets/2026-12-01-chat-activity-dots/verification/release-build.result.json) · [源码比对](../reports/assets/2026-12-01-chat-activity-dots/build-source-comparison.json)

最终增量门禁 31 项通过 22、失败 9；本轮格式、lint、Web 类型、导入边界、设计系统与 CSS 作用域通过。失败为原有更新器 Node 类型、迁移 ratchet、本地化及其他页面 React compiler；不声明整仓全绿。临时索引已移除，真实 Git index SHA256 仍为 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。[门禁输出](../reports/assets/2026-12-01-chat-activity-dots/scoped-gate-output.txt) · [索引回执](../reports/assets/2026-12-01-chat-activity-dots/scoped-gate-result.json)

arm64 签名打包 27.492 秒完成，版本 `1.4.214-local.1796098011679.c276d0b22a8a`；严格签名通过，固定证书 SHA1 `A77F94A409470DB39D17639678DDAC3DB1BE6FDE`，CDHash `e497d98341bded37a6259744689c092111bcee12`。1,345 项 renderer 资源与本次构建相同，ASAR SHA256 为 `a5cd352c8ba8248af18dffce723fc18cdb4778af63239f28508bb04f165dc647`。[包校验](../reports/assets/2026-12-01-chat-activity-dots/package-result.json)

签名完整 App 的隐藏验收 13.465 秒通过，验证隔离本地流式回合的三点、同一回合切换 Code、实际停止及提示卸载。页面异常 0，临时资料移除且受跟踪测试进程无残留；未调用线上模型。Electron 测试窗口虽原生隐藏，文档仍报告 visible，因此原生隐藏不作为文档隐藏暂停的验证证据。[包内回执](../reports/assets/2026-12-01-chat-activity-dots/packaged-ui/result.json) · [交付报告](../reports/2026-12-01-chat-activity-dots.md)

最终安装完成：旧 PID 23763 正常退出，同卷原子替换 `/Applications/Tavro.app` 后经桌面入口打开新 PID 59466，1 个可见窗口稳定 10.36 秒。安装后严格签名及 ASAR 校验再次通过，旧包保留为 `.dravion/chat-activity-dots/previous-Tavro.app`。真实用户资料未用于测试，也未清理；无提交或推送。[安装回执](../reports/assets/2026-12-01-chat-activity-dots/installation.json)

<a id="effort-slider-component-20261201"></a>

## 2026-12-01 思考强度滑杆组件集成

对应 [R97 EffortSlider](../requirements.md#r97-effort-slider-component-20261201)。普通聊天与 Code 共用的等级入口改用同一 EffortSlider；保留当前模型目录、默认档、来源路由与保存权威。文字滚动、弹簧跟手及 Ultracode 像素绘制适配用户源码；原分段组件和无调用的宽滑杆样式删除，颜色进入全局浅深主题变量。

无头生产组件夹具通过 15 组检查，覆盖点击、键盘、拖动松手单次提交、Escape 取消、父层拒绝恢复、200ms 保存延迟、禁用、未知当前档、空档位、动态减少动画、320/375/663/1440px 菜单及 300px 短窗口。像素尾迹在两种主题下均实际绘制 3,630 个非透明像素；拖动时滑块中心与指针偏差小于 1 CSS 像素。浏览器异常和失败资源为 0，独立 Chrome 与 Vite 已在 finally 关闭。

初始证据证明组件和共用入口；用户随后要求构建并打开新版，补充的签名包检查覆盖完整 Electron 中的聊天与 Code 菜单，使用隔离合成资料，不证明线上模型请求。命令、截图、增量门禁和构建结果见[交付报告](../reports/2026-12-01-effort-slider-component.md)、[浏览器回执](../reports/assets/2026-12-01-effort-slider-component/verification.json)和[复核脚本](../reports/assets/2026-12-01-effort-slider-component/verify-slider.mjs)。

最终前端类型检查通过，Electron Vite 资源构建 24.272 秒通过，preload 校验成功。增量门禁 31 项通过 22、失败 9；本轮格式、lint、代码质量与设计系统、CSS 作用域、文件长度及导入边界通过，余下均为前轮已有的更新器类型、迁移 ratchet、本地化和 React compiler 问题。两轮门禁均移除临时 Git 索引，真实 index SHA256 保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。[门禁回执](../reports/assets/2026-12-01-effort-slider-component/scoped-gate-result.json) · [构建](../reports/assets/2026-12-01-effort-slider-component/verification/production-build.result.json) · [前端类型](../reports/assets/2026-12-01-effort-slider-component/verification/renderer-types.result.json)

后续安装完成：完整 release 构建 66.429 秒、最终 JavaScript 构建 36.805 秒、arm64 签名打包 30.979 秒。初次构建的 Intel Swift 库缺失通过命令级 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 解决；固定证书 SHA1 仍为 `A77F94A409470DB39D17639678DDAC3DB1BE6FDE`。安装版 `1.4.214-local.1796096233489.c276d0b22a8a` 的 ASAR SHA256 为 `5ec85540ac6d0acf56d2da937a0c549156b62eaae50a98000de2ed1b1c5fc4d1`、CDHash 为 `a5ab9de0d3a962d1e5e58e0c083676777c84bb89`。[签名与资源回执](../reports/assets/2026-12-01-effort-slider-component/package-result.json)

签名包隐藏运行 11.147 秒通过聊天与 Code 菜单检查，思考档位保存并共享，页面异常 0，临时进程与资料清理完毕。旧版进程 34088 正常退出，同卷原子替换后从 `/Applications/Tavro.app` 打开新版进程 23763，1 个可见窗口稳定保持 10.4 秒；安装后深度严格签名与资源哈希复核通过。源码采用上海时间 11:35:29 的构建，其他会话 11:40:56 的侧栏标题后续改动单独记录。[运行回执](../reports/assets/2026-12-01-effort-slider-component/packaged-ui-final/result.json) · [安装回执](../reports/assets/2026-12-01-effort-slider-component/installation.json) · [源码比较](../reports/assets/2026-12-01-effort-slider-component/install-source-comparison.json)

<a id="model-picker-reasoning-adaptive-20261201"></a>

## 2026-12-01 按型号能力自适应思考滑轨

对应 [R97 EffortSlider](../requirements.md#r97-effort-slider-component-20261201)。聊天和 Code 的模型菜单按当前模型目录只列出它实际声明的思考档位，另外保留默认档。API 型号读取所选连接的 `effort.supported_levels`，显式空列表与字段缺失分别处理；读取失败展示原因并提供重试。DeepSeek 仅在精确官方 Anthropic 地址和已核对型号缺少字段时读取已核验的官方档位，不将默认套用到代理。

按用户补充反馈，模型菜单里的滑轨缩至宽度最多 288 CSS 像素并略加高至 24 CSS 像素；独立卡片尺寸不变，窄菜单随可用宽度收缩。普通聊天和 Code 仍通过同一保存路径更新当前会话配置。

目录解析 2 个文件／5 项测试通过，覆盖六档 GPT、两档 Claude、三档 DeepSeek、显式不支持与官方端点边界。真实生产组件夹具以合成目录通过三类档位渲染、键盘提交、浅深色及 320px 窄窗；未发送模型请求。[界面回执与截图](../reports/assets/2026-12-01-model-picker-reasoning-adaptive/verification.json) · [目录测试](../reports/assets/2026-12-01-model-picker-reasoning-adaptive/catalog-tests.txt)

前端类型检查、目标源码格式及 lint 通过。增量门禁检查 16 个文件、41 项中 25 项通过；16 项失败均指向清单外的 updater 类型错误、全仓迁移 ratchet、语言目录、测试 runner 与 React Compiler 基线问题。改动代码质量与定向单测通过，真实 Git 索引未变。[门禁回执与完整输出](../reports/assets/2026-12-01-model-picker-reasoning-adaptive/scoped-gate-result.json) · [报告](../reports/2026-12-01-model-picker-reasoning-adaptive.md)

<a id="model-picker-component-20261201"></a>

## 2026-12-01 紧凑 React 模型选择器集成

对应 [R97 用户组件接入](../requirements.md#r97-model-picker-component-20261201)。普通聊天及 Code 共用的 ModelPicker 改为宽 26rem 的紧凑菜单；复用 Command 搜索、Popover、品牌图标与真实目录，底部用 RadioGroup 分段呈现实际思考选项。旧宽屏 CSS 和重复型号标题已删除，原保存、来源与 Fast 控制继续由同一会话路径处理。

无头浏览器合成夹具已通过 17 组交互和布局验证，覆盖浅深色、320/375/414/768/1440 宽度、300px 高度长目录滚动、模型选择、跨品牌搜索、清空、Escape、方向键、档位、重开、忙碌及不支持状态。桌面菜单实测 416px，320px 视口菜单 296px。发现并修复搜索自定义项优先于真实匹配项、Radix Escape 抢先关闭的问题。首轮截图服务因沙箱回环监听 EPERM 失败，获得执行许可后改用已有 Chrome 的独立无头进程；每轮在 finally 中关闭浏览器与 Vite。

本轮是共享生产组件的渲染和回调验收，不是完整 Electron、真实模型请求或安装包验收；没有替换正式安装。完整命令、检查结果和截图见[交付报告](../reports/2026-12-01-model-picker-component.md)、[交互回执](../reports/assets/2026-12-01-model-picker-component/verification.json)及[增量门禁](../reports/assets/2026-12-01-model-picker-component/scoped-gate-result.json)。

最终增量门禁 31 项中 22 项通过，9 项失败来自更新器主进程类型、迁移规则基线及其他页面本地化/React compiler。新增 RadioGroup segmented 变体后，本轮改动代码质量、设计系统、格式、lint 和导入边界通过；独立前端类型检查通过。最终 Electron Vite 资源构建 22.336 秒成功，preload 检查通过，renderer 启动图为 443 chunks。测试与构建未改真实 Git 索引，原哈希保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。[前端类型](../reports/assets/2026-12-01-model-picker-component/verification/renderer-types.result.json) · [最终构建](../reports/assets/2026-12-01-model-picker-component/verification/production-build.result.json)

<a id="current-project-folder-20261201"></a>

## 2026-12-01 当前项目文件夹标识

对应 [R97 当前项目文件夹要求](../requirements.md#r97-current-project-folder-20261201)。按用户指定简化名称：输入框底栏和侧栏活动卡片只显示文件夹名；项目分组标题取当前单主机项目路径的末级文件夹名，不把自定义仓库别名（如 `~`）当作项目名。跨主机聚合标题仍显示项目自身名称，因为它没有唯一工作目录。完整路径可悬浮查看，底栏点击可复制；两种路径均通过共享的 `basename` 解析。

无头组件夹具覆盖新旧侧栏卡片、活动与非活动工作区、底栏普通和长目录、真实侧栏项目标识的 POSIX 与 Windows 路径，以及浅深主题。10 张最终截图和路径断言全部通过，耗时 1.932 秒且无页面错误；标题显示 `Dravion` 与 `new-api`，并保留完整路径供悬浮查看。目标文件 lint、格式检查和 `pnpm tc:web` 通过。完整 `check:changed` 仍有 10/31 项失败，涉及主进程更新器类型、迁移和主进程 ratchet、本地化目录、React compiler ratchet，以及临时索引上的 CSS 扫描；没有失败指向本轮 UI 文件。临时索引执行后，真实索引 SHA-256 仍为 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。[截图和验证命令](../reports/2026-12-01-current-project-folder.md) · [原始截图和隔离门禁结果](../reports/assets/2026-12-01-current-project-folder/)

<a id="nested-folder-repository-clarity-20261201"></a>

## 2026-12-01 区分侧栏中的文件夹项目组与内层 Git 仓库

对应 [R97 文件夹与仓库层级可辨要求](../requirements.md#r97-nested-folder-repository-clarity-20261201)。此前侧栏只显示 `pipinew1` 与 `pipinew` 的末级名称，没有指出一个是普通文件夹项目组、另一个是其中的 Git 仓库，因而容易被误认为重复登记。

文件夹来源的项目组显示“文件夹”类型标签；内层 Git 仓库显示“Git 存储库”标签，并以缩进和树形连接线标明隶属关系。项目名仍是目录名，悬浮可查看完整路径。关系只在项目组与仓库属于同一执行主机、且仓库路径严格位于组路径内时显示；同路径、跨主机和无匹配信息时不显示连接线或仓库类型标签。父文件夹和仓库各自沿用原有折叠与打开操作。[设计截图与验证](../reports/2026-12-01-nested-folder-repository-clarity.md)。

宽、窄侧栏的浅色和深色组件夹具均通过渲染；格式检查、Oxlint、`pnpm tc:web`、changed-code quality、设计系统类名与导入边界检查通过。完整增量门禁仍有 10/31 项不相关检查失败，详情和原始输出见交付报告。隔离门禁没有改动真实 Git 索引，并已删除临时索引。

<a id="background-update-waits-for-work-20261130"></a>

## 2026-11-30 后台任务期间延迟自动更新安装

对应 [R97 后台更新要求](../requirements.md#r97-background-update-waits-for-work-20261130)。后台更新检查此前会在自动更新开启时，下载完成后直接调用退出安装；该路径检查了终端会话，却没有检查仍在运行的本机智能体。现在自动安装在退出清理前检查智能体与终端活动；发现活动就保留“已下载”状态，30 秒后再次检查，直到任务空闲或用户关闭自动更新。用户手动发起的安装不走这项延迟。

两项状态机回归测试通过，覆盖活动任务阻止自动安装、空闲重试及关闭自动更新后取消延迟重启。定向 lint、格式检查和 `pnpm tc:web` 通过；完整桌面类型检查与资源构建通过。`check:changed --base=HEAD` 检测到 83,656 项差异；格式检查和 `dravionTools.tools` 孤立翻译键失败，关联测试运行 600 秒仍未结束并被中止。用户截图记录一次重启后的任务恢复提示，但不能单独判定触发来源。

最终包 `1.4.214-local.1796024419925.c276d0b22a8a` 已安装到 `/Applications/Tavro.app`，ASAR SHA-256 为 `badd976f4fda4a8636190d971690eebd1dac7eba41f2f387197b35ef34aa045b`；主包深度严格签名校验通过。旧版 `1.4.214-local.1796018899309.c276d0b22a8a` 保存在本机回滚路径。安装时 Tavro 主进程未运行，故没有请求退出；没有强制结束，也没有启动新版。安装回执、候选包校验及安装脚本见[报告](../reports/2026-11-30-background-update-restart.md)、[安装回执](../reports/assets/2026-11-30-background-update-restart/install-result.json)、[候选包校验](../reports/assets/2026-11-30-background-update-restart/candidate-verification.json)和[安装脚本](../reports/assets/2026-11-30-background-update-restart/install.py)。[测试回执](../reports/assets/2026-11-30-background-update-restart/test-results.txt) · [类型检查](../reports/assets/2026-11-30-background-update-restart/node-typecheck.txt) · [变更门禁](../reports/assets/2026-11-30-background-update-restart/changed-gate.txt) · [打包状态](../reports/assets/2026-11-30-background-update-restart/packaging-status.txt)

2026-11-30 续查补充：版本和 ASAR 指纹仍与安装回执相同，但本轮候选包及安装副本的 `codesign --verify --deep --strict` 均返回 `invalid signature (code or signature have been modified)`；`security find-identity -v -p codesigning` 返回 `0 valid identities found`。系统 pnpm 启动器缺少其指定的 CLI，但仓库内 Node 24.22.3 和 pnpm 12.18.0 可用；使用仓库内版本重跑 updater 测试时，依赖校验阶段因包仓库 DNS 失败并在 60 秒超时，Vitest 未启动。安装脚本保留已有回滚副本，且签名无效的旧版不会被记为有效回滚；对应 2 项路径安全测试本轮再次通过。源码只读审阅未发现门控行为遗漏；手动安装豁免和重新启用自动更新的恢复路径没有单独测试。原签名回执不再代表当前包状态。完整复核输出：[本轮复核记录](../reports/assets/2026-11-30-background-update-restart/current-verification.txt)。

18:43 最终验收复核再次确认：本机没有匹配固定 SHA-1 和 Team ID 的有效签名身份；候选包及已安装包的严格签名校验均失败。仓库内 Node 24.22.3 和 pnpm 12.18.0 可用，但根 `node_modules/.pnpm` 缺失，定向测试因 registry DNS 失败在 60 秒超时，未启动 Vitest。安装脚本的 2 项安全测试通过；本轮没有构建、安装或启动 App。详见[验收复核记录](../reports/assets/2026-11-30-background-update-restart/current-verification.txt)。

2026-11-30 19:11 续办补全：源码审计发现组织强制自动重启仍会在最长两小时后越过活动状态，并且只检查智能体。现已让普通自动更新和组织策略重启共用智能体与本机 PTY 活动判断；组织策略倒计时结束后每 30 秒复查，直到空闲，不再强制打断活动。更新卡改为显示等待智能体和终端工作的状态；手动安装仍沿用原操作。新增回归覆盖活动超过两小时仍等待、空闲后重试和手动安装豁免。本轮 16 个相关测试文件、48 项测试通过，7 个改动文件格式与 lint 检查通过。Node 类型检查被工作区既有错误阻断，Web 类型检查因缺少 `@tavro/process-host` 未能启动。候选包和安装副本签名仍失败，本机固定身份返回 0 个有效证书；新代码尚未打包或安装，需恢复证书后重建并复验。[修复报告](../reports/2026-11-30-background-update-restart.md) · [本轮验证记录](../reports/assets/2026-11-30-background-update-restart/current-verification.txt)

2026-11-30 19:37 门禁复核：等待状态文案已同步 11 个语言目录；本地化抽取确认 0 个英文默认文案不匹配，但仍因 3 个既有未引用键及过期的受保护文案清单失败。`pnpm check:changed --base=HEAD` 检查 83,732 个差异路径，格式、lint、类型、若干 ratchet 与目录检查失败；关联测试运行超过 666 秒后手动中止，退出码 143，无完整门禁结论。本轮定向 48 项测试、18 个文件格式和 7 个 TypeScript 文件 lint 通过。完整日志：[增量门禁](../reports/assets/2026-11-30-background-update-restart/changed-gate-final.txt)。

<a id="network-observation-brand-20261130"></a>

## 2026-11-30 整机网络未报告值与 macOS 通知品牌

整机网络说明改为直接表达数据范围：系统采样不报告代理路线，UDP 套接字可能没有固定远端，缺失的收发数值标为未报告。用户确认 Tavro 主应用采用 `com.stablyai.tavro`，以 macOS 应用注册身份区分仍安装的官方 Orca；Windows ID、旧 macOS 身份识别、`CFBundleName: Dravion`、`orca Safe Storage`、`appData/Dravion` 和主程序 UUID 均保留。专用 Computer Use 辅助 App 仍使用自己的 `com.stablyai.orca.computer-use` 权限身份。[R97](../requirements.md#r97-network-observation-brand-20261130) · [ADR-081](../decisions.md#adr-081) · [报告](../reports/2026-11-30-network-observation-and-macos-brand.md)

通知设置入口、TCC 提示监视、快捷键偏好迁移、安装识别、Computer Use 信任识别及网络缺值说明已修改。打包还发现通知状态二进制原先会按自身文件名签成 Orca；现在签名 ID 明确设为 Tavro，构建期间会校验该值。固定签名要求允许的唯一差异是把旧主 ID `com.stablyai.orca` 改为 `com.stablyai.tavro`，证书、Team 和其他约束保持一致。

arm64 包使用本机固定 Apple Development 证书；安装后主包深度签名检查通过，主包、四个 Electron Helper、Tavro Agents 和通知状态程序均用 Tavro 身份。安装时没有调用 Apple Events 或强制结束进程，旧版包保留在临时回滚路径。桌面快捷方式仍指向 `/Applications/Tavro.app`。只读通知查询返回 `not-determined`，没有请求授权或发送通知；真实 Keychain 密文也未读取。`nettop` 在本机环境退出码 70，没有记录本机套接字内容。Vitest 40 个文件的 88 项定向测试、5 项 macOS Node 检查通过；增量门禁选择 83,667 个路径，900 秒后在相关测试中超时，同时报告全迁移树格式链接、批量 lint `E2BIG` 和现有孤立翻译键失败。[报告](../reports/2026-11-30-network-observation-and-macos-brand.md) · [安装回执](../reports/assets/2026-11-30-network-observation-and-macos-brand/install-result.json) · [包身份与签名](../reports/assets/2026-11-30-network-observation-and-macos-brand/candidate-verification.json) · [构建记录](../reports/assets/2026-11-30-network-observation-and-macos-brand/candidate-build.txt) · [定向测试输出](../reports/assets/2026-11-30-network-observation-and-macos-brand/targeted-tests.txt) · [增量门禁记录](../reports/assets/2026-11-30-network-observation-and-macos-brand/changed-gate.txt) · [安装脚本](../reports/assets/2026-11-30-network-observation-and-macos-brand/install-candidate.py)

<a id="provider-effort-picker-20261130"></a>

## 2026-11-30 厂商模型选择与思考等级

按用户要求，模型目录按 GPT、Claude、Gemini、DeepSeek、智谱和其他厂商浏览，选择时保存真实 API 来源与型号。思考等级固定显示，按当前型号能力启用或禁用；Fast 开启状态使用实心闪电。界面复用普通聊天和 Code 的模型选择、会话选项及执行管线。[R97](../requirements.md#r97-provider-effort-picker-20261130) · [报告](../reports/2026-11-30-provider-effort-picker.md) · [源码清单](../reports/assets/2026-11-30-provider-effort-picker/source-files.json)

签名候选包隐藏窗口合成验收覆盖厂商列表、Gemini／智谱／Claude 路由、DeepSeek 远端目录、窄窗口、Code 和思考档位。生产序列化通过隔离 Codex app-server stdin 收到 high/Fast 与恢复默认两帧；原生回合脚本也捕获到对应 turn-start 参数。候选包尚未安装：系统拒绝辅助功能控制，旧窗口未退出。增量门禁 33/41 通过，8 项是同一迁移树的主进程 ratchet、i18n 和 React compiler 问题。[界面回执](../reports/assets/2026-11-30-provider-effort-picker/packaged/result.json) · [协议回执](../reports/assets/2026-11-30-provider-effort-picker/effort-wire-result.json) · [原生回合帧](../reports/assets/2026-11-30-provider-effort-picker/native-turns/native-turn-start.jsonl) · [门禁输出](../reports/assets/2026-11-30-provider-effort-picker/scoped-gate-output.txt)

2026-12-01 续办使用仓库内 Node 24.22.3 与 pnpm 12.18.0 重建 Electron、Web 投影和 arm64 签名包成功；最终包为 `1.4.214-local.1796086953147.c276d0b22a8a`，ASAR SHA256 为 `b9fc9522dd7a7bec84f2bd3068a8a841aae5e0872b0ddf29e429829209acadb7`，包回执记录签名和 1,346 项 renderer 资源校验通过。新包隔离原生回合与完整隐藏 UI 验收通过；前者验证 high/Fast 与 low/default 两组 turn-start 帧，后者覆盖厂商、真实型号 ID 保存、Code 共用状态及窄窗口。`check:changed --base=HEAD` 检查了 83,759 个工作区差异，54 项中 21 项通过、33 项失败；关联测试报告 50 项失败，范围包含其他既有改动，不能据此归因于本功能。正式安装路径为本轮版本，桌面快捷入口指向该路径。首次启动时迁移器因 Dravion 与 orca 两份目录均非空而拒绝迁移；两份目录约 1.51 GB / 2.26 GB，175 个同名相对路径中 40 组相同、62 组内容不同，另有 12 组未能比对。用户要求全新启动后，永久删除被自动审查拦截，原因是 `/orca` 可能属于仍安装的 Orca；该操作没有执行。用户随后接受可恢复归档，两份目录已移入 `~/Library/Application Support/Tavro-legacy-backup-2026-12-01/`，没有复制或删除，规范 Tavro 目录在启动前为空。最新版从桌面入口启动后窗口稳定可见 12.2 秒，没有迁移或启动错误；本轮回滚包已清理。收尾时对相同安装包重跑严格验签返回 `CSSMERR_TP_NOT_TRUSTED`，但版本与 ASAR SHA256 匹配，未重签。[续办报告](../reports/2026-11-30-provider-effort-picker.md)记录最终状态和相关构建、门禁、启动证据；[此前成功验签](../reports/assets/2026-11-30-provider-effort-picker/verification/final-installed-package.txt)、[收尾严格验签复核](../reports/assets/2026-11-30-provider-effort-picker/verification/final-installed-signature-recheck.txt)、[归档回执](../reports/assets/2026-11-30-provider-effort-picker/data-archive-result.json)、[全新启动回执](../reports/assets/2026-11-30-provider-effort-picker/final-fresh-start-launch.json)、[回滚包清理回执](../reports/assets/2026-11-30-provider-effort-picker/rollback-cleanup.json)、[删除尝试](../reports/assets/2026-11-30-provider-effort-picker/data-deletion-attempt.json)。

<a id="compact-picker-triggers-20261130"></a>

## 2026-11-30 输入框的无边框来源和模型入口

按用户图二缩小普通聊天和 Code 共用的两个下拉入口。使用同名来源与型号实测，普通聊天的合计占宽从 364.4 降到 256.1 CSS 像素，来源和模型均高 25.7 像素。窄 Code 侧栏两图标的合计占宽从 83.2 降到 57.8 像素。[R97](../requirements.md#r97-compact-picker-triggers-20261130) · [报告](../reports/2026-11-30-compact-picker-triggers.md) · [尺寸](../reports/assets/2026-11-30-compact-picker-triggers/measurements.json)

最终 arm64 签名包通过两处菜单的鼠标与键盘验收，点击和拖动思考等级后可恢复选择，切换视图保留了草稿与历史。核对包内 1,343 个界面文件，增量检查 31 项通过 25 项，6 项报错与上一轮一致。[包内实测](../reports/assets/2026-11-30-compact-picker-triggers/packaged/result.json) · [检查输出](../reports/assets/2026-11-30-compact-picker-triggers/scoped-gate-output.txt)

<a id="tavro-install-cleanup-20261130"></a>

## 2026-11-30 清理历史构建并重装桌面最新版

本轮按用户明确要求清理了 45 项历史构建、2 份系统旧安装和 9 个仅含 Dravion.app 的 ZIP。旧独立主应用共 29 份，包含上一轮保留的回滚版本。各目标清理前的磁盘分配量合计 41.017 GiB。[R97](../requirements.md#r97-tavro-install-cleanup-20261130) · [报告](../reports/2026-11-30-tavro-install-cleanup.md) · [核对清单](../reports/assets/2026-11-30-tavro-install-cleanup/plan.json)

正常退出 Tavro 后，在同一卷上原子替换了正式安装。安装版本为 `1.4.214-local.1795968123278.c276d0b22a8a`，严格签名及 ASAR 指纹与模型菜单验收包一致。通过桌面快捷方式重新启动，macOS 记录到新进程的一个可见窗口。[安装和启动回执](../reports/assets/2026-11-30-tavro-install-cleanup/install-result.json)

<a id="model-picker-reference-20261129"></a>

## 2026-11-29 按用户最终截图还原模型选择器

对应 R97 与 ADR-076。模型按钮、左侧品牌栏、搜索框、模型说明、能力图标和底部分段胶囊使用普通聊天及 Code 共用的生产组件。真实目录、会话选项和保存接口决定菜单可执行的操作。[需求](../requirements.md#r97-model-picker-reference-20261129) · [报告](../reports/2026-11-29-model-picker-reference.md) · [源码差异](../reports/assets/2026-11-29-model-picker-reference/source-changes.diff)

663 × 421、1 倍像素比下，按钮实测 186.40625 × 44，弹层实测 418 × 294.375。品牌栏宽 56，搜索框为 360 × 40。Thinking 胶囊实测从 (261.984375, 335.375) 开始，大小 245.015625 × 31。五处均通过逐坐标 1 px 内的检查。已保存原图、浅深色及 320 px 截图。[原图](../reports/assets/2026-11-29-model-picker-reference/reference.png) · [浅色](../reports/assets/2026-11-29-model-picker-reference/rendered-light.png) · [几何、像素和操作回执](../reports/assets/2026-11-29-model-picker-reference/reference-result.json)

桌面构建 22.61 秒，Web 构建 3 秒，签名打包 61.637 秒。严格验证 macOS arm64 签名并逐一比对 1,343 个界面文件。31 项门禁中 25 项通过，剩余 6 项同前轮。临时 Git 索引已移除，真实索引哈希保持一致。[签名包](../reports/assets/2026-11-29-model-picker-reference/package-result.json) · [门禁](../reports/assets/2026-11-29-model-picker-reference/scoped-gate-result.json)

最终签名包在 1440 × 960 隐藏窗口中操作普通聊天和 Code。两处均验证换模型、点档位文字、重复点选、双向拖动、松手提交、关闭重开，以及按型号显示 Fast。使用独立的本地合成会话，草稿与历史一致，临时资料已移除，观察到的 49 个进程中无测试进程残留。[包内回执](../reports/assets/2026-11-29-model-picker-reference/packaged/result.json) · [普通聊天](../reports/assets/2026-11-29-model-picker-reference/packaged/chat-model-menu.png) · [Code](../reports/assets/2026-11-29-model-picker-reference/packaged/code-model-menu.png)

11 月 30 日凌晨，旧版正常退出后完成替换。安装版为 `1.4.214-local.1795968123278.c276d0b22a8a`，ASAR SHA256 为 `27a1f9ed59f8b2bf25c341156222305a90fe16d8e1e4c22da23347e6ed039bac`。后台运行核验通过，本轮两个临时应用副本已清理。自动审批拒绝永久删除前两版各自最后一份已知回滚包，均已保留。[安装回执](../reports/assets/2026-11-29-model-picker-reference/installation.json) · [运行与清理](../reports/assets/2026-11-29-model-picker-reference/cleanup.json)

<a id="model-picker-clicks-20261129"></a>

## 2026-11-29 模型菜单标记与指针操作

对应 [R97](../requirements.md#r97-model-picker-clicks-20261129) 及 ADR-076。原先支持刷新就会渲染 CC Switch 标签。现在刷新按钮独立显示，来源错误使用通用中英文前缀。改动涉及两个菜单组件和两个语言文件。[报告](../reports/2026-11-29-model-picker-clicks.md) · [源码差异](../reports/assets/2026-11-29-model-picker-clicks/source-changes.diff)

修改前后各通过 8 组主题、宽度与来源的指针组合。签名包在 1440 × 960 隐藏窗口中运行，普通聊天与 Code 均实测模型行、各滑轨档位、重复点击、双向拖动及重开菜单。Code 切到 lane-model 再切回 fixture-model，路由与 session options 的模型一致。拖动松开才保存，历史、草稿和编辑器实例保留。测试使用合成资料，临时目录已移除，已观察测试进程无残留。[组件](../reports/assets/2026-11-29-model-picker-clicks/split-ui-result.json) · [开发版](../reports/assets/2026-11-29-model-picker-clicks/electron/result.json) · [签名包](../reports/assets/2026-11-29-model-picker-clicks/packaged/result.json)

桌面构建 23.671 秒，Web 构建 2.513 秒，arm64 打包 59.963 秒。安装版本 `1.4.214-local.1795965547712.c276d0b22a8a`，ASAR SHA256 `8036b33b3fd62e9ee47dbb393183e8345a85d8c0fb5d1a19d73c1e50bba031c6`。固定签名与 1,341 个界面文件比对通过，旧版正常退出。25/31 项增量检查通过，另外 6 项与上轮的报错一致，真实 Git 索引哈希保持一致。[核包](../reports/assets/2026-11-29-model-picker-clicks/package-result.json) · [安装](../reports/assets/2026-11-29-model-picker-clicks/installation.json) · [门禁](../reports/assets/2026-11-29-model-picker-clicks/scoped-gate-result.json)

<a id="network-muyu-design-20261129"></a>

## 2026-11-29 Muyu 网络追踪设计与差距核对

对应 [R97](../requirements.md#r97-network-muyu-design-20261129)、OT4、ADR-076。本轮为设计交付，正式网络功能尚未实施。实际打开本机 Muyu 2.0.6 的连接详情与网络设置，观察结束后恢复展开状态；ASAR SHA256 为 `d712c17dcc527ae01557957d998305a22323d2b304aa36184a67256775fcfc8d`。只读查看安装包内四张合成网络夹具，未导入私有资源或保存用户流量。[参考记录](../reports/assets/2026-11-29-network-muyu-design/reference-observations.json)

对当前根 `src/` 的 11 个文件记录指纹，确认默认整机视图、普通代理绕开受管记录的路径、两个设置入口及标记／解释／暂停／显式重试缺口；HTTP／CONNECT／WebSocket、500 条有界元数据、revision 保存、规则切断和 macOS 采样仍在。静态审查不等同真实协议复验。[源码核对](../reports/assets/2026-11-29-network-muyu-design/current-source-audit.json)

交互原型提供追踪与设置两页、四种演示状态、参考／大字号、浅深主题。35 项隐藏 Chrome 检查通过，覆盖 1440×940、900×780、420×900；结果仅用于离线设计。启动封装缓存失败和 file 协议限制通过既有本机 CLI 及五资源白名单预览服务解决，最终浏览器与服务关闭。[回执](../reports/assets/2026-11-29-network-muyu-design/verification.json) · [原始输出](../reports/assets/2026-11-29-network-muyu-design/preview-verification.txt) · [清理核对](../reports/assets/2026-11-29-network-muyu-design/final-audit.json)

实施顺序为采集与保护解耦、统一有效策略与迁移、解释与包内真实验收。当前保持产品源码和真实配置，不打包安装，不提交推送；报告明确参考差异和未完成边界。[完整方案](../reports/2026-11-29-network-muyu-design.md)

<a id="separate-model-effort-20261129"></a>

## 2026-11-29 API 来源与模型设置分离

对应 [R97](../requirements.md#r97-separate-model-effort-20261129)及 ADR-076。聊天工具栏分成 API 来源、模型与等级两个入口，模型菜单采用用户第一份组件的布局，粗轨道滑动器按第二份组件适配，左下角接原生 Fast／serviceTier；Gemini／Grok 使用用户提供标识。保持原 session options 与 CCS 保存权威，移除旧模型／等级导航及重复速度入口。

隐藏 Chromium 浅深主题、280px 窄栏、来源与模型保存独立、Default 清除覆盖、拖动仅松手保存、菜单互切焦点、Claude／Codex Fast、Flex、禁用与拒绝回滚、Gemini 过滤及键盘选择已通过。无新增 UI 单元测试；夹具和截图仅证明合成状态下的交互，不证明在线模型可用。[界面回执](../reports/assets/2026-11-29-separate-model-effort/split-ui-result.json) · [报告](../reports/2026-11-29-separate-model-effort.md)

桌面构建 22.074 秒、Web 投影 3.558 秒通过。最终 scoped gate 的格式、lint、变更代码质量、桌面类型与导入边界通过，6 类全仓失败均位于本轮以外模块或既有残留词条，完整输出见[门禁](../reports/assets/2026-11-29-separate-model-effort/scoped-gate-output.txt)。早期样式覆盖、文件长度、遗漏导入与无用词条已修正；旧门禁回执以 first／second／third 前缀保留。临时 Git 目录已移除，真实索引 SHA256 保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。

arm64 固定证书打包 66.852 秒通过。源码及包内真实隐藏 Electron 验收均通过：合成 provider 的 fixture-model 与 high 保存、Code 同一编辑器／React host／portal 保留、Default 清除 effort、API 菜单切换、草稿及消息历史保留。两个验收都报告临时目录移除、已观测进程 remaining 为空；不证明真实线上模型响应。受限沙箱 codesign 返回 CSSMERR_TP_NOT_TRUSTED，随后在可访问系统证书服务的环境只读校验通过，未更换证书。[包内验收](../reports/assets/2026-11-29-separate-model-effort/packaged/result.json) · [签名](../reports/assets/2026-11-29-separate-model-effort/package-result.json)

已正常退出旧包并安装、后台启动 `/Applications/Tavro.app`，版本 `1.4.214-local.1795962252414.c276d0b22a8a`，ASAR SHA256 `faf91b56eba166c60c4a6750133d132664dbfc02c2d0c648ca0a9abc48308b96`；没有强杀或读写用户资料。删除本轮候选和旧包副本，删除前分配合计 2,857,975,808 字节，安装包哈希与固定签名记录保留。[安装](../reports/assets/2026-11-29-separate-model-effort/installation.json) · [运行](../reports/assets/2026-11-29-separate-model-effort/installed-launch.json) · [清理](../reports/assets/2026-11-29-separate-model-effort/cleanup.json)

<a id="code-auto-save-20261129"></a>

## 2026-11-29 Code 默认自动保存

对应 [R97](../requirements.md#r97-code-auto-save-20261129)和 ADR-077。内置扩展贡献 1000 毫秒延迟自动保存，保留用户和工作区覆盖；退出先等原生保存通知，最多 5 秒，再核对最新会话与实际脏稿。未命名、冲突、失败和断线不放行。[报告](../reports/2026-11-29-code-auto-save.md)

9 项扩展保存／权限边界测试通过；命令现在返回主进程最新保存状态并核对 owner/session，新增定向检查合计 2 文件／18 项通过。完整 verify 覆盖 291 文件／1,572 项，各测试批次硬超时 60 秒；该回归早于最后的命令状态修正，修正后以定向测试、最终增量类型／关联测试和真实流程复验。完整桌面构建 46.391 秒通过。最终增量门禁 33/42 通过，9 类全局失败保留，未隐藏。[测试](../reports/assets/2026-11-29-code-auto-save/verification/state-tests.txt) · [完整回归](../reports/assets/2026-11-29-code-auto-save/verification/migration-final/result.json) · [构建](../reports/assets/2026-11-29-code-auto-save/verification/build-verified.result.json) · [门禁](../reports/assets/2026-11-29-code-auto-save/scoped-gate-output.txt)

开发版和包内隐藏真实验收均通过：默认落盘、重载后保存、用户／工作区 off、外部冲突、写入失败、未命名草稿及立即退出。既有主题和字号保持，Restricted Mode 保留；测试进程 remaining 为空、临时数据已移除。打包 68.130 秒通过，固定证书及 designated requirement 与既有身份一致，1341 个 renderer 资源与构建一致，桥 1.1.4 两份包内资源与源码一致。[开发版](../reports/assets/2026-11-29-code-auto-save/development-complete/result.json) · [包内验收](../reports/assets/2026-11-29-code-auto-save/packaged-complete/result.json) · [签名和资源](../reports/assets/2026-11-29-code-auto-save/package-result.json)

旧版正常退出后安装 `/Applications/Tavro.app`，版本 `1.4.214-local.1795960980113.c276d0b22a8a`，ASAR SHA256 `aec5bf7a94f5c54e77d668b6365f71bb770c8b11fc486fc8c55ec289c3057510`。旧包保留于本机构建目录 `.dravion/code-auto-save/previous-Tavro.app`；未强制终止，安装器未修改用户数据。新进程 PID 23823，窗口 1811×990、onScreen=true。真实 Git index 未变；报告和可复验证据齐全。[安装](../reports/assets/2026-11-29-code-auto-save/installation.json) · [窗口](../reports/assets/2026-11-29-code-auto-save/installed-window.json) · [最终核对](../reports/assets/2026-11-29-code-auto-save/final-audit.json)

<a id="code-save-state-20261129"></a>

## 2026-11-29 Code 保存状态与退出确认

对应 [R97](../requirements.md#r97-code-save-state-20261129)及 ADR-077。此前已确认旧桥作为用户扩展时，在打开包含其扩展目录的未信任上层文件夹后被 Restricted Mode 禁用；本包包含内置桥和旧副本迁移。桥 1.1.3 统一报告脏稿数量及最多 10 个、每项最多 160 字符的文件标签，过滤控制字符，主进程验证消息，断线或换项目清空标签。未知状态不显示为已知未保存内容。[报告](../reports/2026-11-29-code-save-state.md) · [本轮源码差异](../reports/assets/2026-11-29-code-save-state/source-changes.diff)

顶部显示实际文件和保存全部；退出确认列出文件，提供继续编辑与保存全部并关闭。保存命令复用原生 saveAll，随后 assertClean；先发送最新状态，再回成功，取消、失败或新编辑均阻止关闭。Node 扩展专项 8 项通过，主进程及 renderer 定向 3 文件／16 项于 5.435 秒通过。完整 verify 于 234.460 秒通过四工程类型、导入边界、原生运行环境及 292 文件／1,579 项回归，各测试批次硬超时 60 秒；定向 lint 通过。[专项](../reports/assets/2026-11-29-code-save-state/verification/targeted-confirmed.txt) · [完整回归](../reports/assets/2026-11-29-code-save-state/verification/migration-final/result.json)

Electron 构建 25.383 秒、Web 投影 3.219 秒、标准 arm64 打包 69.252 秒通过，包含包内 PTY 自检及本机 ad-hoc 签名。本包版本为 `1.4.214-local.20261129.code-save-state`，ASAR SHA256 `1ef16a210f378c39dc2618a8defd46bdd9d58879a4225406280319f994d547fe`；不是后续固定证书签名任务的产物。[构建与打包](../reports/assets/2026-11-29-code-save-state/verification/package.result.json)

源码隐藏验收 11.633 秒、包内隐藏验收 20.775 秒通过。真实 Code runtime 保持 Restricted Mode，旧桥移除而其他扩展／设置／备份保留；编辑后列出文件，取消关闭不写盘，顶部保存实际写盘，Reload Window 后真实失联再恢复 ready，保存并关闭写盘后关闭窗口。测试清理 remaining 为空；这些是隔离资料的真实界面及磁盘验证，不等于日常账号启动验收。[包内回执](../reports/assets/2026-11-29-code-save-state/packaged-final/result.json)

已替换 `/Applications/Tavro.app` 并保留上一包备份。用户明确允许强制结束旧 Dravion 后，核验 executable 并结束 PID 12748；旧 Dravion 及本轮临时定位实例均已退出。用户处理系统钥匙串后观察到 Tavro 主窗口；期间固定签名任务另装版本 `1.4.214-local.1795956643420.c276d0b22a8a`，本轮保留该较新包，未覆盖。实际 Code 页面已加载，工具按钮启用、Restricted Mode 保留，无连接错误或未保存警告。[安装及运行回执](../reports/assets/2026-11-29-code-save-state/installation.json) · [当前窗口](../reports/assets/2026-11-29-code-save-state/installed-code-ready.jpg)

最新固定签名包 ASAR SHA256 为 `5bb6fb3b4a3e09e3010ff383b9d5c658b5911bb3ef38db52eb5f3079ee1864a2`。其中桥文件／清单与本轮已验收包完全一致，保存状态与中文词典资源保留；额外隐藏重跑因自动审批连续两次超时未启动，改用实际可见窗口和包内只读核对，不将其宣称为最新包完整隐藏保存复测。最终 16 个源码文件格式检查通过，未编辑用户项目或发送模型消息。[包内核对](../reports/assets/2026-11-29-code-save-state/current-package-check.json) · [格式](../reports/assets/2026-11-29-code-save-state/verification/format-final.txt)

早期失败保留在证据目录：沙箱 socket EPERM、测试 DOM 环境遗漏、pnpm 参数错误、类型与 lint 问题及夹具固定旧 executable。对应修正或在正常环境重跑后的结果以上述最终回执为准；没有绕过检查、关闭信任或修改用户钥匙串授权。

<a id="code-resize-stable-signing-20261129"></a>

## 2026-11-29 Code 双向拖动与固定签名

对应 [R97](../requirements.md#r97-code-resize-stable-signing-20261129)。已安装旧包的隐藏实测：左拖 180px 正常，右拖 120px 实际位移 0px，松手后 sash 仍为 active。原因是父页面原生会话覆盖 iframe，截获内部 VS Code 的 mousemove／mouseup。修复复用 slot 通道传递严格布尔 resizing，拖动期间覆盖层 inert／pointer-events none，结束时保留会话并恢复输入；移出 iframe 松手、失焦与取消经校验消息通知原 sash 结束。[基线](../reports/assets/2026-11-29-code-resize-stable-signing/baseline-installed/result.json) · [开发版实测](../reports/assets/2026-11-29-code-resize-stable-signing/final-development-2/result.json)

本机固定证书的两版最小应用签名实验通过：内容 CDHash 不同，指定要求相同，team 为 GLW4LC32UW；未导出私钥或修改 ACL。构建入口固定证书指纹，Helper 共用选择，签后比对公开证书及指定要求；实际 electron-builder 以旧 identity=- 参数运行，在复制包前明确拒绝，退出码 1 是此负例的成功条件。[签名实验](../reports/assets/2026-11-29-code-resize-stable-signing/certificate-result.json) · [拒绝临时签名](../reports/assets/2026-11-29-code-resize-stable-signing/verification/reject-adhoc.result.json)

定向 parser 与签名身份测试各 1 项通过，用时 3.601 秒、硬超时 60 秒；Electron 主进程／preload／renderer 构建以及网页投影通过。独立临时 Git 元数据门禁 42 类中 33 类通过，包含格式、lint、四工程类型、关联测试、代码质量和导入边界；9 类既有失败保留，失败路径与本轮修改路径无交集，真实 index SHA256 仍为 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。[定向测试](../reports/assets/2026-11-29-code-resize-stable-signing/verification/security-tests.result.json) · [门禁分析](../reports/assets/2026-11-29-code-resize-stable-signing/gate-analysis.json)

最终 ARM64 包 60.016 秒完成，版本 `1.4.214-local.1795956643420.c276d0b22a8a`，ASAR SHA256 `5bb6fb3b4a3e09e3010ff383b9d5c658b5911bb3ef38db52eb5f3079ee1864a2`。1,342 个渲染资源、468 个主进程文件、1 个 preload 文件和 3 个许可文件与构建输出一致，包内 PTY 自检及固定证书签名核验通过。[打包回执](../reports/assets/2026-11-29-code-resize-stable-signing/verification/package-verified.result.json) · [包核验](../reports/assets/2026-11-29-code-resize-stable-signing/package-result.json)

最终签名包隐藏实测通过左移 180px、右移 120px、按住反向、快速右移、移到顶部工具栏松手及恢复后输入／模型菜单。Tiptap 实例、React owner／fiber、会话 portal 与草稿保留；输入后的 DOM 更新未被误判为会话重建。临时 HOME、合成会话、1440×960 视口，未调用真实模型，观察到的测试进程 remaining 为空、临时目录已删除。[包内验收](../reports/assets/2026-11-29-code-resize-stable-signing/packaged/result.json)

用户确认退出旧版后已替换 `/Applications/Tavro.app`，安装前后深度严格签名校验通过，ASAR 与验收包相同；安装程序未强杀进程、未修改用户数据，上一包保留为本轮回滚副本。真实钥匙串首次授权由用户操作，本轮没有代替用户解密、修改 ACL 或进行公证；固定证书记录不得作为缓存清理。[安装](../reports/assets/2026-11-29-code-resize-stable-signing/installation.json) · [安装后核验](../reports/assets/2026-11-29-code-resize-stable-signing/installed-verification.json) · [报告](../reports/2026-11-29-code-resize-stable-signing.md)

<a id="keychain-prompts-20261129"></a>

## 2026-11-29 Tavro 钥匙串反复授权诊断

对应 [R97](../requirements.md#r97-keychain-prompts-20261129)。用户确认主要在安装新版或重启后弹窗。当前 account-avatar 包与上一版 tavro 包同为 `com.stablyai.orca`，但指定要求中的 cdhash 分别为 `44c7309a3e169a0dd9caac2a2084a2d7dc0fa0c1` 与 `7184ffc2466361ae8c2310c89be0c3b7adb608bf`；两者均为 ad-hoc。打包回执明确传入 `--config.mac.identity=-`。本轮已定位更新后重新授权的原因，未重签、打包或安装。[报告](../reports/2026-11-29-keychain-prompts.md) · [诊断回执](../reports/assets/2026-11-29-keychain-prompts/diagnosis.json)

只读探针禁用系统交互、不请求密码数据。沙箱查询 -50，本机只读复核成功；orca Safe Storage 的授权列表含两条 Tavro 路径，Dravion 服务也存在，Tavro 服务返回 -25300。包内 `name: orca` 与 Electron 45.4.1 的名称初始化流程解释实际服务名，已纠正 ADR-081。授权路径重复不等于逐条验证其存储要求，不推断同一二进制每次重启必然提示。

当前 Tavro 与旧 Dravion 的深度严格签名校验通过。PID 3565 与旧 PID 12748 并存；当前进程在 19:47:58 至 19:53:18 的卡顿记录指向 Security 解密调用，记录无响应 330,054ms。保留用户进程与所有授权状态，仅保存脱敏元数据；真实 Git index SHA256 仍为 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。本轮没有浏览器或 Electron 测试进程。

<a id="gemini-model-routing-20261129"></a>

## 2026-11-29 Gemini 模型接入现有客户端

对应 [R97](../requirements.md#r97-gemini-model-routing-20261129)。按用户最新要求撤销 Gemini CLI 方向，Claude／Codex 模型菜单及 Bot 模型选择复用原 CCS 路由，增加 Gemini 图标、品牌筛选和选中来源的在线目录。目录按配置修订缓存，检查分页、大小、模型 ID 与凭据回显；错误明确展示，保留已有配置和手动模型 ID。[报告](../reports/2026-11-29-gemini-model-routing.md)

Any 主站的两个来源均返回 18 个模型，其中 3 个 Gemini；旧地址返回 403。三个模型分别通过 Messages／Responses 请求都未收到有效回答；本机 Claude 隔离真实调用在解除沙箱后仍于 45 秒超时。不能将目录成功表述为在线推理可用；具体原因仍无法区分服务端、网络与协议支持。

同日晚间按官方方式重测，确认旧 Claude CLI 地址包含 `/v1`，本机合成服务实收 `/v1/v1/messages?beta=true`。解析入口现统一去掉 Claude 末尾的版本段并保留网关前缀，目录跟随相同解析结果；Codex 路径及真实 CCS 配置不变。三个文件、4 项解析／安全／只读来源测试于 249ms 通过；增量门禁 22/28 通过，四工程类型、格式、lint、相关测试与导入边界通过，6 类既有失败保留，真实 index 未改变。[路径实证](../reports/assets/2026-11-29-gemini-model-routing/claude-base-paths.json) · [定向结果](../reports/assets/2026-11-29-gemini-model-routing/targeted-tests-official.json) · [新门禁](../reports/assets/2026-11-29-gemini-model-routing/scoped-gate-result-official.json)

按官方根地址调用 `gemini-2.5-pro`：本机 Claude 在 835ms 返回 EPROTO；官方 SDK 在 1,961ms 报 TLS alert 40，实际路径为 `/v1/messages`。IPv4 Messages 与 IPv6 目录探针各在 TCP 阶段约 15 秒超时。此次请求没有模型正文，不能证明 Gemini 协议兼容或不兼容；尚不能区分本机网络、中间节点和供应商接入层。[官方依据](../reports/assets/2026-11-29-gemini-model-routing/official-reference.json) · [SDK 错误链](../reports/assets/2026-11-29-gemini-model-routing/official-sdk-gemini.json) · [CLI 回执](../reports/assets/2026-11-29-gemini-model-routing/official-claude-gemini.json)

补测既有国内 Any 来源，在 492ms 返回 HTTP 403 `AccessDenied / Current user is in debt.`；阿里云官方 FAQ 将该报错解释为云账号欠费，不能据此断言用户 Any 余额不足。修复后 main／preload／renderer 构建用时分别为 8.42 秒／68ms／16.74 秒，441 个 chunk 的启动图校验及构建后真实数据库 worker 冒烟通过，worker 与临时目录已清理。本轮未替换安装版。[国内线路回执](../reports/assets/2026-11-29-gemini-model-routing/configured-optimized-claude-gemini.json) · [构建](../reports/assets/2026-11-29-gemini-model-routing/build-result-official.json) · [构建后验证](../reports/assets/2026-11-29-gemini-model-routing/built-worker-result-official.json)

目录配置复用数据库读取 worker，定向解析／真实 worker／Bot 持久化 6 项通过，隐藏深浅色组件验证通过。隔离增量门禁 33/42 通过，格式、lint、代码质量、四工程类型与关联测试通过，9 类已有失败保留。最终桌面构建与构建后 worker 冒烟通过，真实 index 未改变，测试进程和临时目录清理；尚未打包或更新安装版。清理废弃 Gemini CLI 安装／缓存约 151 MB。[验证汇总](../reports/assets/2026-11-29-gemini-model-routing/verification.json) · [构建后冒烟](../reports/assets/2026-11-29-gemini-model-routing/built-worker-result.json)

<a id="tavro-brand-20261129"></a>

## 2026-11-29 Tavro 品牌、账户页和独立 App

对应 [R97](../requirements.md#r97-tavro-brand-20261129) 与 [ADR-081](../decisions.md#adr-081)。桌面、Code、账户设置、CLI 文案和移动端产品展示统一 Tavro，共用白色 T 标志。真实上游网址、许可证、历史记录和协议标识保留；显示身份与账号、数据目录、Keychain 身份分离。[报告](../reports/2026-11-29-tavro-brand.md)

品牌审计检查 318,661 个翻译值，无旧产品标签；401 文件合并回归为 2,540 项通过、3 项跳过，7 项启动身份、3 项 Helper、5 项扩展名专项通过。定向格式／lint 共 48 批通过，最终类型、移动端文案及技能生成检查通过；整仓门禁当时 49 类中 34 类通过、15 类失败，原始失败保留。[回归](../reports/assets/2026-11-29-tavro-brand/verification/regression-combined.json) · [类型](../reports/assets/2026-11-29-tavro-brand/verification/final-typecheck-confirmed.txt) · [门禁](../reports/assets/2026-11-29-tavro-brand/scoped-gate-output.txt)

最终完整 JavaScript 构建、独立 arm64 打包及 PTY 自检通过。包内核对 1,342 个 renderer、468 个 main、1 个 preload、图标和四个 Helper；本机签名通过。ASAR SHA256 为 `01702332143acdef0befb5cad4a661fb118310c5cc6e9bb5cadde134a0b47bbb`。系统菜单另补本地化显示名资源，原生 NSBundle 检查确认显示 Tavro、原始加密名 Dravion。[包结果](../reports/assets/2026-11-29-tavro-brand/package-result.json) · [名称验证](../reports/assets/2026-11-29-tavro-brand/verification/localized-bundle-name-native.txt)

包内隐藏验收通过首页、账户深浅主题、920×680 窗口、Code 连接、草稿切换与重载，以及 14 个 Codex／18 个 Claude 合成来源；零页面异常，测试进程与临时资料清理。真实登录、账号解密和线上模型调用未验；Windows／Linux／移动端没有实机，远端模板受 ENOTFOUND 阻止未重建。[隐藏回执](../reports/assets/2026-11-29-tavro-brand/packaged-finalized/result.json)

`/Applications/Tavro.app` 已安装并实际打开账户页，版本 `1.4.214-local.20261129.tavro`。最后补齐系统名称资源，4 项测试、格式与 lint、11.908 秒包内隐藏复验通过；正常重启后原生菜单也显示 Tavro。旧安装包保留，旧主进程退出受界面定位问题阻碍，没有强杀。没有暂存、提交或推送；并行 Gemini 修改边界单独登记。[安装回执](../reports/assets/2026-11-29-tavro-brand/installation.json) · [最后复验](../reports/assets/2026-11-29-tavro-brand/packaged-native-name/result.json) · [并行边界](../reports/assets/2026-11-29-tavro-brand/concurrent-overlap.json) · [源码快照](../reports/assets/2026-11-29-tavro-brand/source-changes.json)

<a id="ccs-model-groups-20261129"></a>

## 2026-11-29 官方模型与 CCS 供应商模型分组

对应 [R97](../requirements.md#r97-ccs-model-groups-20261129) 与 ADR-078。第三列改为当前客户端目录在上、所选供应商的 CCS 配置／映射在下，共享搜索、独立滚动，显示名称及实际 ID；显式配置与内置同 ID 时分别保留。新增来源标记和未列入目录标记，保持自由选模、来源切换与原会话持久化。[报告](../reports/2026-11-29-ccs-model-groups.md)

定向 2 文件／3 项通过。最终 `npm run verify` 在本机 socket 可用环境 202.040 秒通过四工程类型、导入边界及 289 文件／1,568 项，每个测试进程硬超时 60 秒；首次沙箱回归的 EPERM 结果保留。独立临时索引门禁限定 13 文件，42 类中 34 类通过，本轮格式／lint／代码质量／设计系统／类型／测试通过，8 类已有全仓失败在报告列明；真实 index SHA256 仍为 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。[回归](../reports/assets/2026-11-29-ccs-model-groups/verification/migration-final/result.json) · [门禁](../reports/assets/2026-11-29-ccs-model-groups/scoped-gate-output.txt)

最终桌面构建 23.207 秒、Web 3.384 秒，隐藏 Electron 14.438 秒通过：配置读取、同 ID 分组、名称／ID 搜索、键盘选择、literal ID 到 CLI、模型／effort／草稿重载、来源隔离、空目录、自定义 ID、CCS 刷新、账号切换、上下滚动、深浅色与较小窗口。合成 CLI 不证明线上供应商能力；观察到的测试进程清理，未复制用户数据。[隐藏回执](../reports/assets/2026-11-29-ccs-model-groups/app-final/result.json) · [脱敏本机读取](../reports/assets/2026-11-29-ccs-model-groups/local-read-result.json)

独立打包在沙箱外自动审核连续两次超时未启动，沙箱内标准终端自检因 `listen EPERM` 被阻止，未跳过自检或替换安装版。已请求继续打包与包内验收；源码、固定截图及报告已经保存。

<a id="code-bridge-builtin-20261129"></a>

## 2026-11-29 Code 连接桥改为内置组件

对应 [R97](../requirements.md#r97-code-bridge-builtin-20261129) 与 ADR-077。复现打开包含用户扩展目录的未信任文件夹时桥被禁用；桥 1.1.1 改为随 App 内置，启动前校验资源一致性，官方 CLI 定向移除旧 profile 副本。保留信任、草稿、主题、字号和其他扩展，本包包含此前主题统一与原生会话侧栏。[报告](../reports/2026-11-29-code-bridge-builtin.md)

完整 verify 289 文件／1,568 项通过，增量门禁 21/25 通过、4 项既有基线失败单独登记。最终包 `1.4.214-local.20261129.code-bridge` 已通过签名、资源、隐藏旧配置迁移、受限模式编辑保存／退出及深浅主题会话验收；测试进程清理。新包已暂存，但旧安装版未完成正常退出，尚未替换；保留原窗口与未保存内容。[安装状态](../reports/assets/2026-11-29-code-bridge-builtin/installation.json)

<a id="code-native-chat-20261129"></a>

## 2026-11-29 Dravion 会话进入 Code 原生侧栏

对应 [R97](../requirements.md#r97-code-native-chat-20261129) 和 ADR-077。桥扩展 1.1.0 注册原生 Secondary Sidebar，已有会话 portal 按该视图正文矩形合成，删除本机 Code 外部分栏、重复标题及底部状态栏；原项目、主机、草稿、模型账号和执行权威保留。[报告](../reports/2026-11-29-code-native-chat.md) · [补丁](../reports/assets/2026-11-29-code-native-chat/source-changes.diff)

完整 verify 289 文件／1,568 项、四工程类型及导入边界通过；scoped gate 34/42，通过本轮格式、lint、类型、质量及测试，8 项既有失败明确记录。桌面、Web、标准打包、PTY 与本机签名通过。独立 App 版本 `1.4.214-local.20261129.native-chat`，包内隐藏验收 25.044 秒通过原生拖动记忆、深浅主题、窄窗口、发送保存、模型账号、重载和另开文件夹。没有页面异常，测试进程清理，未替换日常安装版。[包内回执](../reports/assets/2026-11-29-code-native-chat/packaged-hidden/code-themes-electron-result.json)

<a id="code-theme-unification-20261129"></a>

## 2026-11-29 Code 与智能体会话主题统一

对应 [R97](../requirements.md#r97-code-theme-unification-20261129)与 ADR-077。原 Code 项目主题与宿主会话主题分离；改为从当前受管 Code iframe 读取实际公共颜色角色，经来源／会话／颜色白名单校验复用原主题绘制与对比度检查。Code 模式的会话、标题栏、标签和 portal 菜单同步，返回协作模式恢复原外观；不写项目主题或协作启动缓存，不重建聊天与编辑器。[报告](../reports/2026-11-29-code-theme-unification.md) · [源码补丁](../reports/assets/2026-11-29-code-theme-unification/source-changes.diff)

定向 3 文件／18 项通过。`npm run verify -- --evidence-dir docs/reports/assets/2026-11-29-code-theme-unification/full-verify` 在已授权本机环境 207.249 秒通过四工程类型、导入边界及 288 文件／1,567 项，分 15 批且每进程硬超时 60 秒。首次沙箱运行因 `listen EPERM 127.0.0.1` 失败，保留原回执。[完整结果](../reports/assets/2026-11-29-code-theme-unification/full-verify/result.json) · [原失败](../reports/assets/2026-11-29-code-theme-unification/verification/verify.txt)

独立临时索引门禁限定 12 文件，最终 42 类中 34 类通过；格式、lint、四工程类型、单测、代码质量与导入边界通过，其余 8 类来自已有同步 I/O／SQLite、轮询、本地化和其他 React 组件。真实 index SHA256 保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`，临时 Git 目录删除。[门禁](../reports/assets/2026-11-29-code-theme-unification/scoped-gate-output.txt) · [索引回执](../reports/assets/2026-11-29-code-theme-unification/scoped-gate-result.json)

最终桌面 24.056 秒、Web 3.343 秒、标准打包 46.052 秒通过。新包 `.dravion/code-theme-unification/package/mac-arm64/Dravion.app`，版本 `1.4.214-local.20261129.unified-theme`，ASAR SHA256 `9651a2817490a37a35d98a8cc7291a705d631f9f879c113b2b0355858f57a6fa`。图标、名称、本机签名、arm64、1,342 个渲染资源及主进程／preload 比对通过，标准终端宿主 PTY 自检通过。[包结果](../reports/assets/2026-11-29-code-theme-unification/package-result.json)

真实隐藏 UI 最终构建 22.290 秒、包内 26.824 秒通过。固定 1440×960、临时 HOME 和合成模型／项目；默认深色、Solarized Light、离线扩展主题的 Code／聊天背景分别同为 `#1f1f1f`、`#fdf6e3`、`#142231`。验证菜单、终端匹配、系统深浅切换、协作恢复、原生重载、另开目录与返回、错误来源消息拒绝，同一 Tiptap 编辑器／草稿／历史／账号保持；无页面异常，观察到的测试进程退出、临时资料删除。没有真实模型请求或远程／其他平台实机验证。[包内回执](../reports/assets/2026-11-29-code-theme-unification/packaged-theme/code-themes-electron-result.json)

当前日常实例 PID 12748 位于 `/Applications/Dravion.app`，仍为 `20261129.first-message`。本轮独立包已经就绪，但没有关闭日常实例或替换运行中的安装包；正常退出后打开新包可查看实际效果。未提交、推送或修改真实账户数据。[运行核对](../reports/assets/2026-11-29-code-theme-unification/running-app.json)

<a id="first-message-latency-20261129"></a>

## 2026-11-29 首次发送等待优化与新版安装

对应 [R97](../requirements.md#r97-first-message-latency-20261129)。只读复核截图回合耗时 129.287 秒，启动后 116.189 秒切换 HTTPS，随后 11.922 秒正文到达；确认进程 57429 仍运行缺少传输／元数据修复的 `20261128.free-model-routing` 包。此前新包已有 HTTPS 修复，本轮保留并随新包交付，没有重复实现。[诊断](../reports/assets/2026-11-29-first-message-latency/diagnosis.json) · [运行版本](../reports/assets/2026-11-29-first-message-latency/running-builds.json)

新建且无显式服务商的 HTTPS 会话，复用同次技能准备读到的有效 provider；显式恢复客户端、显式来源及保存会话的优先级保持。provider ID 保留原字符串。必要的 provider config/read 统一使用既有 3 秒配置预算，更短期限保留，错误直抛；thread/start 和 MCP 的预算不变。共三份产品源码及一份性能契约，[独立补丁](../reports/assets/2026-11-29-first-message-latency/source-changes.diff)与[指纹](../reports/assets/2026-11-29-first-message-latency/source-changes.json)排除其他任务变更。

同一连接夹具运行修改前后启动实现，OpenAI 与自定义 provider 均从两次配置读取减为一次，模型、effort、tier 和写入根不变。真实子进程故意不答 config/read，默认 3,002ms、更短期限 102ms 报错，未发线程／模型请求，退出已确认。[前后对照](../reports/assets/2026-11-29-first-message-latency/startup-probe.json) · [超时探针](../reports/assets/2026-11-29-first-message-latency/config-timeout-probe.json)

定向 `pnpm test` 覆盖启动性能、服务商续接和 CLI 版本探测，3 文件／19 项、4.148 秒通过。`npm run verify` 完成四工程类型、导入边界及 287 文件／1,566 项，15 批、每进程硬超时 60 秒，199.074 秒通过。[定向回执](../reports/assets/2026-11-29-first-message-latency/verification/target-tests.txt) · [完整回执](../reports/assets/2026-11-29-first-message-latency/full-verify/result.json)

临时 Git metadata 的 changed gate 限定四文件，28 类中 23 类通过，包括类型、lint、关联测试和导入边界；5 类已有同步 I/O／SQLite、阻塞 helper、轮询和翻译项失败，失败文件与本轮产品改动没有交集。真实 index 指纹仍为 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`，未修改基线。[门禁](../reports/assets/2026-11-29-first-message-latency/scoped-gate-output.txt) · [归属与索引](../reports/assets/2026-11-29-first-message-latency/gate-analysis.json)

生产桌面构建 24.411 秒、Web 投影 2.544 秒、标准 ARM64 打包 42.324 秒；终端 daemon／PTY 自检、本机深度签名通过。1,339 renderer、468 main、1 preload 与构建一致。包内隐藏 Electron 23.678 秒通过首次发送、回复持久化、共享上下文和排除／重载，配置读取一次，合成 provider 的发送至 journal 完成为 209ms；不代表线上时延。窗口固定 1440×960，额外深浅色与390×844验证沿用既有夹具，页面错误零。[包检查](../reports/assets/2026-11-29-first-message-latency/package-result.json) · [包内回执](../reports/assets/2026-11-29-first-message-latency/packaged-app-result.json)

新版安装至 `/Applications/Dravion.app`，版本 `1.4.214-local.20261129.first-message`，ASAR SHA256 `c88af0e9b79b768096955c3b292630dab2578c84e4b3252ec47e6a4d07611a14`。旧安装包保留为可回滚副本；后续用户明确要求关闭旧版并打开新版，已备份现有磁盘恢复数据、结束旧实例并确认新版窗口显示，详见下方侧栏修复记录及[切换回执](../reports/assets/2026-11-29-code-command-readiness/app-switch.json)。未调用真实模型，未修改用户配置，未提交／推送。[安装](../reports/assets/2026-11-29-first-message-latency/installation.json) · [报告](../reports/2026-11-29-first-message-latency.md)

<a id="code-command-readiness-20261129"></a>

## 2026-11-29 Code 侧栏命令就绪状态

对应 [R97](../requirements.md#r97-code-command-readiness-20261129)及 ADR-077。用户确认点击侧栏／布局按钮触发扩展未就绪错误。修复标题栏只传操作、未传可用状态的遗漏：Code 控件共享真实 ready 和 switchingProject 条件，侧栏回调与 disabled 作为一个参数传入；最近变更、主题及刷新一致禁用。只有两个产品文件变化，复用现有连接超时、恢复与草稿保护。[报告](../reports/2026-11-29-code-command-readiness.md) · [补丁](../reports/assets/2026-11-29-code-command-readiness/source-changes.diff)

生产构建使用独立输出 `.dravion/code-command-readiness/out`，21.600 秒通过。固定 1440×960 隐藏 Electron、临时 HOME、合成项目和真实 Code runtime，修改前构建在同样故障注入下 16.403 秒复现原始错误；修复后 40.392 秒通过启动／断线禁用、取消保留 iframe、重启后侧栏收展及最近变更文件打开、脏稿阻止退出、保存后退出码 0。无页面异常、无模型请求，本次测试进程和临时资料已清理。[旧版对照](../reports/assets/2026-11-29-code-command-readiness/before-fix/result.json) · [修复后结果](../reports/assets/2026-11-29-code-command-readiness/hidden-readiness/result.json)

独立 Git metadata 只比较两个产品文件，最终 `timeout 900 pnpm check:changed --base=HEAD --timeout=1` 用时 35.384 秒，31 类中 25 类通过，包含格式、lint、类型、代码质量和导入边界。6 类失败定位其他文件的轮询、同步 SQLite、本地化和 React 编译问题，未豁免基线；首轮隔离环境造成的 path-literal 和 CSS 搜索失败已修正后通过。[最终门禁](../reports/assets/2026-11-29-code-command-readiness/verification/gate-final.txt)

切换前进程 57429 为 `1.4.214-local.20261128.free-model-routing`；扩展宿主未记录桥接激活，但清单支持未信任工作区，首次未激活原因仍未知。用户再次明确要求关闭并打开最新版后，私有备份 68 个磁盘恢复文件（约 1.6 MB），核验身份后结束拒绝退出的旧主进程，并确认旧包进程全部退出。2026-11-29 14:30:51 从 `/Applications/Dravion.app` 启动 `1.4.214-local.20261129.first-message`（PID 12748），已核对版本、修复资产及可见窗口。原资料保留；备份不保证未写入内存草稿。[切换回执](../reports/assets/2026-11-29-code-command-readiness/app-switch.json)

<a id="project-context-20261129"></a>

## 2026-11-29 同项目关键上下文共享

对应 [R97](../requirements.md#r97-project-context-20261129)及 ADR-080。默认捕获原生项目会话的新需求、约束、分工、差异及测试回执，下一轮按项目／运行主机／WSL 作用域注入摘要。沿用 journal、turn context、RPC／CLI、原子文件写入和原生 Sheet；私人 Bot 主目录、浮动会话、独立外部扩展不自动纳入。[报告](../reports/2026-11-29-project-context.md)

记录来源角色、Agent、会话、时间、工作树、branch／HEAD、来源与条目修订及差异／输出指纹。只有宿主确认为用户输入的明确要求才自动确认，Agent 陈述待验证；工具“已验证”只表示观察到差异或退出码。摘要 12,000 字符，单消息检查 32,000 字符／最多 8 条；每作用域存储 4,000 条／16 MiB，超限报错。正常退出 flush，硬崩溃前未落盘捕获不保证恢复。

项目菜单提供“项目上下文”，可查看来源、原文与当前／历史修订接收记录，支持确认、排除／恢复和开关。接收必须来自真实 journal acceptance，准备或写入 transport 不计成功；CLI／Agent 不能修改人类确认状态。排除身份按会话、来源与内容稳定绑定，新增无关行不复活；错误队列按会话串行，关联项目失败显现，其他项目不被阻塞。

最终 `pnpm test src/main/project-context --maxWorkers=2` 为 2 文件／11 项，6.805 秒通过。`npm run verify` 为四工程类型、导入边界、原生运行环境和 287 文件／1,562 项测试，199.805 秒通过，单进程硬超时 60 秒。[专项](../reports/assets/2026-11-29-project-context/verification/context-final.txt) · [逐批回执](../reports/assets/2026-11-29-project-context/full-verify/result.json)

独立临时索引门禁限定本轮 36 文件，42 类中 34 类通过；初轮新增的 max-lines、断言、host-list、lazy schema 和 React compiler 问题已修复。余下 8 类失败属于原有同步 I/O／SQLite、轮询、本地化和其他 React 组件。最后回执标题文案调整单独格式复验并由最终构建／包内验收覆盖。真实 index SHA256 始终为 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`，临时索引删除。[门禁输出](../reports/assets/2026-11-29-project-context/scoped-gate-output.txt) · [索引证据](../reports/assets/2026-11-29-project-context/scoped-gate-result.json)

最终 CLI 编译 1.453 秒、桌面 22.466 秒、Web 投影 2.465 秒、标准 ARM64 打包 55.670 秒通过。开发用 `/usr/local/bin/orca-dev` 软链接无写权限，未影响包内 CLI；`project context --help` 及 4 个包内命令／契约资源逐字核对通过。独立 App 为 `.dravion/project-context/package/mac-arm64/Dravion.app`，版本 `1.4.214-local.20261129.project-context`，没有替换安装版。[构建](../reports/assets/2026-11-29-project-context/verification/build-release.txt) · [打包](../reports/assets/2026-11-29-project-context/verification/package.txt) · [CLI 检查](../reports/assets/2026-11-29-project-context/cli-package-result.json)

真实终端 daemon／PTY 自检、本机 `codesign --verify --deep --strict` 通过。图标 SHA256 `80b0e4c3af2983f47f3a82b2beb90b3aa96bb3f53c19e39f5127c4e537b25166`，1,339 renderer／468 main／1 preload／3 license 与构建一致；ASAR SHA256 `5ced0d47570c169de85d5436a002088cbab82ca9527f377e00c98460c4d69529`。沙箱内签名报 `CSSMERR_TP_NOT_TRUSTED`，同一包主机只读复验通过，失败输出保留。[包回执](../reports/assets/2026-11-29-project-context/package-result.json) · [主机复验](../reports/assets/2026-11-29-project-context/verification/package-static-host.txt)

最终包内隐藏运行 25.281 秒，真实 Electron／IPC／structured adapters／journal／文件存储配合 scripted provider，确认 Claude 分页要求进入 Codex 输入、回执落盘、推测保持待验证、原文按需读取、排除影响下一轮且重载保留。1440×960 深浅色、390×844 窄窗口均验证，动作至少 40px、无横向越界、页面错误为零，窗口全程隐藏。[运行结果](../reports/assets/2026-11-29-project-context/packaged-app-result.json)

真实模型请求零次，未实测真实远端／WSL 与模型理解。旧聊天不全量回填，直接 SSH 明确不支持，排除不能抹除旧聊天，共享不提供写锁或冲突合并。测试进程退出、隔离 profile 删除、早期失败夹具清理；永久截图、可重跑脚本及源码差异在同名报告资产目录，未提交或推送。[清理](../reports/assets/2026-11-29-project-context/cleanup-result.json) · [差异](../reports/assets/2026-11-29-project-context/source-changes.diff) · [文件指纹](../reports/assets/2026-11-29-project-context/source-changes.json)

<a id="image-unified-source-20261129"></a>

## 2026-11-29 生图区统一来源与自由选模

对应 [R97](../requirements.md#r97-image-unified-source-20261129)和 ADR-079。来源由三个冗余字段改为账号／API 的判别联合，用一个分组搜索菜单选择及添加；模型复用聊天菜单、图标、CC Switch 与内置目录，允许合法自定义 ID。API 与 Codex thread/start、turn/start 均接收所选模型，批次持久化且同提交 ID 不可换模型；原有无模型字段的历史可读。[报告](../reports/2026-11-29-image-unified-source.md)

目标命令 `pnpm test src/main/dravion-tools/image-studio/image-studio-store.test.ts src/main/dravion-tools/image-studio/image-api-store.test.ts src/main/dravion-tools/image-studio/image-api-transport.test.ts src/main/dravion-tools/image-studio/image-studio-accounts.test.ts src/main/dravion-tools/image-studio/codex-studio-image-file.test.ts --maxWorkers=2`，5 文件／23 项通过。唯一新增持久化测试验证保存模型及同提交改模型拒绝。[命令回执](../reports/assets/2026-11-29-image-unified-source/verification/image-tests.txt)

`npm run verify -- --evidence-dir=docs/reports/assets/2026-11-29-image-unified-source/migration-local` 在隔离 HOME、本机回环可用环境通过四工程类型、导入边界和 284 文件／1,550 项测试，15 批、每进程 60 秒硬超时，179.431 秒完成。早期失败包括清单引用已删除组件（已改为新模型组件）和沙箱 listen EPERM；失败输出均保留。最终菜单样式调整由后续独立门禁与包内验收覆盖。[逐批记录](../reports/assets/2026-11-29-image-unified-source/migration-local/result.json)

隐藏 Electron 使用 1440×960 和 840×760 视口、合成 Plus／Free 账号、scripted CLI、本机兼容 Images API 和隔离 AES SecretStore。覆盖账号选择及额度轮换、统一菜单、原生添加账号、添加／编辑／移除 API、聊天模型搜索、自定义模型键盘选择、模型参数逐字匹配、默认模型、401 脱敏、不支持模型失败、取消不重发、重载、修订过期和生成中切换不改变批次。最终包 24.603 秒通过，5 组回执、零页面异常，来源行 44–48px／14px、模型行 44px／14px，所有窗口隐藏、进程退出且临时资料删除。[最终回执](../reports/assets/2026-11-29-image-unified-source/packaged-app-result.json)

最终 `pnpm run build:electron-vite` 19.831 秒、Web 投影 3.934 秒通过。复用本机 Node 24.22.3 头文件，以 electron-builder 的 mac dir／arm64／本机临时签名参数打包，36.311 秒完成并通过隐藏 daemon／PTY 自检。独立 App 为 `.dravion/image-unified-source/package/mac-arm64/Dravion.app`，版本 `1.4.214-local.20261129.image-unified-source`，未替换安装版。[构建](../reports/assets/2026-11-29-image-unified-source/verification/build-design.txt) · [打包](../reports/assets/2026-11-29-image-unified-source/verification/package-design.txt)

包检查 1.309 秒通过，名称 Dravion、图标 SHA256 `80b0e4c3af2983f47f3a82b2beb90b3aa96bb3f53c19e39f5127c4e537b25166`、arm64 和 `codesign --verify --deep --strict` 正常；1,340 个 renderer／468 个 main／1 个 preload 与构建一致。最终 ASAR SHA256 `d251ac885361011187a2a287f4a22c378ef7357a1755bdbc3e5f9a527aa3cbc9`。[包回执](../reports/assets/2026-11-29-image-unified-source/package-result.json)

整仓 gate 默认基线没有共同祖先，改用 HEAD 后纳入 81,442 路径／54 检查，迁移失败明显，冗长关联测试定向停止。独立临时 Git 比较最终限定本任务 17 文件，42 类中 34 类通过；8 类既有同步读取／SQLite、轮询、编译器兼容和本地化仍失败。本轮新样式覆盖问题已修复，代码质量检查通过；未豁免基线。真实索引 SHA256 保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`，临时索引删除。[独立结果](../reports/assets/2026-11-29-image-unified-source/scoped-gate-result.json) · [完整输出](../reports/assets/2026-11-29-image-unified-source/scoped-gate-output.txt)

真实模型请求为零，合成图片不证明画质、账号权限、真实 Kernex 部署或系统 Keychain。协议仍受来源支持范围约束，不把自由选模宣传成所有模型均可生图。永久截图、复核脚本、源码差异和哈希位于同名报告资产目录；未提交或推送。[差异](../reports/assets/2026-11-29-image-unified-source/task-changes.diff) · [文件指纹](../reports/assets/2026-11-29-image-unified-source/source-changes.json)

<a id="codex-account-add-20261129"></a>

## 2026-11-29 Codex 添加账号与重新登录

对应 [R97](../requirements.md#r97-codex-account-add-20261129)。删除系统 custom provider 阻止新增 OAuth 的旧判断；本机、Windows 与 WSL 登录复用进程级覆盖参数和 API 环境隔离。受管账号同步保留官方默认路由、私有文件凭据及组织工作区约束，系统默认镜像与设置提升不带回账号认证默认。重新登录沿用暂存成功后替换，取消和失败保留原身份。共 13 个源码／测试文件，[独立差异](../reports/assets/2026-11-29-codex-account-add/source-changes.diff)从本任务修改前快照生成，不混入迁移 diff。

最终版本特意去掉受管配置的持久 `forced_login_method`，仅登录 argv 强制 ChatGPT，避免妨碍后续显式 API 路由。上游更新会话较早构建并安装的 `orca-refresh` 包仍含持久设置，不等同于本次最终包；原包验收回执保留，最终验收另用 `final-packaged-` 前缀。

定向命令 `pnpm test src/main/codex/configuration/settings/codex-managed-oauth-config.test.ts src/main/codex-accounts/account-management/codex-account-login-isolation.test.ts src/main/codex-accounts/managed-homes/host-codex-managed-home-ownership.test.ts src/main/codex/configuration/settings/codex-config-sync-wsl-pass.test.ts --maxWorkers=2`，4 文件／20 项通过，3.719 秒、硬超时 60 秒。[原始输出](../reports/assets/2026-11-29-codex-account-add/verification/final-targets.txt)。产品定向 oxlint 退出 0，[回执](../reports/assets/2026-11-29-codex-account-add/verification/final-lint.result.json)。真实 CLI 在临时配置中接受新参数，合成凭据的普通 `login status` 返回 `Logged in using ChatGPT`，配置及凭据字节不变；这不证明远端授权。[CLI 回执](../reports/assets/2026-11-29-codex-account-add/native-cli-result.json)

完整 `npm run verify` 在本机隔离环境退出 0，250 文件／1,425 项、13 批，每批硬超时 60 秒，总计 152.804 秒，包括四工程类型与导入边界。[原命令与输出](../reports/assets/2026-11-29-codex-account-add/verification/regression-native.txt)。该回归早于最后移除持久认证限制；最终小改由上述 20 项、生产构建和包内验收覆盖。

最终桌面 `pnpm run build:electron-vite` 19.917 秒、Web 构建 3.253 秒均退出 0。[桌面](../reports/assets/2026-11-29-codex-account-add/verification/final-electron-build.txt)及[Web](../reports/assets/2026-11-29-codex-account-add/verification/final-web-build.txt)。首次最终打包在 node-gyp 下载 Node 24.22.3 头文件时超时，[失败保留](../reports/assets/2026-11-29-codex-account-add/verification/final-package-build.txt)。复用本机匹配头文件后，标准 electron-builder、终端 PTY 自检和签名通过，耗时 50.168 秒。

最终打包命令为 `env npm_package_config_node_gyp_nodedir=/Users/dragonfly/Library/Caches/node-gyp/24.22.3 ORCA_LOCAL_BUILD_VERSION=1.4.214-local.20261129.codex-account-add pnpm exec electron-builder --config config/electron-builder.config.cjs --mac dir --arm64 --config.directories.output=.dravion/codex-account-add/package --config.electronDist=node_modules/electron/dist --config.mac.identity=- --config.mac.timestamp=none`，由隔离 runner 执行。[完整打包输出](../reports/assets/2026-11-29-codex-account-add/verification/final-package-local-headers.txt)

独立包位于 `.dravion/codex-account-add/package/mac-arm64/Dravion.app`，版本 `1.4.214-local.20261129.codex-account-add`，ARM64、ad hoc 签名。静态检查 2.101 秒退出 0，名称／图标正确，1,339 renderer／468 main／1 preload 与构建一致；ASAR SHA256 `caff3c6b20a9837beb845fc259c936fc8daa08da7140f295cd643eb73e01d49f`。[包回执](../reports/assets/2026-11-29-codex-account-add/package-result.json)

包内命令 `node --import tsx docs/reports/assets/2026-11-29-codex-account-add/verify-app.ts .dravion/codex-account-add/package/mac-arm64/Dravion.app final-packaged-`，隔离 HOME／profile、1440×960 隐藏窗口，12.318 秒通过。添加、取消、失败重登保留凭据、成功重登替换和重载 5 流程通过，同时断言持久配置没有认证模式锁定，SQLite 设置是保存权威；系统配置、auth 与 CC Switch 合成文件字节不变。真实 OAuth／模型请求均为 0，零页面错误，App／登录子进程退出、profile 删除。[最终结果](../reports/assets/2026-11-29-codex-account-add/final-packaged-app-result.json)

整仓 changed gate 27／54 项失败，64.311 秒；上游更新会话的后续增量门禁 8 类仍失败。不能全归为历史问题：本修复的 marker 同步读取及迁出的登录 spawn helper 被 blocking-helper 检查计入，静态性能问题尚未修复。未放宽 baseline、未修改真实账号或安装版。边界与复核入口见[报告](../reports/2026-11-29-codex-account-add.md)。

<a id="orca-refresh-release-20261129"></a>

## 2026-11-29 上游修复、新包与旧构建清理

对应 [R97](../requirements.md#r97-orca-refresh-release-20261129)。等待中的 Codex 账号修复会话因 429 中断，本轮保留其代码、已通过的 250 文件回归及隐藏登录验收，并承接最终包内验证。原分支和真实 Git index 保留；修改前快照与增量门禁使用独立临时 Git metadata。

官方 `main` 核验提交为 `6dfc048549b70319ce10c1006764557e9d44085e`，提交时间为 2026-11-29 03:56:59（Asia/Shanghai）；最新正式发布为 v1.4.281。对 940 个提交、6,115 条路径变更分类筛选，回迁 13 个修复，保留当前完整基线标识。[补丁清单](../../config/dravion-upstream-patches.json)和[原始提交列表](../reports/assets/2026-11-29-orca-refresh-release/upstream-commits.tsv)可追溯，最终构建与清理结果见[报告](../reports/2026-11-29-orca-refresh-release.md)。

定向回归 19 文件／55 项通过，覆盖日志缓冲、Claude 额度与账号状态、终端输入顺序、缓存持久化、远程 UTF-8 和消息解析。[回执](../reports/assets/2026-11-29-orca-refresh-release/verification/target-tests.result.json)。增量门禁 47.885 秒，45 类中 37 类通过，包括四工程类型、格式、lint、关联测试及导入边界；8 类性能／本地化／React 编译检查失败保留。账号修复新增 marker 同步读取及迁移后的登录 helper 也在失败范围内，不全归为历史问题，未放宽 baseline。[完整输出](../reports/assets/2026-11-29-orca-refresh-release/verification/gate.txt)

桌面生产构建 19.368 秒、Web 投影 2.216 秒、标准 ARM64 打包 38.970 秒均通过，实际终端 PTY 自检、本机深度签名与包内容校验通过。1,339 renderer／468 main／1 preload 与构建一致，版本为 `1.4.214-local.20261129.orca-refresh`，ASAR SHA256 为 `a5a5c4fa0a503c47793dde93aa7727c32b8ad27325fdc746ace3022bceee7a0e`。初次沙箱 socket 失败保留，获准重试后通过。[打包](../reports/assets/2026-11-29-orca-refresh-release/verification/package-approved.txt) · [内容与签名](../reports/assets/2026-11-29-orca-refresh-release/package-result.json)

包内隐藏验证固定 1440×960、临时 HOME 与合成账号。Codex 添加、取消、失败重登保留凭据、成功替换及重载 5 流程通过（12.678 秒）；Code 同会话／草稿／第二轮回复／文件变化／主题保存等 10 项通过（20.103 秒）；Restricted Mode 下正常退出通过（7.972 秒）。没有真实 OAuth／模型请求，测试进程与 profile 清理完成。GPU 合成和 WebGL 为 enabled，Skia Graphite 为 enabled_on。[账号报告](../reports/2026-11-29-codex-account-add.md) · [Code 结果](../reports/assets/2026-11-29-orca-refresh-release/packaged-code-session/code-themes-electron-result.json) · [退出结果](../reports/assets/2026-11-29-orca-refresh-release/packaged-code-exit/result.json)

新包已移动到 `/Applications/Dravion.app`，再次核对签名、版本和 ASAR。旧 0.1.0 安装版正常退出并删除，新包不留重复副本。另删除 50 个旧构建／缓存目录，连同旧安装版按 du 合计约 26.44 GiB；磁盘可用空间观察值从约 280.02 GiB 增至 304.78 GiB。实际释放不能直接按 du 或 RSS 共享页合计推断。[安装回执](../reports/assets/2026-11-29-orca-refresh-release/installation.json) · [精确删除回执](../reports/assets/2026-11-29-orca-refresh-release/cleanup-result.json)

最后核验源码与门禁指纹一致、真实 Git index 未变，清除本轮 243,416 KiB 临时上游克隆及隔离 Git 目录。合计删除分配量约 26.68 GiB，最终磁盘可用约 305.03 GiB，相对初始净增约 25.01 GiB。剩余 8 个外层 App 为新安装版和 7 个占用中的旧构建；本轮隐藏测试进程已退出。[最终指纹与临时清理](../reports/assets/2026-11-29-orca-refresh-release/final-inspection.json) · [最终清点](../reports/assets/2026-11-29-orca-refresh-release/inventory-after.json)

旧 free-model-routing 进程两次正常退出仍被保护拦截，另持有其他旧包归档的只读句柄，因此暂留 7 个旧构建（约 9.36 GiB），等待用户确认未保存编辑与运行中任务。未强杀、未绕过草稿保护；账号、会话、扩展、源码、工作树、pnpm store 与开发运行时保留。当前结论为新包交付完成、旧包清理部分完成，不宣称全部删除。[首次退出](../reports/assets/2026-11-29-orca-refresh-release/quit-old-apps.json) · [重试退出](../reports/assets/2026-11-29-orca-refresh-release/quit-old-apps-retry.json)

<a id="code-language-support-20261129"></a>

## 2026-11-29 Code 编程语言支持范围核验

按 [R97](../requirements.md#r97-code-language-support-20261129)核查默认支持范围和全量接入取舍。本轮按用户所指为“全部编程语言”理解，没有据此安装界面语言包或全量语言工具链；没有修改产品源码或个人扩展配置。[报告](../reports/2026-11-29-code-language-support.md)

可重复静态清点读取开发运行时与 `.dravion/github-cli-repair/package/mac-arm64/Dravion.app` 的内置扩展，逐一验证语法文件可读并计算 SHA256。两者均为 code-server 4.146.0／Code OSS 1.146.0、94 个扩展、75 个去重模式、73 个直接语法映射，清单和语法内容一致；`jsx-tags`、`juliamarkdown` 未单独声明语法。该数字包含非编程格式，不代表完整语言服务数量。[清单](../reports/assets/2026-11-29-code-language-support/inventory.json)

复用 `ORCA_BACKGROUND_LAUNCH=1 timeout 60 node scripts/code-workbench/verify-code-server-runtime.mjs`，固定文件校验和实际 `--version` 退出 0，包内 Node v24.22.1。保留既有 MODULE_TYPELESS_PACKAGE_JSON 警告；没有启动 Electron、浏览器、扩展宿主或项目代码。[自检](../reports/assets/2026-11-29-code-language-support/runtime-verification.txt)

全量预装存在体积／维护、专有扩展兼容及项目 SDK 版本取舍，按项目补齐属于建议，尚未实现自动推荐／安装。新增文件仅为报告、静态证据及其脚本；本轮门禁命令、退出码、diff 和 index 指纹见[检查回执](../reports/assets/2026-11-29-code-language-support/verification.json)，不将静态核验说成全语言运行验收。未构建、安装或打开新 App，未创建其他开发会话，原分支与真实 Git index 保留。

<a id="github-cli-repair-20261129"></a>

## 2026-11-29 GitHub 议题缺少 CLI 与恢复引导

按 [R97](../requirements.md#r97-github-cli-repair-20261129)处理截图中的 `Failed to load issues: spawn gh ENOENT`。终端与常见目录均无 gh，Homebrew 未安装，默认认证配置不存在；本轮安装 gh 2.105.0，命令可执行，`gh auth status --hostname github.com` 退出 1，明确未登录。[环境诊断](../reports/assets/2026-11-29-github-cli-repair/environment-diagnosis.json)

复用已有 PR 失败分类、进程 stderr 提取、code-host 翻译及 preflight 刷新；议题与 PR 列表服务保留工具启动失败和登录失败的错误码。议题页显示来源主机、安装入口或站点登录命令及原始详情；本机这两类错误的重试先刷新环境。13 个产品、回归与夹具文件，未修改用户凭据、账号或远端仓库。[报告](../reports/2026-11-29-github-cli-repair.md) · [差异](../reports/assets/2026-11-29-github-cli-repair/source-changes.diff)

定向 1 文件／3 项通过，进程总耗时 3,218ms。最终 `check:changed --base=f6b51a95443403f90554398188335119685f29d6 --timeout=1` 耗时 45,852ms，42 类检查中 34 类通过，含类型、关联测试、格式、lint、增量质量与导入边界；8 类已有同步 API、定时器、本地化和 React 编译失败保留。本轮质量问题修复后没有新增失败；运行时词典仅余原有 `dravionTools.tools` 缺项。[定向测试](../reports/assets/2026-11-29-github-cli-repair/targeted-tests.txt) · [最终门禁](../reports/assets/2026-11-29-github-cli-repair/changed-gate-final.txt)

隐藏 Electron 使用临时 HOME、Git 仓库和 1440×960 视口，真实 RPC 复现 ENOENT 并返回 `github.cliUnavailable`；已安装 gh 返回 `github.authRequired`。界面复制 `gh auth login --hostname github.com`、重试刷新 PATH 和认证状态均通过。应用主动补回 PATH 导致前三轮缺失界面断言失败，保留失败和清理回执；缺失界面改用 1100px／390px、浅深色 6 张组件截图验证。正常读取真实仓库仍需用户登录，未用合成成功替代。[隐藏检查](../reports/assets/2026-11-29-github-cli-repair/hidden-auth-verified/result.json) · [组件截图](../reports/assets/2026-11-29-github-cli-repair/fixtures.json)

生产构建 28,620ms、Web 投影 2,592ms、打包 38,242ms，均退出 0。独立包版本 `1.4.214-local.20261129.github-cli-repair`，路径 `.dravion/github-cli-repair/package/mac-arm64/Dravion.app`；最终包同一组隐藏检查通过，全部窗口隐藏。正常环境严格签名通过，1339 renderer、468 main、1 preload、3 license 与构建一致；ASAR SHA256 为 `a58d0e8a7b3ebf8002db90a0031ae45dad8c61d1cf819e974b9baf0580ce69fb`。沙箱签名信任服务错误通过正常环境只读复核排除。[包内检查](../reports/assets/2026-11-29-github-cli-repair/packaged-verified/result.json) · [包指纹](../reports/assets/2026-11-29-github-cli-repair/package-result.json)

本轮未创建新会话、分支或 worktree，未提交或推送。用户 Git index SHA256 保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。每次 Electron 验证的临时目录已移除，进程清理回执 remaining 为空；两轮组件服务均由本次启动并关闭。修复包未替换安装版，用户现有 App 保持运行。

<a id="code-exit-repair-20261129"></a>

## 2026-11-29 Code 退出阻塞与连接恢复

按 [R97](../requirements.md#r97-code-exit-repair-20261129)处理退出时 `The Code extension is not ready`。用户进程仍为 11 月 28 日 free-model-routing 包；对应扩展宿主没有桥接激活记录，但清单支持未信任目录，同版本新配置与 Restricted Mode 对照可以连接。首次未激活的底层原因未确定，不改变信任或草稿保护边界。[诊断](../reports/assets/2026-11-29-code-exit-repair/diagnosis.json)

工作台地址可用后开始 30 秒连接期限，超时或失联投影为 unresponsive，不再标成 ready；迟到的真实状态可恢复 ready。原有同根恢复流程允许此异常状态，复用可取消的确认提醒；未知或非零脏稿仍拒绝关闭。产品 11 文件，保留并发生图区改动。[报告](../reports/2026-11-29-code-exit-repair.md) · [补丁](../reports/assets/2026-11-29-code-exit-repair/source-changes.diff)

定向 2 文件／17 项通过，3,326ms。最终增量门禁 82,535ms，42 类中 34 类通过，含类型、关联测试、格式、lint、导入边界；8 类失败为已有同步 API、定时器、本地化与 React 编译问题。源码失败路径与本轮产品源码无交集；共享词典中的旧 dravionTools.tools 问题保留。[测试](../reports/assets/2026-11-29-code-exit-repair/target-tests.txt) · [门禁](../reports/assets/2026-11-29-code-exit-repair/gate-final.txt)

隐藏 Electron 固定 1440×960，旧构建注入未激活故障后没有恢复入口；修复版验证超时恢复、取消保留草稿、保存后同根重启、再次阻止未保存关闭及正常退出码 0。最终签名包在 Restricted Mode 下连接和退出通过。每轮使用临时 HOME、合成文件且关闭窗口；无真实模型请求。[旧版](../reports/assets/2026-11-29-code-exit-repair/old-build-reproduction/result.json) · [修复版](../reports/assets/2026-11-29-code-exit-repair/verified-process-exit/result.json) · [最终包](../reports/assets/2026-11-29-code-exit-repair/packaged-restricted/result.json)

生产构建 21,749ms、Web 投影 3,070ms、最终打包 50,353ms，均退出 0。包版本 1.4.214-local.20261129.code-exit-repair，路径 `.dravion/code-exit-repair/package/mac-arm64/Dravion.app`；系统签名通过，1339 renderer、468 main、1 preload、3 license 与构建一致。ASAR SHA256 为 9cd280099560d24fbd2c367c1a9cbf009b7db0b38d492b43888b3da8511324d8。[包检查](../reports/assets/2026-11-29-code-exit-repair/package-result.json)

初次门禁和包内终端自检因沙箱 socket 限制失败，正常环境重跑通过对应检查。调试器 close 事件等待不代表进程未退出，最终以真实 exitCode 验证。早期两次验证目录已定向清理，用户应用未关闭或替换，真实 index 保持 a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0，未提交或推送。

<a id="image-account-selection-20261129"></a>

## 2026-11-29 生图区账号选择与 Kernex API

按 [R97](../requirements.md#r97-image-account-selection-20261129)修复账号列表遗漏客户端当前登录的问题。用户明确选择允许 Free、Plus 等订阅账号，取消旧 Free-only 限制；菜单显示来源，默认登录标识绑定邮箱与账号身份，变更后拒绝旧选择，实际提交仍核对账号及图片能力。

Kernex 只读核对本机源码的 `/v1/images/generations`、Bearer Key 和 `response_format: b64_json` 契约，沿用既有 API 生图服务与 SecretStore，补充配置说明。没有导入 Kernex 代码、读取其真实 Key 或向真实服务发图。

完成记录：最终定向 5 文件／22 项、类型与导入边界、迁移回归 250 文件／1,425 项、格式、lint、生产构建和 Web 投影通过。强化验收发现历史共享将托管图片目录链接到系统 Codex 根，原读取器误判越界；新增 9 项路径与边界测试，只允许原生已知共享根，继续拒绝外部目录、其他会话、文件链接和旧图片。[诊断](../reports/assets/2026-11-29-image-account-selection/packaged-shared-path-diagnosis.json) · [定向测试](../reports/assets/2026-11-29-image-account-selection/verification/shared-path-tests.result.json) · [最终回归](../reports/assets/2026-11-29-image-account-selection/verification/migration-final/result.json)

独立 App 已完成：标准打包 50.461 秒，真实 PTY 自检及本机深度签名通过。版本 `1.4.214-local.20261129.image-account-selection`，路径 `.dravion/image-account-selection/package/mac-arm64/Dravion.app`；名称与图标为 Dravion，1,339 renderer／468 main／1 preload／3 license 与构建一致，ASAR SHA256 为 `32f7636ba8a8de7950501dafc30b0857798c100e7482f47bd4f32ff5280ed54d`。[完整打包](../reports/assets/2026-11-29-image-account-selection/verification/final-package-build.result.json) · [包检查](../reports/assets/2026-11-29-image-account-selection/package-result.json)

最终包隐藏验收 21.376 秒：Plus／Free 点击、切换与共享目录生图、图片解码及下载入口、登录变更、能力失败、管理账号入口，以及 4 次本机 API 请求、图片保存、401、取消与重载均通过。零页面异常，进程退出、临时资料删除；没有真实模型请求。早期审核超时、沙箱 socket 失败、共享目录失败及沙箱签名信任错误均保留，最终本机复核通过。系统安装版未替换，合成 CLI／本机 HTTP 不证明真实供应商权限；整仓增量门禁此前 27／54 项失败另行记录。[验收回执](../reports/assets/2026-11-29-image-account-selection/packaged-app-result.json) · [报告与截图](../reports/2026-11-29-image-account-selection.md)

整仓 `check:changed --base=HEAD --timeout=1 --max-workers=2` 用时 101.8 秒，54 项中 27 项失败，涉及现有迁移静态规则、资源未跟踪、本地化、参数长度与关联测试；不登记为整仓通过。目标文件另行通过定向 lint、格式和类型检查，原始输出与每项证据保存在同名报告资产中。

<a id="code-shared-session-20261129"></a>

## 2026-11-29 Code 共享现有会话

按 [R97 共享会话](../requirements.md#r97-code-shared-session-20261129)纠正先前的独立扩展默认安装。删除固定清单、自动下载、成功记录、重试协议和安装提示，继续复用原生持久化聊天与现有停靠能力；Code 编辑器和手动扩展管理保留。已装的第三方扩展不擅自卸载，账号凭据不迁移。

完成记录使用本轮纠正后的构建。开发版与独立 App 均在隐藏 Electron 中验证相同 sessionId、历史、草稿、Tiptap 实例、React owner/fiber 和 portal，覆盖缩放停靠区、收起/展开、协作/Code 切换、右侧第二轮回复、新标签页不丢原草稿、外部文件更新及主题保存。

测试 profile 的账号来源前后同为本机客户端配置，模型同为 `lane-model`，只有 2 次本地 scripted CLI 回合，真实模型请求为 0。原生扩展列表精确为 `dravion.dravion-workbench@1.0.0` 与离线合成主题 `dravion-test.code-theme-verification@1.0.0`，没有 Claude/Codex 扩展、`code-extension-downloads` 缓存或 `default-extensions.json` 记录。该证据不证明真实账号授权或 Claude 在线调用。

验证命令均由 `docs/reports/assets/2026-11-29-code-shared-session/run-check.py` 留存参数、时间和退出码。完整命令与逐批结果见[验收报告](../reports/2026-11-29-code-shared-session.md)及其资产目录；主要结果如下。

| 检查命令 / 场景                                                                                                    | 原始结果                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run verify -- --evidence-dir docs/reports/assets/2026-11-29-code-shared-session/verification/migration-final` | 桌面类型、导入边界、249 文件／1,420 项通过，13 个测试批次，每个进程最多 60 秒；总用时 175.397 秒                                         |
| 命令校验、会话管理、会话所有权                                                                                     | 3 文件／17 项通过；旧 `retryDefaultExtensions` 命令明确拒绝                                                                              |
| `code-server-extension-cli.test.ts`                                                                                | 1 项通过，超时即使进程返回 0 也不能视为成功                                                                                              |
| `pnpm run build:electron-vite`                                                                                     | 通过，22.306 秒；Web 资源投影通过，1,672 个文件                                                                                          |
| `verify-code-themes-electron.ts out …/app-current-ui`                                                              | 完整通过，21.258 秒；10 条场景断言，窗口保持隐藏，测试进程退出、profile 删除                                                             |
| `verify-code-themes-electron.ts .dravion/code-shared-session/package/mac-arm64/Dravion.app …/packaged-app`         | 完整通过，26.332 秒；同一场景与扩展独立性检查通过                                                                                        |
| `verify-package.py .dravion/code-shared-session/package/mac-arm64/Dravion.app`                                     | 名称 Dravion、版本 `1.4.214-local.20261129.code-shared-session`、图标、ARM64、深度签名通过；1,339 renderer、468 main、1 preload 资源匹配 |
| `pnpm run check:changed --base=HEAD --timeout=1 --maxWorkers=2`                                                    | 27／54 项失败，原因含迁移静态规则、未跟踪资源、本地化、E2BIG 和 60 秒关联测试超时；未声称整仓全绿                                        |

包 `app.asar` SHA256 为 `70f6d4bb714cf30131d3ebbc8b567fdf50adc078224c26e1a4a483ea3e8b743e`，图标 SHA256 为 `80b0e4c3af2983f47f3a82b2beb90b3aa96bb3f53c19e39f5127c4e537b25166`。仅本机签名，未公证或发布，也未重启用户前台 App。

首次类型检查失败来自其他会话正在修改的消息用量组件，复查已通过，本轮未修改该文件。两轮隐藏验收初次失败由旧测试契约造成：`sourceRestriction` 已移除、模型来源组名已更新；修正断言以完整比较账号选择和模型，再执行开发版及独立包通过。原失败截图、日志与成功回执均保留。

<a id="code-default-extensions-20261128"></a>

## 2026-11-28 Code 默认扩展安装

本节为历史完成记录。2026-11-29 用户澄清后已移除默认安装流程，当前交付以 [Code 共享会话](#code-shared-session-20261129)为准。

按 [R97 默认扩展](../requirements.md#r97-code-default-extensions-20261128)接入 Claude Code 2.1.332 的首次后台自动安装，复用官方安装器、runtime 分段下载和已有项目 profile。编辑器先打开，归档校验后缓存供后续项目复用。成功记录、已有版本保留、用户卸载保留和失败重试均由主进程负责，renderer 只显示实际状态；超时不得凭退出码 0 判为成功。固定清单不读取任意项目推荐，不打包第三方扩展、不迁移账号凭据。

完成记录：用户当前项目已实际安装 2.1.332；官方归档冷下载与 SHA256 通过，开发版和独立 App 均通过安装、失败重试及退出重开后卸载保留验收。`npm run verify` 的 248 文件／1,415 项通过，定向 25 项及归档 5 项通过。新本机包名称、图标、签名和资源一致性通过；整仓迁移门禁仍有 27／54 项失败，未宣称全绿。可复核命令、原始失败与成功截图见[报告](../reports/2026-11-28-code-default-extensions.md)。

对应 [R97](../requirements.md#r97)和 [ADR-076](../decisions.md#adr-076)。2026-11-27 用户最终确认保留 Orca 整体 UI 和原生功能，只迁入同步翻译、知识库、生图、网络连接查看、DNS 防泄漏和 Claude 全局代理，并改造三列模型菜单与推理等级滑条。

本阶段不再接入 T3 时间线，也不搬迁 Dravion Workspace、员工、群聊和分工系统。旧研究与交互预览保留在文末作为历史，不能作为当前界面、执行链路或验收完成的依据。[功能与 UI 清单](../design/2026-11-27-desktop-retention.md)给出逐项边界。

## 实现边界

本阶段输入控件与网络侧栏的补充实现及验证边界见[完成记录](#composer-network-controls-20261127)。

Orca 是唯一的桌面产品入口。原窗口、项目与工作树、聊天时间线、输入区、文件、终端和已有工具继续使用其原生实现；新增页面和控件遵循 Orca 的主题、组件、导航与焦点规则。

| 能力                                   | 接入位置与数据归属                                                           | 必须保持的边界                                                                                      |
| -------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 同步翻译                               | Orca 原生输入和消息展示，使用独立翻译配置                                    | 原文可查，发送和接收分别控制；保留完整流式结果、错误与取消，不把失败当成译文                        |
| 三列模型菜单与推理滑条                 | Orca 现有账号、模型和原生会话设置入口                                        | 模型 ID 与来源独立选择，目录不作白名单；显示、保存与执行参数一致，不静默换档，实际支持由响应确认    |
| 知识库                                 | 原生工具导航与本地知识存储，显式导入旧知识库                                 | 校验来源路径、内容指纹和修订；旧库只读，员工记忆不随普通知识导入                                    |
| 生图                                   | 独立工具页，复用 Orca 的 Codex 账号与 app-server                             | 展示真实套餐与可用原因，保存批次、图片及未知结果；只在确认额度不足时按用户选项轮换                  |
| 网络连接查看                           | Orca 设置中的整机观察与受管连接视图                                          | macOS 采样有超时和数量上限；未知路线如实显示，隐藏或卸载页面后停止刷新                              |
| DNS 防泄漏与 Claude 代理               | 主进程受管网络服务及已接入的请求、浏览器和进程出口                           | 严格模式使用数值 IP 代理，失败不得重试直连；Claude 使用独立保存的代理；项目或账号不得覆盖严格出口   |
| Code 工作台（11 月 28 日增量）         | 独立 code-server 回环进程、Code OSS 与扩展桥；Orca 保留原 runtime 和会话权威 | 当前验收限定 macOS ARM64 本机目录；实时脏稿确认、项目身份与窗口所有权不得绕过；完整应用能力逐项留证 |
| Bots 配置与工作时间（11 月 28 日增量） | 原生 Agent、Bot 设置、CC Switch 路由与既有 automations                       | 首消息前原子保存选择；后台统一时段准入，手动豁免不绕过暂停和损坏配置；重启保持同一 operationId      |

受管出口分为应用、浏览器、Claude 和执行器四个回环入口。整机网络查看能够观察外部进程，不表示外部独立应用已接入这些代理。严格模式的 Chromium 启动开关需重启生效，界面应区分已保存配置与当前生效状态。

## 实施顺序

阶段只围绕上述能力推进。单元测试、协议测试和真实 UI 验证分别登记；某一层通过不会自动关闭整个阶段。

| 阶段                   | 源码改动与结果                                                       | 退出条件                                                                                                                       |
| ---------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| OT0 Orca 基线          | 固定 Orca 来源、许可证、工具链和锁文件，以隔离配置构建启动           | 记录构建命令及真实隐藏窗口；不依赖 T3 或旧 Workspace 才能启动                                                                  |
| OT1 原生 UI 与模型入口 | 保留原生工作区、时间线及输入区；接入三列模型菜单、推理滑条和工具导航 | 真实窗口核对深浅色、窄窗、键盘和返回路径；切换模型与等级后检查实际配置和调用值                                                 |
| OT2 同步翻译           | 接通独立翻译配置、发送翻译、接收译文与流式反馈                       | 原文与译文对应；配置切换、失败、取消和折叠状态正确；真实 UI 与传输异常各留证                                                   |
| OT3 知识库与生图       | 知识导入、阅读和编辑；生图账号、批次、结果及恢复；页面从原生菜单可达 | 导入前后核对来源和修订，过期修订拒绝写入；核对批次持久化与未知结果；真实生图需独立记录账号和产物，未调用不得宣称完成           |
| OT4 网络与代理         | 整机连接查看、四路受管代理、DNS 保护、Claude 全局代理和执行器出口    | 本机 HTTP／CONNECT／WebSocket、阻止规则和代理故障验证通过；真实 Chromium 检查 DNS 与 WebRTC；采样、页面退出和配置生效状态准确  |
| OT5 验证与切换         | 汇总源码、证据和报告，完成最终检查与授权范围内的旧代码清理           | Orca 类型、lint、构建、最终 `check:changed` 与适用的仓库检查留证；实际功能完成核对后登记清理文件和保留数据，不能提前标为已清理 |

## 完成记录

<a id="context-window-display-20261128"></a>

### 2026-11-28 上下文提示与容量变化诊断

对应 [R97 增量](../requirements.md#r97-context-window-display-20261128)。原用量环继续使用最近一次 CLI 测量，提示改成标题、已用／剩余百分比、已用／总 token 三行，移除横向进度条。共享 Popover 增加显式 readout 外观；中文、繁体与英文已处理，分类、deferred tools 和 estimated 保留。产品共改 6 文件，本轮补丁与前后基线独立保存。[报告](../reports/2026-11-28-context-window-display.md) · [补丁](../reports/assets/2026-11-28-context-window-display/source-changes.diff) · [指纹](../reports/assets/2026-11-28-context-window-display/source-changes.json)

同一 gpt-6.1-sol / low 会话在上海时间 11 月 27 日 09:22 为 21,780 / 475,000，11 月 28 日 14:22 为 103,351 / 258,400，23:36 为 105,614 / 258,400。最后累计消耗为 316,135，UI 使用的是 last.totalTokens，因此累计口径正确。恢复新增开发者说明 16,338 与 9,395 字符；现有日志没有 token 分项，不将全部 81,571 的增长归因于工具。[脱敏测量](../reports/assets/2026-11-28-context-window-display/diagnosis.json)

本机 CLI 0.172.0 的隔离对照使用临时 HOME、48 个相同合成 MCP 工具、本机接收端与 macOS 外网禁用策略。仅改变所选模型元数据是否存在，缺失时有警告、窗口 258,400、48 工具全部展开、请求 106,792 字节；匹配时无警告、窗口 475,000、首请求不展开合成工具、请求 55,461 字节。两组均确认 MCP 返回全部 48 工具；接收后主动 503，没有真实模型回答或工具执行，字节不可等同 token。[对照结果](../reports/assets/2026-11-28-context-window-display/model-metadata-probe.json) · [可复现脚本](../reports/assets/2026-11-28-context-window-display/probe-model-metadata.py)

固定浏览器视口 1280×900，组件宽 360／280px，7 场景明暗共 14 组通过，含读数、繁体、估算、超容量、deferred、Esc 与 Enter、32px 点击区与边界；无页面错误。renderer 生产构建退出 0，用时 15,589ms，启动资源图检查通过。隐藏浏览器与服务关闭，CLI 进程组结束，按本任务标记检查无诊断进程残留。[UI 结果](../reports/assets/2026-11-28-context-window-display/rendered.json) · [构建](../reports/assets/2026-11-28-context-window-display/renderer-build.json) · [清理](../reports/assets/2026-11-28-context-window-display/process-cleanup.json)

初轮 gate 的本轮问题为浮层直接重写外观和翻译 label 占位符不兼容，均修正后复跑。最终 gate 用时 65,938ms，41 类中 31 类通过，代码质量、lint、类型、关联测试与导入边界通过。本轮 6 文件定向 oxfmt --check 通过。并发任务在 gate 前后继续修改，选择集变成 19 文件；10 类失败为其他文件格式、同步 API、定时器、翻译遗留项、React 编译和被移动测试文件的 ENOENT，未登记整仓通过。[完整门禁](../reports/assets/2026-11-28-context-window-display/gate-output.txt) · [回执](../reports/assets/2026-11-28-context-window-display/gate-result.json)

真实 index SHA256 保持 a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0。没有修改全局模型／认证／压缩设置，没有生成或替换安装包；本轮仅完成显示和诊断，不登记真实会话 token 优化已生效。保留当前分支和其他任务修改，未提交或推送。

<a id="codex-websocket-timeout-20261128"></a>

### 2026-11-28 Codex WebSocket 超时诊断

对应 R97 原生会话与首条响应排查。截图回合最终 completed / success，总耗时 129287 毫秒；WebSocket 重连至 5/5 后，于第 116189 毫秒切换 HTTPS，再过 11922 毫秒收到正文。原始 rollout 与 Dravion journal 的完成结果一致，不能将中途重连卡片当作最终失败。

该会话沿用 openai 来源与 gpt-6.1-sol / low；全局自定义模型目录仅含两个 Astra 模型，未包含所选 Sol，解释元数据缺失警告。诊断未修改产品、模型或认证配置；现有日志不足以进一步区分代理、网络或上游握手问题。[报告](../reports/2026-11-28-codex-websocket-timeout.md)与[诊断字段](../reports/assets/2026-11-28-codex-websocket-timeout/diagnosis.json)保留结论与边界，只读复核命令见报告。

<a id="free-model-routing-20261128"></a>

### 2026-11-28 模型、供应商与订阅自由切换

对应 [R97 增量](../requirements.md#r97-free-model-routing-20261128)与 [ADR-079](../decisions.md#adr-079)。模型目录改为选项与搜索来源，合法自填 ID 直接进入所选 API 或订阅；同客户端保存历史后可切换来源，替代此前锁定。API 实际地址、账号身份和模型分别保存并在启动时核对，不静默回退。

原生账号投影不发送路径或凭据到 renderer，当前聊天保存不透明 ID；复用账号 ownership 校验、Claude profile router 与现有 launchChanges。Codex 0.172.0 实测已保存 thread 拒绝跨 provider resume，现用真实 fork 续接上下文；将 fork 关系保存在原 provider handle chain，去重只沿已证明的祖先。新增回归验证来源拒绝、忽略覆盖、错误 fork 来源及无关失败不重试。

最终定向 7 文件／22 项通过；`npm run verify` 类型、导入边界及 246 文件／1,410 项通过，13 批每个进程硬超时 60 秒。最后的来源保护与 UI 修订另经定向测试、类型和构建。整仓增量门禁快照仍为 27／54 项失败，不以定向通过替代。产品和验收脚本最终 lint 通过。[目标测试](../reports/assets/2026-11-28-free-model-routing/verification/target-tests-final.txt) · [迁移回归](../reports/assets/2026-11-28-free-model-routing/verification/migration-unrestricted/result.json) · [门禁原文](../reports/assets/2026-11-28-free-model-routing/verification/changed-gate.txt)

安装的 Codex CLI 请求本机 HTTP／SSE 共 5 次，三次跨来源成功且保留原回复上下文，一次模型不存在、一次 idle timeout 均返回 failed；实际模型 ID、路径和合成授权核对通过。隐藏完整 App 使用脚本 CLI 与合成账号，验证 API 01／02 的地址变化、Codex 和 Claude 订阅 A／B／A、客户端配置返回、历史不重复、草稿重载及其他聊天／全局选择不变。真实外部模型请求数为 0。[CLI 结果](../reports/assets/2026-11-28-free-model-routing/native-routing-summary.json) · [最终源码应用](../reports/assets/2026-11-28-free-model-routing/app-final-2/result.json)

600／360px 深浅主题共四组交互通过，自定义模型行实测 36／46px。最终生产构建和 Web 投影通过；独立包为 `1.4.214-local.20261128.free-model-routing`，39.155 秒完成打包，真实 PTY、Dravion 名称、原图标、arm64 与签名通过，1,338 个 renderer、468 个 main、1 个 preload 文件一致。app.asar SHA256 为 `9bc1bd5f90a851ed06c1b422ee0c6bfddbea8ce5d9aaf94495045f45137f3f76`。[界面](../reports/assets/2026-11-28-free-model-routing/fixture-result.json) · [包检查](../reports/assets/2026-11-28-free-model-routing/package-result.json)

最终独立包六组验收耗时 20.167 秒，无页面异常，测试进程与隔离资料清理。未替换系统安装版，未公证，未提交或推送；可见启动结论及重现命令以[交付报告](../reports/2026-11-28-free-model-routing.md)为准。[包内回执](../reports/assets/2026-11-28-free-model-routing/packaged-final/result.json)

2026-11-28 22:32（上海时间）普通启动前再次确认旧版两条会话均已完成，正常退出 PID 18532 并启动最终包 PID 57429。系统锁屏，未观察到可见窗口，已请求用户解锁；没有强制结束进程或修改安全设置。[可见启动回执](../reports/assets/2026-11-28-free-model-routing/visible-app.json)

<a id="tool-hub-image-api-20261128"></a>

### 2026-11-28 工具直达入口与 API 生图

对应 [R97 增量](../requirements.md#r97-tool-hub-image-api-20261128)。知识库、生图区和账号管理直接进入原生左侧导航，短窗口共用 More、键盘焦点与尺寸变化恢复，旧侧栏展示同样入口。导航点击区域为 44 像素、图标为 24 像素；账号管理明确进入本机 AccountsPane，Web 或缺少本机服务时隐藏入口。

生图区支持多份 API 配置和用户自填图像模型，凭据可手动加密保存或只读引用 CC Switch。沿用原生 Sources、SecretStore、HTTP client、图片校验与批次状态机；批次启动后固定解析后的配置，过时修订拒绝提交，改名或删除配置不改写已有生成回执。原 Codex 账号模式继续要求身份一致、Free 套餐及实际图片能力，仅在明确额度不足时按用户选择轮换。

API 请求只接收单张 base64 图片，远程地址要求 HTTPS，本机回环可用 HTTP；拒绝重定向和响应中的图片 URL，限制响应字节、图片格式／像素及等待时间。请求发出后的取消、网络失败或无法确认的结果保留为 unconfirmed，不自动重发；HTTP 授权失败保留可见错误但不回显响应密钥。限长读取改编自 OpenMausBot Apache-2.0 固定提交，原许可证和 NOTICE 已保留，详见[来源登记](../source-provenance.md#tool-hub-image-api-20261128)。

最终定向检查覆盖 API 配置持久化、来源绑定、响应边界与原图片存储，3 文件／10 项通过，命令耗时 2.903 秒；final-types 和本地化目录检查通过。`npm run verify` 选择 245 文件，13 批共 1,409 项通过，另含类型、导入边界和原生运行时检查；每个测试进程硬超时 60 秒，最长一批 21.309 秒。结果与逐批摘要已从临时目录脱敏归档。[定向回执](../reports/assets/2026-11-28-tool-hub-image-api/verification/final-targeted-tests.result.json) · [迁移原始结果](../reports/assets/2026-11-28-tool-hub-image-api/verification/migration/result.json) · [批次摘要](../reports/assets/2026-11-28-tool-hub-image-api/verification/migration/batch-summary.json)

导航 fixture 通过深浅主题、短窗口溢出、键盘焦点、旧侧栏和桌面能力门控，共保留五张截图；浏览器与测试服务均已关闭。隐藏完整 Electron 在 1440 × 960 视口验证知识新增／编辑／搜索及修订持久化、原本机账号页、API 配置新增／空密钥编辑／重载／删除，以及图片回执和文件读取。页面异常为空，应用退出且隔离 profile 删除。[导航结果](../reports/assets/2026-11-28-tool-hub-image-api/fixture-result.json) · [完整应用结果](../reports/assets/2026-11-28-tool-hub-image-api/app-result.json)

完整应用仅向本机 HTTP 服务发出 5 次请求：手动配置生成 2 张、CC Switch 引用生成 1 张，另验证一次 401 和一次发出后取消；引用源数据库保持不变。真实模型请求为 0，密钥存储使用隔离 AES 测试接口，因此不证明供应商权限、真实额度或系统 Keychain 可用，也不代表远程、移动端和其他桌面平台验收。

整仓 `check:changed` 执行 54 项，仍有 27 项失败，覆盖格式、lint、各项 ratchet、本地化、测试运行器、文档链接、代码质量及相关测试；保留原始失败，不以随后通过的定向检查替代整仓结果。本轮最终目标格式、lint、类型和生产构建通过，窄窗口已改为内容滚动且保留底部输入框。[门禁原文](../reports/assets/2026-11-28-tool-hub-image-api/verification/changed-gate.txt) · [门禁回执](../reports/assets/2026-11-28-tool-hub-image-api/verification/changed-gate.result.json)

独立包 `1.4.214-local.20261128.tool-hub-image-api` 已完成本机打包，名称 Dravion、原图标 SHA256 `80b0e4c3af2983f47f3a82b2beb90b3aa96bb3f53c19e39f5127c4e537b25166`、arm64 和深度签名均通过，原生终端实际 PTY 自检通过。1,339 个界面资源、468 个主进程运行时文件、1 个 preload 文件及 3 份来源声明与最终构建一致；app.asar SHA256 为 `6433901893db6e1a07d94a26272699181507fc15c36096ef00a0d42a35ac4239`。[包检查](../reports/assets/2026-11-28-tool-hub-image-api/package-verification.json)

最终包隐藏验收耗时 20.944 秒，完整复跑知识库、账号入口、两种 API 凭据、图片持久化、失败、取消及重载流程；5 次请求均为本机测试服务，页面异常为空，进程退出且隔离资料删除。包位于 `.dravion/tool-hub/package/mac-arm64/Dravion.app`，仅本机临时签名、未公证、未替换系统安装。沙箱信任错误及源映射检查修正保留在诊断记录。[包内结果](../reports/assets/2026-11-28-tool-hub-image-api/packaged-app-result.json) · [诊断记录](../reports/assets/2026-11-28-tool-hub-image-api/verification/package-check-diagnostics.json) · [交付报告](../reports/2026-11-28-tool-hub-image-api.md)

复现使用仓库 Node 24／pnpm 12.18.0 与已有 run-check.py，保持 `ORCA_BACKGROUND_LAUNCH=1`。以下命令为本轮已执行入口，复跑时更换回执名称；截图和完整应用脚本继续使用隔离环境与结束清理。

```sh
python3 docs/reports/assets/2026-11-28-tool-hub-image-api/run-check.py --name review-targeted-tests --timeout 60 -- pnpm test src/main/dravion-tools/image-studio/image-api-store.test.ts src/main/dravion-tools/image-studio/image-api-transport.test.ts src/main/dravion-tools/image-studio/image-studio-store.test.ts --maxWorkers=2
python3 docs/reports/assets/2026-11-28-tool-hub-image-api/run-check.py --name review-navigation-fixtures --timeout 150 -- node docs/reports/assets/2026-11-28-tool-hub-image-api/verify-fixtures.mjs
python3 docs/reports/assets/2026-11-28-tool-hub-image-api/run-check.py --name review-hidden-app --timeout 240 -- node_modules/.bin/tsx docs/reports/assets/2026-11-28-tool-hub-image-api/verify-app.ts
```

<a id="bot-brand-icons-20261128"></a>

### 2026-11-28 Bot 品牌头像

对应 [R97 增量](../requirements.md#r97-bot-brand-icons-20261128)。原 BotPicturePicker 增加 Claude、Codex、WorkBuddy、DeepSeek、豆包五项品牌选择；新建与已有 Bot 共用入口。品牌图从仓内直接导入，转换为原头像尺寸的 PNG 后调用既有 intake.take；不新增存储格式，不改变 Agent 或模型选择，不自动替换已有头像。

点击区域高度至少 64 像素，32 像素图形附名称；主题背景与 Codex 反白随 PNG 一起保存。图片加载失败和转换失败均可见，未增加网络请求、依赖或第二条头像保存链路。[产品差异](../reports/assets/2026-11-28-bot-brand-icons/source-changes.diff) · [源码与原图指纹](../reports/assets/2026-11-28-bot-brand-icons/source-changes.json)

验证复用仓库组件 fixture、createFixturePageRunner 和共享 isBotAvatarImage。七个场景 picker、narrow、claude、codex、workbuddy、deepseek、doubao 各覆盖 light／dark，共 14 项；默认宽 320 像素，窄宽 280 像素。五种品牌分别点击并等待原新建草稿更新，PNG 校验通过；pageErrors、consoleErrors、失败资源响应均为空，cleanup 为 true。用时 11.8 秒。[渲染回执](../reports/assets/2026-11-28-bot-brand-icons/rendered-verified.json) · [执行回执](../reports/assets/2026-11-28-bot-brand-icons/verification/rendered-verified.result.json)

最终命令如下。run-check.py 设置固定 Node 24／pnpm 12.18.0 工具链、ORCA_BACKGROUND_LAUNCH=1 和硬超时；重复执行应另取未使用的回执名称。

```sh
python3 docs/reports/assets/2026-11-28-bot-brand-icons/run-check.py --name rendered-verified --timeout 150 -- node docs/reports/assets/2026-11-28-bot-brand-icons/verify-rendered.mjs verified
python3 docs/reports/assets/2026-11-28-bot-brand-icons/run-check.py --name changed-gate-final --timeout 900 -- node docs/reports/assets/2026-11-28-bot-brand-icons/run-gate.mjs
python3 docs/reports/assets/2026-11-28-bot-brand-icons/run-check.py --name production-build --timeout 300 -- pnpm build:electron-vite
```

最终门禁用时 51.253 秒，32 类中 24 类通过、8 类失败。桌面类型、相关单元测试、导入边界、本地化覆盖通过，本轮设计系统新增问题为零。失败分别为其他任务脚本引起的 format／oxlint／changed-code quality、既有 recurring-timer／main-blocking-api／react-compiler 规则，以及其他改动 sourceControl.clearSelection 所需的 localization catalogs／extraction。没有放宽基线或修订其他任务文件。[门禁原文](../reports/assets/2026-11-28-bot-brand-icons/verification/changed-gate-final.txt) · [分类摘要](../reports/assets/2026-11-28-bot-brand-icons/verification/gate-summary.json)

本轮三个组件文件与四个证据脚本的定向 oxlint 通过。生产构建 19.693 秒通过，renderer 为 440 chunks，sandbox preload 只导入 electron。其后未更改产品代码；最后的格式修订仅涉及证据脚本。[lint 回执](../reports/assets/2026-11-28-bot-brand-icons/verification/scoped-lint-verified.result.json) · [构建回执](../reports/assets/2026-11-28-bot-brand-icons/verification/production-build.result.json)

首次 fixture 依赖预构建 504、之后测试页 favicon 404 均保留失败回执。最终测试服务只为自动请求的 favicon 返回 204，产品资源错误仍按原规则记录；没有修改产品运行分支。最终浏览器与服务已关闭。验收是组件及草稿层，不覆盖真实账号的 Bot 保存 RPC、远程主机或移动端；本轮未生成签名安装包，系统安装版未更新。[用户报告](../reports/2026-11-28-bot-brand-icons.md) · [最终复核](../reports/assets/2026-11-28-bot-brand-icons/verification/final-review.json)

2026-11-27 已完成 R97 的源码迁入、开发构建、离线协议验证、真实隐藏窗口验证和旧源码清理。源码位于仓库根；实际供应商翻译与登录账号生图尚未验收，不能把本地协议和空态验证当作真实服务成功。[交付报告](../reports/2026-11-27-orca-migration.md)

**原生界面与模型入口（初版）。** Orca 原生 AppRail／Sidebar、主窗口与会话保持；知识库和生图区作为原生顶层视图接入，切页卸载组件并结束轮询。初版模型菜单打开即显示本地模型目录，三列分别选择 AI 提供商、模型和 CC Switch API 供应商；之后进入推理滑条。路由、模型和等级保存进入实际会话启动参数，初版禁止已开始会话改供应商路由。菜单顺序和切换条件已由[当日修正](#model-provider-selection-20261127)替代，以下初版证据仍按原验证口径保留。

真实 renderer 的 360×640 视口通过深浅色、选择模型／供应商、滑条 ArrowRight、Escape 关闭、ArrowDown 重开和选择保留检查，无 pageerror。夹具使用明确的示例供应商，不代表该账号能调用模型。[交互结果](../reports/assets/2026-11-27-orca-migration/verification/model-picker-interactions.json) · [浅色菜单](../reports/assets/2026-11-27-orca-migration/ui/model-picker-360-light.png) · [深色滑条](../reports/assets/2026-11-27-orca-migration/ui/reasoning-360-dark.png)

**同步翻译。** 原生输入区接发送翻译，消息接接收译文；配置、加密密钥存储、SSE、缓存、取消与原文保护共用主进程服务。翻译结束后重新读取发送 transport，迟到结果不能发到变更后的会话。协议测试覆盖中断结果不可发送／缓存、placeholder 损坏拒绝及原文和供应商回执身份；CC Switch 解析测试同时通过。[专项结果](../reports/assets/2026-11-27-orca-migration/verification/translation-tests.txt)

**知识库与生图。** Swift 旧索引的隔离样本通过来源、修订和完整性验证，旧库只读，编辑后修订为 2。真实 Electron 1280×860 隐藏窗口通过笔记保存、reload 后搜索重开、生图无账号提示、翻译开关和网络规则持久化；1 个 golden journey 在 5.8 秒通过，夹具清理独立 HOME、profile、仓库与应用。[导入回执](../reports/assets/2026-11-27-orca-migration/verification/swift-knowledge-import.json) · [最终窗口验证](../reports/assets/2026-11-27-orca-migration/verification/root-electron-e2e.txt)

生图使用 Orca Codex 账号与原生 app-server，保存批次、稳定 attempt ID、产物与未知结果。隔离能力探测的账号为 null，实际生成回合为 0。真实生成、套餐和额度仍需在 Orca 登录可用账号后核验；没有调用付费供应商，也未修改用户凭据。[能力探测](../reports/assets/2026-11-27-orca-migration/verification/codex-capability.json)

**网络与执行器出口。** 四个受管入口分别覆盖 app、browser、Claude 和 executor；Codex app-server、共享生图连接及 source-control generation 已接入严格执行器环境。修复代理别名、项目／账号 env 覆盖、envToDelete 及 IPv4-mapped／IPv6 等价地址绕过，受管策略与连接关闭统一由 NetworkService 管理。

真实回环验证通过 HTTP、CONNECT、WebSocket、独立 Claude 上游、阻止规则与旧隧道关闭，上游故障返回 502、没有外部 DNS 或直连重试。真实 macOS nettop 采样成功，证据只保存计数。最终根目录的真实 Chromium 156.0.8078.100 验证中，页面经代理加载，系统 DNS 事件和 STUN UDP 包均为 0，上游失效返回 network-error，隐藏窗口与进程退出均通过。[协议结果](../reports/assets/2026-11-27-orca-migration/verification/gate-network-loopback/network-loopback-result.json) · [系统采样](../reports/assets/2026-11-27-orca-migration/verification/system-probe-result.json) · [Chromium 结果](../reports/assets/2026-11-27-orca-migration/verification/chromium-network-result.json)

**最终检查。** 上游固定基线的 check:changed 共 54 项：完整运行先通过 52 项，唯一模板字符串问题修复后，剩余 oxlint 和 changed-code quality 按原范围复验通过。没有跳过测试或延长测试进程上限。原 gate 的隐式 pnpm 安装入口改为直接 Node 构建；单测以最多 20 文件分批，仍各限 60 秒。[完整组合证据](../reports/assets/2026-11-27-orca-migration/verification/final-gate-result.json)

迁到根目录后，npm run verify 重新通过四个桌面类型项目、import boundaries 和 112 文件／652 用例；最长测试进程 27.351 秒。两个 mobile 测试路径不在官方根单测配置，本轮未声称执行；其源码保持原生。正常 Electron 构建和 E2E 构建均成功，sandbox preload 仅导入 electron，renderer 为 431 chunks。[根验证](../reports/assets/2026-11-27-orca-migration/verification/root-verify-result.json) · [正式构建](../reports/assets/2026-11-27-orca-migration/verification/root-build-production.txt)

**代码清理与数据保留。** 用户已授权在完成验证后只留一份代码。16 个旧源码目录及旧根配置／依赖已删除，原受跟踪旧源码共 42,060 个文件；临时暂存已清空。T3 的 33,632 个文件与原归档逐一比对无修改。原分支 desktop/scheduler-visuals 保留，未提交、推送或操作其他 worktree。

本机 .env、compose.env、JWT 私钥和旧浏览器认证状态通过 rename 保存在 .dravion/legacy-local-state/2026-11-27，未读内容、未复制进证据。原 .dravion／.workbuddy 用户数据、历史文档、品牌资产与另外 12 个工作树保留。新依赖未链接到已删除代码或临时验证副本。[清理清单](../reports/assets/2026-11-27-orca-migration/verification/cleanup-result.json) · [相对上游修改指纹](../reports/assets/2026-11-27-orca-migration/verification/source-changes.json)

### 2026-11-27 菜单与隐私功能清理

本轮按用户截图移除不适用于 Dravion 的菜单与发布方服务入口，保留仍被分享、Relay 使用的 Orca 云账号和模型 CLI 管理。对应 R97 的补充范围已登记。[交付报告](../reports/2026-11-27-dravion-product-cleanup.md)

账号／帮助菜单移除里程碑、入门引导、反馈、Orca 文档／社区链接和检查更新，保留设置、快捷键与“重启 Dravion”；应用菜单、托盘、设置同步关闭发布更新。隐私页只允许创建、查看、丢弃本地脱敏诊断文件。统一主进程策略拒绝遥测、反馈、诊断上传／删除与应用更新，旧遥测授权不能重新启用；模型 CLI 自身的更新保留。

Claude 继续通过 Agent SDK 驱动已解析的 Claude Code executable；Codex 继续启动 `codex app-server`，使用标准输入／输出 JSON RPC 的 `turn/start` 发送消息。默认优先使用会话执行主机上用户安装的 CLI，其次使用已安装的托管副本，自定义命令无效会报错。本机发现 `/opt/homebrew/bin/claude` 与 `/opt/homebrew/bin/codex`，未读取私人账号配置，未执行真实模型回合；远程会话使用远程主机的 CLI。[消息链路与源码指纹](../reports/assets/2026-11-27-dravion-product-cleanup/verification/agent-message-routing.json)

`npm run verify` 通过四个桌面类型项目、import boundaries，以及 126 个文件／697 项用例；后端测试每进程硬超时 60 秒，最长一批 40.061 秒。`golden-dravion-privacy.spec.ts` 在真实隐藏 Electron 中通过 1 个用例，耗时 5.9 秒，覆盖菜单、快捷键、本地诊断生命周期、深色窄窗、语言选择、上传／更新 IPC 拒绝与 reload 后禁用状态。隔离 HOME／profile 和应用均回收。[验证摘要](../reports/assets/2026-11-27-dravion-product-cleanup/verification/verify.txt) · [分批结果](../reports/assets/2026-11-27-dravion-product-cleanup/verification/verify-result.json) · [界面测试](../reports/assets/2026-11-27-dravion-product-cleanup/verification/electron-e2e.txt)

普通构建、E2E 构建通过。为避免与并发任务争用根目录 `out`，最终使用 `VITE_EXPOSE_STORE=false node node_modules/electron-vite/bin/electron-vite.js build --mode production --outDir /private/tmp/dravion-cleanup-built-app/out` 构建独立产物并启动验证。结果为测试 store 不暴露、遥测 `product_disabled`、窗口隐藏、无 pageerror、进程退出及 profile 删除；sandbox preload 仅导入 `electron`。这不是安装版替换或在线模型调用验收。[普通构建](../reports/assets/2026-11-27-dravion-product-cleanup/verification/build-production.txt) · [独立构建](../reports/assets/2026-11-27-dravion-product-cleanup/verification/build-isolated-production.txt) · [启动结果](../reports/assets/2026-11-27-dravion-product-cleanup/verification/production-smoke.json) · [生产菜单截图](../reports/assets/2026-11-27-dravion-product-cleanup/ui/production-menu.png)

失效文案清理移除 76 个 key、11 个语言包的 832 个条目和 15 个 override 条目，runtime catalog 精确减少 76 项至 2,921 项。提取配置排除嵌套 `node_modules` 后，官方提取通过，共 24,385 keys，0 named nowhere，0 inline fallback drift；本轮 18 个生产 renderer 文件无新增未本地化文字。[本地化结果](../reports/assets/2026-11-27-dravion-product-cleanup/verification/i18n-verification.json) · [本轮覆盖范围](../reports/assets/2026-11-27-dravion-product-cleanup/verification/localization-cleanup-scope.json)

最终 `check:changed` 为 44 项中 38 项通过、6 项失败：5 类既有检查分别为 main-sync-fs（3 文件）、main-blocking-api（7）、main-blocking-helper（17）、recurring-timer（1）和 react-compiler-compat（8），均在修改前独立源码复现；第 6 类来自并发 Code 模式任务的 3 个文件本地化文字。未提高基线掩盖失败，也未覆盖并发改动。检查使用临时 Git 元数据，未改真实仓库索引。[门禁原始日志](../reports/assets/2026-11-27-dravion-product-cleanup/verification/check-changed.txt) · [结果与修改前复现索引](../reports/assets/2026-11-27-dravion-product-cleanup/verification/check-changed-result.json) · [基线记录](../reports/assets/2026-11-27-dravion-product-cleanup/verification/gate-review-baseline.json)

本轮源码口径为 55 个文件，新增 648 行、删除 2,111 行；修改前后 SHA256 和完整差异独立留存，不混入整体迁移、其他会话及本轮报告文件。原分支保留，未提交或推送。[源码指纹](../reports/assets/2026-11-27-dravion-product-cleanup/verification/source-changes.json) · [本轮差异](../reports/assets/2026-11-27-dravion-product-cleanup/verification/source-changes.diff)

<a id="chat-startup-controls-20261127"></a>

### 2026-11-27 首条消息与常用按钮优化

针对 Claude、Codex 新会话第一条消息较慢，完成三处客户端优化：相邻 CLI 版本检查复用五秒内的成功结果；Codex 同次启动复用已读取的配置；首段文字到达后立即显示。保留错误重试、环境隔离、原模型推理等级和用户插件配置。[交付报告](../reports/2026-11-27-chat-startup-and-controls.md)

受控 RPC 每次等待 120 毫秒时，Codex 旧回执配置准备由两次／244 毫秒降到一次／124 毫秒；现代回执原本只有一次读取，保持不变。首块中文的显示等待由 350 毫秒降到 0；本机 Claude、Codex 连续三次同环境版本查询由三个进程降到一个。未执行真实模型端到端对比，不据此承诺整体回复提速比例。

导航按钮与图标增至 36／18 像素，标题栏及聊天标题按钮为 32 像素，附件、听写、发送／停止及更多入口为 36 像素，补充中文提示与焦点样式。隐藏生产窗口已实测尺寸、提示和发送／停止边缘点击；深色窄窗、更多菜单及键盘检查重跑因自动审批两次超时尚未完成，未标为通过。[部分界面实测](../reports/assets/2026-11-27-chat-startup-and-controls/verification/electron-smoke-partial.json) · [浅色窗口](../reports/assets/2026-11-27-chat-startup-and-controls/ui/light-wide-chat.png)

`npm run verify` 通过四个桌面类型项目、导入边界和 167 文件／932 用例，后端测试分九批、每进程限时 60 秒，最长一批 25.238 秒；独立生产构建通过。增量门禁 42 项中 37 项通过，五类既有全树问题经修改前日志和源码指纹复核，新增超限为零，未提高基线。安装版未替换，原分支与真实索引保留。[完整验证](../reports/assets/2026-11-27-chat-startup-and-controls/verification/verify-result.json) · [门禁复核](../reports/assets/2026-11-27-chat-startup-and-controls/verification/ratchet-baseline-review.json)

<a id="model-provider-selection-20261127"></a>

### 2026-11-27 模型菜单顺序与 API 提供商选择

按 R97 补充要求，将菜单调整为模型品牌、API 提供商、模型三列。中间列提供商按钮高 32 像素，点击后过滤右侧目录；选择模型才保存来源与模型，并进入推理等级设置。切换品牌保留当前浏览的来源，重新打开显示已应用选择；忙碌、不兼容、来源受限和保存失败均显示原因。[交付报告](../reports/2026-11-27-model-provider-selection.md)

根因是旧策略把历史 handle、lastTurn、forkedFrom 和累计接收消息数量当作永久禁用条件，预热进程也会触发限制。现于同一会话串行通道检查当前工作与队列；确认空闲子进程结束、租约释放，再用最新记录与发送计数校验提交。历史句柄保留，保存失败不覆盖选择；恢复客户端来源与目标模型在同一事务提交。

Claude 空闲历史可切 API 或恢复客户端配置。Codex 新建／无消息预热可切来源，已有 CC Switch 历史可在 CC 提供商间切换；已保存历史在客户端配置与 CC Switch 之间切换须新建会话。该限制来自本机 Codex CLI 0.172.0 对已有线程跨 modelProvider 的拒绝，界面和主进程共同校验，不自动 fork 历史。[真实 CLI 回执](../reports/assets/2026-11-27-model-provider-selection/verification/codex-provider-smoke.json)

定向回归三文件／22 用例于 11.16 秒通过，其中新生命周期测试九项，覆盖两种执行器的空闲历史切换后继续发送、Codex 两种来源的历史跨源拒绝、Claude 恢复客户端模型、预热切换／持久化、运行及排队消息保护、退出未确认拒绝与检查期间新工作竞态。[定向测试](../reports/assets/2026-11-27-model-provider-selection/verification/lifecycle-tests-final.txt) · [测试源码](../../src/main/cc-switch/cc-switch-session-change.test.ts)

最终 `npm run verify` 通过四个桌面类型项目、导入边界、原生运行时检查和 173 文件／989 用例。测试分九批，每进程硬超时 60 秒，最长批次 18.774 秒。首次沙箱运行因 `listen EPERM 127.0.0.1` 失败，允许回环端口后完整重跑通过。[完整结果](../reports/assets/2026-11-27-model-provider-selection/verification/verify-result.json) · [命令输出](../reports/assets/2026-11-27-model-provider-selection/verification/verify-final.txt) · [首次失败](../reports/assets/2026-11-27-model-provider-selection/verification/verify-sandbox-listen-failure.txt)

真实 renderer 组件在 600／360 像素宽、浅／深色四组环境通过列顺序、32 像素点击区域、选择保存与重开、目录隔离、跨品牌、推理键盘操作、恢复客户端与拒绝原因检查，pageerror 为零。数据为明确的示例提供商，未调用生产 IPC 或真实模型。截图工具冷启动曾报资源 404，保留失败日志；最终独立交互验证通过，浏览器与 fixture 服务已关闭。[交互结果](../reports/assets/2026-11-27-model-provider-selection/verification/model-picker-interactions.json) · [浅色菜单](../reports/assets/2026-11-27-model-provider-selection/ui/provider-selected-600-light.png) · [深色窄窗](../reports/assets/2026-11-27-model-provider-selection/ui/provider-selected-360-dark.png) · [历史来源提示](../reports/assets/2026-11-27-model-provider-selection/ui/saved-native-restriction-light.png)

隔离的真实 Codex CLI 协议验证十项通过，八个进程均退出，最长运行 322 毫秒。验证包含实际生产 openCodexThread 与默认配置解析、无 rollout 预热线程替换、同 provider ID 更换 endpoint 后恢复、已有历史跨 ID 拒绝；另两项 fork 仅为协议探索，未接入产品。全程禁止网络、拒绝读取真实用户目录，使用合成历史且未发送 turn/start。[协议复现脚本](../reports/assets/2026-11-27-model-provider-selection/verification/codex-provider-smoke.mjs)

Electron 主进程、preload 与 renderer 生产构建通过，输出为 `out/`；回执为 `Sandbox preload verified: index.js; imports=electron` 和 `Renderer boot graph: 435 chunks, 11185.2 KB minified.`。本轮未重打包或替换安装版。[构建日志](../reports/assets/2026-11-27-model-provider-selection/verification/build-final.txt)

最终增量门禁 42 项中 37 项通过，耗时 54.7 秒；五类失败为既有同步文件、阻塞 API、阻塞 helper、重复定时器与 React 编译规则。格式、lint、变更质量、类型、单测、导入边界和本地化通过；没有提高基线，本轮菜单与 hook 消除了两处已有 React 编译诊断。[门禁日志](../reports/assets/2026-11-27-model-provider-selection/verification/check-changed-final.txt) · [既有问题复核](../reports/assets/2026-11-27-model-provider-selection/verification/ratchet-baseline-review.json)

本轮源码范围 25 个文件，其中新增三个；中英文目录的并发 Code 工作台与品牌清理差异已排除。原分支和真实 Git HEAD／index 指纹保持，未提交或推送。[源码指纹](../reports/assets/2026-11-27-model-provider-selection/verification/source-changes.json) · [本轮差异](../reports/assets/2026-11-27-model-provider-selection/verification/source-changes.diff)

<a id="code-workbench-20261127"></a>

### 2026-11-27 Code 工作台原型（真实窗口已验证，完整能力未完成）

按用户“可以尝试先做做看看效果”的授权，新增“打开项目”入口和独立 iframe，直接使用固定版本 monaco-vscode-api 40.1.0 的 Workbench 服务。宿主沿用 Orca 当前工作树／主机、原 runtime 文件操作、全文与文件名搜索和同一文件观察器；保存通过磁盘签名校验，不覆盖已变化的文件。返回时保留工作台实例，未保存文档阻止换项目和关闭窗口。

独立工作台类型检查、定向 lint、中英文目录检查及 Electron E2E 构建通过。最终构建记录 `Sandbox preload verified: index.js; imports=electron` 和 `Renderer boot graph: 433 chunks, 11177.5 KB minified.`；独立工作台静态资源共 14,502,874 字节。文件路径与脏文档保存基线的 2 项单测通过，Vitest 用时 89 ms。[原型报告](../reports/2026-11-27-orca-code-workbench-prototype.md)

首次尝试中，沙箱内 Electron 在页面前失败，沙箱外命令被自动审核超时拒绝执行，原因原文为 `The automatic permission approval review did not finish before its deadline`。用户随后要求打开看效果，本轮拆开启动和检查后，已成功运行真实隐藏窗口并生成截图。专用 `tests/playwright.code-workbench.config.ts` 复用已有构建和原隔离 fixture；完整 golden 重放的启动仍被审核超时拦截，不能把直接 CDP 检查记成该用例通过。

实际启动修复了三处接入问题：Electron 文件页的 `location.origin` 为 `file://`、消息事件来源为 `null`，现由共享函数统一处理并继续校验窗口和会话；补齐 40.1.0 的 Explorer 和 Working Copy 服务；将正常搜索取消与请求超时分开。新增来源边界单测后共 3 项通过，耗时 217 ms。最终构建为 433 个 renderer chunks、11,178.9 KB，独立工作台资源 14,604,314 字节。

1440 × 960 真实 CDP 操作通过打开项目、目录展开、文件打开、快速打开、编辑保存、全文搜索、返回重开、外部修改同步和冲突保护。磁盘断言确认保存写入且冲突不覆盖外部版本，随后通过上游 Revert File 清除示例草稿。已关闭调试连接和 Electron，按专用 profile 核对并终止 daemon，最终进程检查无该预览路径残留。[实机验证记录](../reports/assets/2026-11-27-orca-code-workbench-prototype/preview-verification.json) · [真实工作台](../reports/assets/2026-11-27-orca-code-workbench-prototype/code-workbench.png) · [全文搜索](../reports/assets/2026-11-27-orca-code-workbench-prototype/code-search.png) · [冲突保护](../reports/assets/2026-11-27-orca-code-workbench-prototype/code-conflict.png)

预览修复后的门禁覆盖 114 个变更文件，54 项中 46 项通过、8 项失败，耗时 50.7 秒。格式、oxlint、类型、变更代码质量、导入边界及本地化通过。剩余失败为三类主进程静态规则、既有定时器／React Compiler、临时索引路径与 README 资源，以及需要本机端口的单测；后者首批 20 文件中 14 通过、6 失败，66 用例中 51 通过、15 失败。本轮 Code 相关源文件未出现在失败清单。[本次检查摘要](../reports/assets/2026-11-27-orca-code-workbench-prototype/check-changed-preview.txt)

`npm run verify` 的桌面类型检查、导入边界、原生依赖检查通过。首批 20 个测试文件中 14 个通过、6 个失败；130 项用例中 115 项通过、15 项失败，主因 `listen EPERM: operation not permitted 127.0.0.1`，另有失败后的 `unbind is not a function` 清理错误。后续批次未执行，不能记为全量通过。

增量门禁复用迁移期间保留的临时 Git 基线 `56b4cb302462421fb5de6b561c97a40336052cc5`，不改真实 Git 元数据。首次 `timeout 900 pnpm check:changed --base=HEAD --timeout=1` 覆盖 79 个当前变更文件，45 秒内完成，54 项中 47 项通过、7 项失败。五类静态失败位于既有网络／工具页面和基线规则；单测遇到上述端口权限；README 链接检查受临时索引未跟踪资源限制。

修复专用 Playwright 配置在 CJS 中使用 `import.meta` 的加载问题后，`--list` 通过，确认仅发现 1 条 Code 模式 golden journey。最终门禁覆盖并发增加后的 106 个文件，61.5 秒内完成，54 项中 45 项通过、9 项失败；新增两类失败来自本轮未修改的 Codex 启动文件格式及聊天按钮设计规则。没有放宽基线、改写并发模块或宣称全量通过。[验证记录](../reports/assets/2026-11-27-orca-code-workbench-prototype/verification.json) · [门禁摘要](../reports/assets/2026-11-27-orca-code-workbench-prototype/check-changed.txt)

数据库、终端、Git、语言服务器／完整扩展、文件新建删除重命名未接入；异常退出草稿恢复、远程／Windows 与固定版本逐像素验收未完成。“最近变更”仅表示文件变化，不判定操作者。来源与许可证原文已核对并登记，源码及验证摘要保存在报告同名 assets 目录。

<a id="app-build-20261127"></a>

### 2026-11-27 Dravion 新 App、名称和图标

按用户要求交付 `dist/Dravion-20261127/mac-arm64/Dravion.app` 及 ZIP，版本 `1.4.214-local.1795784655759.c276d0b22a8a`。主程序、CFBundleName、CFBundleDisplayName、app.getName 均为 Dravion，arm64／ad hoc 签名；打包及 UI 验证后严格深度签名检查均通过，未公证或替换系统安装版。[报告](../reports/2026-11-27-dravion-app-build.md) · [产物与 ZIP 摘要](../reports/assets/2026-11-27-dravion-app-build/verification/artifact.json)

复用 11 月 23 日正式图标，恢复 ICNS／ICO 并用 `pnpm build:icons` 同步六处资源。包内 ICNS SHA256 为 `80b0e4c3af2983f47f3a82b2beb90b3aa96bb3f53c19e39f5127c4e537b25166`；名称由共享 JSON 提供。归档白名单没有包含本地数据／缓存／仓库源码；Code 工作台 52 文件、14,604,314 字节。[包内容](../reports/assets/2026-11-27-dravion-app-build/verification/package-contents.json)

构建补齐 mobile 锁定依赖和生成资源，翻译协议改为命名空间导入，解决 63 份 Zod 语言表进入 bundle 的门禁失败；移动网页 219 资源、16,535,739 字节通过可复现验证。本机 Swift 缺少 Intel 兼容库，helpers 使用既有 `--single-arch`，仅交付 arm64。打包复用本地 Electron 45.4.1；终端宿主实际服务 PTY 成功。[生产构建](../reports/assets/2026-11-27-dravion-app-build/verification/build-production.txt) · [打包](../reports/assets/2026-11-27-dravion-app-build/verification/package.txt)

`npm run verify` 通过四个类型项目、导入边界、167 文件／932 用例，每后端进程 60 秒上限，最长批次 22.430 秒。最终增量检查 54 项中 47 通过、7 失败，56.4 秒；格式、lint、类型、质量、受影响单测和本地化通过。失败为既有同步／阻塞／定时器／React Compiler 及临时索引路径／README 检查；独立索引登记品牌 JSON 后本轮路径误报消失，未改真实索引或放宽基线。[完整验证](../reports/assets/2026-11-27-dravion-app-build/verification/verify-result.json) · [门禁](../reports/assets/2026-11-27-dravion-app-build/verification/check-changed.txt) · [路径复核](../reports/assets/2026-11-27-dravion-app-build/verification/path-reference-check.txt)

生产 App 的 1440×960 隐藏窗口通过代码打开、真实磁盘保存、外部修改同步及全文搜索；packaged=true、名称 Dravion、测试 store 不暴露、pageerror 为零。首轮驱动退出等待提前结束，修复驱动保活后重放通过，两轮 profile 和测试进程均清理。数据库、完整扩展和逐像素对照仍未完成，没有模型调用。[运行结果](../reports/assets/2026-11-27-dravion-app-build/verification/packaged-smoke.json) · [截图](../reports/assets/2026-11-27-dravion-app-build/packaged-code-workbench.png) · [清理](../reports/assets/2026-11-27-dravion-app-build/verification/process-cleanup.json)

### 2026-11-27 Code 模式品牌、目录和切换修正

按 R97 追加要求，将截图中的 Orca 品牌与窗口标题改为共享 Dravion 名称；Code／Dravion 协作复用同一个左上角按钮，并删除右侧返回入口。协作层隐藏且 inert，保留状态，避免背景提示卡和悬浮按钮遮挡代码。[交付报告](../reports/2026-11-27-code-mode-refinement.md)

目录选择复用系统 picker、仓库登记与工作树 catalog。新增 auto 类型检测，支持普通文件夹、Git 工作树和子目录；所选路径与权威工作树绑定，显示真实路径、分支和主机。当前开发目录分支为 `desktop/scheduler-visuals`，另一目录 `/Users/dragonfly/orca/workspaces/Dravion/Dravion` 为 `dragonfly/Dravion`，两者未提交内容不会互相替代。[路径证据](../reports/assets/2026-11-27-code-mode-refinement/verification/project-paths.json)

保留文件观察器和保存签名保护，在进入 Code、窗口恢复及手动刷新时重读未修改文档；模式切换保留 iframe 与草稿，未保存时拦截换目录。嵌入工作台的 OpenFolderWorkspaceSupportContext 已启用，File: Open Folder 命令交给同一系统选择器；未改第三方依赖源码。

`npm run verify` 通过四个类型项目、导入边界、173 文件／986 用例；每测试进程硬超时 60 秒，最长测试批次 17.097 秒。Code 子包类型检查、定向 lint、增量代码质量和本地化通过。43 项增量门禁有 34 项通过，其他失败涉及并发文件格式／lint、既有同步／阻塞／定时器／React Compiler 和临时索引中的历史证据文件；CSS 临时忽略配置问题已单独复核通过。本轮组件编译诊断为零，仅下调顶栏五项既有豁免。[完整单测](../reports/assets/2026-11-27-code-mode-refinement/verification/project-verify.json) · [门禁](../reports/assets/2026-11-27-code-mode-refinement/verification/check-changed-final.txt) · [组件编译](../reports/assets/2026-11-27-code-mode-refinement/verification/compiler-final.json)

最终产物为 `dist/Dravion-20261127-code/mac-arm64/Dravion.app`，版本 `1.4.214-local.1795791102649.c276d0b22a8a`，本地 ad hoc 签名。ICNS SHA256 保持 `80b0e4c3af2983f47f3a82b2beb90b3aa96bb3f53c19e39f5127c4e537b25166`，ASAR SHA256 为 `9353d3bc95bcdb54d7515b266bfe96526798906565c1452f17ea57c262ff7480`。网页清单、包内终端 PTY 和严格深度签名验证均通过，未替换系统安装版。[包身份](../reports/assets/2026-11-27-code-mode-refinement/verification/package-identity-final.json) · [打包自检](../reports/assets/2026-11-27-code-mode-refinement/verification/package-validation.txt) · [签名](../reports/assets/2026-11-27-code-mode-refinement/verification/codesign-final.txt)

1440×960 的生产包隐藏窗口全流程通过。按钮 x 坐标均为 179.03125、宽度 112 像素；品牌、真实未提交内容、草稿保留、换目录保护、保存、外部同步、返回刷新、全项目搜索、取消选择、普通文件夹、命令面板指定工作树、子目录范围和回到当前工作区全部通过。原生选择器返回值由测试替换，业务读取和保存均为真实生产链路；pageErrors 为空，processExited 和 profileRemoved 均为 true。审核服务恢复后完成验证，无调试窗口或临时用户数据遗留。[完整回执](../reports/assets/2026-11-27-code-mode-refinement/verification/packaged-smoke.json) · [最终截图](../reports/assets/2026-11-27-code-mode-refinement/code-mode.png)

<a id="translation-settings-shortcut-20261127"></a>

### 2026-11-27 翻译错误提示的设置入口

按 R97 追加要求，在发送翻译失败的错误条右侧增加“设置”，位于关闭按钮之前。操作由翻译发送层传入已有错误状态和提示条，复用小号按钮与 `openSettingsTarget({ pane: 'chat', repoId: null, sectionId: 'chat-translation' })`，不按文案匹配，不新增设置权威。[交付报告](../reports/2026-11-27-translation-settings-shortcut.md)

`npm run verify` 通过四个类型项目、导入边界、173 文件／989 用例，每进程硬超时 60 秒，最长测试批次 18.138 秒。四个产品文件的定向 lint 和格式检查通过，独立 E2E 构建成功。复用上一轮临时 Git 基线运行增量门禁，共 44 项、34 项通过；另外十类失败来自其他文件的格式／lint、既有同步调用／定时器／React Compiler 及基线路径／历史测试文件，没有放宽规则。[完整验证](../reports/assets/2026-11-27-translation-settings-shortcut/project-verify.json) · [门禁与源码指纹](../reports/assets/2026-11-27-translation-settings-shortcut/verification.json)

真实隐藏 Electron 窗口验证按钮位置、翻译 API 配置进入视口、返回后草稿保留、900×640 窄窗及键盘 Enter、关闭提示不清空草稿。缺少来源的错误经真实本机 IPC 产生，假 Claude CLI 未收到失败内容，无真实模型调用；页面错误为空，进程与临时 profile 均清理。此次未重新打包或替换正在运行的 App。[窗口回执](../reports/assets/2026-11-27-translation-settings-shortcut/ui-result.json) · [按钮截图](../reports/assets/2026-11-27-translation-settings-shortcut/settings-button.png)

<a id="composer-network-controls-20261127"></a>

### 2026-11-27 完全访问颜色、模型品牌图标与网络侧栏

根据 R97 补充要求，收起后的权限按钮在“完全访问”时使用警示色；输入区、模型列表和 CLI 升级提示行复用品牌图标，品牌筛选与显示共用模型 ID 判断。右侧新增网络活动项，设置与侧栏共享连接列表和轮询，显示地址、来源、时间、字节、路线及详情。标明本机范围和系统首次观察时间，未知路线和字节保持未知；关闭侧栏卸载采样列表。[报告](../reports/2026-11-27-composer-network-controls.md)

本轮独立 E2E 构建成功。以临时 Git 元数据保留修改前源码作为基准，真实分支与索引不动；最终 `check:changed --base=HEAD --timeout=1 --maxWorkers=2` 选择 23 个变化文件、执行 40 项检查，31 项通过。格式、oxlint、增量代码质量、相关单元测试、导入边界均通过；九项未通过涉及其他 Code 模式三处类型错误、既有同步 I/O／定时器／React Compiler 基线、Code 模式缺失文案和历史报告中的测试快照。没有提高门禁基线或覆盖其他会话改动。[验证记录](../reports/assets/2026-11-27-composer-network-controls/verification.json) · [门禁摘要](../reports/assets/2026-11-27-composer-network-controls/gate-summary.txt)

真实隐藏窗口未完成验收。两次沙箱外启动均被自动权限审核超时拦住；沙箱内在本机回环监听时报 `listen EPERM 127.0.0.1`，未启动 Electron，未采样或截图。脚本有隔离 profile、模型 stub、真实回环样本与明确的网络状态 fixture，并清理测试资源；未将未运行的断言记为通过。[启动结果](../reports/assets/2026-11-27-composer-network-controls/ui-result.json) · [复核脚本](../reports/assets/2026-11-27-composer-network-controls/verify-ui.ts)

<a id="homepage-refresh-20261128"></a>

### 2026-11-28 首页布局与品牌优化

按 R97 补充要求，首页复用共享 Dravion 名称和已确认 D 图标。项目操作与快捷键按容器宽度排列为两列或单列，采用原生按钮层级；GitHub CLI 提示移到下方并保持关闭／安装能力，必要 Git 提示仍保留。移除首页上游推广和无引用查询代码，清理 11 个语言目录的过时文案；提示随语言更新。[交付报告](../reports/2026-11-28-homepage-refresh.md)

独立 E2E 构建成功。真实隐藏 Electron 窗口在 1440 × 900 和 900 × 640 下验证名称、图标、项目对话框、工作区对话框、Enter／Escape、深浅主题及入口可见性；页面无运行异常，窗口始终隐藏，结束关闭进程、daemon 并移除隔离 profile。没有调用真实模型或访问用户项目。[窗口结果](../reports/assets/2026-11-28-homepage-refresh/ui-result.json)

复用组件 fixture 生成 10 张截图，覆盖已有项目、空项目、缺少 Git、中英文与 390 像素窄容器的深浅主题。检查图标加载、横向溢出、可选提醒关闭及项目身份持久化、必要提醒保留。记录 fixture HTML 自身的 favicon 404；应用资源加载正常，Vite 和无头 Chromium 均已关闭。[组件结果](../reports/assets/2026-11-28-homepage-refresh/fixture-result.json)

验证使用 Node 24、本地 pnpm 工具链和独立临时 Git 基准 `b8b9f2e4d9ae78ba52f4c610a0f3af7e05ed0971`，保留并发修改，真实 Git 索引未改动。最终门禁执行 43 项，37 项通过；格式、oxlint、类型、变更代码质量、设计系统、多语言与导入边界通过。六项阻塞分别为既有同步文件读取、SQLite／helper、过时路径、生图定时器和其他组件的 React Compiler 基线。[门禁摘要](../reports/assets/2026-11-28-homepage-refresh/gate-summary.txt)

`npm run verify` 在沙箱内受 `listen EPERM 127.0.0.1` 影响，获准在沙箱外重跑后通过四组类型检查、导入边界和 173 个测试文件，共 989 个用例，九批均未超过单进程 60 秒硬超时。逐项结果、源码哈希及复现命令见[验证记录](../reports/assets/2026-11-28-homepage-refresh/verification.json)和[测试回执](../reports/assets/2026-11-28-homepage-refresh/verify-result.json)。当前安装包未重新打包或替换。

<a id="code-workbench-20261128"></a>

### 2026-11-28 独立 Code 工作台（本机最终包验收通过）

按 [R97](../requirements.md#r97-code-workbench-20261128)与 [ADR-077](../decisions.md#adr-077)，采用固定 code-server 4.146.0／Code OSS 1.146.0 的独立本机回环进程，保留 Orca 原会话、Agent runtime、工作树身份及协作入口。认证使用随机密码和 HttpOnly cookie，URL 不含凭据；窗口、frame、项目根和扩展桥分别校验身份。[本轮报告](../reports/2026-11-28-code-workbench.md)

本机运行时为 darwin-arm64，Node 24.22.1；验证工具 Node 24.22.3。归档 247,022,529 字节，SHA256 `aaf5fc548965bf9d9142951083877ac7391e13d1b4df3d2dbcfd739231250ea3`。安装使用固定归档并保留 MIT 和第三方声明；打包单独复制顶层 node_modules，签名前逐文件及符号链接比较完整运行时。[安装证据](../reports/assets/2026-11-28-code-workbench/verification/runtime-installation.json)

完整开发应用与最终签名包分别通过同一套 17 项隐藏验证：认证与桥接 ready、目录信任、三种布局开关、布局配置、VSIX 安装与激活、PTY 命令、草稿保护和保存、外部更新、最近变更、搜索、Git 差异暂存提交、Node 断点变量继续退出、同根崩溃恢复、原生 Open Folder、正常关闭进程清理。所有 Git 提交只在临时项目，窗口未显示或激活，profile 最后删除，页面异常为空。[开发版回执](../reports/assets/2026-11-28-code-workbench/development/verification/full-workbench.json) · [最终包回执](../reports/assets/2026-11-28-code-workbench/packaged/verification/full-workbench.json)

本轮修复了三个完整集成发现的问题：未提交 iframe 的空 URL 被导航保护误拦；只复制桥接扩展不能更新已有 extensions.json；原生打开文件夹在导航事件之前卸载扩展宿主，导致未知草稿拒绝换根。对应改为允许授权初始导航、使用官方 VSIX 安装器、通过认证扩展桥先请求 Dravion 切换，保持实时 assertClean。首次安装包另发现根 node_modules 被打包器省略，已复用 orcad 模板的独立资源条目并增加全量复制校验。[扩展索引复现](../reports/assets/2026-11-28-code-workbench/verification/extension-index-probe.json)

后端 Open Folder 定向检查通过 Node 类型、默认／casting／native／type-aware lint，3 文件 29 项逻辑用例和 4 项真实 WebSocket 桥用例。测试包含未知脏稿拒绝、过时窗口、恢复后相同 sessionId 的旧对象拒绝、非法路径与浏览器来源拒绝；所有后端测试单进程 60 秒硬超时。[逻辑回执](../reports/assets/2026-11-28-code-workbench/verification/backend-open-folder-pure-tests.result.json)

扩展与打包脚本最新 8 项通过，覆盖选目录前后重新检查草稿、取消选择、文本／notebook／custom editor 脏状态、符号链接越界、丢依赖／内容改变／替换链接时打包失败、固定归档大小与哈希。完整 E2E runner 专用类型检查通过。[脚本回执](../reports/assets/2026-11-28-code-workbench/verification/runtime-runner-tests-production-final.result.json) · [runner 类型](../reports/assets/2026-11-28-code-workbench/verification/full-code-runner-typecheck-production-final.result.json)

崩溃恢复及切换目录都确认旧 server 和已观察后代退出，正常退出也在测试清理 helper 前断言无 Code 残留。supervisor 每 500 ms 观察一次后代，仍可能遗漏观察间隔中新建并立刻脱离父链的 detached 进程；不承诺任意进程树完整清理。恢复后的随机端口会重新触发 Code 目录信任；本轮没有验证所有脏稿的崩溃备份恢复。[生命周期证据](../reports/assets/2026-11-28-code-workbench/packaged/verification/lifecycle-processes.json)

最终包为 `dist/Dravion-20261128-code/mac-arm64/Dravion.app`，版本 `1.4.214-local.1795808949450.c276d0b22a8a`，未替换系统安装版。门禁修复后重新构建、签名并通过同一套 17 项隐藏操作；深度严格签名核验通过，6,093 个运行时文件和 12 个符号链接完整，27 个 Mach-O 仅签名区域变化；457 个主进程／preload 编译文件、桥接扩展与 12 份关键源码映射均一致。没有执行公证或 Gatekeeper 评估。[最终包独立复核](../reports/assets/2026-11-28-code-workbench/verification/final-package-post-gate-review.txt)

渲染层按本轮 03:44 构建日志核验。03:49 打包后，并发账号改动在 03:51 重写共享构建目录，引起 171 个文件名变化；去除这些引用名的差异后，170 个内容相同，唯一区别为并发 CC Switch 模型目录逻辑，未进入此包。Code 工作台内容相同且包含本轮两个 hook 修复；不声称整个渲染层与后来构建逐字节一致。

最终门禁发现的两个 Code hook 编译兼容问题已修复，同步注册包装层已移除，原阻塞调用基线逐字恢复；没有放宽基线。`npm run verify` 再验用时 147.337 秒，四个类型项目、导入边界、native-runtime、183 文件／1,044 项测试全通过，0 跳过；最长单批 27.369 秒。301 个监测源文件与真实 Git 元数据保持不变。此前 1,043 项回执保留，新数量来自并发测试新增。[最终全量复验](../reports/assets/2026-11-28-code-workbench/verification/npm-run-verify-after-gate-summary.txt)

增量门禁使用独立 Git 元数据，84 个候选文件、67 个实际变化文件执行 54 项检查，48 项通过，剩余 6 类为既有同步 I/O／SQLite／helper、定时器、其他组件 React Compiler 及两份历史报告测试的 runner 登记问题；helper 中另含并发 CC Switch 变化。本轮新增失败为零，没有过滤历史测试，也不将此结果称为全门禁通过。[门禁分类](../reports/assets/2026-11-28-code-workbench/verification/changed-gate-final-summary.txt)

其他平台、完整远程工作台和数据库浏览没有实机验收，扩展只承诺逐项验证的 Open VSX／合法 VSIX 范围。当前没有需要用户补充的操作。

## 全局图标与账户切换完成记录（2026-11-28）

对应 R97 的可点击性补充需求，完成全局按钮清单审查，统一 32／36／40px 图标按钮与 44px 触控下限，修正标签页、终端、侧栏、状态栏和原生按钮的尺寸覆盖及父容器。账户页按提供商切换，支持收纳恢复与本机偏好持久化，保留草稿和隐藏项搜索跳转。[交付报告](../reports/2026-11-28-icon-accounts.md)

`npm run verify` 的 183 文件／1,040 项测试通过；组件与真实生产包隐藏验证通过。最终门禁 36／43 项通过，剩余既有及并发问题、未验收的真实远端登录等边界已列入报告。新包为 `dist/Dravion-20261128-icons/mac-arm64/Dravion.app`，版本 `1.4.214-local.1795805958333.c276d0b22a8a`，名称、正式图标、签名完整性及实际启动均已确认；未替换系统安装版。

<a id="ccs-model-selection-20261128"></a>

## CC Switch 来源与模型选择完成记录（2026-11-28）

对应 R97 的模型选择补充，修复官方配置因缺少 API 凭据而被过滤、原生目录加载期间不可选、浏览供应商被保存状态禁用等问题。共用本机来源读取与刷新，补齐 Claude Fable／Reasoning 自定义名称及模型映射，账户设置同时展示完整来源。[交付报告](../reports/2026-11-28-ccs-model-selection.md)

本机只读核对 Claude 18／18、Codex 14／14 项，全部名称保留，各含 1 个官方来源；数据库读取前后字节一致，证据只存计数与安全状态。官方配置解析不含 API key，API-only 使用方继续拒绝订阅来源；新增官方来源持久化和已保存历史跨来源拒绝回归。[目录核对](../reports/assets/2026-11-28-ccs-model-selection/local-catalog-audit.json)

完整 `npm run verify` 通过桌面类型、导入边界与 183 文件，后续定向检查 2 文件／12 项通过（9.91 秒）；最终增量格式、lint、四组类型、相关单元测试、翻译与边界通过，总计 38／44 项。六项工作区级基线失败及同步 CCS 包装引用计数说明保留，不将应用验收等同于门禁全通过。[验证摘要](../reports/assets/2026-11-28-ccs-model-selection/verification-summary.json) · [门禁摘要](../reports/assets/2026-11-28-ccs-model-selection/gate-summary.txt)

开发与实际生产包均通过 12 组隐藏交互检查：两种客户端的原生、官方和自定义模型选择，键盘浏览、搜索、重载保存、尾部来源、异常配置、刷新、账户目录，以及浅色 1000 × 700 窗口边界。模型消息发送数为 0，页面异常为空；测试结束进程退出、profile 删除，合成 CCS 数据库字节不变。[生产窗口回执](../reports/assets/2026-11-28-ccs-model-selection/packaged-ui-result.json)

交付包 `dist/Dravion-20261128-models/mac-arm64/Dravion.app`，版本 `1.4.214-local.1795809093835.c276d0b22a8a`，bundle ID 沿用 `com.stablyai.orca`。名称、图标哈希一致，生产／Web／移动资源与打包运行时验证通过，本地签名深度严格检查通过；19 个本轮源码文件在构建期间无变化。[包核对](../reports/assets/2026-11-28-ccs-model-selection/package-integrity.json)

官方来源沿用已选择的 CLI 账户，没有批量导入独立 OAuth 账户库；没有验证真实订阅、付费请求或远端来源，未替换系统安装版。已有 Codex 历史跨客户端配置、官方登录与 CCS API 仍须新会话，运行中和排队保护保持。

<a id="bots-workbuddy-20261128"></a>

## Bots 配置、工作时间与 WorkBuddy 研究完成记录（2026-11-28）

本节登记 [R97](../requirements.md#bots-workbuddy-20261128)／[ADR-078](../decisions.md#adr-078)的增量交付。新版 Bots 模型配置、工作时间及损坏恢复已在源码实现，生产构建和隐藏 Electron 验证通过；尚未打包或替换系统安装版。沿用原生 Bots 和自动化，不新增员工系统。[交付报告](../reports/2026-11-28-bots-workbuddy.md)

Claude／Codex 复用 CC Switch provider／model／effort 路由，Bot 设置与原生会话使用同一选择。接点包括共享 `bot-launch`／`bot-agent-setup`、`BotAgentLaunchPicker`、Bot 会话创建和会话 founding／reservation；首消息进入执行前原子保存，跨 Agent 路由及损坏的显式配置必须拒绝。

工作时间在共享 `bot-work-hours` 中表达时区、星期、多段和跨午夜，后台巡检、记忆、邮件与 automations 统一检查。手动消息和 Run now 只豁免时段，不豁免暂停或损坏配置；延期沿用 pending 与原 operationId，重启恢复不另发一条工作。

损坏模型或时段会保留 Bot 身份、持久化错误标记并暂停，修复后需显式启用。空会话复用比较完整来源、模型及选项；新增来源绑定复用已有 SQLite worker，不在主线程同步读取。64 个源码文件及迁移登记的前后哈希和补丁已保存，来源接点见[登记](../source-provenance.md#bots-workbuddy-20261128)。[源码清单](../reports/assets/2026-11-28-bots-workbuddy/source-manifest.json) · [本轮补丁](../reports/assets/2026-11-28-bots-workbuddy/changes.patch)

工作时间与自动化专项 7 文件／20 项通过，后续改动逐项复验；模型保存及损坏恢复 2 文件／4 项通过（命令 6.614 秒）；空会话 SQLite 重启用例通过；真实 worker 绑定用例通过（709 毫秒）。最后修复原任务重启投递测试，使用 restartable fixture 并等待投递循环停车，明确断言 handedOverAt 落盘，1 项通过（命令 6.909 秒）；没有增加重试、延时或超时。各批重叠，不累计成唯一测试总数。[后台验证](../reports/assets/2026-11-28-bots-workbuddy/verification/agent-verification.json) · [模型验证](../reports/assets/2026-11-28-bots-workbuddy/verification/model-route-recovery-tests.txt) · [最后投递验证](../reports/assets/2026-11-28-bots-workbuddy/verification/native-admission-delivery-sync-final.test.txt) · [worker 验证](../reports/assets/2026-11-28-bots-workbuddy/verification/async-binding-verification.json)

生产源码构建命令 `node_modules/.bin/electron-vite build --outDir .dravion/bots-workbuddy/out` 通过（19.336 秒）。构建期间 525 个监测文件无变化，交付时仅 worker 测试随后变更，产品源码仍匹配。本轮未产出安装包。[构建回执](../reports/assets/2026-11-28-bots-workbuddy/verification/production-build-current.result.json)

隐藏 Electron 六组检查通过（6.006 秒）：模型来源与推理强度落盘、首个空会话路由、切换来源创建新会话、多段及跨午夜保存／取消、重载恢复、实际 380×800 视口弹窗边界。浅色弹窗位置 x=16、y=24、宽348、高752，可滚动；页面异常为空、合成 CCS 数据库字节一致，真实模型消息数0，进程退出且 profile 删除。十二张组件明暗截图另存，不能代替真实账户验收，也不承诺整个设置页适配窄屏。[窗口回执](../reports/assets/2026-11-28-bots-workbuddy/ui-result.json) · [最终命令](../reports/assets/2026-11-28-bots-workbuddy/verification/electron-ui-final.txt)

`npm run verify` 选择226个文件，按20文件一批、后端每进程60秒硬超时。原运行 unit-1／2／3／7 因 socket EPERM、回环监听和进程环境失败或未完成；保留原始退出码。全部11个失败或未完成文件随后隔离提权复验，69项通过（命令16.534秒），临时HOME清理成功；不表述为原全量运行一次通过。[原运行](../reports/assets/2026-11-28-bots-workbuddy/verification/migration/result.json) · [失败审计](../reports/assets/2026-11-28-bots-workbuddy/verification/migration/failure-audit.json) · [完整受限文件复验](../reports/assets/2026-11-28-bots-workbuddy/verification/migration-environment-retest.txt)

最终 `npm run check:changed` 使用独立 Git 元数据，65个实际变化文件、22个新增文件；43项检查中38项通过，耗时54.298秒。格式、lint、四组类型、相关测试、翻译和边界均通过，剩余5类为既有同步I/O、SQLite、helper、定时器及其他组件React编译失败。28个失败文件中的27个与任务基线字节相同，另一个 `cc-switch-session-route.ts` 原有3个阻塞调用点未增；未放宽基线。65个监测源文件及真实Git HEAD／index保持不变。[最终门禁](../reports/assets/2026-11-28-bots-workbuddy/verification/changed-gate-final.txt) · [分类与哈希摘要](../reports/assets/2026-11-28-bots-workbuddy/verification-summary.json)

WorkBuddy [只读研究](../research/2026-11-28-workbuddy-bots-integration.md)已核对 CCS 额度协议、固定旧源码和本机 App／CLI 静态入口。没有读取真实凭据、启动 WorkBuddy 调用或验证模型推理；额度可读与 CodeBuddy adapter 均不构成 WorkBuddy 已接入 Bots 的证明。

<a id="live-model-channels-20261128"></a>

## 模型渠道真实发送完成记录（2026-11-28）

本节对应 [R97 真实渠道验收](../requirements.md#live-model-channels-20261128)。清点 32 个来源、43 个模型条目，实际发送覆盖 30 个 API 来源的 41 个模型组合及 Codex 官方代表模型。6 个正余额来源均已发送；4 个 DeepSeek 来源的 7 个组合通过，智谱两次 429、Hiyo 两次完成但无正文，Codex 官方超时，Claude 官方未测。[可读报告](../reports/2026-11-28-live-model-channels.md) · [逐渠道结果](../reports/assets/2026-11-28-live-model-channels/channel-results.md) · [额度分类](../reports/assets/2026-11-28-live-model-channels/quota-live-fixed.json)

通过必须有本轮用户消息、成功完成的回合、同回合根 assistant 正文中的挑战与正确算式，以及 UI 可见回答。Bots 通过真实设置选择海外 DeepSeek、从聊天页新建会话、发送并收到回答，耗时 1,247 毫秒；后台工作时段关闭，手动发送与来源保存一致。所有测试 Bot、会话、窗口及临时 profile 清理结果在各回执登记。[Bot 回执](../reports/assets/2026-11-28-live-model-channels/bot-deepseek-overseas-2-bot-result.json)

修复推广卡遮挡模型按钮：根通知区域移除挂载，服务遵守 `ORCA_PUBLISHER_SERVICES_ENABLED`。修复运行时 API 错误分类：Claude launch 与 Codex session 贯穿认证来源，API 欠费归额度限制，无效 key 保留诊断，官方未登录保持原提示。霸气欠费与 Codex DeepSeek-company 无效密钥已真实复验，不用 CLI 登录提示代替供应商错误。[修复后调用](../reports/assets/2026-11-28-live-model-channels/fixes-and-positive-3-result.json) · [21 文件差异](../reports/assets/2026-11-28-live-model-channels/source-changes.diff)

Hiyo 同一配置另作原生 Codex 0.172.0 对照，1,792 毫秒完成，1 次 turn RPC。只有 userMessage，无 agentMessage、正文 delta 或终态快照 items；说明空回答在 Orca 展示前已复现，不能单凭此判断上游原始 HTTP 流。未请求工具、未读取真实认证，进程和临时目录已清理。[原生回执](../reports/assets/2026-11-28-live-model-channels/hiyo-native-live-2.json)

`npm run verify -- --tests-file docs/reports/assets/2026-11-28-live-model-channels/selected-test-files.json --evidence-dir docs/reports/assets/2026-11-28-live-model-channels/verification` 通过四组类型、导入边界、原生运行时及 5 文件／34 测试，每步 60 秒硬超时。额度工具 16 组本地检查通过；独立生产构建 18.28 秒通过。初次门禁发现的 Claude launch 类型声明遗漏已修复并复验。[验证回执](../reports/assets/2026-11-28-live-model-channels/verification/result.json) · [构建](../reports/assets/2026-11-28-live-model-channels/verification/live-channels-fixed-build.result.json)

增量门禁仍有 5 类既有失败：同步文件读取、重复定时器、阻塞 API、阻塞 helper 和 React 编译；28 个报告文件与本轮修改前字节一致，没有放宽基线。临时 Git 元数据用于隔离本轮变更，真实索引未改。未打包或替换系统安装版，没有把额度可读、官方登录或 WorkBuddy 已安装记为模型可调用。[门禁记录](../reports/assets/2026-11-28-live-model-channels/verification/live-channels-changed-gate.txt) · [既有问题证据](../reports/assets/2026-11-28-live-model-channels/gate-existing-findings.json)

<a id="full-acceptance-20261128"></a>

## 全量功能与真实交互验收记录（2026-11-28）

本节对应 [R97 全量验收要求](../requirements.md#full-acceptance-20261128)。当前结论为部分通过，不能宣布所有接口和功能可用；完整可读说明见[验收报告](../reports/2026-11-28-full-acceptance.md)。

产品修复两处：Anthropic 翻译流严格识别正文、thinking、redacted_thinking 及匹配的 delta，思考与签名不进入译文；CCS API 会话不再接受另一个官方 CLI 账号目录的登录结论，官方和原生会话继续检查。新增 6 项流解析及 4 项目录路由回归，连同已有翻译服务共 12 项通过。真实 Claude 链路的 DeepSeek 来源回复“验收通过”，reload 后 journal 保留，真实翻译得到“Good morning.”。[真实流](../reports/assets/2026-11-28-full-acceptance/data-flows-final/result.json) · [协议类型](../reports/assets/2026-11-28-full-acceptance/translation-protocol.json) · [差异与哈希](../reports/assets/2026-11-28-full-acceptance/source.diff)

桌面全量发现并收集 1,478 个测试文件、8,027 个用例：7,954 passed、73 skipped、0 failed、0 missing。逐用例保留来源运行，过滤重跑的 skipped 不覆盖此前 passed。四个真实等待的 check:changed 队列用例拆为独立进程，保持 60 秒硬超时；真实 SQLite 文件锁 opt-in 测试在构建 helper 后通过。另补测验收期间新增的 worker 测试。[唯一用例清单](../reports/assets/2026-11-28-full-acceptance/unit-cases.json) · [跳过和统计](../reports/assets/2026-11-28-full-acceptance/unit-summary.json) · [可复跑分批脚本](../reports/assets/2026-11-28-full-acceptance/run-full-unit-suite.mjs)

`npm run verify` 的四组桌面类型、导入边界、原生运行时和 226 文件通过，15 步合计 178,885 毫秒。针对性 lint 通过；独立 E2E 构建通过。本轮不替代此前全仓 check:changed 中同步 I/O、定时器及 React 编译等未通过的基线。[每步原始命令和退出码](../reports/assets/2026-11-28-full-acceptance/required-gate.json) · [构建日志](../reports/assets/2026-11-28-full-acceptance/logs/build-fixed.log)

仓库 16 个桌面 spec 的 26 个用例均已调度：最后整轮 21 passed、1 Code 焦点失败、4 Windows／WSL skipped；修正隐藏 iframe 的焦点模拟后，该 Code 用例连续三次通过。唯一 macOS 适用流程最终为 22 passed。完整 Code 脚本另有 18 项通过，新增跨扩展宿主的 TypeScript 属性补全验证；语言扩展不在测试扩展所在 Node 宿主的目录中，不能据此判定补全不可用。[逐次 E2E](../reports/assets/2026-11-28-full-acceptance/e2e-summary.json) · [Code 操作](../reports/assets/2026-11-28-full-acceptance/code-language-commands/verification/full-workbench.json) · [真实补全](../reports/assets/2026-11-28-full-acceptance/code-language-commands/verification/language-service.json)

模型菜单 12 组操作、账户收纳和恢复、图标、首页、翻译配置入口、权限按钮颜色、两类模型图标与网络侧栏均已复验。网络 UI 真实读取仅截图回环连接；合成的代理行、未知值、错误恢复、关闭与隐藏停止轮询均明确标记。测试夹具调整包含 CSS 动画结束后采样、正式 CCS 目录、通过设置状态入口换主题，以及先展开侧栏再点网络页签，没有改产品行为来适配测试。[网络 UI 回执](../reports/assets/2026-11-28-full-acceptance/network-controls-ui/ui-result.json)

补充真实 IPC 完成知识库增改查、修订冲突、导入去重、来源读取；本机 SSE 翻译进度、缓存、取消、取消后重试；真实完成 journal 的接收翻译与过期修订拒绝。Bot 和 disabled automation 仅 CRUD，浏览器仅本机页面。扩展轮次整体失败，因为一次整机采样返回 `Unrecognized system network connection or process.`，保留为未定位问题；后续 90 次匿名行结构探测未复现，其中 30 次伴随 90 个临时回环进程，不等同于 IPC 已稳定。[原始步骤和失败](../reports/assets/2026-11-28-full-acceptance/data-flows-extended-verified/result.json)

移动共享逻辑 226 项通过；云端协议／服务逻辑 182 项通过，PostgreSQL 条件测试 13 项跳过。relay-ingress 首次沙箱监听受限，单独本机 TLS 回环授权复验 5 项通过。Code 运行时 8 项通过。跨版本 8 项因缺少真实 Orca 发布标签而未执行，不伪造基线。[附加套件清单](../reports/assets/2026-11-28-full-acceptance/supplemental-suites.json)

接口登记包含 1,206 个 RPC 与 29 个专用 IPC。RPC 字面测试引用不代表真实调用验收；补充数据流仅明确记录 26 个 RPC，其余 UI 有独立证据。imageStart／imageCancel／imageFile 的真实路径、官方订阅、其他全部 API 来源、远端设备、第三方收发及 Code 数据库浏览未通过。[RPC 清单](../reports/assets/2026-11-28-full-acceptance/rpc-inventory.json) · [IPC 状态](../reports/assets/2026-11-28-full-acceptance/custom-ipc-inventory.json)

CCS 当前 Codex 来源 xsj-1000 聊天未成功，同源翻译权限错误对应 HTTP 403；用户尚未提供替代的可用来源。真实 CCS 数据库前后哈希一致，未修改用户账号配置。测试窗口隐藏，临时 profile 删除，退出回收已检查；本轮只保留独立验收构建，没有产出或安装新生产包。[全部结果](../reports/assets/2026-11-28-full-acceptance/acceptance-summary.json) · [最终清理](../reports/assets/2026-11-28-full-acceptance/cleanup.json)

<a id="model-picker-repair-20261128"></a>

## 模型菜单、Claude 来源与思考等级记录（2026-11-28）

对应 R97 最新截图反馈，修复客户端目录混用：左侧 Claude Code／Codex 加载独立来源，API 提供商在第二列、模型在第三列。已有 Codex 跨来源改为显式确认创建空会话，原历史与草稿保留；渠道、模型、effort 随创建请求原子持久化，继续受本地桌面边界约束。顶部直接进入思考等级，默认值删除显式 effort。[本轮报告](../reports/2026-11-28-model-picker-repair.md)

本轮 27 个产品文件的最终快照通过四工程类型、相关单元测试、format/lint、导入边界、本地化与生产构建。42 类增量检查中 35 类直接通过，CSS 检查修正临时 Git 元数据后独立通过，其余 6 类为修改清单以外的既有全局问题。初轮组件交互覆盖浅深色与 600／360 像素，最终底部高度修正尚未复拍。[门禁](../reports/assets/2026-11-28-model-picker-repair/verification/snapshot-changed-gate-ready.txt) · [CSS 复核](../reports/assets/2026-11-28-model-picker-repair/verification/snapshot-css-scope.txt)

用户已允许隐藏验证，自动审批仍连续超时；沙箱内 Electron 启动失败，打包终端检查报 `listen EPERM`。未完成包移至明确的 incomplete 目录，未完成整体签名、未打开或替换旧 App。静态比对确认包中 462 个 main/preload、1,729 个 renderer 文件与独立构建相同，但不替代运行验收。本轮没有新增真实模型调用，也不宣称全部渠道可用。[打包失败](../reports/assets/2026-11-28-model-picker-repair/verification/package-snapshot.txt) · [静态内容证明](../reports/assets/2026-11-28-model-picker-repair/package-content.json)

<a id="workbuddy-doubao-20261128"></a>

## WorkBuddy 与豆包执行接入记录（2026-11-28）

本节对应 [R97 追加要求](../requirements.md#workbuddy-doubao-20261128)与 ADR-078 的执行增量。两个 Agent 已接入当前原生聊天、Bot 选择和会话保存，复用现有 ACP runtime，不恢复旧员工系统。[本轮报告](../reports/2026-11-28-workbuddy-doubao-integration.md)

WorkBuddy 使用官方客户端中的独立 ACP CLI，按 product metadata 选择账户根，保留原生加密引导，独立进程绑定项目 cwd。真实模型目录含 17 项；独立调用、流式取消、进程重启后的 session/load 与上下文续问已通过。普通客户端权益和独立 API 套餐不混用，错误元数据区分认证、额度和内部错误。

豆包迁入既有 Swift 辅助功能桥，并封装为 stdio ACP 服务。首条消息先确认绑定对话，发送前持久化，跨进程互斥；回复归属核对包括对话、最后用户消息及前文哈希。未知结果不重发，/recover 只读，/release 需要核对结束，停止须有原生回执。真实 ACP 消息往返和重载通过，模型显示客户端当前模型，当前执行平台限 macOS。

隐藏窗口已验证两项入口、切换确认、Bot 保存、新会话及 reload 恢复。定向 12 项测试通过，`npm run verify` 在允许本机回环测试端口的环境中通过四工程类型、边界和 241 个测试文件。最终输入框、构建、打包与增量 gate 的最终状态及权限限制统一由报告登记，不把菜单通过等同于完整调用验收。

最终 Bot 输入框验收定位到豆包 AX 行内代码显示差异：原提示含 147 处单反引号代码，显示后仅少 294 个反引号，正文一致；客户端已经回复，旧发送确认却失败。仅兼容有证据的显示转换后，Swift 构建和原生解析回归通过；对话、新消息计数、草稿、防重与未知发送保护保留。修复后的隐藏实发两次因自动审核超时未启动，用户授权仍有效；诊断临时 profile 已清理。[脱敏差异](../reports/assets/2026-11-28-workbuddy-doubao-integration/doubao-markdown-audit.json) · [原生回归](../reports/assets/2026-11-28-workbuddy-doubao-integration/native-parser-final.txt)

独立 App `1.4.214-local.20261128.workbuddy-doubao` 已完成 arm64 本机打包。补齐网页客户端清单后，打包资源、后台入口及真实 PTY 自检通过；默认开发证书签名达到 600 秒时限，改用本机临时签名和 `timestamp=none` 完整重跑成功。深度签名、名称／图标、包内豆包 ACP 启动、双架构桥解析自检和源码／许可证字节核对通过。实际包隐藏窗口菜单、切换保存、重载通过，零页面错误、零实发消息，窗口全程隐藏、进程退出且资料清理。未覆盖系统安装版。[包内验证](../reports/assets/2026-11-28-workbuddy-doubao-integration/package-verification.json) · [实际窗口](../reports/assets/2026-11-28-workbuddy-doubao-integration/packaged-ui-result.json)

在上述实际包检查通过后，再次按现有授权申请两条最终实发，仍连续两次审核超时，命令未启动。修复后完整输入框往返保持未验收。完整资源构建通过，移动端 eager 11,538,505 / 11,550,720 字节；大范围增量 gate 的 26 / 54 项失败与本轮已修复项单独登记，不以定向测试代替全量门禁。[构建摘要](../reports/assets/2026-11-28-workbuddy-doubao-integration/desktop-build-summary.txt) · [门禁状态](../reports/assets/2026-11-28-workbuddy-doubao-integration/changed-gate-summary.json)

<a id="code-themes-conversations-20261128"></a>

## Code 主题与会话同步记录（2026-11-28）

对应 [R97 追加要求](../requirements.md#r97-code-themes-conversations-20261128)和 ADR-077 的主题／会话增量。源码、生产构建及完整隐藏应用验收通过；新 App 的终端自检、整体签名和包内验收受环境权限阻塞，未替换系统安装版。[可读报告](../reports/2026-11-28-code-themes-conversations.md)

原生主题选择和主题扩展搜索经固定命令白名单调用，项目 profile 保存用户主题，宿主不再随 ready 或深浅模式变化覆写。右侧通过稳定 portal 复用原会话树、Agent 执行入口、历史和草稿，支持拖动调宽、收起、续聊及新建会话；隐藏时暂停输入和快捷键。项目及所有可见分屏的实际 host owner 均须匹配，冲突时恢复已有同主机标签或返回原工作台选择。文件变化沿用原观察链。

最终生产构建 `production-build-owner` 在 26.528 秒内通过，renderer 440 chunks，sandbox preload 仅导入 electron；打包所需 web projection 1,672 文件／91.4 MiB 与移动端 221 assets 构建通过。归属状态定向回归调用真实标签激活逻辑，覆盖未聚焦分屏、已有匹配标签、无匹配标签及旧组初始化窗口。[构建日志](../reports/assets/2026-11-28-code-themes-conversations/verification/production-build-owner.txt) · [归属回归](../reports/assets/2026-11-28-code-themes-conversations/verification/conversation-ownership-unit.txt)

完整应用命令为 `python3 docs/reports/assets/2026-11-28-code-themes-conversations/run-check.py --name electron-online-10 --timeout 600 -- node_modules/.bin/tsx docs/reports/assets/2026-11-28-code-themes-conversations/verify-code-themes-electron.ts out docs/reports/assets/2026-11-28-code-themes-conversations/electron-online-10 --online-theme`。macOS ARM64、1440×960、临时 HOME／profile 和 `ORCA_BACKGROUND_LAUNCH=1`；耗时 31.781 秒，`passed=true`、`scenarioComplete=true`。[完整回执](../reports/assets/2026-11-28-code-themes-conversations/electron-online-10/code-themes-electron-result.json)

以下 10 组操作全部通过，前九组使用本地合成 CLI／VSIX，最后一组实际在线安装主题；两次会话发送均由合成 CLI 回答，真实模型请求为零。

| 操作           | 核验结果                                                          |
| -------------- | ----------------------------------------------------------------- |
| 切入 Code      | 原 session、历史、草稿、Tiptap Editor、React owner 与 portal 保留 |
| 收起会话       | 隐藏且 inert，输入字符与 Cmd／Ctrl+W 不写隐藏草稿、不关闭会话     |
| 拖动与模式切换 | 面板调宽、收起展开及双向切换保留原实例                            |
| 右侧续聊       | 原会话追加第二轮独立消息，运行状态与回复可见                      |
| 新建会话       | 原 New tab 创建空 Codex 会话，回到原会话草稿仍在                  |
| 文件变化       | 外部测试进程写入后，已打开且无脏稿的 Code 编辑器更新              |
| 内置主题       | Solarized Light 在切模式、换项目再打开后保留                      |
| 主题市场入口   | 原生 Extensions 页打开 `category:themes` 搜索                     |
| 本地 VSIX      | 安装、选择、实际编辑器颜色及原生 Reload 后保留                    |
| 在线主题       | 原生扩展页下载、安装并选用 One Dark Pro 3.20.7                    |

One Dark Pro 的扩展 ID 为 `zhuangtongfa.material-theme`，MIT，来源为 Open VSX 与 Binaryify/OneDark-Pro。仅安装到可删除测试 profile，不打包主题源码或预设用户配置。测试结束 `hiddenAtEnd=true`、`processExited=true`、`profileRemoved=true`，页面错误与诊断为空，观察到的进程清理后 remaining 为空；不承诺观察间隔内任意 detached 后代绝无残留。[安装回执](../reports/assets/2026-11-28-code-themes-conversations/electron-online-10/online-theme-result.json) · [实际截图](../reports/assets/2026-11-28-code-themes-conversations/electron-online-10/10-online-theme-selected.png)

最终增量 gate 耗时 60.314 秒，42 类中 34 类通过，四桌面类型、导入边界、本地化及本任务源码 lint 通过。9 文件／50 项单测中 47 项通过，3 项进程测试沙箱失败；同一未改进程实现此前放行复验 14.843 秒全部通过。其余 7 类失败来自并发 WorkBuddy／Doubao 证据格式与脚本，以及既有同步文件、阻塞 API、定时器和 React 编译规则，未放宽基线，不登记为全仓通过。[门禁摘要](../reports/assets/2026-11-28-code-themes-conversations/verification/gate-summary.json) · [进程复验](../reports/assets/2026-11-28-code-themes-conversations/verification/code-process-authorized.txt)

初次沙箱打包因 Electron 下载 DNS 失败；改用本机 Electron 45.4.1 后，在原终端宿主 PTY 自检的临时 Unix socket 处报 `listen EPERM`，耗时 18.639 秒。此前两次及最终两次升级运行申请均因自动审批超时未启动，用户授权仍有效。完整 App 签名和实际包 UI 未完成，原打包检查未跳过，失败目录已标记 INCOMPLETE。[阻塞回执](../reports/assets/2026-11-28-code-themes-conversations/verification/packaging-blocker.json) · [打包原文](../reports/assets/2026-11-28-code-themes-conversations/verification/package-code-themes-offline.txt)

未完成包 `1.4.214-local.1795846329353.c276d0b22a8a` 的 469 个 main／preload、1,733 个 renderer 和 2 个桥接扩展文件与已验构建逐字节一致；本轮 24 个源文件指纹未变。比对的 `passed=true` 仅代表静态内容，回执明确 `packagingPassed=false`、`signatureVerified=false`，不等于新包可交付。[静态核对](../reports/assets/2026-11-28-code-themes-conversations/package-content-incomplete.json)

保留原分支与并发修改，未提交或推送。24 文件的完整差异与任务补丁分别保存，真实 Git index SHA256 保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。远程实机、其他桌面平台及真实渠道认证／额度／回答质量不由本轮合成验收证明。[源码清单与指纹](../reports/assets/2026-11-28-code-themes-conversations/source-changes.json) · [任务补丁](../reports/assets/2026-11-28-code-themes-conversations/task-changes.diff)

<a id="ui-readability-avatar-20261128"></a>

## 截图可读性与账户头像完成记录（2026-11-28）

对应 [R97 补充需求](../requirements.md#ui-readability-avatar-20261128)，放大导航、Bots／项目／会话、Git、侧栏底部、状态栏与账户菜单。导航为 44px 按钮／24px 图标，侧栏工具条为 36px／20px，主文字 14px；Git 行最低 36px，触控最低 44px。四个 Git 虚拟列表和侧栏估算同步修改，批量操作移到正常布局中，防止遮挡末行。[报告](../reports/2026-11-28-ui-readability-avatar.md)

账户头像通过原 cloud summary 接收与保存，共享 HTTPS 地址校验和 GitHubUserAvatar。资料变更通知覆盖头像、名称、邮箱与组织名称；头像 URL 更新、加载失败和退出状态有组件验证。真实账户缓存尚无头像，读取服务响应时发生加密会话解密失败，原应用身份的有界重试无返回后终止；没有得到真实服务响应，也没有改写用户账户。当前只登记客户端链路完成。

目标 5 文件／54 项测试通过，耗时 6.41 秒；`npm run verify` 的四工程类型与导入边界通过。初次单测因沙箱 `listen EPERM 127.0.0.1` 失败，在允许本机回环端口的环境重跑后，244 文件／1,406 项通过，13 批共 169,284ms，每批硬超时 60,000ms。目标 69 个源码文件的格式与 lint 通过。[逐批记录和源码指纹](../reports/assets/2026-11-28-ui-readability-avatar/verification-summary.json)

组件脚本生成 29 张截图，检查明暗主题、窄栏、短窗、长名称、触控、菜单边缘点击、滚动及 Esc 焦点恢复，浏览器与 Vite 均关闭。隐藏 Electron 使用临时 HOME、72 个修改文件的临时 Git 仓库及合成认证服务，验证真实 refresh IPC、头像持久化与 reload、退出清空、真实暂存及 Enter 取消暂存、末行滚动和状态栏尺寸；页面无异常，全程隐藏，进程退出、隔离资料删除，零真实模型消息。[组件结果](../reports/assets/2026-11-28-ui-readability-avatar/fixture-result.json) · [完整应用结果](../reports/assets/2026-11-28-ui-readability-avatar/app-result.json)

最终 Electron 构建和 web projection 成功，preload 与 renderer boot graph 检查通过。使用 `electron-builder --mac dir --arm64 --config.mac.identity=- --config.mac.timestamp=none` 生成 `1.4.214-local.20261128.ui-readability-avatar`；后台入口和真实 PTY 自检通过。名称、图标 SHA256、arm64 与 `codesign --verify --deep --strict` 通过，1,341 个 renderer 资源与本次构建逐字节一致。包为本机临时签名、未公证，未替换系统安装版。[包检查和内容指纹](../reports/assets/2026-11-28-ui-readability-avatar/package-verification.json)

对实际新包执行 `verify-app.ts --app` 时，自动权限审核连续两次超时，命令均未启动。后续新增的包内导航／文件名字号断言也尚未执行，不将签名及源码运行通过等同包内 UI 通过。验收脚本和关键截图均保存在 `docs/reports/assets/2026-11-28-ui-readability-avatar/`，原始构建日志留在 `.dravion/ui-readability/` 并随构建目录清理。

整仓 `check:changed --base=HEAD` 包含 79,609 个变更、安排 54 项检查，仍有迁移基线、格式、lint 等失败；关联测试阶段定向终止，未登记全门禁通过。新增清除选择翻译键改为既有 `bots.items.pill.clear`，最终提取检查通过；随后目录检查发现并行 Bot 设置变更的翻译键及启动目录缺失，未在本轮改动其文件。保留当前分支和并行变更，未提交或推送。

<a id="bot-settings-migration-20261128"></a>

## 员工设置迁入 Bot 记录（2026-11-28）

对应 [R97 设置迁移要求](../requirements.md#r97-bot-settings-migration-20261128)和 ADR-078。用户明确选择先迁设置、保留现有审批与执行规则，迁入详情／资料库／电脑、直接模型设置、工作状态、暂停／恢复、工作时间和现有值班设置；未增加自主派发、审批绕过或工作队列提前执行。[可读报告](../reports/2026-11-28-bot-settings-migration.md)

只读 `bots.work.status` 复用原 Bot 身份作用域、配置校验和排班函数，在实际主机计算时区；renderer 复用主机读取缓存、变更事件及可见性门控时钟。模型菜单修复按下时搜索框聚焦产生的 45 像素位移，以 `preventScroll` 保持点击位置。子页返回保留原页签和触发按钮焦点。[17 个产品文件差异](../reports/assets/2026-11-28-bot-settings-migration/source-changes.diff) · [修复前事件证据](../reports/assets/2026-11-28-bot-settings-migration/ui-before-model-focus-fix.json)

最终 `pnpm build:electron-vite` 在 18.625 秒内通过，renderer 438 chunks，preload 只导入 electron。独立增量 gate 使用 base `31c8170c7e817a9ab814ad49271152cf0807b942`，56.878 秒完成 40 类检查，31 通过、9 失败；四工程类型、oxlint、改动代码质量、导入边界及 RPC 目录通过。失败涉及其他任务的证据格式、主进程同步 I/O／SQLite／阻塞调用、ImageStudio 定时器、既有本地化和 React 编译兼容，具体文件见原始日志，未放宽规则或修改其他任务文件。[构建](../reports/assets/2026-11-28-bot-settings-migration/verification/production-build-final.result.json) · [门禁](../reports/assets/2026-11-28-bot-settings-migration/verification/changed-gate-final.txt)

最终隐藏 Electron 在临时 HOME 和合成 CC Switch 配置下完成 11 组操作，7.470 秒退出：主机排班状态；供应商／模型／思考等级保存与首个空会话绑定；换来源创建匹配的空会话；暂停恢复；值班开关不改变 permissionMode；三页签及返回焦点；时区／多段／跨午夜保存与取消；重载保持；380×800 视口对话框不越界；原文件浏览器打开 SOUL.md；合成数据库字节不变。全程隐藏、零页面异常、零模型消息，进程退出且隔离目录删除。[完整结果](../reports/assets/2026-11-28-bot-settings-migration/ui-result.json) · [命令及耗时](../reports/assets/2026-11-28-bot-settings-migration/verification/hidden-ui-final.result.json)

组件最终复验在 8.459 秒内生成 14 张截图，覆盖详情、260 像素窄栏、900 像素设置页、资料库、电脑、值班和暂停状态的深浅主题；页面及 HTTP 错误均为空，Chromium 和 Vite 已关闭。组件截图证明布局，完整应用记录证明真实存储和导航，不证明外部模型可用、远程设备或其他平台。[组件结果](../reports/assets/2026-11-28-bot-settings-migration/rendered-verified.json)

产品源码指纹在最终验证后与清单一致，真实 index SHA256 保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`。当前分支保留并行改动，未提交或推送；本轮未构建签名安装包、未替换安装版。[源码指纹](../reports/assets/2026-11-28-bot-settings-migration/source-changes.json) · [最终核对](../reports/assets/2026-11-28-bot-settings-migration/delivery-check.json)

<a id="chat-model-account-20261128"></a>

### 2026-11-28 聊天字号、模型选择与账号显示

对应 [R97](../requirements.md#r97-chat-model-account-20261128)。已确认用户提及的另一 Dravion 会话结束，修复原生模型选择误入 API 来源切换流程的问题，保留真正来源切换的忙碌／队列保护及保存历史后的来源限制。菜单接入实际运行或下一次启动账号的安全身份摘要，新增“选择账号”入口；工作状态变化时更新来源可用性。

正文和输入框默认 15px、23px 行高，代码默认 13px；显式设置保留，原字号恢复经过真实重载验证。修复默认字号变化后的虚拟列表估算行高，继续使用现有字体、间距与图标比例。

账号边界及来源变更定向测试 3 文件／15 项通过；`npm run verify` 的类型、导入边界及 245 文件／1,409 项测试通过，每批 60 秒硬超时。最终结构整理后定向 lint、前后端类型及生产构建通过。整仓 `check:changed` 仍为 27／54 项失败，包含既有迁移未跟踪文件、规则基线及整仓测试 60 秒超时，未声称全绿。

明暗主题、600／360px 组件验收通过。最终独立 App 隐藏验收确认原生模型保存／重载、忙碌时切换而不停止当前子进程、后端拒绝忙碌来源切换、停止后已打开菜单恢复、原历史／草稿保留、账号入口及显式字号保留；零页面异常，零真实模型请求，临时资料和测试进程已清理。

新版为 `.dravion/chat-model-account-fix/package/mac-arm64/Dravion.app`，版本 `1.4.214-local.20261128.chat-model-account-fix`。42.377 秒完成打包和真实 PTY 自检，Dravion 名称、原图标、arm64、签名及 1,338 个 renderer、468 个 main、1 个 preload 文件核对通过。系统安装版未替换。

用户可见打开前只读确认旧版两条会话均已结束，随后正常退出旧版并启动准确的新包路径。检测到 Mac 锁屏，新进程存在但尚无可见窗口确认；已请求用户解锁，未强制结束进程、未修改系统安全设置。代码、永久截图、失败记录和完整复核命令见[交付报告](../reports/2026-11-28-chat-model-account-fix.md)。

<a id="tabbar-spacing-20261128"></a>

## 顶部标签栏间距完成记录（2026-11-28）

对应 [R97 截图反馈](../requirements.md#r97-tabbar-spacing-20261128)，修复模式切换及导航按钮超过侧栏宽度后被裁切的问题。控件使用最小内容宽度，观察实际控件及侧栏父元素尺寸，顶部标签和创建占位共同读取 `--left-titlebar-overhang`；Code 会话停靠区将此值重置为 0。保留原标签选择、关闭、排序、菜单与拖动逻辑。[可读报告](../reports/2026-11-28-tabbar-spacing.md)

顶部总高 48px、标签行 44px，文字 14px、图标 18px、左留白 12px；关闭点击区 32px，新建／导航／模式按钮 36px，触控为 44px。会话、终端、文件、浏览器与远程浏览器行共享排版尺度，窄分屏的新建和辅助按钮隐藏阈值同步更新。参考本机 Muyu 2.0.6 的安装包样式，仅登记参数及 SHA256，不复制私有实现或用户资料。[参考记录](../reports/assets/2026-11-28-tabbar-spacing/reference.json)

目标测试 7 文件／44 项通过；`npm run verify -- --evidence-dir=docs/reports/assets/2026-11-28-tabbar-spacing/verification/migration` 在允许本机回环监听后通过四工程类型、导入边界和 245 文件／1,409 项测试，13 批均为 60 秒硬超时。沙箱内第一次 `listen EPERM` 保留记录。定向格式、lint、前端类型、生产构建与 Web 资源投影通过。[目标测试](../reports/assets/2026-11-28-tabbar-spacing/verification/target-tests.txt) · [迁移原始结果](../reports/assets/2026-11-28-tabbar-spacing/verification/migration/result.json) · [最终构建](../reports/assets/2026-11-28-tabbar-spacing/verification/build-complete.result.json)

组件验收生成 28 张深浅色截图，验证展开／收起／旧侧栏／实时缩窄、多标签滚动、键盘新建及菜单 Esc。隐藏完整 App 检查新建、关闭非当前标签、当前会话保留、重载、820px 窄窗、Code 编辑器真实加载与模式往返；无页面异常，无真实模型请求，进程退出且隔离目录删除。测试过程中的环境装配和清理断言错误已修正，日志保留。[组件结果](../reports/assets/2026-11-28-tabbar-spacing/fixture-result.json) · [完整应用结果](../reports/assets/2026-11-28-tabbar-spacing/electron-result.json)

独立新版 App 构建于 `.dravion/tabbar-spacing/package/mac-arm64/Dravion.app`，版本 `1.4.214-local.20261128.tabbar-spacing`。54.059 秒完成构建并通过真实 PTY 自检；静态检查确认 Dravion 名称、原 D 图标、arm64 架构、本机 ad-hoc 签名，1,339 个 renderer 资源、468 个 main 文件、1 个 preload 和 3 个许可文件均与最终构建一致。[构建回执](../reports/assets/2026-11-28-tabbar-spacing/verification/package-build.result.json) · [静态检查](../reports/assets/2026-11-28-tabbar-spacing/package-result.json)

新包隐藏验收 14.698 秒通过，确认 Code 刷新按钮可用后截图，标签菜单、关闭非当前标签、侧栏、窄窗、重载和 Code／Dravion 往返均正常；页面异常为空，真实模型请求数为 0。测试 App、观察到的子进程与临时资料已清理；未公证分发，也未替换系统安装版。[包内结果](../reports/assets/2026-11-28-tabbar-spacing/packaged-result.json) · [包内 Code 截图](../reports/assets/2026-11-28-tabbar-spacing/packaged-code-dock.png)

包内 ASAR SHA256 为 `d2baa0d91b6a0f375256003726ebe1c1aa1e0a578c1022179a3a7555c60b36f6`，图标 SHA256 为 `80b0e4c3af2983f47f3a82b2beb90b3aa96bb3f53c19e39f5127c4e537b25166`。源码与文档的本轮前后指纹及补丁独立记录，未混入仓库已有迁移改动。[修改清单](../reports/assets/2026-11-28-tabbar-spacing/source-changes.json) · [本轮补丁](../reports/assets/2026-11-28-tabbar-spacing/task-changes.diff)

<a id="message-usage-codex-runtime-20261129"></a>

## 2026-11-29 消息用量、操作菜单与 Codex 传输修复

对应 [R97 增量](../requirements.md#r97-message-usage-codex-runtime-20261129)。复用原消息操作栏、Popover、DropdownMenu、引用输入与 journal 回合修订；新增完整回合／最近请求的用量记录，按 turnScope 关联历史回复，显示真实消息 ID，点击区至少 32px。未知统计显示未记录，不借用后续回合或当前模型的值。[报告](../reports/2026-11-29-message-usage-codex-runtime.md) · [界面证据](../reports/assets/2026-11-29-message-usage-codex-runtime/rendered.json)

标准 OpenAI 来源使用保留同认证、同端点的 HTTPS 传输别名，避免 CLI 0.172.0 拒绝覆盖内置 provider 的问题。旧会话复用原 provider continuation 与持久化 lineage，模型不替换。自定义目录缺失所选模型时，从缓存取完全相同的 slug，生成内容寻址目录；原配置和目录保持不变。可设 ORCA_CODEX_TRANSPORT=websocket 关闭优化，自定义 Command 不参与覆盖。

最终定向五文件／19 项测试通过，覆盖用量拆分、累计去重、回合归属、恢复、默认来源与 provider 不匹配拒绝。隐藏组件明暗主题共 12 组检查通过，含未知／零值、缓存写入、窄屏、键盘操作、回复回调和准确复制 ID。真实本机 CLI 的隔离对照禁止外网，仅使用临时 HOME、合成凭据和本机 SSE；新会话及旧会话续接均跳过 WebSocket，保留模型与历史，合成 OAuth 账号头保留。真实线上延迟未在此对照中测量。[测试](../reports/assets/2026-11-29-message-usage-codex-runtime/target-tests.txt) · [CLI 证据](../reports/assets/2026-11-29-message-usage-codex-runtime/runtime-probe.json)

隔离对照中原路径 7 次 WebSocket 尝试，首 HTTP 7,322ms；修复后新会话 0 次、37ms，旧会话续接 0 次、21ms。基线主动返回 426，不模拟真实 116 秒超时。元数据缺失时窗口 258,400、修复后 475,000，四组模型均为 gpt-6.1-sol。OAuth 接收端起初未解压 zstd，明确失败后修正测试接收端，产品未为此增加回退。[原始回执](../reports/assets/2026-11-29-message-usage-codex-runtime/runtime-probe.json) · [失败修正](../reports/assets/2026-11-29-message-usage-codex-runtime/validation-attempts.json)

最终 gate 限定本轮 41 文件，64.199 秒完成；42 类中 34 类通过，含格式、lint、四工程类型、代码质量、关联测试与导入边界。8 类失败来自其他既有迁移文件，本轮修改文件与失败文件交集为空，真实 Git 索引 SHA256 保持 a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0。[完整检查](../reports/assets/2026-11-29-message-usage-codex-runtime/gate-output.txt) · [失败归属](../reports/assets/2026-11-29-message-usage-codex-runtime/gate-analysis.json)

独立应用 `.dravion/message-usage-codex-runtime/package/mac-arm64/Dravion.app`，版本 1.4.214-local.20261129.message-usage，66.048 秒打包完成，隐藏 daemon／PTY 自检通过。macOS ARM64、ad-hoc 签名通过系统校验；1,339 个 renderer 资源、468 个 main 文件、1 个 preload 和 3 个许可文件与当前构建一致。ASAR SHA256 为 2c0161e4d4bd0c270095fa908431dd9c1c3fc332b432a0238907d404e2b7fb08；未替换系统安装版。[包内校验](../reports/assets/2026-11-29-message-usage-codex-runtime/package-result.json) · [打包回执](../reports/assets/2026-11-29-message-usage-codex-runtime/package-build.json)

<a id="github-account-avatar-20261129"></a>

## 2026-11-29 Tavro 账户页头像与资料刷新

对应 [R97 头像补充要求](../requirements.md#github-account-avatar-20261129)。发现账户设置卡片写死通用图标，打开页面仅取本地认证缓存；当前真实缓存没有头像字段。设置卡片、导航与菜单改用同一账户头像组件，打开账户页复用现有资料刷新、身份校验、落盘与错误提示。

六文件 58 项相关测试通过，覆盖旧缓存补齐、Strict Mode 不重复云请求、头像更换、失败首字母、不把显示名当 GitHub 登录名、退出清空与原登录资料链路。类型检查、定向 lint、Electron 和网页投影构建通过。隐藏完整应用已通过真实 IPC 与合成认证资料的刷新、保存、重载、深浅色、菜单一致、503 保留旧资料与实际退出按钮；所有测试进程清理完成。[源代码差异](../reports/assets/2026-11-29-github-account-avatar/changes.patch) · [验收结果](../reports/assets/2026-11-29-github-account-avatar/app/result.json) · [交付报告](../reports/2026-11-29-github-account-avatar.md)

独立包内同一合成账号流程通过，测试窗口保持隐藏，进程与临时目录清理完成。[包内验收](../reports/assets/2026-11-29-github-account-avatar/packaged/result.json)与[安装回执](../reports/assets/2026-11-29-github-account-avatar/installation.json)确认版本 `1.4.214-local.20261129.account-avatar` 已装入 `/Applications/Tavro.app`。用户手动处理钥匙串后，正常可见窗口已打开。

项目要求的 verify 汇总为 291 文件、1,571 项测试通过，类型与导入边界通过。沙箱端口权限失败后在主机运行，外层 240 秒上限到达时已完成 280 文件，仅续跑余下 11 文件；单批仍为 60 秒硬超时。[合并回执](../reports/assets/2026-11-29-github-account-avatar/regression-combined.json)保留每批范围。

包内 1,342 个 renderer 资源与本轮构建一致；打包后另一会话重建共享 out/main，因此没有声称当前主进程输出与包相同。冻结包的 470 个运行文件、2,821 条静态依赖和签名通过，并完成包内运行验收。[包检查](../reports/assets/2026-11-29-github-account-avatar/package-result.json)明确记录这一边界。

真实账户仍未同步头像：打开新版账户页后缓存无头像，窗口显示首字母。[脱敏缓存记录](../reports/assets/2026-11-29-github-account-avatar/live-after.json)与[隔离诊断](../reports/assets/2026-11-29-github-account-avatar/service-probe.json)分别证明当前缺少头像及诊断在解密阶段失败；后者没有请求到服务端，不能据此判断服务不返回头像。正常窗口的脱敏接口诊断遭自动审核超时，未执行；开发者工具已关闭。真实 GitHub 头像目标尚未达成。

本轮没有暂存、提交或推送；Git 索引 SHA256 保持 a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0。完整限制、回归、安装和复核方式见[交付报告](../reports/2026-11-29-github-account-avatar.md)。

## 2026-12-01 官方默认型号目录与调用渠道

对应 R97 最新澄清，将型号目录与调用渠道拆开。菜单自动加载官方公开目录，浏览品牌不改当前执行客户端或供应商；切换同一客户端下的 Any、API 或订阅账号保留型号。供应商 `/models` 不再参与聊天和 Code 的型号菜单，也不充当调用的前置条件。

组件验证已覆盖供应商 HTTP 404、官方独有型号选择、订阅与网关互换、目录错误与强制刷新、手工型号、迟到响应隔离、明暗及 320 像素窄屏；供应商目录请求为零。[交互证据](../reports/assets/2026-12-01-subscription-model-catalog/official-routing-verification.json)。真实官方公开请求与合成界面证据分开保存，未发送付费生成请求。

最终安装包以真实主进程 IPC 读取官方 OpenAI、Claude 目录，在隔离账号中将 `gpt-6-astra` 绑定到模型接口固定返回 404 的网关，并验证切换网关保留型号、浏览品牌不改路由、聊天和 Code 共用目录。验收期间供应商目录请求为零，隐藏测试进程与临时账号已清理；未发送真实生成请求。[最终包验收](../reports/assets/2026-12-01-subscription-model-catalog/packaged-ui-final/result.json)

Node 24、pnpm 12.18.0 下 `pnpm run build:release` 成功，桌面、Web 和移动端构建通过。签名校验成功，2,220 个打包文件与冻结清单一致，22 个本次产品源码文件在构建后未变化。安装版本 `1.4.214-local.1796106356290.c276d0b22a8a`，ASAR SHA256 为 `70c6fb84cff781aea2224232efa92255e9c33778a1fc8d9aca2851dcfa72c5d9`。[构建](../reports/assets/2026-12-01-subscription-model-catalog/verification/release-build.result.json) · [包校验](../reports/assets/2026-12-01-subscription-model-catalog/package-result.json)

新版已安装至 `/Applications/Tavro.app` 并打开，桌面快捷方式指向它；观察到一个稳定显示超过 10 秒的窗口。用户要求删除旧 app 后，核对版本、摘要和文件占用，删除本轮与上一轮保留的两个旧 Tavro 程序包。[安装](../reports/assets/2026-12-01-subscription-model-catalog/installation.json) · [删除记录](../reports/assets/2026-12-01-subscription-model-catalog/old-app-cleanup.json)

最终增量门禁运行 42 项，25 项通过、17 项失败。失败涉及已有更新器三处类型错误、Orca/Tavro 迁移 ratchet、其他工具页本地化与 React Compiler、RPC 生成目录和测试 runner 登记等；本次格式、lint、定向单测和导入边界通过。真实 Git 索引未改变，未将门禁结果标为通过。[门禁回执](../reports/assets/2026-12-01-subscription-model-catalog/scoped-gate-result.json) · [完整输出](../reports/assets/2026-12-01-subscription-model-catalog/scoped-gate-output.txt) · [交付报告](../reports/2026-12-01-subscription-model-catalog.md)

## 2026-12-01 型号菜单固定尺寸与目录缓存

对应 R97 的型号目录补充要求。聊天和 Code 菜单沿用 GPT 页的 416 × 392 CSS 像素尺寸，列表内部滚动；搜索、少量型号和目录错误不改变外框。运行中不能换来源的说明只显示一次。xAI 从官方 SDK 的 `KnownModelId` 声明读取语言型号，排除图片、视频和运行远端源码。

主进程通过既有 `AtomicSnapshotWriter` 保存目录正文、型号及 HTTP 校验标识；渲染进程按品牌共享状态。重开、切换及新订阅者复用结果，24 小时后在使用时检查变化，失败保留旧列表并退避 1 小时。保存状态独立于供应商与账号，未接入目录的品牌显示明确说明，不无限重试。

定向验证 4 个文件共 9 项测试通过，覆盖磁盘恢复、并发去重、304、不变目录身份、变化型号、失败保留、路径越界和损坏缓存。隐藏浏览器实测长列表、单型号、搜索、失败及后台更新均为 416 × 392，重复开关与切换品牌无新增请求，320 像素视口适配通过，浏览器已清理。[单测](../reports/assets/2026-12-01-model-catalog-stability/verification/catalog-cache-tests.result.json) · [交互与几何](../reports/assets/2026-12-01-model-catalog-stability/ui-verification.json) · [报告](../reports/2026-12-01-model-catalog-stability.md)

同日安装反馈暴露首次缓存缺口：实际安装配置里的 OpenAI 缓存为 0 个型号并保存 `network` 错误，原加载页一直等待首次联网成功。修复为在根界面显示前通过只读缓存 IPC 恢复九个品牌；没有有效列表时保存同日官方快照，有效本机目录始终优先。后台检查不参与启动恢复，错误仍被保留和展示。[实际缓存安全摘要](../reports/assets/2026-12-01-model-catalog-stability/installed-cache-before.json) · [官方数据来源](../reports/assets/2026-12-01-model-catalog-stability/bundled-official-sources.json)

增量定向验证 4 个文件共 11 项通过，增加空失败缓存迁移、无网络首次持久化、重启恢复、本机修订优先及启动 hydration 并发去重。最终门禁 42 项中 25 项通过，17 项是当前仓库已有的更新器类型错误、迁移 ratchet、本地化、RPC 生成目录及 runner 登记等；本次格式、lint、changed-code quality 和测试检查通过，真实 Git 索引未改变。[单测回执](../reports/assets/2026-12-01-model-catalog-stability/verification/catalog-persistence-tests.result.json) · [门禁回执](../reports/assets/2026-12-01-model-catalog-stability/scoped-gate-result.json)

最终代码的桌面、Web、移动端构建通过，耗时 48.121 秒，冻结 2220 个构建文件及 23 个产品源码文件。签名打包的自动审批两次超时；沙箱内尝试因无法读取已有签名身份失败，最新修复尚未安装，两个旧包也尚未清理。完整应用的断网两次重启脚本已准备，语法检查通过，等待签名包后执行；此前包内 UI 证据仅对应第一次缓存修复，不冒充此次冷启动修复验收。[构建](../reports/assets/2026-12-01-model-catalog-stability/verification/persistence-release-build.result.json) · [签名失败](../reports/assets/2026-12-01-model-catalog-stability/verification/persistence-sandbox-package.result.json)

<a id="antigravity-google-sign-in-20261201"></a>

## 2026-12-01 Antigravity Google 登录

对应 [R97 登录补充要求](../requirements.md#antigravity-google-sign-in-20261201)。Google 登录已补齐运行时自动准备、授权重试、账号保存和选中；关键逻辑与官方 CLI 入口已验证，完整隐藏界面验收仍待执行权限，当前安装版未替换。[可读报告](../reports/2026-12-01-antigravity-google-sign-in.md)

缺少 agy 时复用现有受权限控制的安装器，并共享正在进行的下载；取消登录只退出该调用方的等待。运行时就绪后才开始五分钟授权期限。查找版本、连接下载和收到字节分别显示进度，连接三十秒未响应会明确失败并允许重试。授权页面可重新打开，回调错误可修改，授权期间暂停账号切换和删除。

CLI 授权成功后等待原生凭据保存，在同一次账户库写入中保存并选中新账号，保留已有账号。取消或超时后的迟到进程退出不发布成功；回调必须匹配当前 state，拒绝重复参数、userinfo 和 fragment。stdout 与 stderr 独立使用有界行缓冲，支持没有末尾换行的输出。本次改动与任务前快照的比较保存在[源码差异](../reports/assets/2026-12-01-antigravity-google-sign-in/source-changes.patch)和[源码摘要](../reports/assets/2026-12-01-antigravity-google-sign-in/source-hashes.json)。

Node 24.22.3、pnpm 12.18.0 下，四文件 71 项定向测试在 4.721 秒内通过，外层硬超时为 60 秒。覆盖共享安装、调用方取消、安装失败与重试、账户持久化、授权状态机和回调边界。命令及环境见[测试回执](../reports/assets/2026-12-01-antigravity-google-sign-in/verification/targeted-tests.result.json)，用例与结果见[测试输出](../reports/assets/2026-12-01-antigravity-google-sign-in/verification/targeted-tests.txt)。

隔离环境实际下载官方 agy 1.5.21，共 86,567,445 字节；SHA-512 与官方清单匹配，版本输出匹配。真实 `agy acp --login` 发出 Google 授权链接，回调为官方地址，未提交授权码、未登录真实账号。该诊断直连，未改系统或应用代理；临时目录及 CLI 进程已清理。[官方运行时回执](../reports/assets/2026-12-01-antigravity-google-sign-in/official-runtime-verification.json)

最终 Web 类型检查通过；`pnpm exec electron-vite build --mode e2e` 在 18.2 秒内通过，这是测试构建，未签名打包或安装。最终增量门禁 42 项中 26 项通过、16 项失败，耗时 43.1 秒；失败为既有更新器类型错误、迁移基线、本地化、其他组件 React Compiler 和测试 runner 登记等。本次格式、lint、增量代码质量、关联测试与导入边界通过，未将整体门禁标为通过。[类型检查](../reports/assets/2026-12-01-antigravity-google-sign-in/verification/web-types.result.json) · [构建](../reports/assets/2026-12-01-antigravity-google-sign-in/verification/build-e2e.result.json) · [门禁完整输出](../reports/assets/2026-12-01-antigravity-google-sign-in/scoped-gate-output.txt)

完整界面脚本使用 1280 × 860 的隐藏 Electron、临时 HOME、合成授权及测试钥匙串，准备覆盖安装进度、失败重试、回调修正、账号切换和重启恢复。沙箱内在 tsx 创建 IPC socket 时返回 `EPERM`，Electron 未启动；两次沙箱外自动审批均超时，命令未执行。已向用户请求明确授权，当前没有修复后的界面截图，不能将脚本准备完成算作界面验收通过。[阻塞记录](../reports/assets/2026-12-01-antigravity-google-sign-in/ui-blockers.json) · [隔离验收脚本](../reports/assets/2026-12-01-antigravity-google-sign-in/verify-ui.ts)

本轮修改 33 个源码文件，真实 Git 索引 SHA-256 保持 `a4481fa8527a5433a54ad68da75f946ffefe77f57ffb30c92cc34f13ece64bc0`，未提交或推送，未操作真实账号、代理或系统安装的 Tavro。

<a id="queued-message-order-menu-20261201"></a>

## 2026-12-01 排队消息顺序菜单

对应 [R97 排队消息顺序菜单](../requirements.md#r97-queued-message-order-menu-20261201)。有重排能力的队列卡片增加“···”菜单，单击前移或后移一位，当前队首的前移和队尾的后移禁用；正在发送的消息没有菜单。移动锚点取自完整队列顺序，即使后续行被列表折叠，仍按实际相邻消息移动。

菜单继续调用 `controller.reorder.move`，通过既有 `agentSession.queuedMessageMove` 保存到执行主机；不增加 renderer 私有顺序或发送链路。主机后续仍从持久化顺序自动发送。拖动及方向键交互保持原样。英文、简体中文和繁体中文目录增加相应菜单标签。

浅色和深色夹具截图分别覆盖队首边界和中间消息，两种状态均能打开真实 DropdownMenu；截图只证明组件渲染和边界禁用，不代表真实主机消息发送。最终定向测试、类型检查、Electron Vite 构建及增量门禁回执见[交付报告](../reports/2026-12-01-queued-message-order-menu.md)及[证据目录](../reports/assets/2026-12-01-queued-message-order-menu/)。

完成记录（2026-12-01）：队列列表回归测试 15/15 通过，Web 类型检查通过，Electron Vite 构建转换 14,677 个模块并生成 444 个 renderer chunk，预加载与 renderer boot graph 检查通过。定向截图记录首条及中间消息的浅色、深色菜单状态。

`check-changed.mjs --base=HEAD --maxWorkers=2` 在隔离本地变更的临时 Git 基线中检查 10 个本次路径，共运行 41 项，其中 16 项失败。格式、Oxlint、changed-code quality 和关联单测通过；失败来自既存 updater 类型冲突、迁移与进程 ratchet、本地化目录漂移及 Dravion Tools 页面 React Compiler 诊断。队列列表文件的两条过期 React Compiler allowance 已按 ratchet 规则移除。项目要求的 pnpm 12.18.0 启动器未安装，因此直接用 Node 24 执行同一门禁脚本；真实 Git 索引 SHA-1 保持 `bc7331c6c6eb6d50cd499ae78697a971aad1345b`。详细输出见[报告](../reports/2026-12-01-queued-message-order-menu.md)和[验证摘要](../reports/assets/2026-12-01-queued-message-order-menu/verification.json)。

<a id="bottom-right-update-notices-20261201"></a>

## 2026-12-01 右下角应用与 CLI 更新提示

对应 [R97 右下角版本更新提示](../requirements.md#r97-bottom-right-update-notices-20261201)。重新启用常驻的 CLI 更新卡片，复用本机和配对主机的更新状态、更新命令以及已存在的关闭冷却记忆。卡片默认直显 CLI 名称和版本范围；多个 CLI 仍可展开列表，正在运行、失败、手动更新与自动收起沿用原状态流程。应用更新卡复用既有更新下载与关闭状态，仅把“有可用版本”状态压缩成右下角短卡，并保留版本说明入口、外部包管理器边界和下载后流程。共享堆栈以 CLI 在上、应用更新在下展示，关闭其中一项不关闭另一项。

浅色与深色合成夹具各截图一张，显示 Claude Code `2.1.332 → 2.1.333` 与 Tavro `2.0.8` 同时出现。界面数据为夹具合成状态，证明卡片排布与可见文案，不证明真实更新源返回这些版本，也不触发下载或安装。[深色截图](../reports/assets/2026-12-02-bottom-right-update-notices/updates-dark.png) · [浅色截图](../reports/assets/2026-12-02-bottom-right-update-notices/updates-light.png)

Node 24.22.3 下 CLI 更新性能契约 10/10 通过（5.76 秒），Web 类型检查、目标文件 Oxlint／格式检查通过。Electron Vite 生产构建成功：转换 14,679 个模块，生成 444 个 renderer chunk，preload 和 renderer boot graph 检查通过。项目所需 pnpm 12.18.0 启动器在本机缺失，因此本轮使用 Node 24 直接执行同一仓库脚本；增量门禁结果与既存失败另见[交付报告](../reports/2026-12-02-bottom-right-update-notices.md)。

2026-12-02 续验：六个目标文件的 oxfmt 与 Oxlint 通过。重新生成浅／深色截图时，两张图均成功，深色首轮另记录一条未包含资源地址的 HTTP 404 控制台错误，因此截图只证明卡片可见，不作为零页面异常证据。包构建脚本的全局 pnpm shim 无法启动；直接执行同一包前置步骤与 Electron Vite 构建脚本成功，14,679 个模块、444 个 renderer chunk、preload 校验及 renderer boot graph 均通过（14.05 秒）。本轮系统 Node 为 26.12.1；既有增量门禁仍有 9/32 项失败，详见[交付报告](../reports/2026-12-02-bottom-right-update-notices.md)与[12 月 1 日门禁原始输出](../reports/assets/2026-12-01-bottom-right-update-notices/scoped-gate-output.txt)。

## 2026-12-01 Antigravity 额度与目录交付

对应 [R97 Antigravity 额度与目录](../requirements.md#antigravity-quota-catalog-20261201)。持久目录、24 小时后台复查、手动刷新、账号切换拒绝迟到额度，以及执行主机 macOS 固定系统代理继承已完成。官方返回 8 个系列、20 个含思考档位的变体；官方账号资格拒绝仍阻止真实额度，生成成功尚未证明。

完成记录：`pnpm test` 定向运行目录持久化、降级列表、额度账号竞态及账号 RPC 四文件，23 项通过（7.731 秒，硬超时 60 秒）。`pnpm run build:release` 在 `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` 下通过（57.941 秒）；最后导入排版修正后 `build:release:javascript` 通过（54.125 秒）。完整命令与输出在[报告证据目录](../reports/assets/2026-12-01-antigravity-quota-catalog/verification/)。

最终 `timeout 900 node .../scoped-gate.mjs` 调用 `pnpm check:changed`，42 项中 26 项通过、16 项失败（67.9 秒）。格式、lint、changed-code quality、关联单测通过；其余更新器类型、迁移基线、本地化与 React Compiler 失败详见[原始门禁输出](../reports/assets/2026-12-01-antigravity-quota-catalog/scoped-gate-output.txt)。真实索引未变，临时比较仓库已清理。

已安装签名版本 `1.4.214-local.1796137551731.c276d0b22a8a`，arm64，固定 Apple Development 身份，未公证。ASAR SHA256 为 `0ec9123d4c470fcb9e7b7b2dcfb82edcc98eae6c347d21aef582a0d3799a99fa`；验签及 2,224 个文件内容核对通过。旧 PID 47982 正常退出，新 PID 50283 的一个可见窗口稳定 10.58 秒。中断安装和独立任务重复启动错误均保留；临时安装任务已移除。[安装回执](../reports/assets/2026-12-01-antigravity-quota-catalog/installation.json)与[人可读报告](../reports/2026-12-01-antigravity-quota-catalog.md)区分组件验证、安装观察和真实官方调用证据。

## 2026-12-01 思考强度区域紧凑布局

对应[思考强度布局需求](../requirements.md#effort-slider-layout-20261201)。仅调整现有 EffortSlider 的 embedded 宽度、行顺序和间距：标题、滑杆、底部提示三行，方向提示与推荐标记合并。未修改滑杆交互及动画实现，也未替换安装包。

完成记录：离线组件脚本 15 组检查通过，涵盖拖动、松手保存、取消、键盘、延迟、动画与减少动态效果，以及 320/375/663/1440px 菜单和 300px 高短窗口。浏览器与 Vite 已清理。门禁 31 项中 22 项通过、9 项失败，失败为更新器类型及既有迁移、本地化与 React Compiler 问题；本轮格式、lint、changed-code quality、设计系统通过，真实 Git 索引未被门禁修改。[完整报告](../reports/2026-12-01-effort-slider-layout.md)与[验证回执](../reports/assets/2026-12-01-effort-slider-layout/verification.json)保留截图和原始输出。

补充构建记录：`TAVRO_BACKGROUND_LAUNCH=1 timeout 180 pnpm run build:electron-vite` 退出码 0，renderer 构建 15.15 秒，preload 校验通过，启动图 444 个 chunk。[原始输出](../reports/assets/2026-12-01-effort-slider-layout/build-output.txt)。

## 2026-12-01 Antigravity 资格提示操作入口

对应[账号操作入口需求](../requirements.md#antigravity-usage-actions-20261201)。用户确认的问题为额度资格提示不能点击去验证或切账号。Antigravity 详情增加“管理账户…”菜单项，复用状态栏主机范围和账号导航；模型菜单移除重复品牌标题。官方临时资格 URL 未可靠保留，因此没有编造验证链接，真实资格阻断未解除。

完成记录：深浅主题离线验证均能点击菜单并进入 `accounts-antigravity` 设置目标、关闭菜单；模型品牌标题消失，实际型号可选择并保存到夹具，页面异常 0，自建浏览器与 Vite 已清理。门禁 31 项通过 22 项、失败 9 项，格式、lint、changed-code quality、设计系统与关联单测通过，其他 updater/迁移/本地化/React Compiler 失败详见[报告](../reports/2026-12-01-antigravity-usage-actions.md)和[门禁输出](../reports/assets/2026-12-01-antigravity-usage-actions/scoped-gate-output.txt)。本轮没有替换安装包。

补充构建：`TAVRO_BACKGROUND_LAUNCH=1 timeout 180 pnpm run build:electron-vite` 退出码 0，renderer 13.89 秒，preload 校验通过，启动图 444 个 chunk。[原始输出](../reports/assets/2026-12-01-antigravity-usage-actions/build-output.txt)。

<a id="t3-usage-dashboard-20261202"></a>

## 2026-12-02 T3 Code 用量总览初版

本节记录此前按截图实现的初版。当前版本的上游源码和验收记录见[手选模型胶囊与 T3 Code 用量源码](#selected-model-t3-source-20261202)。

对应 [R97 用量总览需求](../requirements.md#r97-t3-usage-dashboard-20261202)。在原有“统计与用量”页增加多提供方总览，默认入口保持原位置。总览从 Claude、Codex、OpenCode、Muse 的已有扫描结果汇总，支持提供方、工作树范围和日期筛选；显示费用估算、Token 总量、每日 Token 趋势、输入／输出／缓存构成和型号表。无法定价的模型不补零，费用注明为 API 价格估算且可能不完整。T3 Code 只作为用户提供的界面参考，没有复制其源码。

浅色、深色夹具截图验证总览布局和筛选位置；夹具数字为合成样本，不证明本机真实日志或费用。定向筛选测试 1/1 通过，`tc:web`、目标文件 oxfmt／Oxlint 通过。Electron Vite 构建转换 14,679 个模块，输出 444 个 renderer chunk，preload 和 renderer boot graph 检查通过。[交付报告](../reports/2026-12-02-t3-usage-dashboard.md) · [浅色截图](../reports/assets/2026-12-02-t3-usage-dashboard/ui/stats__UsageOverviewPane--reference.light.png) · [深色截图](../reports/assets/2026-12-02-t3-usage-dashboard/ui/stats__UsageOverviewPane--reference.dark.png)

限制额度没有并入历史总览：各提供方当前只有不同账号口径的实时窗口快照，没有共同的按日历史序列。`pnpm check:changed --base=HEAD` 选取 84,718 个工作树路径及 54 项检查，多个迁移、ratchet 和本地化检查失败；关联测试阶段在 15 分钟上限处超时。用量页的定向测试、Web 类型检查、目标文件格式／lint 和 Electron 构建均独立通过。完整输出保存在[验证记录](../reports/assets/2026-12-02-t3-usage-dashboard/verification/)。

<a id="session-sidebar-slider-20261201"></a>

## 2026-12-01 圆形思考滑块与项目会话列表

对应 [R97 圆形滑块与项目会话需求](../requirements.md#r97-session-sidebar-slider-20261201)，于 2026-12-02 恢复并完成源码验证。滑块为 24 CSS 像素圆形，轨道保持圆角，普通档位显示填充，最高档保留特殊动画；沿用主题色、模型档位与保存接口。普通项目下直接列出会话，空工作区及置顶、精简、重命名、删除、离线、冲突、子工作区等特殊状态继续保留工作区信息。复用现有组件、投影与主机过滤，没有新增依赖或第二套会话权威。

完成记录：真实生产组件夹具 18 组检查通过，生成 10 张截图，页面错误与失败资源均为 0，浏览器和 Vite 已清理。覆盖圆形滑块、中档填充、最高档特效、拖动预览及单次提交、取消、键盘、父层拒绝、延迟保存、禁用、未知值、空能力、减少动态效果，以及 320／375／663／1440 CSS 像素宽菜单、短窗口和浅深主题项目列表。[交互回执](../reports/assets/2026-12-01-session-sidebar-slider/verification.json) · [复核脚本](../reports/assets/2026-12-01-session-sidebar-slider/verify-slider.mjs)

`TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm tc:web` 退出码 0（0.599 秒）；`TAVRO_BACKGROUND_LAUNCH=1 timeout 180 pnpm run build:electron-vite` 退出码 0（20.462 秒）。完整命令与环境见[类型回执](../reports/assets/2026-12-01-session-sidebar-slider/web-types-result.json)、[类型输出](../reports/assets/2026-12-01-session-sidebar-slider/web-types-output.txt)、[构建回执](../reports/assets/2026-12-01-session-sidebar-slider/build-result.json)和[构建输出](../reports/assets/2026-12-01-session-sidebar-slider/build-output.txt)。

最终增量门禁仅比较本次 7 个文件，31 项中 22 项通过、9 项失败，耗时 36.2 秒。本轮格式、Oxlint、changed-code quality、设计系统和导入边界通过；失败为既有 updater 类型、layout-writer、legacy-relay、recurring-timer、main-blocking-api、本地化 coverage／catalogs／extraction 和其他页面 React Compiler。真实 Git 索引未变，临时比较目录已清理；保留其他未提交工作。[门禁回执](../reports/assets/2026-12-01-session-sidebar-slider/scoped-gate-result.json) · [原始输出](../reports/assets/2026-12-01-session-sidebar-slider/scoped-gate-output.txt)

源码基于 `desktop/scheduler-visuals` 的 `c276d0b22a8afa28490083d9a300300216298abc`，7 个实现文件的前后 SHA-256 与完整差异已保存。当前安装包未替换，不将夹具验证表述为完整 Electron 流程、真实模型调用或整仓门禁通过。[源码哈希](../reports/assets/2026-12-01-session-sidebar-slider/source-hashes.json) · [源码差异](../reports/assets/2026-12-01-session-sidebar-slider/source-changes.diff) · [交付报告](../reports/2026-12-01-session-sidebar-slider.md)

恢复结束后的[最终回执](../reports/assets/2026-12-01-session-sidebar-slider/resume-verification.json)确认 7 个实现文件哈希匹配、分支与 HEAD 未变、真实索引 SHA 未变，无本次调试进程残留。构建输出记录 main 14,679 个模块、preload 450 个模块、renderer 19,668 个模块，沙箱 preload 校验通过，renderer 启动图 444 个 chunk、11,392.8 KB。

<a id="running-model-effort-selection-20261202"></a>

## 2026-12-02 运行中同供应商模型与思考等级切换

对应 R97 聊天模型与思考强度控制。此前绑定管理账号或 CC Switch 路由的会话将所有 `ccSwitch:select` 统一按需要停止空闲子进程的启动级变更处理，导致运行中连同供应商内的模型切换和思考等级调节也被禁用。本轮拆分同源选项权限 `canChangeOptions` 与跨供应商切换权限 `canChange`：运行中允许更新同一 `providerId` 且同一 `endpointIdentity` 下的模型和思考等级，不中断当前子进程，并在后续排队消息和下一轮发送生效；跨供应商和跨认证源切换仍保持运行中拒绝。若将明确配置过的思考等级清回默认，Codex 与 Claude 通过 `requiresModelTransitionRestart` 在下一轮发前重启已空闲子进程以恢复默认行为；`recordAgentSessionRanOptions` 在存在 `ccSwitch` 路由时忽略迟到的旧回合 `model`/`effort` 回填，避免触发 `CCS_OPTIONS_LOCKED`。

完成记录：18 个修改文件执行 `oxfmt` 与 `oxlint` 均 0 报错；`pnpm tc:web` 退出码 0；`pnpm tc:node` 在修改文件上 0 报错（仅存 2 处既有 updater 类型错误）。定向测试 `pnpm test src/main/cc-switch/cc-switch-session-change.test.ts --maxWorkers=2` 14 项全部通过（8.39 秒），覆盖 Claude/Codex 运行中同源改模型与思考等级、拒绝跨供应商切换、清回默认思考等级、旧回合 `ran-options` 收尾、排队消息继承新参数及空闲更新保持 `canChange: true`；扩大目录运行 `src/main/cc-switch/` 与 `src/main/native-chat/agent-session-wire/options/` 共 41 通过、1 失败（既有 `cc-switch-provider.test.ts` 的 `reasoningConfigured` 断言漂移）。`pnpm run build:electron-vite` 退出码 0（main 14,686 模块、preload 450 模块且沙箱校验通过、renderer 444 chunks / 11,397.1 KB / 14.69 秒）。离线组件夹具 `NativeChatOfficialModelCatalog:running*` 在浅深主题共 6 张截图与浏览器内断言全部通过（8.66 秒），夹具服务已停止。未替换 `/Applications/Tavro.app`。详细摘要见[验证记录](../reports/assets/2026-12-02-running-model-effort-selection/verification-summary.txt)与[交付报告](../reports/2026-12-02-running-model-effort-selection.md)。

<a id="model-picker-palette-effort-20261202"></a>

## 2026-12-02 模型选择器配色、无边框触发按钮与官方自适应思考等级

对应 [R97 模型选择器与思考等级补充需求](../requirements.md#r97-model-picker-palette-effort-20261202)。本次调整模型选择弹层配色为与 Tavro 一致的中性单色体系、取消未展开时模型触发按钮的默认边框与阴影、补齐 OpenAI/Claude/Gemini/DeepSeek/GLM/Grok/Qwen 的官方思考档位自适应解析，并在内嵌滑条恢复动态等级翻滚显示与常规档位切换回弹波纹动画；同时修复 `sign-mac-app.mjs` 本地签名未把 `timestamp: 'none'` 透传给 `@electron/osx-sign` 逐文件选项的问题。

完成记录：13 个变更文件执行 `oxfmt` 与 `oxlint` 均 0 警告 0 报错；`pnpm test src/shared/cc-switch/official-model-reasoning-levels.test.ts src/main/cc-switch/cc-switch-model-catalog.test.ts --maxWorkers=2` 5 项全部通过；`node --test config/scripts/desktop-distribution/macos/sign-mac-app.test.mjs` 4 项全部通过；`pnpm tc:web` 在本次修改文件上 0 报错（另有一处未涉任务的文件 `AlternateAccountQuota.fixture.tsx` 存在既有类型错误）。组件夹具在浅深双主题完成渲染并人工核对 6 张定稿截图，无头 Chrome Playwright 实测通过“选中供应商后保持模型选择弹层打开”、“200ms 异步保存期间拖动滑条零回弹”与“宿主拒绝写回时平滑回退”三项断言，夹具服务已停止。已使用固定本地证书（`Apple Development: 8615085084938 (AMS33SRKPH)`，Team `GLW4LC32UW`）打包签名 `1.4.214-local.1796202898401.c276d0b22a8a`，通过 `codesign --verify --deep --strict`，原子替换 `/Applications/Tavro.app`（旧版移至废纸篓，临时 `dist/mac-arm64/Tavro.app` 已清理）并启动验证主进程（PID `99367`）。详见[交付报告](../reports/2026-12-02-model-picker-palette-effort.md)、[交互实测回执](../reports/assets/2026-12-02-model-picker-palette-effort/interaction-verification.json)与[安装回执](../reports/assets/2026-12-02-model-picker-palette-effort/installation.json)。

<a id="sidebar-progressive-redesign-20261202"></a>

## 2026-12-02 侧边栏渐进折叠层级与交互重构

对应 [R97 侧边栏渐进折叠补充需求](../requirements.md#r97-sidebar-progressive-redesign-20261202)。本次落地顶部“全部 / 进行中与待审”滑动筛选胶囊、单会话合行与多会话按需展开的渐进折叠结构、20px 品牌图标配角标状态微点、非默认分支次行轻量展示、内部协议与错误标题净化、悬停时间与置顶/`+` 快捷菜单原地互换、双击标题原地改名，以及 Git 项目行 `+` 上下文新建菜单。

完成记录：17 个变更源码文件执行 `oxfmt` 与 `oxlint` 均 0 警告 0 报错；`pnpm test src/shared/agent-status/presentation/sanitize-sidebar-session-title.test.ts src/renderer/src/components/sidebar/worktree-list/listing/sidebar-activity-focus-filter.test.ts --maxWorkers=2` 4 项全部通过；`sidebar/ProjectSessions:grouped` 与 `expanded` 双主题 4 张组件截图经人工核对，无头 Chrome Playwright 实测通过筛选切换与滑动胶囊、多会话展开与失败角标红点、悬停 `+` 弹出协作者/子工作区菜单三项断言，夹具服务已停止。后续根据实机截图进一步收口了 `refs/heads/` 短分支名、文件夹单会话合行、行距收紧与选中态高亮、全列表隐藏行内模型文字与冗余 `- Failed` 后缀。已使用固定本地证书重新打包签名 `1.4.214-local.1796212716652.c276d0b22a8a`，通过 `codesign --verify --deep --strict`，原子替换并以干净前台环境启动 `/Applications/Tavro.app`（主进程 PID `11595`，守护进程 PID `11710`），旧版应用与 `dist/`、`out/` 构建产物均已删除。详见[交付报告](../reports/2026-12-02-sidebar-progressive-redesign.md)、[交互实测回执](../reports/assets/2026-12-02-sidebar-progressive-redesign/interaction-verification.json)与[安装回执](../reports/assets/2026-12-02-sidebar-progressive-redesign/installation.json)。

<a id="model-trigger-provider-effort-20261202"></a>

## 2026-12-02 模型按钮提供商显示与纯档位思考滑块

对应 R97 模型按钮副标题与思考等级体验。将输入区模型按钮副标题从优先显示模型厂商（如 `OpenAI`）改为优先显示当前选中的提供商或订阅账号名（本机客户端原生配置显示“客户端当前配置”，仅无路由能力时回退厂商名）；同时从路由模型选项与 `NativeChatReasoningCard` 移除合成的 `default`（默认／推荐）停靠位，与 Codex 一致只保留真实思考档位，未显式设置时解析到具体默认档位（优先原生上报值，其次 `medium`，再取中间档）并正常点亮强度条。切换来源时仅在原档位为用户显式 `applied` 时透传，避免把未手选默认值写入旧版 Claude CLI 的启动参数。

完成记录：5 个修改文件通过 `oxfmt`、`oxlint`（0 警告、0 报错）和 `pnpm tc:web`（退出码 0）；`src/shared/cc-switch/official-model-reasoning-levels.test.ts` 2 项通过（94 毫秒）；`pnpm run build:release:javascript` 与 `pnpm run ensure:electron-runtime` 退出码 0（main 14,687 模块、preload 451 模块且沙箱校验通过、renderer 448 chunks / 11,424.7 KB、web 客户端 1,684 文件、mobile-web 221 资产）。无头 Chromium 组件夹具 `NativeChatOfficialModelCatalog:running*` 与 `NativeChatSessionOptionPickers:providerBesideEffort` 在浅深主题共 8 张截图与浏览器内断言全部通过，夹具服务已停止。随后执行 `build-mac-local.mjs --arm64 --dir`（固定证书 `Apple Development: 8615085084938 (AMS33SRKPH)`，未公证）生成 `1.4.214-local.1796211230060.c276d0b22a8a`（ASAR SHA-256 `339c5bf9c3bcc4be59bda1f91e83b7e3c3dca22ea11993012d8e2624d66a465a`），正常退出旧 PID 28910、备份旧版至 `.dravion/backups/previous-1.4.214-local.1796209218487.c276d0b22a8a.app`、替换 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict` 验签，新 PID 70845 已启动运行。详见[验证记录](../reports/assets/2026-12-02-model-trigger-provider-effort/verification-summary.txt)、[安装回执](../reports/assets/2026-12-02-model-trigger-provider-effort/installation.json)与[交付报告](../reports/2026-12-02-model-trigger-provider-effort.md)。

<a id="model-row-check-indicator-20261202"></a>

## 2026-12-02 模型列表右侧勾选指示器优化

对应 R97 模型选择器视觉打磨。用户反馈每行右侧圆形播放（`Play`）按钮观感不佳，确认采用“仅选中行显示简洁勾选图标、未选中行留空对齐”方案。将 `src/renderer/src/components/ui/model-picker.tsx` 中 `ModelPickerItem`（`brandRow`）右侧 28px 圆形播放按钮替换为 20px 固定对齐槽位，仅 `current` 为真时渲染 16px `Check` 图标，未选中行保持空白以消除视觉噪声并保持右侧能力标签列对齐。

完成记录：`src/renderer/src/components/ui/model-picker.tsx` 通过 `oxfmt` 与 `oxlint`（0 警告、0 报错）；无头组件夹具 `providerBesideEffort` 与 `runningUpdated` 浅深双主题截图确认对齐与对比度正常，夹具服务已停止。随后完成 `build:release:javascript`、`ensure:electron-runtime` 与 `build-mac-local.mjs --arm64 --dir`（固定开发证书 `Apple Development: 8615085084938 (AMS33SRKPH)`，未公证），产出 `1.4.214-local.1796211606551.c276d0b22a8a`（ASAR SHA-256 `10f6ce19c3ee4604f13c4d4502deb38831ac034add4b9a439a9fb64315ac41a7`），正常退出旧 PID 70845、备份旧版至 `.dravion/backups/previous-1.4.214-local.1796211230060.c276d0b22a8a.app`、替换 `/Applications/Tavro.app` 并通过 `codesign --verify --deep --strict` 验签，新 PID 80426 已启动运行。详见[安装回执](../reports/assets/2026-12-02-model-row-check-indicator/installation.json)与[交付报告](../reports/2026-12-02-model-row-check-indicator.md)。

## 当日早期研究记录

下列记录属于范围收敛前的研究，保留原证据与时间，不再构成当前 OT 的实施任务。旧界面截图和独立预览不能代替当前 Orca 原生窗口验收。

2026-11-27 曾按固定提交导入 CodexHost 0.28.1，研究桌面请求分流、原生会话映射、委派去重和 watch 重启投递。当时保留的 5,835 个条目与归档一致，21 项上游定向测试通过。这是源码与离线测试记录，未证明当前桌面已集成相关能力。[走读报告](../reports/2026-11-27-codexhost-source.md) · [源码校验](../reports/assets/2026-11-27-codexhost-source/source.json) · [单测回执](../reports/assets/2026-11-27-codexhost-source/upstream-local.json)

同日早期完成 Orca、T3 Code 和 Dravion 的窗口、发送、会话状态与恢复边界分析，并编写全功能保留清单。该组合方案已被 R97 的最终范围替代；当时的源码归档和历史安装版截图仍可查阅。[来源登记](../source-provenance.md) · [早期评审](../reports/2026-11-27-desktop-direction.md)

同日制作的独立交互预览把 Orca 项目与会话、Dravion 员工入口、输入区及模型选择器放入同一窗口，离线浏览器通过 7 组交互检查。该预览代表早期提案，不是本轮最终 UI 或 Electron 集成结果。[预览与截图](../reports/2026-11-27-orca-workspace-preview.md) · [历史验证](../reports/assets/2026-11-27-orca-workspace-preview/verification.json)
<a id="performance-optimization-20261204"></a>

## 2026-12-04 性能与内存优化实施记录（R97）

对应 [R97 实施补充](../requirements.md#r97-performance-optimization-20261204)。图表缓存、按需聚合、增量扫描传输、长会话修订及空折叠、隐藏 Code 观察器已实现；完整 App RSS、自动销毁编辑器与 Rust 替换未宣称完成。用户可读结果与范围见[报告](../reports/2026-12-04-performance-optimization.md)。

固定修改前生产源码及依赖 33 份，以原始 SHA256 验证，存入报告 assets。四类 provider、两类归属、五个时间范围、1k／10k／100k 数据以及移动窗口共 144 次前后对照通过；另外验证数据修订、当前扫描状态和缓存命中。108 条统计计时及容量检查见 [snapshot-comparison.json](../reports/assets/2026-12-04-performance-optimization/snapshot-comparison.json) 与 [cache-bounds.json](../reports/assets/2026-12-04-performance-optimization/cache-bounds.json)。

真实 worker_threads postMessage 共 60 个样本。10 万事件下，全量传输 87.84 ms／39.70 MB；增量首次 126.12 ms，未变 45.25 ms／8.36 KB，单会话修正 46.68 ms／405.44 KB。主线程函数末堆增量分别为 43.73／43.79／0.08／0.51 MiB，不能外推整 App RSS。首次增加内容摘要计算的成本保留；与构建并发的受干扰样本另存，采用构建结束后的[重测证据](../reports/assets/2026-12-04-performance-optimization/worker-transfer-comparison-summary.json)。

用量针对性 5 文件／8 项通过；NativeChat 性能契约和生产模式诊断、Code IPC 14 项与观察器反复隐藏／显示检查通过。8192 行输入 P95 14.3 ms、挂载12–13行，输入和流式更新无长任务；冷切换仍有 61–84 ms 长任务。Code 隐藏后观察回调、布局／主题读取归零。详见 [NativeChat 校验](../reports/assets/2026-12-04-performance-optimization/native-chat/validation.json) 与 [Code 校验](../reports/assets/2026-12-04-performance-optimization/code-mode/validation.json)。

隔离目录中的生产 main／preload／renderer 构建 25.14 秒成功，本轮生产文件哈希稳定，实际构建的 preload 执行契约通过。[构建记录](../reports/assets/2026-12-04-performance-optimization/production-build.json)和[全仓门禁结果](../reports/assets/2026-12-04-performance-optimization/gate-result.json)保留。最终门禁覆盖共享工作区 681 个改动文件，46 项中 20 通过、26 失败；类型检查通过，关联单测 112 通过、1 个 Bot 错误文案句末标点断言失败，其他失败涉及迁移规则、国际化、图表／日志 UI 与导入边界。

本轮诊断脚本和 fixture 在首次门禁发现的问题已修正；43 个所属源码／诊断文件格式、常规 lint 通过，最终增量门禁未报告这些路径的新问题。Code 观察器再次在无头浏览器复测通过并关闭。基线、构建源码和证据的最终哈希及清理检查见[交付清单](../reports/assets/2026-12-04-performance-optimization/final-validation.json)。

完整 App 后台采样两次自动权限审核超时拒绝，沙箱内启动失败，残留的本次临时 profile 已删除；没有运行日常 App、安装、提交或推送。Code 自动释放的安全缺口已按固定 runtime 哈希审计，不启用不可靠销毁。报告中的常驻内存解释区分源码事实与未取得的采样数据。

# 2026-12-05 Muyu 2.0.15 环境检测补充完成记录

对应 R97 环境检测要求。账号菜单本机入口、576px 中心弹窗、六项检测、异常摘要、设置页面跳转、启动检查及持久关闭已实现，沿用原有配置预览、路由守卫与还原事务。REA 与 Craft Anything 核对版本 2.0.15 和安装包 SHA256，未导入私有实现或素材，见[工具回执](../reports/assets/2026-12-04-muyu-environment/current-artifact-tool-verification.json)。

五文件 41 测试通过，覆盖地域设置识别、匿名接口响应、安全白名单及原值还原。隐藏浏览器六行、重新检测、复选框、设置回调、滚动、关闭、账号菜单、360px 与禁用启动检测验证通过，浏览器和 fixture 服务已关闭。[测试](../reports/assets/2026-12-04-muyu-environment/verification/tests.txt) · [界面结果](../reports/assets/2026-12-04-muyu-environment/ui-verification.json)

完整 main／preload／renderer 构建及全仓门禁的原始结果保存在本轮 assets 的 verification 目录。共享工作区全仓失败单独披露，不代表本轮功能验收通过整个仓库；未安装、提交或推送。代码、证据与范围见[交付报告](../reports/2026-12-04-muyu-environment.md)。

# 2026-12-05 暂停取消记录归属修复

对应 R97 暂停继续。已知轮次写入 stoppedTurnId，旧 thread 停止记录按相邻已取消根轮次识别；四项状态机测试通过，截图会话第 33 条边界生产函数重放通过。保留新消息、其他轮次、运行中和普通失败排除条件。原始测试、重放与构建门禁见[报告](../reports/2026-12-05-chat-stop-scope.md)，未修改真实会话数据或执行继续操作。

# 2026-12-05 环境检测失败提示与还原入口完成记录

对应 R97 环境检测补充。通过截图所示的本机代理匿名请求，ipapi.co 返回 HTTP 429／RateLimited，Claude 官方接口返回 HTTP 401；后者只证明接口可达。检测原先丢弃失败原因，且无变更、无备份时配置区返回空内容。现已保留分类失败及 HTTP 状态，显示配置和还原前提，并补充三个手动设置按钮。[脱敏探测](../reports/assets/2026-12-05-environment-diagnostics/network-probe.json)

四个后端文件 34 项测试通过，命令为 `pnpm test src/main/agent-environment/agent-environment-network.test.ts src/main/agent-environment/agent-environment-service.test.ts src/main/agent-environment/agent-environment-report.test.ts src/main/agent-environment/system-environment-transaction.test.ts --maxWorkers=2`，60 秒硬超时，实际 4.77 秒。新增不变量覆盖限流不能授权系统变更、失败随缓存持久化、查询失败后重启仍能还原已有备份。首轮沙箱因无法读取测试进程身份而失败；同一测试获执行权限后通过，实际系统设置未改动。[测试记录与源码哈希](../reports/assets/2026-12-05-environment-diagnostics/verification/environment-tests.txt)

隐藏 Chromium 在 960 × 760 与 360 × 740 视口验证深浅主题、错误文案、展开和折叠、重新检测、定位／时区／地区设置回调、限流时已有备份的还原按钮；页面无异常且无横向溢出。本次浏览器及 fixture 服务均已关闭。[运行结果](../reports/assets/2026-12-05-environment-diagnostics/ui-verification.json)与[报告截图](../reports/2026-12-05-environment-diagnostics.md)

`pnpm run build:electron-vite` 23.5 秒通过 main／preload／renderer 生产构建、preload 契约和 renderer 启动图校验。`timeout 900 pnpm check:changed` 覆盖 1,056 个变动文件，49 项中 22 项通过、27 项失败，Node／Web／CLI／Bot eval 类型检查通过；关联单测 214 通过、1 项 Bot 文案标点断言失败，其余失败是共享工作区的格式、翻译、静态规则等。另行核对本轮 11 个源码及脚本 lint 通过，89 个环境检测保护文案键无缺失。[构建](../reports/assets/2026-12-05-environment-diagnostics/verification/production-build.txt) · [门禁](../reports/assets/2026-12-05-environment-diagnostics/verification/changed-gate.txt) · [lint](../reports/assets/2026-12-05-environment-diagnostics/verification/scoped-lint.txt)

验证工具自动依赖检查移除链接后，已用原 pnpm 缓存离线恢复，下载 0 个包，锁文件与依赖清单哈希未变化。本轮未替换应用、执行真实系统变更、提交或推送；第三方 IP 查询限流仍可能持续。[完整交付与复核方式](../reports/2026-12-05-environment-diagnostics.md)

<a id="antigravity-multi-account-quota-20261205"></a>

# 2026-12-05 Antigravity 非当前账号额度刷新完成记录

对应 R97 原生账号与额度要求。原服务只读取当前账号，非当前账号仅有历史缓存，手动刷新也未查询它；浮卡还将首次读取中的零时间戳显示成“尚未更新”。本轮将已保存账号接入同一刷新周期，自动查询按 60 秒节流、手动刷新绕过节流，并显示“正在刷新…”和逐账号错误。[用户报告](../reports/2026-12-05-antigravity-multi-account-quota.md)

独立查询复用 agy `/usage`、原加密账号库与私有凭据文件接口。使用已实测的 agy 1.5.24 隔离参数，低于该版本明确提示升级；查询结束删除临时目录。令牌更新只在账号身份、原凭据及选择仍一致时写回对应快照；取消、切换或移除后的旧结果不能恢复凭据或污染额度缓存。没有新增轮询器、RPC 或第二套账号存储。

针对性命令为 `timeout 60 pnpm test src/main/rate-limits/providers/antigravity/antigravity-saved-account-usage.test.ts src/main/rate-limits/providers/antigravity/antigravity-usage-fetcher.test.ts src/main/rate-limits/service/service-antigravity-account-race.test.ts src/main/antigravity/native-account-store.test.ts --maxWorkers=2`。4 文件、30 项通过，最终耗时 615 毫秒；覆盖凭据隔离、刷新令牌保存、账号删除与选择竞态、取消清理、旧版本拒绝、身份不匹配、账号缓存和错误隔离。[原始测试](../reports/assets/2026-12-05-antigravity-multi-account-quota/targeted-tests.txt)

真实 agy 1.5.24 分别查询两个已保存账号：非当前账号 8,757 毫秒、当前账号 6,893 毫秒，均返回四条额度。查询前后选择和系统登录凭据一致；验证中的真实账号库只读，临时目录已清理。回执只保留匿名账号序号及额度，不保存凭据和邮箱。[真实回执](../reports/assets/2026-12-05-antigravity-multi-account-quota/live-smoke.json) · [验证脚本](../reports/assets/2026-12-05-antigravity-multi-account-quota/live-smoke.ts)

合成账号组件在 480 × 760 CSS 像素内容尺寸下验证成功、刷新中和错误的深浅主题，共六张截图；检查后关闭无头浏览器及 fixture 服务。[截图与说明](../reports/2026-12-05-antigravity-multi-account-quota.md#4-证据)

Node 24.22.3、pnpm 12.18.0，全部命令设 `TAVRO_BACKGROUND_LAUNCH=1`。生产 main、preload、renderer 构建用时 5.21 秒、82 毫秒、15.06 秒，preload 契约与 renderer 启动图通过。最终 `timeout 900 pnpm check:changed --base=HEAD --timeout=1` 覆盖共享工作区 1,189 个变动文件，49 项中 22 通过、27 失败，耗时 56.0 秒；四类类型检查通过，关联测试 61 通过、系统环境相关测试因沙箱进程身份读取失败而失败 16 项。其他失败涉及既有格式、翻译和静态规则；最终门禁未报告本轮修改文件的新诊断。所属文件格式、lint、差异空白及源码哈希核对均通过。[验证摘要](../reports/assets/2026-12-05-antigravity-multi-account-quota/verification.json) · [最终门禁](../reports/assets/2026-12-05-antigravity-multi-account-quota/changed-checks-final.txt) · [构建](../reports/assets/2026-12-05-antigravity-multi-account-quota/desktop-build.txt)

本轮未替换安装版、重启日常应用、提交或推送。macOS 有真实 CLI 证据，Windows、Linux 与远端主机未做实机验证；保留共享工作区的其他改动和此前 Gemini token 统计修复。

<a id="google-account-avatar-20261206"></a>

# 2026-12-06 Google 登录账号头像完成记录

对应 [R97 头像要求](../requirements.md#r97-google-account-avatar-20261206)。Google 身份解析补充 `picture`，复用 userinfo、加密账号库与 `TavroProfileAvatar`；账号设置、模型来源菜单和额度圆环／卡片使用同一头像元数据。现有凭据没有头像时，界面列表 RPC 按需补充资料；会话启动和普通账号检查保持原有离线行为。

资料查询在账号变更队列之外执行，同一凭据合并并发请求，每批最多两个账号，成功缓存 24 小时，失败 60 秒后允许重试。写回前核对账号 ID、Google subject 及原凭据；身份不符、账号删除或凭据更新后的迟到结果不得覆盖当前状态。错误随本次响应显示，不写入账号库，已有头像与凭据保留。

最终针对性命令为 `TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm test src/main/antigravity/native-account-profiles.test.ts src/main/antigravity/native-account-store.test.ts src/main/antigravity/native-windows-token-decode.test.ts src/renderer/src/components/native-chat/session/options/controls/use-antigravity-provider-sources.test.ts --maxWorkers=2`。4 文件、67 项通过，用时 5.70 秒，覆盖 HTTPS 边界、身份匹配、并发去重、账号删除竞态、凭据保留、重启持久化及既有 Windows 解码和来源映射。[原始测试](../reports/assets/2026-12-06-google-account-avatar/targeted-tests-final.txt)

macOS 真实 Google 验证只读当前原生凭据并调用生产 userinfo 解析器。原凭据不含头像，接口返回 `lh3.googleusercontent.com` 图片地址，图片请求 HTTP 200、`image/png`；记录未包含 token、邮箱、subject、完整头像地址或真实图片。该凭据无 ID-token 身份，真实探针的 subject 对比记为 `null`，另由单测证明生产身份拒绝逻辑。[脱敏回执](../reports/assets/2026-12-06-google-account-avatar/live-profile-result.json) · [可重复探针](../reports/assets/2026-12-06-google-account-avatar/run-live-profile.mjs)

组件使用本地合成头像，账号设置宽 640 CSS 像素、来源菜单宽 400 CSS 像素、额度区域宽 410 CSS 像素，以 2 倍像素密度分别捕获深浅主题。六个场景均无页面异常，图片成功加载和损坏图片占位断言通过；证据不代表已安装 App 的完整登录流程。[结果](../reports/assets/2026-12-06-google-account-avatar/component-results.json) · [截图和复核命令](../reports/2026-12-06-google-account-avatar.md#4-证据)

使用 Node 24.22.3、pnpm 12.18.0。桌面 main／preload／renderer 隔离构建退出码 0，产物 2,668 个，保存在 `.cache/google-account-avatar-build`，入口哈希见[验证摘要](../reports/assets/2026-12-06-google-account-avatar/verification.json)。首次在系统临时目录构建因工作区包解析失败，改为仓库内独立输出目录后成功；保留[首次日志](../reports/assets/2026-12-06-google-account-avatar/desktop-build.txt)及[最终日志](../reports/assets/2026-12-06-google-account-avatar/desktop-build-final.txt)。最终日志有既有 `node:crypto` 浏览器兼容警告。

最终门禁复用仓库的临时比较索引脚本，比较本轮 20 个源文件，以 `timeout 900` 在前台执行 `pnpm check:changed --base=<临时基线> --timeout=1`。42 项中 20 通过、22 失败，用时 103.0 秒；格式、oxlint、四类类型检查和 changed-code quality 通过。失败涉及既有静态规则、迁移边界、翻译目录、测试收集与 React Compiler 问题，关联单测在 60 秒硬限制退出。圆环栏诊断指向改动前已有的 host 读取和定时器，本轮只向圆环传递头像；新增头像模块未出现在失败诊断中。未把定向测试通过等同于整个门禁通过。[完整输出](../reports/assets/2026-12-06-google-account-avatar/scoped-gate-output.txt) · [范围与索引核对](../reports/assets/2026-12-06-google-account-avatar/scoped-gate-result.json)

本轮源码与验证时的 20 个 SHA-256 一致，差异单独保存为 [source-changes.patch](../reports/assets/2026-12-06-google-account-avatar/source-changes.patch)，并保留同期其他任务的圆环尺寸改动。[源码哈希](../reports/assets/2026-12-06-google-account-avatar/source-files.json)；实际 Git 索引未变，临时比较仓库和探针 profile 已删除，验证脚本在退出时关闭自己启动的浏览器与 fixture 服务。未替换安装版、重启日常 App、提交或推送；Windows、Linux、移动端与远端主机未做实机验证。

<a id="quota-provider-icons-20261206"></a>

# 2026-12-06 额度圆环保留供应商图标完成记录

用户补充要求外圈使用原供应商品牌，账号头像只显示在悬浮卡片中，GPT 同样处理。对应 R97 Google 账号头像要求，移除 `ProviderQuotaRing` 的账号头像参数及其上游传递，统一复用 `ProviderIcon`。Google／Antigravity 使用既有 Gemini 图标，GPT／Codex 使用 OpenAI 图标；原有额度比例、尺寸、切换和悬浮卡片保留。

复用上一轮 Google 头像 fixture 增加纵向、横向悬浮场景，两个供应商都注入合成头像以验证外圈不会使用它。隐藏 Chrome 在 1280 × 900 CSS 像素视口、2 倍像素密度下验证 Google／GPT、深／浅主题、纵／横布局共 8 个场景。外圈品牌可渲染、外圈无账号照片、悬浮后卡片照片加载、移开后关闭均通过，页面无异常；浏览器和本次启动的 fixture 服务已关闭。[回执](../reports/assets/2026-12-06-quota-provider-icons/hover-results.json) · [截图与命令](../reports/2026-12-06-quota-provider-icons.md)

首次诊断错误地按 `gemini.svg` URL 匹配图标，未考虑 Vite 内联资源；只修正诊断为图片解码和品牌 SVG 检查后复核通过，产品源码未随此重跑更改。[诊断记录](../reports/assets/2026-12-06-quota-provider-icons/verification-attempts.json)

最终前台 `timeout 900` 增量门禁比较 3 个源文件，31 项中 17 通过、14 失败，耗时 41.3 秒；格式、oxlint、Node／Web 类型检查及变更质量通过。失败仍为仓库已有静态规则、翻译、迁移和 React Compiler 问题，圆环栏的 focus read 与定时器均是本轮修改前的代码；本轮该文件只删除头像参数。未新增 UI 单元测试，未重复运行未改动的账号后端测试。[门禁输出](../reports/assets/2026-12-06-quota-provider-icons/scoped-gate-output.txt) · [临时索引回执](../reports/assets/2026-12-06-quota-provider-icons/scoped-gate-result.json)

三个源文件的验证后 SHA-256 一致；临时比较仓库已删除，实际 Git 索引未变。上一轮截图脚本的额度图片数量断言同步改为只统计卡片内的一张头像。报告、差异、哈希和截图均保存在版本目录，工作区其他修改保留；本轮未构建安装包、替换安装版、提交或推送。[交付报告](../reports/2026-12-06-quota-provider-icons.md)

# 2026-12-08 额度环弹层二级导航完成记录

对应 [R97 额度环弹层需求](../requirements.md#r97-quota-ring-popover-20261208)。用户已确认草图并授权落地，修改左下角额度圆环的详情层，未写入模型选择器目录。复用既有额度窗口分组、倒计时、账号投影和换号服务；Tabs、Select、Popover 的新增变体为显式可选，默认调用不变。

总览与模型池导航只从真实返回生成，单池省略导航。紧凑行以剩余百分比与小圈代替网格进度条，低额度和耗尽分别标记。账号选择只查看，实际换号需独立按钮，等待原回调期间禁用；失败缓存和首次读取保留各自语义。悬停不夺取关闭后的焦点，键盘入口优先聚焦账号查看控件，避免标题按钮提示层先消费 Escape。

合成数据的生产组件验证完成 39 项检查与 18 张明暗截图，包含导航、账号查看、切换回调、失败/等待、只读账号、数据移除、窄视口、中英文和焦点。桌面交互 900 × 960、窄视口 360 × 900，减少动画模式开启，页面错误为零。截图与验证脚本在[证据目录](../reports/assets/2026-12-08-quota-ring-popover/)，本次启动的无头 Chrome 和夹具服务均已退出。

最终质量门禁及范围差异见[用户报告](../reports/2026-12-08-quota-ring-popover.md)。源码基于当前 `tavro-main` 工作区增量修改，保留其他未提交改动；组件回执不代表真实账号切换或已安装 App 的端到端验收。本轮没有构建安装包、提交或推送。

最终前台执行 `TAVRO_BACKGROUND_LAUNCH=1 timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2`，224 个变更路径选出 42 项检查，17 项通过、25 项失败，耗时 63.1 秒。关联单元测试通过；本轮定向格式、oxlint、设计系统检查通过。最终类型检查被模型选择器 `use-antigravity-provider-sources.ts:177` 缺少 `identityKnown` 阻断，其余包括迁移、静态基线、本地化和旧报告问题。额度环栏 focus-read 项是开始时已有读法，本轮只透传等待状态，未更改账号作用域。[门禁原始输出](../reports/assets/2026-12-08-quota-ring-popover/check-changed.log)

<a id="picker-instant-20261215"></a>

## 2026-12-15 R97 模型选择器缓存与预热

对应[模型选择与缓存需求](../requirements.md)。主机按配置指纹持久化，选择器在第一次渲染读取快照并合并并发请求，沿用 BUG-023 账号分类和跨 CLI 路由。[交付报告](../reports/2026-12-15-perf-model-picker-instant-open.md)列出验证范围和复现命令。

对照 e992b8b50，[改前](../reports/assets/2026-12-15-perf-model-picker-instant-open/before.json)与[改后](../reports/assets/2026-12-15-perf-model-picker-instant-open/after.json)各三轮，120 毫秒本机 HTTP 延迟。过期首帧中位数 134.9 毫秒降到 3.4 毫秒，重启后 162.8 毫秒降到 28.7 毫秒。重启首次渲染有模型，仍超出 16 毫秒。

Node 24.22.3、pnpm 12.18.0，设置 `TAVRO_BACKGROUND_LAUNCH=1`。首次运行测试在编译 Rust 运行时时超时，单独执行 `node config/scripts/native-build/build-rust-runtime.mjs` 后复测，29 个测试文件 123 项全部通过。未修改 Rust 源码。以下检查均通过。

```sh
timeout 60 pnpm test src/main/cc-switch/{cc-switch-{model-catalog,provider,route-worker-client,settings,official-catalog-cache,official-public-catalog,brand-catalogs,native-account,subscription,model-selection-history,session-change},provider-model-snapshots}.test.ts src/renderer/src/hooks/{official-model-catalog-store,provider-model-catalog-store}.test.ts src/renderer/src/components/native-chat/session/options/controls/*.test.ts src/shared/cc-switch/official-model-reasoning-levels.test.ts src/main/native-chat/agent-model-catalog/*.test.ts --maxWorkers=2
timeout 900 npm run tc:web
timeout 900 node_modules/.bin/tsc -p config/tsconfig.node.json
timeout 900 npx oxfmt --check $(git diff --name-only e992b8b50 -- src config/scripts/performance/model-picker)
timeout 900 npx oxlint $(git diff --name-only e992b8b50 -- src config/scripts/performance/model-picker)
```

最终 `timeout 900 pnpm check:changed --base=HEAD --maxWorkers=2` 用时 67.1 秒，42 项中通过 26 项，关联单测通过（45.7 秒）。改动代码质量、四个类型项目、格式、oxlint 通过。失败项未报告本次变更文件，涉及 daemon-blocking-call-ratchet、focus-read-ratchet、layout-writer-ratchets、main-blocking-api-ratchet、main-sync-fs-ratchet、main-sync-spawn-ratchet、path-literal-ratchet、recurring-timer-ratchet、render-path-translate-ratchet、main-blocking-helper-ratchet、workspace-record-read-ratchet、localization coverage、localization catalogs、import boundaries、react-compiler-compat-ratchet、localization extraction。

<a id="network-monitor-capture-parity-20261215"></a>

# 2026-12-15 网络面板捕获补齐完成记录

对应任务单「参考 Muyu.app 网络面板，补齐 Tavro 网络面板对 Google / DeepSeek / 各 Agent 及主进程出站请求的捕获展示」。只读对照 `/Applications/Muyu.app` 的常驻本地监控代理、固定代理会话、子进程环境透传与进程归属逻辑，将 `NetworkService` 改为常驻捕获代理并补齐上游路由优先级、绕过规则、通道归属与进程名兜底；普通模式不再依赖严格代理开启。完整说明见[报告](../reports/2026-12-15-network-monitor-capture-parity.md)，缺陷登记见 `docs/bug-checklist.md` BUG-025。

验证命令：`node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts` 运行 10 个网络相关测试文件，44 项通过；另以 Node 直接运行 `network-capture.test.ts` 4 项通过，其中包含本机非回环地址的真实 HTTP 捕获、上游 CONNECT 代理转发的代理路线与凭证脱敏，以及主进程 `http.setGlobalProxyFromEnv` 下的真实全局 `fetch` 捕获。`tsc -p config/tsconfig.node.json --noEmit` 与 `tsc -p config/tsconfig.tc.web.json --noEmit` 退出码为 0；29 个改动 TypeScript 文件 `oxfmt --check` 和 `oxlint --deny-warnings` 通过。[测试](../reports/assets/2026-12-15-network-monitor-capture/vitest.txt) · [类型检查](../reports/assets/2026-12-15-network-monitor-capture/typecheck.txt) · [格式与 lint](../reports/assets/2026-12-15-network-monitor-capture/lint-format.txt)

本轮未打包、未替换 `/Applications/Tavro.app`、未推送；系统 PAC／SOCKS 上游模式和真实 Electron 窗口端到端呈现尚未验证。`npm run tc:web` 因当前工作树共享 `node_modules` 为符号链接被脚本拒绝（`ERR_PNPM_UNSAFE_TASK_RUN_STATE_PATH`），已用本地 `tsc` 直接检查 Web 配置。

## 2026-12-17 环境检测更新

对应 [R97](../requirements.md#r97-agent-environment-20261201)。按本机 Muyu 2.1.14 核对八项判定，统一账号菜单与高级设置弹窗，补齐 Shell 和 WSL 信号、DNS 数组解析、单项重测与脱敏复制。见[交付报告及明暗截图](../reports/2026-12-17-environment-check-muyu-parity.md)。

## 2026-12-17 Claude 可用性检查

对应 [R97](../requirements.md#r97-agent-environment-20261201)。手动环境检测新增本机 Claude 账号、安装和模型回复验证，确认后可发起测试并打开对话。系统修改复用预览和还原流程。见[交付报告](../reports/2026-12-17-claude-readiness.md)。

## 2026-12-17 聊天进度对比度

工作摘要不再显示工具错误感叹号，保留展开明细与发送失败重试。进度文字和命令预览随主题增强对比度。见[验证记录与截图](../reports/2026-12-17-chat-progress-contrast.md)。

## 2026-12-17 聊天排版与思考动效

聊天默认正文增至 15px，思考主行改用细线星芒，活动文字连续扫光并保留后台暂停。见[实测记录与截图](../reports/2026-12-17-chat-motion.md)。

## 2026-12-17 聊天动效满帧质感与排版校验同步

前台聚焦时扫光、思考星芒、工作脉动与宠物动效恢复连续平滑，后台失焦与隐藏窗口暂停、减少动态效果规则完整保留；同步排版校验脚本与聊天排版规范到 15px 默认正文与系统字体，修复活跃摘要字重继承。见[集成报告](../reports/2026-12-17-chat-motion-contrast-merge-package.md)。

### 2026-12-18 Antigravity 原生网关接入兼容

Google 登录与会话级 CC Switch 接入并存，限定 AgentRouter 无自定义头的 HTTPS 根地址走官方 agy 直连；其他渠道保留原桥接。[实现和验证](../reports/2026-12-18-antigravity-agentrouter-direct.md)。

合入集成分支 `cDragonFly69/rust-all-fixes-and-perf-integration`，合并提交 `7e2976cee`（父提交 `90e895cd0` 与 `29c1b0097`），仅 `docs/milestones/OT-desktop.md` 追加段落冲突并保留双方内容。定向 Vitest 2 文件 5 项通过；全类型工程退出 0；3 个改动 TypeScript 文件 `oxfmt --check` 与 `oxlint --deny-warnings` 通过；`check:changed --base=HEAD~1` 27 项中 17 项通过、10 项既有未改文件 ratchet 失败（`daemon-blocking-call-ratchet`、`layout-writer-ratchets`、`main-sync-spawn-ratchet`、`main-sync-fs-ratchet`、`recurring-timer-ratchet`、`repo-host-read-ratchet`、`main-blocking-api-ratchet`、`zod-prefer-lazy-ratchet`、`import boundaries`、`main-blocking-helper-ratchet`）；完整 `pnpm test` 1965 文件 1917 通过、32 失败、16 跳过，10136 项测试 9968 通过、89 失败、79 跳过，4 个错误来自 `src/main/automations/automation-wake-settle.test.ts`，32 个失败文件与报错完整清单见[摘要](../reports/assets/2026-12-18-antigravity-agentrouter-merge-gates/full-test-summary.txt)，均不在合并差异内。Rust 工作区 `cargo test --workspace --offline` 47 组 435 项通过。真实 `agy 1.5.32` 双会话验收：Google 官方账号使用复制到隔离 HOME 的原 OAuth 登录，参数仅 `acp`，无 CCS 凭据 env，默认模型 `gemini-4-hydrogen-high` 返回 `OK`/`end_turn`；CCS Neon 无自定义头渠道 `https://ps.air-outer.com` 使用自身 Key 直连、隔离 home 无 OAuth token，选择 `gemini-4-neon` 返回 `OK`/`end_turn`；带 `originator` 头的 agentroute 与 `anyrouter.top` 渠道 `nativeAgyGatewayBaseURL` 为 `null` 仍走桥接。证据见[改动门禁](../reports/assets/2026-12-18-antigravity-agentrouter-merge-gates/gates-targeted.txt)、[变更门禁](../reports/assets/2026-12-18-antigravity-agentrouter-merge-gates/check-changed.txt)、[双会话回执](../reports/assets/2026-12-18-antigravity-agentrouter-merge-gates/dual-session-acceptance.json)与[合并报告](../reports/2026-12-18-antigravity-agentrouter-merge-gates.md)。未打包安装、未推送。

## 2026-12-18 商业方案与思考图标调研

记录[会员权益及验收草案](../commercial-features.md)，另附[十二种思考图标明暗对比](../reports/2026-12-18-thinking-icons.md)。本次仅交付文档与样张。

## 2026-12-18 按 Agent 与阶段区分思考动效

Claude 采用三点无轨迹动效并区分 7 种阶段节奏，Codex 接入 Thinking Orbs 的 7 个官方状态（reasoning、searching、working、using、background、compacting、waiting）。见[动图与验证](../reports/2026-12-18-agent-orbs.md)。

## 2026-12-18 统一紧凑 WorkLog（方案 B）与 T3 Code 正文显示风格

Antigravity 活动流切换为统一 WorkLog 摘要行与三行实时预览；全 Agent 正文对齐 T3 Code 标题/正文层级与行内文件芯片。见[明暗截图与验证](../reports/2026-12-18-t3-markdown-and-worklog-plan-b.md)。

## 2026-12-20 聊天正文与工具记录

本轮与长路径折行、翻译就绪检查和代理检测修复一起交付。见[验证与打包记录](../reports/2026-12-20-chat-release.md)。

正文统一中等字重，工具明细恢复动作描述、统一系统字体并拉开行距。见[实测记录](../reports/2026-12-20-chat-worklog.md)。

## 2026-12-20 思考图标与预览

DeepSeek 保留三瓣动效和可展开的历史摘要，改为浅色主题黑字、深色主题浅字，并恢复实时预览。见[集成验证和安装记录](../reports/2026-12-20-deepseek-activity-black-live-preview.md)。

Claude 与 Codex 的停止和历史记录已使用对应静态图标，预览文字与标题对齐。见[明暗截图和检查结果](../reports/2026-12-20-thinking-history.md)。

2026-12-20，侧栏额度卡片增加每个窗口的重置时间和倒计时，新建会话入口移到搜索旁。见[验证与安装记录](../reports/2026-12-20-sidebar-quota.md)。

同日，额度卡片在邮箱前显示账号头像，额度与重置文案跟随 Tavro 的 11 种界面语言。见[头像与语言验证](../reports/2026-12-20-sidebar-avatar.md)。

2026-12-20，侧栏发布记录里的 11 项检查全部通过。扩大检查范围后仍有 4 项既有同步调用检查失败，见[检查对比与回归证据](../reports/2026-12-20-desktop-gate-repairs.md)。

同日，桌面启动批量查询、会话文件检查和安装预检改用异步调用。四项检查仍有超标文件，见[复测结果与额度区草图](../reports/2026-12-20-blocking-call-follow-up.md)。

2026-12-21，同步文件与间接阻塞检查通过，仍有两类同步子进程检查失败。见[桌面检查与双入口预览](../reports/2026-12-21-desktop-io-and-sidebar.md)。

同日，侧栏账号与齿轮分开，额度卡片改为双行身份信息。见[组件截图与覆盖安装](../reports/2026-12-21-sidebar-install.md)。

## 2026-12-21 Shield、思考过程、聊天排版与额度三层交互

按本轮任务依次以 `--no-ff` 合入四项已审查提交：Shield 硬内核 `13a15e0f007a375cf7c30b890cf1f246db790660`、连续思考过程合并 `2cf6a4c432ea56158d29e7f61cd8d729adb796c6`、正文排版与文件链接 `40c12637d0bb75a24b585774525282a96f3767e8`、额度三层交互 `90863c1489ed72d42803cf537b1018c9866d95f5`。语言包冲突保留双方键；补入本地更新日志并提交 `9edbbe4df2fdab8ff57075567b1e378d6fb0e9029`。

Node/Web 类型检查均通过，定向 Vitest 10 个文件 70 项通过，构建前后四视图真实组件渲染均为 4/4。构建使用 Node 24.22.3、pnpm 12.18.0、本机缓存 Electron 45.4.1 归档及固定 Apple Development 证书。最终版本 `1.4.217-local.1797864467455.9edbbe4df2fd`，深度签名通过，主程序、Rust 运行时及 Electron Framework 为 arm64，Rust 能力 109/109，三目标模板和 `mysql2`/`pg` 均通过。`app.asar` SHA-256：`d908f4bcaa671e82f7157d548fd424167e0192a7dd42216e4eed6441555e53f4`。

新包已原子替换 `/Applications/Tavro.app`，隔离 profile 启动存活 10 秒并优雅退出；profile 派生 daemon 已清理，用户原主进程 PID 77958 未触碰。详细报告与证据见[Wave 22 交付报告](../reports/2026-12-21-wave22-shield-thinking-t3ui-quota-install.md)及对应 assets 目录。未公证、未做可见窗口人工逐项点击、未推送。

## 2026-12-30 机器人界面与左栏

机器人可在聊天标题处切换，活动详情和评论移到中间；左栏加入审批弹窗、项目图标和更新提醒。见[实测与检查记录](../reports/2026-12-30-bot-ui-and-sidebar.md)。

会话状态改到每行右侧，思考记录换图标，看过的图片随会话保存。见[实测记录](../reports/2026-12-30-session-status-and-read-images.md)。
