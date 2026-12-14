# RUST-03 域 10.4a（自动更新下载复验、Linux 包恢复校验与三平台安装前预检）验收报告

日期：2026-12-14  
分支：`cDragonFly69/rust-104a-updater-verify`（基于 `cDragonFly69/rust-102-desktop-system` 切出）  
范围：打通 `electron-updater` 下载完成后的 Rust 侧清单/SHA-512 复验、Linux 包恢复校验与 macOS/Windows/Linux 安装前预检，真实下载流与 Electron `autoUpdater` 系统调用仍保留在 TS 宿主编排层。

## 1. 宿主边界与迁移范围

本阶段在 `native/tavro-rust/crates/tavro-desktop` 新增独立模块 `updater_verify.rs`，复用并扩展 10.1 既有的清单解析、URL basename 匹配与 base64/SHA-512 能力，未引入任何额外第三方依赖。真实下载流、macOS ShipIt/Squirrel 调度、Windows NSIS 安装目录切换与 Linux 包管理器命令生成继续留在 `src/main/updater/` 的 TS 宿主。

| 能力                                | Rust 核心                       | CLI 子命令与 Capability                              | TS 宿主桥接与接入点                                                                                                                                                                 |
| ----------------------------------- | ------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 下载完成清单/SHA-512 复验           | `tavro-desktop::updater_verify` | `desktop-updater-verify`（`desktop.updater-verify`） | `src/main/updater/rust-updater-verify-client.ts`、`updater-verify-contract.ts`、`lifecycle/updater-download-verify.ts`、`updater-events.ts`                                         |
| Linux 包恢复校验与 pending 缓存锚定 | `tavro-desktop::updater_verify` | `desktop-updater-verify`（`desktop.updater-verify`） | `linux-package/linux-package-update-recovery.ts`                                                                                                                                    |
| 三平台安装前预检与恢复动作分类      | `tavro-desktop::updater_verify` | `desktop-updater-verify`（`desktop.updater-verify`） | `lifecycle/updater-install-preflight.ts`、`mac-install/updater-mac-install-preflight.ts`、`lifecycle/updater-install-execution.ts`、`lifecycle/windows-update-install-directory.ts` |

`tavro-rust capabilities` 保留域 10.1（`desktop.window-bounds`、`desktop.updater-policy`、`desktop.updater-manifest`）与域 10.2（`desktop.menu-rules`、`desktop.tray-state`、`desktop.notification-policy`、`desktop.windows-metadata`、`desktop.dpapi-metadata`）全部 8 项，并新增 `desktop.updater-verify`。

## 2. Rust 核心实现与防回归要点

- **下载产物复验（`verify_downloaded_artifact`）**：支持 `manifestText`、`files` 清单条目与显式 `expectedSha512` 三种来源并要求彼此一致；校验 manifest 版本与期望版本一致、文件扩展名与清单资产匹配、清单 `size` 与实际文件大小一致；以 64 KiB 分块流式计算 SHA-512，在比较前检查文件大小上限（默认 2 GiB，可配置且硬上限 8 GiB）。清单文本上限 256 KiB、清单文件条目上限 512、路径长度上限 4,096 字节、NDJSON 请求行上限 1 MiB；超长请求行会被有界排空并返回 `ok: false` 错误响应，避免无界分配触发 `BUG-001` 类问题。清单顶层 `path`/`sha512` 回退也执行严格 base64 校验，防止非法摘要被忽略。
- **路径穿越与符号链接逃逸防护**：拒绝相对路径、NUL 与包含 `..` 组件的路径；提供 `cacheRoot` 时先做词法 containment，再对缓存根与父目录执行真实路径校验；`requirePendingCache` 复用 `electron-updater` 的 `<cache>/<updater>/pending` 目录形状约束；以 `symlink_metadata` 拒绝符号链接并只接受普通文件。失败时返回结构化 `failureKind`（如 `digest-mismatch`、`manifest-version-mismatch`、`digest-conflict`、`path-traversal`、`symlink-escape`、`outside-cache-root`、`pending-cache-shape`、`too-large`、`missing`）与恢复动作 `recoveryAction`（`redownload`、`discard-artifact`、`retry`、`none`）。
- **Linux 包恢复校验（`validate_package_artifact`、`is_in_updater_pending_cache`）**：将原先 TS 侧的流式哈希、base64 严格解码、pending 目录形状与真实路径 containment 迁入 Rust，返回与既有恢复卡片一致的 `missing`、`not-regular`、`hash-mismatch`、`read-failed` 原因；现有恢复测试中的百分号编码文件名、冲突摘要、非法 base64、篡改包、目录/符号链接、深层 pending 目录与缓存内符号链接路径均由真实二进制验证通过。
- **三平台安装前预检（`evaluate_install_preflight`）**：基于宿主提供的平台事实返回 `proceed`、`wait`、`block` 或 `manual-install` 决策及 `recoveryAction`。macOS 覆盖 AppTranslocation（含路径模式）、只读卷、无写权限、额外权限不足、运行中实例与 Squirrel 未就绪等待；Windows 覆盖只读卷、写权限、提权需求、运行中实例、安装目录状态（仅专用目录可复用，非专用、含空格或缺失时提示并回退默认安装目录），以及损坏包分类；Linux 覆盖 deb/rpm 手动安装、不可用包标记、外部包管理器托管、只读卷、写权限、提权与运行中实例；产物复验失败按 digest 类错误归类为 `artifact-not-verified`（重新下载），按路径/符号链接类错误归类为 `artifact-corrupt`（丢弃产物）。
- **结构化错误分类**：所有校验失败均返回机器可读枚举字段并由响应附带说明文本；只有请求 JSON 畸形等协议错误才返回 `ok: false`，基础设施错误（缺失二进制、启动失败、超时、非零退出、非法 JSON）由 TS 桥接统一抛出 `UpdaterVerifyRustUnavailableError`。

