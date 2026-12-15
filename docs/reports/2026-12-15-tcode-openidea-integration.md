# TCode 模式接入 OpenIDEA 源码并完成验证

TCode（Code）模式已从旧的独立 `src/code-workbench/` + code-server iframe 方案，替换为基于 GitHub 上游 OpenIDEA 源码改造的内嵌代码工作台。编辑器、标签页、目录树、文件与文本搜索、终端停靠、会话面板、明暗主题和快捷键都运行在同一个渲染层内，不再需要启动本地 code-server 进程或加载 iframe。当前改动已在隔离工作区 `feat-tcode-openidea-integration` 完成验证并准备本地提交，未推送、未打包，也未改动 `/Applications/Tavro.app`。

## 上游源码、提交与许可证

本次复用的是 [l0ng-ai/openidea](https://github.com/l0ng-ai/openidea) 提交 `f8e74a247bd29f74810b8e9efe436a04b23ab167`，上游根许可证为 Apache License 2.0（Copyright 2026 OpenIDEA contributors），不包含 AGPL/GPL 片段。导入文件全部位于 `src/renderer/src/vendor/openidea/`：

- `LICENSE`、`NOTICE`、`THIRD_PARTY_LICENSES.md` 从上游原样保留，并在 `NOTICE` 末尾追加了 Tavro 修改说明。
- 被修改的源文件顶部统一带有 `OpenIDEA (Apache-2.0), modified for Tavro` 标注，包括 CodeMirror 设置与扩展、标签页状态机、重名标签提示、目录树与模糊匹配、空编辑器引导。
- 新增的 CodeMirror 运行依赖（`@codemirror/autocomplete`、`commands`、`language`、`language-data`、`search`、`state`、`view`、`@lezer/highlight`）均为 MIT 许可，版本已固定在 `package.json` 与 `pnpm-lock.yaml`。
- 来源、修改范围、许可证路径已登记到 `docs/source-provenance.md` 的“2026-12-15 OpenIDEA 源码替代 TCode 模式”一节。

## 集成架构与主要改动

新的 TCode 工作台由 `src/renderer/src/components/code-mode/` 下的模块组成。`CodeModeHost` 负责顶栏、左侧工具条、目录树、编辑器区与右侧会话面板布局，`OpenIdeaEditor` 直接挂载 CodeMirror 编辑器并跟随 Tavro 主题变量和字体缩放，`EditorTabs` 使用 OpenIDEA 的标签页模型实现预览标签、固定标签和脏状态，`ProjectTools` 复用 OpenIDEA 的树模型并接入 Tavro 的文件读写与搜索协议，`useCodeActions` 统一处理快捷键、保存、关闭确认、还原与终端创建。

文件读写、外部变更监听、磁盘冲突保护和未保存关闭守卫复用了现有的 `workbench-protocol`、`runtime-file-*` 与窗口关闭协调逻辑，因此本地、远程主机和文件夹工作区的路径校验与读写行为保持一致。布局恢复按主机、工作树与根目录分开存储在 `localStorage`，会恢复展开目录、固定标签、回退恢复限制和侧栏比例，并对路径越界与异常数值做校验。

与此同时完成了旧方案的清理：删除 `src/code-workbench/` 独立子包、`config/build-plugins/code-workbench-assets.ts`、旧渲染层 iframe 桥接与主题文件、`CodeThemeControls` 以及旧 code-server 会话测试；移除 `electron.vite.config.ts` 中的资源插件和 `package.json` 中的 `setup:code-workbench`；更新品牌检查脚本和迁移来源清单中的失效路径。主进程旧 code-server 后端暂时保留，但渲染层已不再启动或连接它，避免本次改动扩大到主进程模块删除。

调试与打磨中修复了以下问题：

- 编辑器文档状态独立拆分为 `openidea-document-state.ts`，保留 CRLF/LF 行尾、缩进探测、语言加载、选区与滚动位置恢复，并让 `openidea-documents.ts` 满足源码行数约束。
- 并发保存、保存期间继续输入、磁盘外部修改刷新、保存冲突保留草稿与还原文件的逻辑由 `openidea-documents.test.ts` 覆盖；布局持久化与异常兜底由 `openidea-layout.test.ts` 覆盖。
- 目录树改用仓库已有的 `VirtualizedList` 实现虚拟滚动，移除对 `@tanstack/react-virtual` 的直接调用以通过 React Compiler 兼容检查，并在键盘导航时自动滚动到选中行。
- 编辑器状态栏的语言、行尾和 UTF-8 标签接入中英文 i18n，清除旧 TCode 主题与恢复提示的无效文案键，并统一 `SidebarModeSlider` 的默认文案与 en.json。
- 修复类型断言 lint、旧迁移清单缺失文件、旧资源引用和 `check:changed` 暴露的本地化与 React Compiler 问题。

## 验证结果

类型检查、格式、lint、单元测试和无头端到端测试均通过。由于本机 pnpm 12.18.0 的原生启动包装脚本缺少 shebang，直接执行 `pnpm` 会报 ENOEXEC，相关检查改用仓库脚本的 Node 直接入口或在端到端 setup 中临时修正调用路径。

- `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json --project=config/tsconfig.tc.web.json --checkers=4`：通过，退出码 0。
- `node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/renderer/src/components/code-mode src/shared/code-workbench`：6 个测试文件、10 个用例全部通过，覆盖文档所有权、并发保存、冲突保留、布局持久化和会话归属。
- `npx oxlint --deny-warnings`（改动与新增源码文件及 vendor/openidea）：0 warning、0 error。
- `npx oxfmt --check`（全部改动与新增的 ts/tsx/json/css 文件）：通过。
- `node config/scripts/localization/source-extraction/audit-localization-coverage.mjs --check`：新增的 `OpenIdeaEditor` 状态栏文案不再出现在未本地化候选里；剩余失败项都在与本次无关的既有文件中。
- `node config/scripts/static-analysis/ratchets/react-compiler/check-react-compiler-compat-ratchet.mjs`：`Tree.tsx` 的 React Compiler bailout 已消除；剩余失败来自既有基线及无关文件。
- 使用 `VITE_EXPOSE_STORE=true node_modules/.bin/electron-vite build --mode e2e` 重新构建后，以 `TAVRO_BACKGROUND_LAUNCH=1 SKIP_BUILD=1` 运行 `tests/e2e/golden-journeys/golden-code-workbench.spec.ts`（electron-headless，单 worker）；1 个用例通过。测试覆盖进入 TCode、打开工作区与文件、展开目录、浅色/深色主题切换、快速打开、未保存标记与切回保留、保存、外部修改自动刷新、全文搜索跳转与选中、保存冲突与还原、新建终端并停靠显示以及渲染层无 pageerror。测试结束后已确认本次启动的 Electron 与 Playwright 进程全部退出；同时发现的其他工作区 fixture 进程未作处理。

截图证据保存在 `docs/reports/assets/2026-12-15-tcode-openidea-integration/`：

![浅色主题下的 TCode 工作台](assets/2026-12-15-tcode-openidea-integration/openidea-light.png)

![深色主题下的 TCode 工作台](assets/2026-12-15-tcode-openidea-integration/openidea-dark.png)

![全文搜索结果与编辑器高亮](assets/2026-12-15-tcode-openidea-integration/openidea-search.png)

![会话面板内新建并停靠的终端](assets/2026-12-15-tcode-openidea-integration/terminal.png)

## 已知基线问题

`node config/scripts/preflight/changed-checks/check-changed.mjs --maxWorkers=2 --timeout=10` 在相对 main 的全量 6074 个改动文件上报告 21/54 项失败，其中多数属于本分支之前已有的 Rust、本地化基线和主进程导入边界问题；与本次 TCode 改动相关的四类问题（格式、gutterDrag 类型断言、OpenIDEA 状态栏未本地化文案、`Tree.tsx` React Compiler bailout）均已修复并单独复验通过。具体残留项包括 28 个既有文档/脚本的格式问题、无关主进程文件的 blocking/sync 基线、跨分支的本地化目录缺口、`import boundaries` 中 4 条既有主进程基线，以及 `check-product-brand.mjs` 第 12 行的既有断言失败；这些均不在本次修改范围内。

## 提交范围

本次变更将作为一个本地提交落在隔离分支上，包含 OpenIDEA vendor 目录、新的 code-mode 模块与测试、主题与 i18n 调整、旧 code-workbench 清理、配置与来源登记、e2e 用例更新以及本报告和截图。`.build/` 中的上游临时克隆未纳入提交并会在提交前移除，提交后工作区保持干净。
