# RUST-03 域 10（桌面与发布）拆分设计与 10.1 验收报告

日期：2026-12-14  
分支：`cDragonFly69/rust-101-desktop-split`（基于 `cDragonFly69/rust-batch3-wrapup` 切出）  
范围：域 10 全量盘点与子阶段拆分设计（10.1–10.4），以及域 10.1（窗口状态边界与更新清单/版本策略核心）Rust 迁移与真实二进制回归验收。

## 1. 域 10 源码盘点与宿主边界判定

域 10 涵盖主进程 10 个桌面集成、浏览器、工作台与发布更新目录，共计 1,048 个源码文件。基于 `docs/milestones/RUST-03.md` 的约束——桌面宿主选型必须以浏览器、Code Workbench、PTY 和现有交互完整兼容为前提，不得通过删除功能满足迁移进度——我们将所有模块划分为**必须保留在 Electron/Chromium 原生壳层**的交互/系统调用层与**可安全迁入 Rust**的确定性状态/规则/解析/校验核心。

| 目录 | 文件数 | 保留在 TS/Electron 原生壳层 | 可迁入 Rust 的确定性核心 |
| --- | ---: | --- | --- |
| `src/main/window/` | 96 | `BrowserWindow` 创建、macOS 交通灯/毛玻璃材质、`webContents` 生命周期、拖放 IPC、渲染进程崩溃恢复重载 | 多显示器工作区重叠判定、窗口几何钳位、最小尺寸兜底、持久化窗口状态解析与落盘校验（`window-bounds-validation`） |
| `src/main/menu/` | 8 | Electron `Menu.buildFromTemplate`、macOS 死键/AppKit 菜单绑定与本地快捷键分发 | 菜单项可见性/禁用态规则矩阵与快捷键冲突检测 |
| `src/main/tray/` | 3 | Electron `Tray` 图标句柄、原生上下文菜单与点击激活 | 托盘徽章计数与注意力状态归约规则 |
| `src/main/notifications/` | 9 | Electron `Notification`、macOS/Windows 焦点与勿扰状态原生桥接 | 通知去重注册表、静默时段与高优人工介入（`needs_you`）直通判定 |
| `src/main/windows/` | 17 | ConPTY 原生加载、Windows Job Object / 注册表 / ACL / UAC 提权重启句柄 | Windows 命令行参数恢复健康度评估、进程身份行解析与路径标准化 |
| `src/main/windows-dpapi/` | 2 | Chromium Local State DPAPI `CryptUnprotectData` 原生解封 | DPAPI 密文信封头部解析、密钥版本校验与失败分类 |
| `src/main/browser/` | 804 | Chromium `WebContentsView` / `webview` 生命周期、CDP 传输、截屏/输入注入、`agent-browser` 宿主进程 | 导航白名单/权限策略判定、URL/Cookie 路由匹配、快照增量裁剪与文本预算 |
| `src/main/browser-passwords/` | 18 | Electron `safeStorage` / 密码保存原生提示框与 guest 注入桥接 | CSV/Chromium 密码导入解析与合并去重、Origin 规范化、存储格式校验与保存决策 |
| `src/main/code-workbench/` | 24 | `code-server` 子进程生命周期、内置终端/扩展宿主 IPC 与主题/焦点同步 | 扩展清单校验、Origin/Auth Token 签发与校验策略、端口/工作区绑定校验 |
| `src/main/updater/` | 70 | `electron-updater`（`autoUpdater`）真实下载流、macOS ShipIt/Squirrel 调度、Windows 安装目录切换与退出安装执行 | SemVer 比较与通道识别、Team/Emergency/Delay 发布策略、YAML 更新清单解析、SHA-512 摘要匹配与文件哈希校验、检查动作状态机 |

## 2. 域 10 子阶段拆分方案（10.1–10.4）

为保证零 UI 回退与可独立验证，域 10 拆分为四个渐进子阶段，宿主统一保留 Electron 原生壳层：

1. **域 10.1：窗口状态边界与更新清单/版本策略核心（本阶段已完成）**  
   在 `native/tavro-rust/crates/tavro-desktop` 中落地无 UI 耦合的确定性核心，覆盖多显示器工作区重叠校验与几何钳位、持久化窗口边界防缩水拦截、SemVer/通道识别、团队与紧急更新策略、发布延迟窗口、YAML 清单解析与 SHA-512 摘要验证，并通过 `@tavro/process-host` 同步桥接接入 `src/main/window/` 与 `src/main/updater/`。
2. **域 10.2：系统集成规则、通知/托盘状态与 Windows/DPAPI 元数据**  
   迁入菜单/托盘状态归约、通知去重与焦点屏蔽策略（保持 `needs_you` 高优直通语义，符合 `BUG-004`/`BUG-017`）、Windows 进程身份行解析、命令行恢复健康检查及 DPAPI 密文信封元数据校验；原生 `Tray`、`Menu`、`Notification`、`CryptUnprotectData` 与 Job Object 调用保留在 Electron/原生 addon。
