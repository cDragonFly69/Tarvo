# 24 分支统一合入、门禁验证与 macOS arm64 安装包交付

2026-12-16，基于 `e992b8b50`，在分支 `cDragonFly69/rust-all-fixes-and-perf-integration` 上按任务给定顺序使用 `--no-ff` 合入全部 24 个已审查分支，并补充一次集成修复提交 `58322655e`。合并后的代码提交已打包为 macOS arm64 `Tavro.app`，已原子替换 `/Applications/Tavro.app`，工作区构建临时产物已清理，未执行 `git push`。

## 合入与冲突处理

24 个分支全部合入成功，共形成 24 个合并提交。冲突集中在文档清单、i18n、全局样式与少数交叉模块，均按保留各分支功能的原则人工合并。

- `docs/bug-checklist.md` 合并了全部分支新增条目，并统一重编号为连续的 `BUG-001` 至 `BUG-039`，无重号与漏项。
- `main.css` 同时保留 Toast 偏移、思考时间轴、排队消息托盘与宠物、底栏融合、T3 Code 字体令牌、`lucide` 1.75 描边以及 GPU 空转动画定时规则。
- `src/main/network/*` 合并了代理探针、代理输入清洗、子进程代理环境修复、常驻网络捕获、每通道 407 鉴权、`createProxyLoginRequest` 与 `fetchWithSessionProxyLogin`，并保留了 `withExecutorDownload` 的独立下载活动隔离；集成修复为旧版并发下载用例补充了 executor 通道鉴权头，并兼容捕获环境下局部 mock 缺少严格端点导出的情况。
- 侧边栏同时保留账号双向同步、账号菜单检查更新打开更新中心、无框账号条与底部独立设置按钮；相关测试合并了两套断言。
- OpenIDEA/TCode 面板、机器人页面、工作者身份标注、额度改派、模型选择器 SWR、空会话翻译、思考样式与排队托盘等界面改动均保留；分支间重复的机器人派发模型按新版派发 UI 融合，并保留历史行路由查询、标题清洗与订阅裁剪。
- 包依赖沿用分支提供的 `package.json` 与 `pnpm-lock.yaml`，把缺失的 `@codemirror/*`、`@lezer/*` 等运行依赖补齐到当前 `node_modules`，未改写锁文件。

## 门禁结果

以下命令均在最终代码提交 `58322655e` 上执行并通过。

- Rust：`cargo clippy --workspace --all-targets -- -D warnings` 退出 0；`cargo test --workspace` 退出 0，435 项通过、0 项失败；Release 构建产出 `native/tavro-rust/.build/darwin-arm64/tavro-rust`，SHA-256 指纹文件为 `001d2432f4b9d2240cf1e48eb5f56aa259149f98ccd7825cb9b9774298ed5585`。
- TypeScript：`npm run tc:web`、`npm run tc:node`、`npm run tc:cli` 均退出 0。
- 格式与 Lint：对本次变更的 466 个文件执行 `npx oxfmt --check` 全部通过；对 441 个变更脚本执行 `npx oxlint --deny-warnings` 全部通过。
- Vitest 核心回归：83 个本次分支新增或修改的测试文件全部通过，共 387 项测试通过、0 项失败，覆盖网络与 407 鉴权、检查更新、账号同步、底栏与侧栏、Bot 页面与工作者身份、额度改派、思考时间轴、排队托盘、模型选择器 SWR、内存优化、空会话翻译、OpenIDEA/TCode 面板和字体排版等。
- 额外扩大回归：运行 316 个相关测试文件，311 个文件通过，共 1838 项通过；5 个失败文件为既有基线或环境问题，相关源码在 `e992..HEAD` 无改动或缺少当前平台未构建的 win32 Rust 二进制，包括 `bot-typed-in-tavro.test.ts`、`bot-package-archive.test.ts`（摘要硬编码）、`bot-run-turn-watch.test.ts`（已知句末标点差异）、`cursor-auth.test.ts`（缺少 win32 二进制）和 `AppShellLeftColumn.test.tsx`。

## 打包与安装

使用标准桌面资产与 macOS 原生辅助构建流程生成 `Tavro-1.4.217-local.1797352176093.58322655ebe5`。原生 Swift 辅助工具在本机使用 Xcode 工具链构建为 universal 二进制，`tavro-rust` 打入的是本次 Release 编译产物，渲染产物中包含新的 OpenIDEA 代码面板与翻译擦除样式。

新包先通过 `codesign --verify --deep --strict`，再用 `ditto` 复制到 `/Applications/Tavro.app.new` 并复核 `Info.plist`、主二进制与 `tavro-rust` 后原子替换 `/Applications/Tavro.app`，替换后再次验证签名有效并删除旧包备份。`dist/` 以及本次生成的 `.dmg`、`.zip` 与中间未压缩应用目录已删除，磁盘上只保留 `/Applications/Tavro.app`。当前运行中的旧 Tavro 进程未强制退出，重启应用后新版本生效；工作区 `git status` 干净，未执行推送。
