# Rust 工作区搜索与单句柄读取

本轮推进 [RUST-REQ-012](../requirements.md#rust-full-refactor-20261208) 的 5.2 和 5.3。在本地基线 `77d40e28f` 上隔离验证，未打包桌面应用。两项仍在进行中。

## 已接入的功能

5.2 复用同仓库 rust-52-files-search 的实现。授权仍由宿主执行。Rust 处理文件清单、Markdown 列表和全文匹配。宿主管理的 rg 通过管道送入数据，保留 WSL 路由及搜索替换的取消机制。

所有列表都受内存预算限制。只指定条数时也返回实际 JSON 字节数。遇到超长未终止文件名会拒绝输入。rg 提前关闭输出时，超时保护持续到进程退出。

5.3 在 macOS 和 Linux 上将已经打开的普通文本文件描述符传给 Rust。子进程不按路径重开文件，保留 8192 字节二进制探测和 50 MiB 限制。媒体预览、日志、Windows 读取、目录分类、写入及路径授权仍由原实现处理。

## 验证结果

在 macOS ARM64、Node 24.22.3、pnpm 12.18.0、Rust 1.100.0 下构建 release。工作区 78 项测试、Clippy 拒绝警告、改动 Rust 文件格式检查及宿主 6 项专项通过。全工作区格式检查在已有用量解析和快速打开等文件仍有差异。

[实读和退出码检查](assets/2026-12-12-rust-workspace-52-53/smoke.txt)通过。覆盖超时、退出码 2 有无有效结果、UTF-8、文件被换名后的原句柄、二进制、符号链接、目录和宿主与子进程的大小限制。管道测试在 macOS 上运行，Windows 原生 WSL 和 Linux 尚未实测。

全仓检查仍有七项失败。涉及 GitHub 登录组件的焦点读取与 React 编译、CC Switch 的同步文件访问、CC Switch 与 GitHub 登录的阻塞调用、Office 转换器的导入边界，以及本地化目录和提取检查。相关文件与基线一致，未修改其实现或放宽检查。详见[检查摘要](assets/2026-12-12-rust-workspace-52-53/checks.txt)。

## 性能

[最后一轮基准原始数据](assets/2026-12-12-rust-workspace-52-53/benchmark.json)包含三个场景各八轮交替执行的 48 个样本，同场景输出哈希一致。下表是旧实现和 Rust 路径的中位耗时，单位为毫秒。

| 场景             | 旧实现 |   Rust | 耗时变化 |
| ---------------- | -----: | -----: | -------: |
| 文件列表 5000 项 |  32.77 |  40.38 |  +23.23% |
| 全文检索         | 587.79 | 582.53 |   -0.89% |
| Markdown 列表    | 129.87 | 138.83 |   +6.89% |

前两轮全文检索结果波动，尚不能认定有稳定提升。两类列表均需进一步降低开销。基准仅覆盖宿主调用，未测整窗体验、子进程峰值内存或 5.3 性能。

## 复验

准备锁定依赖，在仓库根目录运行以下命令。临时输出由项目脚本统一清理。

```bash
set -eu
export TAVRO_BACKGROUND_LAUNCH=1
export S=$(node config/scripts/development/build-scratch.mjs create)
trap 'node config/scripts/development/build-scratch.mjs clean --apply "$S"' EXIT
export CARGO_TARGET_DIR="$S/target"
export TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/.build/darwin-arm64/tavro-rust"
node config/scripts/native-build/build-rust-runtime.mjs --force
timeout 900 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked --no-run
timeout 60 cargo test --manifest-path native/tavro-rust/Cargo.toml --workspace --locked
timeout 60 pnpm test src/main/ipc/filesystem/search/filesystem-files-search-52.test.ts --maxWorkers=2
timeout 60 bash docs/reports/assets/2026-12-12-rust-workspace-52-53/smoke.txt
timeout 60 node_modules/.bin/tsx config/scripts/performance/rust-runtime/workspace-files-search-52-benchmark.mjs "$TAVRO_RUST_RUNTIME_PATH" "$S/bench" 8
timeout 900 pnpm check:changed --base=HEAD
```
