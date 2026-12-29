# 2026-12-10 · RUST-03 4.2c：工具详情、macOS 包与读开销

候选 `983404914260` 把当前版本的工具条目详情接入已有快照校验。macOS arm64 桌面候选已打包并验证签名。包内 Electron 的真实详情 RPC 在默认和严格模式均已通过。独立 Tavrod 与 Windows/Linux 尚未验收，4.2c 保持未勾选。

真实详情请求 `agentSession.item` 会访问 `journal.reads.itemDetail`。worker 在当前 SQLite 快照内捕获合资格正文，提交后由宿主调用 Rust。只对当前 wire 版本做捕获；旧 wire 记录仍由既有展示逻辑读取。`TAVRO_RUST_JOURNAL_POINT_ITEMS=strict` 仍需要显式设置。

## 证据

本机增量门禁 27 项通过。独立 macOS 包通过深度签名校验、包内 daemon 入口加载、PTY、内置插件和 Web 资源检查。独立 daemon 模板只生成了 macOS arm64 槽，清单未含 `tavro-rust`；桌面候选未包含这份部分模板。

以签名包后台启动，在一次性目录中注册合成工作区，在应用退出后写入一条休眠会话和工具记录。重启后，两种模式的真实 `agentSession.item` 都返回与基准完全相同的条目，缺失条目均返回 `null`。默认模式没有启动 Rust；严格模式恰好启动一次包内的 `Contents/MacOS/tavro-rust`，测试覆盖路径未被采用。详见[桌面 RPC 回执](assets/2026-12-10-rust-journal-packaged/desktop-rpc-result.ndjson)。

最初用创建会话的 RPC 会尝试启动 Codex；后续另一次超时的[主线程采样](assets/2026-12-10-rust-journal-packaged/desktop-rpc-keychain-stack.txt)显示在等待系统钥匙串授权。探针改为预置离线会话，并沿用仓库现有的 Electron 测试钥匙串参数。没有改应用的生产钥匙串策略。

源代码读池直接运行签名 App 中的 Rust 可执行文件。默认和严格模式都返回完整且一致的合成条目；四类不可见或不匹配的条目，以及已切换为旧 wire 版本的条目，均不产生 Rust 调用。每组 120 次热读，交替测量，排除先行的 8 次预热。包含 SQLite worker 往返与进程启动；不包含渲染或 RPC。

| 模式 |   中位数 |      P95 |
| ---- | -------: | -------: |
| 默认 | 0.211 ms | 0.306 ms |
| 严格 | 6.306 ms | 9.641 ms |

一并复跑上一轮故障夹具时，篡改回包用的替身进程两次走了超时路径，预期的回包不一致错误未复现。同一轮的新增详情测试和 16 项旧库回归通过。独立复测包内二进制时只选新增详情测试。

## 未验收

独立 Tavrod 尚未打包和验收这条 Rust 路径；其模板清单没有声明 Rust 运行时。Windows/Linux 的包内路径和执行也尚未验证。逐条起进程的增量成本不支持据此默认启用。

## 复核

[验收回执](assets/2026-12-10-rust-journal-packaged/verification.json)包含原始计时、包版本和二进制哈希；[代码门禁](assets/2026-12-10-rust-journal-packaged/check-changed.log)记录 27 项结果。

按[读池验收报告](2026-12-10-rust-journal-reader.md)的隔离夹具方式执行，把测试文件换成[本轮夹具](assets/2026-12-10-rust-journal-packaged/journal-rust-point-items.verify.test.ts.txt)，把 `TAVRO_42C_VERIFY_BINARY` 指向签名 App 的 `Contents/MacOS/tavro-rust`，并加上 `-t 'qualifies the current item detail'`。

从仓库根目录运行下面的命令，先将 `SIGNED_APP` 设为已签名的 `Tavro.app` 路径。探针后台运行，只使用合成数据和临时目录，不发送消息、不使用账号凭据。

```sh
report=docs/reports/assets/2026-12-10-rust-journal-packaged
python3 "$report/verify-desktop.py" "$SIGNED_APP" \
  "$report/desktop-rpc-fixture.json" \
  docs/reports/assets/2026-12-10-rust-journal-tool-output/point-item-format1.expected.ndjson \
  "$(mktemp -d)" strict default
```
