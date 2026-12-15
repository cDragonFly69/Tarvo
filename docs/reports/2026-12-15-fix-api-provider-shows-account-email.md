# BUG-025 Codex API 会话误显示官方邮箱

## 一句话结论

Codex 会话的模型副标题和侧栏现在按当前会话显示提供商或登录身份。API 会话显示 `xsj-1000` 等提供商名称，官方账号继续显示邮箱或名称。

## 排查与修复

**会话绑定。** [持久化记录](../../src/shared/agent-session/lifecycle/agent-session-record.ts)保存 `ccSwitch.route.providerId`、端点标识和官方来源标记。模型与思考等级保存在路由和会话选项里。账号 ID、鉴权类型和邮箱按运行目录或下次启动目录解析，未新增凭据或邮箱落盘。

**根因。** [Codex 启动](../../src/main/codex/structured/launch/codex-structured-launch-resolution.ts)和 [IPC](../../src/main/cc-switch/cc-switch-ipc.ts) 已对显式 API 绑定跳过官方账号选择。无显式路由时，两个目录可同时有当前项，Rust 忽略了原生 `api-key`，优先返回当前订阅。渲染层还能沿用另一条路由的标签，侧栏则可能选中全局订阅。

**修复。** [Rust 解析器](../../native/tavro-rust/crates/tavro-usage/src/session_effective_route.rs)优先使用显式路由，原生会话按鉴权类型和运行账号 ID 选来源。[主进程](../../src/main/cc-switch/cc-switch-effective-route.ts)下发来源鉴权信息。[输入框和来源列表](../../src/renderer/src/components/native-chat/session/options/controls/provider-auth-mode.ts)仅接收匹配的标签。模型标题、提示和无障碍名称使用同一结果，聊天标题没有另一套邮箱判定。

**侧栏。** [当前会话订阅](../../src/renderer/src/components/status-bar/usage/use-active-session-quota-accounts.ts)接收已确认的选择并忽略过期请求。API 卡片不借用订阅额度，实际账号仍保留在切换列表里。提供商目录缺失时不猜邮箱或提供商名称。

## 验证证据

用同一组模拟身份调用[真实 Rust 二进制](../../src/main/rate-limits/session-effective-route-rust.test.ts)，修复前新增用例失败，原有 5 项通过。修复后定向 Vitest 共 8 个文件、38 项通过，Rust 单测 3 项通过。Web 和 Node 类型检查通过。

| 场景                                                                                                                     | 修复后结果                                                    |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| 原生 API key 与托管账号均为当前项                                                                                        | 原先返回 `owner@example.test`，现在返回 `xsj-1000`，无账号 ID |
| 原生官方登录，仅 API 目录已到达                                                                                          | 仍显示 `owner@example.test`                                   |
| [首帧未打开弹窗](../../src/renderer/src/components/native-chat/session/options/controls/use-model-provider-sync.test.ts) | API 和订阅分别显示各自的来源标签                              |
| [侧栏额度](../../src/renderer/src/components/status-bar/usage/session-quota-accounts.test.ts)                            | API 无订阅窗口，原账号保留自己的读数                          |

改动文件的 `npx oxfmt --check`（22 个文件）和 `rustfmt --check` 通过，`npx oxlint` 检查 19 个文件，0 条警告、0 个错误。

`timeout 900 pnpm check:changed --base=HEAD` 以 `e992b8b500` 为基线，42 项中 26 项通过，包括类型检查、关联单测和改动代码质量。其余 16 项涉及阻塞调用、焦点与布局、路径、计时器、翻译、工作区读取、React 编译及导入边界。复查失败输出，未列出本次修改的文件。

本次验证使用合成身份和渲染钩子，未登录真实账号、启动 Electron 或打包安装。未用用户现场数据判定其会话具体经过哪条路径。

## 本地复核

在已安装依赖的仓库根目录使用 Node 24、pnpm 12.18.0、Rust 工具链和 `timeout`。先构建测试所需的工作区包与 Rust 可执行文件。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 npm run tc:node
timeout 900 npm run tc:web
timeout 900 npm run build:rust-runtime
timeout 900 cargo test --manifest-path native/tavro-rust/Cargo.toml --locked -p tavro-usage session_effective_route --no-run
timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --locked -p tavro-usage session_effective_route
controls=src/renderer/src/components/native-chat/session/options/controls
timeout 60 npx vitest run --config config/vitest.config.ts --maxWorkers=2 \
  src/main/rate-limits/session-effective-route-rust.test.ts \
  src/main/rate-limits/rust-account-projection.test.ts \
  src/main/cc-switch/cc-switch-native-account.test.ts \
  src/main/codex-accounts/credentials/codex-account-identity-auth-mode.test.ts \
  "$controls/provider-auth-mode.test.ts" "$controls/provider-field-quota-summary.test.ts" \
  "$controls/use-model-provider-sync.test.ts" \
  src/renderer/src/components/status-bar/usage/session-quota-accounts.test.ts
```

## 参考

本次修复属于 [OT 完成记录](../milestones/OT-desktop.md#codex-provider-label-20261215)。[Bug 清单](../bug-checklist.md)的 BUG-016、BUG-023 和 BUG-025 共同约束首帧、官方登录与 API 来源显示。