## 3. TS 宿主桥接与接入点

- `rust-updater-verify-client.ts` 通过 `@tavro/process-host` 的 `runProcessSync` 调用 `tavro-rust desktop-updater-verify`（超时 30 秒，输出上限 4 MiB），在二进制缺失、启动失败、超时、非零退出、空输出、非法 JSON、`ok: false` 或响应字段缺失/非法时显式抛错，不回退到旧 TS 实现。类型与运行时契约拆分为 `updater-verify-contract.ts`，保持文件职责单一并满足行数限制。
- `update-downloaded` 事件在进入 Squirrel 等待、AppImage 预解包与状态发布前，先经 `verifyDownloadedUpdateEvent` 对含 `downloadedFile` 的真实下载事件调用 Rust 复验。复验不通过时清除已跟踪的 Linux 包恢复产物并发送 `state: 'error'`、`failurePhase: 'download'`、`retryable: true` 状态；Rust 不可用时同样返回显式错误状态而非放行。复验结果按版本记入上限 32 条的有界账本，供安装前预检读取产物状态。
- `linux-package-update-recovery.ts` 的预期摘要解析改用既有 Rust `resolve_expected_sha512`，恢复包校验与 pending 缓存判断改由 `desktop-updater-verify` 完成；包管理器命令生成与 `shell.showItemInFolder` 等系统调用保留在 TS 宿主。
- macOS 安装前预检在 `UpdaterMacInstallPreflight.preflightMacInstall` 完成运行实例检查与 serve supervisor park 后调用 Rust 预检；非 macOS 平台在 `UpdaterInstallExecution.performQuitAndInstall` 的既有 Linux 手动安装拒绝分支之后调用共享预检门禁。Windows 安装目录扫描保留在 `windows-update-install-directory.ts`，新增 `inspectWindowsUpdateInstallDirectory` 将 `dedicated`、`not-dedicated`、`contains-whitespace`、`missing`、`not-applicable` 事实传给 Rust 预检。非 macOS 预检在 `canProceedWithInstall` 放行之后执行，避免团队策略或活动延后场景误报预检错误；Linux AppImage 的预检目标优先取 `$APPIMAGE` 指向的真实安装文件，而不是只读挂载目录内的 `process.execPath`，并按目录可写性判定提权需求；目录访问检测在 `EROFS` 时上报只读卷；缓存根与路径在 TS 侧先 `path.resolve`，保持与既有 `XDG_CACHE_HOME` 相对路径语义一致。预检不可用或阻断时发送安装失败状态并记录生命周期事件。

## 4. 门禁验证结果

所有 6 道门禁均已在最终代码状态下全量通过：

1. `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过，零告警。
2. `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全量通过；其中 `tavro-desktop` 共 28 项单元测试全部通过（含 10.1 的 9 项、10.2 的 11 项与 10.4a 新增 8 项）。
3. `node config/scripts/native-build/build-rust-runtime.mjs`：成功构建 release `tavro-rust`（`native/tavro-rust/.build/darwin-arm64/tavro-rust`），`capabilities` 已注册全部 8 项既有 `desktop.*` 与新增 `desktop.updater-verify`。
4. `./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json`：零报错。
5. `oxfmt --check` 与 `oxlint`：本批修改/新增全部 10 个 TS 文件零警告零报错。
6. Vitest 回归：`src/main/updater/`、域 10.1 与域 10.2 真实二进制测试共 13 个测试文件、59 项测试全量通过。新增 `src/main/updater/desktop-domain10-4a-rust.test.ts` 共 10 项真实二进制场景：capability 注册、清单/SHA-512 完整通过、篡改/版本漂移/摘要冲突/大小上限/路径穿越/缓存外路径/符号链接逃逸/缺失文件拒绝、Linux 包恢复与 pending 缓存校验、三平台预检边界、宿主入口缺失二进制/非零退出/非法 JSON/超时显式报错、下载复验账本到安装预检的失败闭环、宿主预检桥接与 Linux AppImage 目标路径解析、真实目录权限读写判定，以及下载事件复验辅助函数成功/失败/跳过路径。

## 5. 边界与遗留说明

本阶段未修改 `src/main/browser/`、`src/main/browser-passwords/`、`src/main/code-workbench/`、`docs/milestones/RUST-03.md` 与域 2/3/4/8/9 代码，未执行 push。真实安装包升级、三平台打包产物与全应用进程树基线仍属于域 10.4 后续阶段（10.4b 及以后）的验收范围。
