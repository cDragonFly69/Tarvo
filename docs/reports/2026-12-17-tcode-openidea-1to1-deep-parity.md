# TCode 编辑器、工作台与数据库验证

本次在集成基线 `5760257c` 上扩展 TCode，保留已有顶栏、导航、会话停靠和文件保护。已接入十套主题、双栏编辑、命令面板、批量替换草稿、Git 差异和数据库浏览。与 OpenIDEA 全量 1:1 仍有差距。

## 复用和操作

依据 R13、R97，核对 GitHub 上游 `145c8ad502fd000beb8b3e57deabdd70e1d60e24` 的完整工作树。原有树、标签模型和编辑器继续运行。新引入的源码、改动和许可见[来源登记](../source-provenance.md)。没有移植整个 Tauri 应用、插件宿主或 Rust 数据库服务。

工具栏选择主题后会记住选择，未选时根据外观使用 One Dark Pro 或 GitHub Light。还可切换连字。双栏需先打开两份文档，左右共享保存、冲突与关闭守卫。查找结果完整时可以替换到草稿，已有脏文件会拦截批量操作，需要保存才写入磁盘。

命令面板使用 Ctrl 或 ⌘ 加 Shift 加 P。活动栏可打开 Git 对比和数据库。终端仍通过智能体会话停靠。分屏限两列，路径栏按层级显示，尚无上游全部窗格拖放与符号导航。

## 主题与布局

用 Playwright 在 1440 × 900 无头 Chromium 中挂载 CodeModeHost，固定 inventory.ts 示例。四次切换实测背景分别为 #282c34、#0d1117、#ffffff 和 #1a1b26。字号 14px、行高 22.12px，示例有 5 行缩进装饰。页面与浏览器在 finally 中关闭。

![One Dark Pro](assets/2026-12-17-tcode-openidea-1to1-deep-parity/One-Dark-Pro.png)

![GitHub Dark](assets/2026-12-17-tcode-openidea-1to1-deep-parity/GitHub-Dark.png)

![GitHub Light](assets/2026-12-17-tcode-openidea-1to1-deep-parity/GitHub-Light.png)

![Tokyo Night](assets/2026-12-17-tcode-openidea-1to1-deep-parity/Tokyo-Night.png)

![双栏与数据库](assets/2026-12-17-tcode-openidea-1to1-deep-parity/split.png)

![命令面板](assets/2026-12-17-tcode-openidea-1to1-deep-parity/commands.png)

![Git 差异](assets/2026-12-17-tcode-openidea-1to1-deep-parity/git.png)

## 数据库与安全边界

SQLite 使用系统文件选择器，主进程只认可当前可信主窗口持有的选择标识。网络连接使用 TLS 校验证书，按查询创建只读事务。连接表单和密码只存于会话内存，断开或卸载后不保存。仅允许单条 SELECT，每次最多 200 行，表预览 100 行。网络账户仍应使用最小只读权限。

![数据库查询](assets/2026-12-17-tcode-openidea-1to1-deep-parity/database.png)

浏览器夹具提供合成文件、Git 响应、文件选择与桥接，查询调用真实 SQLite 执行器。另用临时 PostgreSQL 18 经 TLS 查询目录及 `SELECT 42 AS id`，得到 INT4 和 42，实例已停止。MySQL 驱动已接入，本机 mysqld 缺少 libabsl_base.2601.0.0.dylib，未验证实际连接。未验证打包后 Electron IPC、远程主机和其他系统。

## 自动验证

使用 Node 24 和 pnpm 12.18.0；接续复核环境为 Node 24.22.3。原生入口报 ENOEXEC，改用 pnpm.mjs 和仓库 Node 测试入口。测试复用同机顶栏分支已有的 Rust 可执行文件。首次 IPC 测试发现路径解析失败时处理器已注册，已修复并复测。

- `timeout 60 node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/code-mode src/shared/code-workbench src/main/code-workbench/database-query.test.ts src/main/code-workbench/code-server-ipc.test.ts --maxWorkers=2` 通过 9 文件、29 用例。
- `npx tsc -p config/tsconfig.tc.web.json --noEmit` 和 `npx tsc -p config/tsconfig.node.json --noEmit` 退出码均为 0。
- `node config/scripts/localization/catalog-validation/generate-runtime-required-english-catalog.mjs` 校验通过。新增 20 个键已同步 11 个语言目录和运行时英语目录，因调用点已有默认文案，检查器提示这 20 项可省略。

改动文件通过 `npx oxfmt --check`、`npx oxlint --deny-warnings` 和 changed-code quality 检查。首次全仓增量检查包含 Rust 原生运行时构建，单元测试阶段通过。新增 SQL worker 已登记为专用线程，修正了表格键、滚动条、类型断言和本地化提示。

接续复核在当前工作树重新执行上述门禁。Vitest 的 9 个文件、29 项用例通过，顶栏 `TitlebarLeftControls.test.tsx` 另外 5 项通过，确认 `‹ ›` 前进后退与紧凑切换未退化。`tsc` 的 node 与 web 两项退出码为 0；57 个改动文件通过 `oxfmt --check`，改动 TS/JS 文件通过 `oxlint --deny-warnings`；运行时英语目录校验通过。新增 20 个键在 11 个语言目录中齐全，调用点默认文案与 `en.json` 一致。新增和触及的 store hook 仅订阅字段或已缓存的文档对象，没有返回新建数组或对象；48px 顶栏样式未被改动。
