# RUST-03 域 5.3（本地文件访问、目录分类与路径安全内核）迁移报告

日期：2026-12-14  
分支：`cDragonFly69/rust-53-file-io`

## 1. 概述与防回归核对

本次工作在隔离工作区完成 RUST-03 域 5.3（本地文件访问、目录分类与路径安全内核）向 `native/tavro-rust/crates/tavro-workspace` 与 `tavro-cli` 的迁移，并在 `src/main/ipc/filesystem/` 接入真实二进制内核。迁移前已核对 `docs/bug-checklist.md`（特别是 BUG-006 文本编码与跨语言语义等价性约束），确保所有路径安全、UTF-16 签名长度与错误语义在 Rust 与 TypeScript 之间保持一致，且在缺失 `tavro-rust` 二进制时显式报错而不静默回退。

## 2. Rust 侧实现（`tavro-workspace` + `tavro-cli`）

- **`native/tavro-rust/crates/tavro-workspace/src/path_safety.rs`**：
  - 路径包含与 Unicode NFC/NFD 归一化校验（非 ASCII 路径需通过同文件系统 `dev`/`ino` 验证，避免 ext4 碰撞）。
  - Windows 保留设备名（`CON`/`PRN`/`AUX`/`NUL`/`COM0-9`/`LPT0-9` 等）、设备命名空间（`\\?\`、`\\.\`）、网络共享与 WSL UNC（`\\wsl.localhost\`、`\\wsl$\`）路径门禁及 `realpath_across_wsl_drive_mount`。
  - `find_symlink_below_root`（`first` / `deepest` `lstat` 祖先探测）与 `resolve_authorized_path`（支持 `preserveSymlink`、已注册工作树、缺失路径最近祖先规范化及悬空符号链接拒绝）。
  - 提供 NDJSON 服务 `serve_workspace_file_auth`。
- **`native/tavro-rust/crates/tavro-workspace/src/file_io.rs`**：
  - 单句柄常规文件打开（Unix 下使用 `O_RDONLY | O_NONBLOCK` 防止 FIFO 阻塞）与 `is_file()` 校验。
  - 二进制探测（前 8,192 字节 NUL 检测）、图片魔数识别（PNG/JPEG/GIF/WebP）、50 MiB 上限控制与 512 KiB 分块读取。
  - 目录分类与自然排序（`icu_collator` `en-u-kn-true` + UTF-16 码元决胜，支持 `followSymlinks` 授权过滤）。
  - 文本写入磁盘基线签名校验（与 TS `DiskBaselineSignatureBuilder` 等价的 UTF-16 双路 FNV）、原子字节替换（SHA-256 校验、同目录临时文件、权限保留与重命名），以及创建、复制与永久删除。
  - 提供 NDJSON 服务 `serve_workspace_file_io`。
- **`native/tavro-rust/crates/tavro-cli/src/main.rs`**：
  - 仅追加注册 `workspace-file-auth` 与 `workspace-file-io` 两个子命令，未改动已有 5.1/5.2/5.4/5.5 模块或命令。

## 3. TS 宿主接入（`src/main/ipc/filesystem/`）

- 新增 `access/rust-file-auth-client.ts`、`reads/rust-file-io-worker.ts` 与 `reads/rust-file-io-client.ts`（支持 80 MiB NDJSON 行上限以覆盖 50 MiB 文件读写，缺失 `tavro-rust` 二进制时显式抛错）。
- 接入 `access/filesystem-auth.ts`、`access/local-file-access-resolution.ts`（在自动加载路径进入任何文件系统/worker 访问前先拦截 `document-resource` 网络共享路径）、`reads/filesystem-read-handlers.ts`、`reads/filesystem-chunk-read-handler.ts`、`mutations/filesystem-write-handlers.ts` 与 `mutations/filesystem-mutations.ts`。
- 保留宿主授权边界（允许根目录、已注册工作树、`LocalFileAccess` 类型门禁）及 Electron `shell.trashItem` / WSL UNC 删除路径。

## 4. 验证结果

- `cargo clippy --manifest-path native/tavro-rust/Cargo.toml --workspace --all-targets -- -D warnings`：通过（0 warnings）。
- `cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace`：全部通过（含 `tavro-workspace` 21 个单元测试及 13 个集成测试）。
- `node config/scripts/native-build/build-rust-runtime.mjs`：release 编译成功，产物位于 `native/tavro-rust/.build/darwin-arm64/tavro-rust`。
- `oxfmt --write` 与 `oxlint`（`src/main/ipc/filesystem/access/`、`reads/`、`mutations/`）：0 warnings，0 errors。
- `tsc --noEmit -p config/tsconfig.node.json`：通过（0 errors）。
- Vitest 真实二进制 E2E 与安全边界测试：3 个测试文件共 32/32 全部通过：
  - `src/main/ipc/filesystem/reads/filesystem-file-io-53.test.ts`（9/9）
  - `src/main/ipc/filesystem/access/local-file-access-resolution-network-path.test.ts`（20/20）
  - `src/main/ipc/filesystem/access/filesystem-path-containment-unicode-normalization.test.ts`（3/3）
