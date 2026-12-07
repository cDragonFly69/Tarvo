# Rust 后端合并与桌面端联合打包推送报告

## 一句话结论

已完成。知识库与用量统计的 Rust 原生后端已与近期会话模型路由、账号额度摘要及左侧栏检查更新改动合并，本机 Apple Silicon 应用包、磁盘镜像与压缩包均已构建并完成证书签名，全部代码已推送至远端仓库；因当前正在运行的桌面客户端承载着本次对话会话，尚未直接强制退出并覆盖已安装应用，退出客户端后执行一条复制命令即可切换至新版。

## 做完了什么

本次交付将独立开发的 Rust 运行时与主仓库桌面端近期改动合为同一版本完成构建、校验与远端推送，避免前后端分批发布产生状态不一致。

- 知识库与用量聚合切换为内嵌 Rust 二进制：将知识库存储检索与多供应商用量日志流式聚合统一接入随包签名的原生程序，主仓库源码位于 `native/tavro-rust/`，桌面主进程通过 `src/main/tavro-tools/knowledge/rust-knowledge-runtime.ts` 与 `src/main/usage/rollups/rust-usage-aggregation.ts` 调用，构建脚本 `config/scripts/native-build/build-rust-runtime.mjs` 已接入桌面打包流程。
- 会话模型路由、实时账号额度与左侧栏更新体验一并入包：包含 CC Switch 下 Gemini 供应商识别与协议转换、模型选择器底部当前账号实时剩余额度与重置倒计时展示、左侧栏检查更新状态反馈，以及侧栏会话草稿状态读取修复，相关实现位于 `src/main/cc-switch/`、`src/renderer/src/components/native-chat/session/options/controls/`、`src/main/updater/` 与 `src/renderer/src/components/sidebar/workspace-card/activity/use-compact-agent-draft-state.ts`。
- 清理历史重命名残留并修正本地打包架构选择：移除重命名后遗留且未被任何模块引用的旧目录 `src/main/dravion-tools/`、`src/renderer/src/components/dravion-tools/`、`src/shared/dravion-tools/` 与 `src/preload/api/dravion-tools-bridge.ts`，并在 `config/electron-builder.config.cjs` 中将非正式发布渠道的本地 macOS 构建默认设为当前主机架构，使本机与单架构打包脚本直接以退出码 `0` 产出完整安装包。

## 没做完什么

本轮有一项本机安装替换动作刻意留待当前会话结束后由用户执行，原因与后续步骤如下。

- 未在会话运行期间直接退出并覆盖 `/Applications/Tavro.app`：当前进程号为 `13268` 的已安装桌面客户端正在承载本次对话代理进程，若在运行期间请求退出会直接中断代码推送与报告输出，若不退出直接原地替换签名包则会触发 macOS `amfid` 子进程签名哈希不匹配崩溃；退出当前 Tavro 客户端后，按下方复核命令执行一次 `ditto` 即可完成本地替换。

## 证据

静态检查、Rust 工作区测试、Node 集成测试以及针对最终签名包内二进制的实测均已通过，打包回执与哈希记录保存在 [package-verification.json](assets/2026-12-08-rust-refactor-mac-package-release/package-verification.json)。

- 类型与代码规范门禁：`pnpm run typecheck` 全量 3 个 TypeScript 工程零错误通过；本次变更涉及的 177 个代码文件与 141 个文档配置文件通过 `oxfmt`、`oxlint`、`ast-grep` 与 `pre-commit` 钩子检查，18 个变更单元测试文件共 61 项用例全部通过。
- Rust 工作区与打包内嵌二进制实测：`native/tavro-rust` 下 `cargo test --workspace --locked` 共 22 项测试全部通过；将 `TAVRO_RUST_RUNTIME_PATH` 指向打包签名后的 `dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust` 运行 `src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts` 与 `src/main/usage/rollups/rust-usage-aggregation.test.ts`，3 项跨进程读写与流式聚合集成测试在 276 毫秒内全部通过。这证明打包签名后的 Rust 二进制可由主进程正常拉起并完成知识库 JSON-RPC 持久化与用量聚合，不代表已覆盖真实 GUI 窗口手动点击。
- 签名安装包产物核验（随 `dist/` 构建目录保留，关键指纹已写入上述 JSON 回执）：构建版本号为 `1.4.215-local.1796660943394.c3971f8c800a`，使用证书 `Apple Development: 8615085084938 (AMS33SRKPH)`（Team ID `GLW4LC32UW`，`CDHash` 为 `6d71ea63dd905cccdbfd687433ece0f77570816e`），`codesign --verify --deep --strict` 深度严格校验通过。

| 产物路径                                                            | 大小             | SHA-256                                                            |
| ------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------ |
| `dist/mac-arm64/Tavro.app/Contents/Resources/app.asar`              | 11,144,444 字节  | `9ab529ec27499961489aaafa0485a7cd87c61d7576d45f33d760a56e0f1ec9d3` |
| `dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust`                | 8,771,808 字节   | `aa5b602689e3120c26d304234185c1dd6f31fdab6b2d063f63f9ca7e83509c53` |
| `dist/Tavro-macos-arm64.dmg`                                        | 526,111,335 字节 | `52bcc66fb09377d81ce068874fb45c5b5410c28c00bcee3694a5bcbcb95163ad` |
| `dist/Tavro-1.4.215-local.1796660943394.c3971f8c800a-arm64-mac.zip` | 534,454,390 字节 | `400270cdda357339a7f8f83441d2f5fd4cf1459551230388dfbc4abf9b293c19` |

## 用户怎么自己复核

在仓库根目录 `/Users/dragonfly/codeproject/Tavro` 执行以下命令，可只读复核刚生成的签名包版本、签名完整性以及内嵌 `tavro-rust` 指纹。

```bash
cd /Users/dragonfly/codeproject/Tavro
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' dist/mac-arm64/Tavro.app/Contents/Info.plist
/usr/bin/codesign --verify --deep --strict dist/mac-arm64/Tavro.app
shasum -a 256 dist/mac-arm64/Tavro.app/Contents/Resources/app.asar dist/mac-arm64/Tavro.app/Contents/MacOS/tavro-rust
```

确认无误后，正常退出当前打开的 Tavro 客户端，再在外部终端执行以下命令即可将新版覆盖安装到 `/Applications/Tavro.app` 并重新启动。

```bash
rm -rf /Applications/Tavro.app && ditto /Users/dragonfly/codeproject/Tavro/dist/mac-arm64/Tavro.app /Applications/Tavro.app && open -a /Applications/Tavro.app
```

## 参考

阶段与专项记录见 [RUST-01](../milestones/RUST-01.md)、[RUST-02](../milestones/RUST-02.md)、[OT-desktop](../milestones/OT-desktop.md) 以及 [Rust 后端切入报告](2026-12-07-rust-backend-cutover.md)。

核心源码位于 `native/tavro-rust/`、`config/scripts/native-build/build-rust-runtime.mjs`、`config/rust-runtime-resources.cjs`、`config/electron-builder.config.cjs`、`src/main/rust-runtime/rust-runtime-path.ts`、`src/main/tavro-tools/knowledge/rust-knowledge-runtime.ts` 与 `src/main/usage/rollups/rust-usage-aggregation.ts`。
