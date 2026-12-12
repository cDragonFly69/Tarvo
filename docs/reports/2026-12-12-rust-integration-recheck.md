# Rust 两批合并复验

两批代码已在本地主线，合并范围的检查全部通过。当前共享工作区仍有其他未通过的检查，暂不发布。

## 做完了什么

核对四个源工作区与本地提交 `018b7997c`、`c95f383c1`。除进度文档、合并的 CLI 入口与 Cargo 锁文件外，源工作区变更内容与对应提交一致。两批共 95 个不同文件，与第二批落地时逐文件一致。

快速打开异步定位内置 rg，保留 WSL 路由。取消时先关闭输入，让 Rust 回收 rg，超时再终止 Rust。测试等待真实 PID 出现并核对退出。复用已有的用量测试夹具和 Node 路由，避免 Bun 工作线程误读真实主目录。构建脚本按 Cargo 输出目录定位二进制。

## 没做完什么

共享树首次增量检查有 11 项失败，涉及格式、界面、本地化、导入边界等。已单独解决本次构建路径和测试问题，未修改无关功能。两张工单只验本地合并，不覆盖私有历史排序候选、全链路性能、Windows、Linux 或发布验收。

## 证据

在 macOS ARM64、Node 24.22.3、pnpm 12.18.0、Rust 1.100.0 上，隔离组合通过 [39 项检查](assets/2026-12-12-rust-integration-recheck/checks.txt)。另见[专项结果与输入摘要](assets/2026-12-12-rust-integration-recheck/results.txt)。

共享树另有未提交的 Google 额度解析与知识库夹具，本次分别修正了整数上界比较和测试名称的字符串转换。共享树专项结果包含这些文件，隔离组合不含它们。

## 复核方法

在独立副本检出 `1d0461818`，按顺序应用上述两次提交的父子差异，再应用本报告所在提交的代码部分。安装锁定依赖，设置 TAVRO_BACKGROUND_LAUNCH=1。执行以下命令，知识库输出和 Cargo 目标放在按项目规则创建的临时目录 S 下。

```sh
export CARGO_TARGET_DIR="$S/target"
node config/scripts/native-build/build-rust-runtime.mjs --force
export TAVRO_RUST_RUNTIME_PATH="$PWD/native/tavro-rust/.build/darwin-arm64/tavro-rust"
cd native/tavro-rust
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace --no-run
timeout 60 cargo test --locked --workspace
cd ../..
timeout 60 node config/scripts/runtime-verification/rust-knowledge/verify-knowledge-compatibility.mjs "$TAVRO_RUST_RUNTIME_PATH" "$S/knowledge"
timeout 900 pnpm check:changed --base=HEAD
```

## 参考

详见 [RUST-03 完成记录](../milestones/RUST-03.md) 和 [原始需求](../requirements.md#rust-full-refactor-20261208)。
