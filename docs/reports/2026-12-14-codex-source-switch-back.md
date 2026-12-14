# Codex API 源切回订阅账号与官方源修复

本轮在 `fix-sidebar-selection-layout` 工作区（基线提交 `a644ca6f7`）修复了 Codex 会话从 API 供应商切回订阅账号或 `OpenAI Official` 时无法切换的问题，同时保留原有的思考等级滑动器与弹窗布局。

## 根因与改动

点击切换兼容来源时，旧逻辑发现订阅账号的初始模型列表为空或官方源未包含当前模型，便调用了只接受 API 密钥供应商的 `ccSwitch.models` 接口，导致请求在保存路由前被拒绝。此外，Rust 的有效路由解析器仍使用旧前缀 `sub-` 读取订阅账号编号，与当前 `account:` 前缀不一致，且在切回 API 或目录待加载时会误沿用上一个登录账号。

- [model-source-selection.ts](../../src/renderer/src/components/native-chat/session/options/controls/model-source-selection.ts)：对订阅账号和官方源跳过 API 目录查询；当目标源未显式限定模型且当前模型与客户端品牌一致时保留当前模型并直接切换，否则返回失败并交由外层打开目标源模型列表供选择。
- [use-native-chat-model-browser.ts](../../src/renderer/src/components/native-chat/session/options/controls/use-native-chat-model-browser.ts)：在复用当前客户端兼容来源前校验 `requested.app === currentClient`，避免跨客户端误匹配。
- [session_effective_route.rs](../../native/tavro-rust/crates/tavro-usage/src/session_effective_route.rs)：将订阅账号前缀统一为 `account:` 并兼容旧前缀 `sub-`，为 API 供应商和待加载显式路由清除旧的原生登录账号归属。

## 验证与证据

修复前新增的两条回归测试均稳定复现失败；应用修复并重新构建 `tavro-rust` 二进制后，相关测试、静态检查与组件交互验证均已通过。

- Rust 与后端测试：`pnpm run build:rust-runtime` 重新编译 `darwin-arm64/tavro-rust` 成功；`cc-switch-provider.test.ts`、`cc-switch-subscription.test.ts`、`cc-switch-session-change.test.ts`、`session-effective-route-rust.test.ts` 与 `use-model-provider-sync.test.ts` 共 5 组 30 项全部通过。
- 变更门禁：`pnpm check:changed --base=HEAD` 中的 `format`、`oxlint`、`typecheck`（node/web/cli/bot-evals）、`changed-code quality` 与单元测试全部通过；门禁其余 12 项失败均属于本分支既有历史文件的基线项，与本次改动无关。
- 交互界面验证：在深色 780 像素宽组件预览中模拟从 API 供应商（`Fixture API`）依次点击切换到订阅账号（`codex-sub@example.test`）、`OpenAI Official`、切回 `Fixture API` 再切回订阅账号，全程未触发非 API 源的 `ccSwitch.models` 调用，底部按钮与提供商选择器同步更新并保留原思考等级与模型。

![从 API 源往返切换回 Codex 订阅账号后的界面状态](assets/2026-12-14-codex-source-switch-back/native-chat__session__options__controls__NativeChatSessionOptionPickers--routedOfficialRoundtrip.dark.png)

## 本地打包与覆盖安装

在提交 `7ae3a6000cbb` 上执行 `pnpm run build:mac` 生成 Apple Silicon 本地开发签名包 `1.4.217-local.1797257092758.7ae3a6000cbb`（签名身份 `Apple Development: 8615085084938 (AMS33SRKPH)`，与旧版一致），并通过同卷暂存原子替换覆盖安装至 `/Applications/Tavro.app`，临时目录已自动清理。

- 深度签名校验：`codesign --verify --deep --strict --verbose=1 /Applications/Tavro.app` 通过。
- 安装包内 Rust 校验：对 `/Applications/Tavro.app/Contents/MacOS/tavro-rust` 运行 [verify-route.py](assets/2026-12-14-codex-source-switch-back/verify-route.py) 与 [check.py](assets/2026-12-14-antigravity-source/check.py)，Codex 三项（`account:second`、`account:system`、API 源）与 Antigravity 三项路由检查全部通过。
