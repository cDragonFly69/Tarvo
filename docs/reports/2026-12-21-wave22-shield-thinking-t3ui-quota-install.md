# 第二十二批 Shield、思考过程、聊天排版与额度交互交付报告

日期：2026-12-21
范围：四个已审查分支合入、聊天更新日志、静态门禁、四视图真实渲染、签名 arm64 打包、原子安装与隔离启动
结论：四个功能分支已按指定顺序合入，更新日志、定向验证、构建后四视图冒烟和签名安装均已完成；安装后的应用可启动，用户原有 Tavro 主进程未被触碰。

## 1. 一句话结论

本轮四项功能已经合入并安装到本机，聊天排版、文件链接、额度交互、重复思考过程合并和本地保护能力都在新包中。构建前后四个真实组件视图均通过渲染检查，安装包通过签名和内容校验。隔离启动存活十秒后已优雅退出，独立 daemon 也已清理。

## 2. 做完了什么

**聊天正文更清楚。** 文件引用使用彩色小图标和可点击文件名，正文行距、滚动回底按钮、输入框圆角和侧边栏配色一起调整，代码片段仍能和文件引用区分。实现位于 `src/renderer/src/components/native-chat/markdown/`、`src/renderer/src/assets/main.css` 和相关聊天组件。

**额度查看更顺手。** 左下角额度标记支持悬停速览 5 小时与每周额度、固定速览和展开账号切换面板，保留了原有额度微胶囊。实现位于 `src/renderer/src/components/sidebar/chrome/SidebarAccountSwitcher.tsx`、`SidebarAccountSummaryCard.tsx` 和额度固定状态文件。

**本地保护底座已加入。** 文件与网络隔离、多个节点账号绑定、异常出口拦截和断网熔断由保护内核统一管理，危险状态会阻止继续启动。实现位于 `src/main/security/shield/` 及受保护网络与进程启动入口。

**思考过程更紧凑。** 连续结束的思考过程会合成单行，同时保留段数、首句摘要和按顺序展开查看能力。实现位于 `src/renderer/src/components/native-chat/tools/runs/` 和 reasoning 行组件。

**更新日志已补齐。** 新记录只保留“新增功能”和“问题修复”两组，用普通用户能直接理解的文字说明本轮变化。记录位于 `src/renderer/src/data/local-changelog.ts`。

## 3. 没做完什么

**没有做图形窗口逐项人工点击。** 四视图使用真实组件渲染测试完成，测试夹具会输出模拟 RPC 和模型目录错误日志，但断言全部通过；本轮没有另做可见窗口操作录像。若需要人工观感验收，请在新包启动后自行查看四个入口。

**没有公证发布。** 本地开发证书可以完成签名校验，但没有 Apple 公证凭据。因此本包适合本机验证，不能直接当作公证发行包；需要发行时请提供对应的 Developer ID 和公证配置。

**没有执行 git push。** 合入、源码更新日志、报告和证据只保留在当前本地分支，远端分支没有被修改。

## 4. 证据

### 合入与门禁

四个分支按指定顺序使用 `--no-ff` 合入，语言包冲突已保留双方新增内容。Node 与 Web 类型检查、变更文件 lint 和格式检查均退出 0；定向测试 10 个文件共 70 项通过，构建前后四视图各 4/4 通过。测试证据属于代码和真实组件渲染验证，不替代真实账号联网调用。

- [合入摘要](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/merge-summary.txt)
- [Node 类型检查](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/tc-node.txt)
- [Web 类型检查](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/tc-web.txt)
- [lint](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/oxlint.txt)
- [格式检查](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/oxfmt-check.txt)
- [定向测试](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/tests-targeted.txt)
- [构建前冒烟](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/smoke-pre.txt)
- [构建后冒烟](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/smoke-post.txt)

### 构建与安装

最终构建版本为 `1.4.217-local.1797864467455.9edbbe4df2fd`。构建目录和安装目录均通过 `codesign --verify --deep --strict`；主程序、Rust 运行时和 Electron Framework 均为 arm64。Rust 能力为 109/109，三目标模板、`mysql2`、`pg` 和云端地址均通过检查。

`app.asar` SHA-256 为 `d908f4bcaa671e82f7157d548fd424167e0192a7dd42216e4eed6441555e53f4`，安装后保持一致。包内确认了额度账号切换、额度速览、更新日志和云端配置标记；压缩后的构建产物不会保留所有源文件文字，因此包内标记用于证明关键功能块存在，不能替代运行时行为验证。

- [包内校验](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/package-verification.txt)
- [包内标记](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/asar-markers.txt)
- [完整构建日志](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/build-mac-full.txt)
- [镜像重试日志](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/build-mac-mirror-retry.txt)

原子安装先把新包复制到 `/Applications/.Tavro.app.staging-wave22`，验签并核对归档哈希，再通过重命名替换 `/Applications/Tavro.app`。隔离 profile 启动存活十秒后 TERM 退出，派生 terminal daemon 定向清理，临时 profile 已删除；用户原有主进程 PID `77958` 前后保持不变。

- [安装和隔离启动记录](assets/2026-12-21-wave22-shield-thinking-t3ui-quota-install/install.txt)

## 5. 怎么自己复核

在 macOS arm64、Node 24 环境下，从仓库根目录执行以下命令可以复核安装包的关键状态。命令只读取已安装应用，不会启动或关闭用户正在运行的主进程。

```sh
APP=/Applications/Tavro.app
codesign --verify --deep --strict "$APP"
file "$APP/Contents/MacOS/Tavro" "$APP/Contents/MacOS/tavro-rust"
"$APP/Contents/MacOS/tavro-rust" capabilities
node config/scripts/tavrod-distribution/template/verify-packaged-tavrod-template.cjs
shasum -a 256 "$APP/Contents/Resources/app.asar"
```

要复跑四视图组件冒烟，请使用项目 Node 24 和仓库内测试入口：

```sh
export PATH="/Users/dragonfly/codeproject/Tavro/.dravion/orca-toolchain/node_modules/node/bin:$PATH"
node config/scripts/test-runtime/execution-policy/run-vitest.mjs run \
  --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx \
  --maxWorkers=2 --reporter=verbose
```

## 6. 参考

- 阶段完成记录：`docs/milestones/OT-desktop.md`
- Shield 分支报告：`docs/reports/2026-12-21-tavro-shield-hard-kernel.md`
- 思考过程合并报告：`docs/reports/2026-12-21-merge-consecutive-thinking-rows.md`
- 正文排版与文件链接报告：`docs/reports/2026-12-21-t3code-typography-file-links-and-palette.md`
- 额度三层交互报告：`docs/reports/2026-12-21-quota-three-tier-progressive-interaction.md`
- 本地更新日志：`src/renderer/src/data/local-changelog.ts`
- 交付规范：`docs/reporting.md`

本轮提交保留在 `cDragonFly69/rust-all-fixes-and-perf-integration`，未执行 `git push`。