3. **域 10.3：浏览器与 Code Workbench 安全边界、导航与密码存储策略**  
   迁入浏览器导航/权限拦截策略、`agent-browser` 文本预算与协议参数规范化、密码保险库 Origin 匹配与 CSV/Chromium 导入合并去重、`code-server` Origin/Token 校验与扩展清单验证；Chromium `WebContentsView`、CDP 会话及 `code-server` 进程管理保留在 TS 宿主。
4. **域 10.4：自动更新下载校验闭环与三平台安装包打包验收**  
   打通 `electron-updater` 下载完成后的 Rust 侧清单签名/SHA-512 复验、Linux 包恢复与 macOS/Windows 安装前预检，完成 macOS（arm64/x64）、Windows（NSIS/ConPTY）与 Linux（AppImage/deb）三平台打包产物、真实安装包升级与全应用进程树基线验收。

## 3. 域 10.1 实现详情与防回归核对

### 3.1 Rust 核心与 CLI 能力

在 `native/tavro-rust/crates/tavro-desktop/` 新增独立 crate（仅复用 workspace 中已有的 `serde`、`serde_json`、`serde_yaml`、`sha2`，零新增外部重型依赖风险）：

- `window_bounds.rs`：实现 `rect_has_visible_area_on_any_display`（防止拔掉外接显示器或 1px 边缘残留导致标题栏不可达）、`clamp_rect_to_display`（按最大重叠面积选取目标显示器并钳位尺寸与坐标）、`validate_persisted_window_bounds`（拒绝退出阶段触发的近最小尺寸回写）、`resolve_window_bounds`（统一启动边界解析与主显示器/1200x800 兜底）。
- `updater_policy.rs`：实现完全对齐 JS `semver` 与 `app-version.ts`（含超出 `Number.MAX_SAFE_INTEGER` 的数字 prerelease 标识符精确比较）的 `compare_versions`、`get_version_channel`（带日历合法性往返校验的时间戳通道解析）、`is_channel_supported_on_platform`、`requires_manual_dev_channel_install`、`apply_emergency_update_floor`、`release_selection_policy`、`apply_release_delay` 与失败类型分类。
- `updater_manifest.rs`：实现 `parse_update_manifest`（基于 `serde_yaml` 解析 `latest*.yml` 提取版本与资产列表）、`resolve_expected_sha512`（URL 解码路径匹配 basename，拒绝冲突摘要与非 64 字节 base64 摘要）、`verify_file_sha512_base64`（流式 SHA-512 校验）与 `decide_update_check_action`。
- `tavro-cli` 接入：`main.rs` 新增 `desktop-window-bounds` 与 `desktop-updater-policy` NDJSON 子命令，并在 `capabilities` 中注册 `desktop.window-bounds`、`desktop.updater-policy`、`desktop.updater-manifest`。

### 3.2 TS 宿主桥接与显式失败保障

- `src/main/window/presentation/rust-window-bounds-client.ts`、`src/main/updater/rust-updater-policy-client.ts` 与 `src/main/updater/rust-updater-manifest-client.ts` 统一通过 `@tavro/process-host` 的 `runProcessSync` 调用 `tavro-rust` 二进制。
- 当二进制缺失、启动失败、超时、非零退出或返回非法 JSON 时，直接抛出 `WindowBoundsRustUnavailableError` 或 `UpdaterPolicyRustUnavailableError`，严禁静默降级回旧 TS 实现。
- `src/main/window/presentation/window-bounds-validation.ts`、`src/main/window/main-window/main-window-state-lifecycle.ts`、`src/main/updater/releases/updater-fallback.ts`、`src/main/updater/releases/updater-release-policy.ts`、`src/main/updater/releases/updater-release-delay.ts` 与 `src/main/updater/releases/updater-release-readiness.ts` 已切换为调用上述 Rust 桥接。

## 4. 门禁验证结果

所有 6 道门禁均已在最终代码状态下全量通过：

1. `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过（零告警）。
2. `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全量通过（其中 `tavro-desktop` 9/9 单元测试全部通过）。
3. `node config/scripts/native-build/build-rust-runtime.mjs`：成功构建 release `tavro-rust`（`native/tavro-rust/.build/darwin-arm64/tavro-rust`），`capabilities` 已就绪并注册 `desktop.window-bounds`、`desktop.updater-policy`、`desktop.updater-manifest`。
4. `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：零报错。
5. `oxfmt` / `oxlint`：本批修改/新增全部 10 个 TS 文件零警告零报错。
6. Vitest 回归：`src/main/window/` 与 `src/main/updater/` 共 14 个测试文件、49 项测试全量通过（含 `src/main/window/presentation/desktop-domain10-1-rust.test.ts` 真实二进制窗口边界、更新策略/清单/SHA-512 校验及缺失二进制显式报错）。
