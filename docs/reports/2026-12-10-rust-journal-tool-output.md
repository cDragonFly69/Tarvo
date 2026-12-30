# RUST-03 4.2c：Journal 工具输出通过 Rust 联验

## 1. 结论

Rust 二进制已经能校验并无损返回一类已保存的工具输出。正式应用仍由原 Node 读池还原输出；这一步为接入读池提供一个可单独调用、可验证的入口。

## 2. 做完了什么

`tavro-rust journal-tool-output` 接收一个已解压的 JSON 字符串，验证 UTF-8 字节长度和摘要，原样返回字符串的 JSON 字节。输入限 4 KiB，不接收 SQLite 路径、会话 ID 或权限数据。错误以非零退出码返回，标准输出不写半条结果。

用原 Node 读池从真实 SQLite 测试库读取条目，再将同一条合成记录的已解压正文送往 release 二进制。可见条目保留独立 UTF-16 代理字符，完整响应匹配固定期望；缺失、隐藏、旧纪元和其他会话的记录都返回空，未调用 Rust。

## 3. 没做完什么

正式读池尚未调用 Rust。这次复核在测试中单独取同一合成记录的正文；下一步须在正式读路径的同一个 SQLite 快照中捕获正文，释放事务后调用 Rust，并独立验证原始词元再回填。不能用另一条查询充当同一版本的证明。

写入、修订与索引、跨平台验证仍属后续工作。本次重建的是 macOS arm64 的 Rust 二进制，上一轮通过验收的桌面包保持原样，没有重装或推送。

## 4. 证据

[验证回执](assets/2026-12-10-rust-journal-tool-output/verification.json)记录 release 二进制指纹、13 项 Rust history 测试和 1 项真实 SQLite 读池联验。Rust 测试包含 4 KiB 边界、错误摘要、不合法输入，以及既有 Codex 和 Pi 读取回归。

## 6. 复核

在具备 Node 24、pnpm 12.18.0、Rust、已安装项目依赖的独立 macOS arm64 checkout 运行。三个复核夹具只用合成数据，退出时会自动从该 checkout 移除。

```sh
timeout 60 cargo test --release --locked --manifest-path native/tavro-rust/Cargo.toml -p tavro-history
pnpm run build:rust-runtime
(
  set -eu
  proof=docs/reports/assets/2026-12-10-rust-journal-tool-output
  journal=src/main/native-chat/agent-session-journal
  sandbox=$(mktemp -d /private/tmp/t42cn.XXXXXXXX)
  mkdir "$sandbox/home" "$sandbox/tmp"
  for f in journal-reader-rust-tool-output.verify.test.ts point-item-format1.fixture.ts point-item-format1.expected.ndjson; do
    test ! -e "$journal/$f"
  done
  trap 'rm -f "$journal/journal-reader-rust-tool-output.verify.test.ts" "$journal/point-item-format1.fixture.ts" "$journal/point-item-format1.expected.ndjson"; rm -rf "$sandbox"' EXIT
  cp "$proof/journal-reader-rust-tool-output.verify.test.ts.txt" "$journal/journal-reader-rust-tool-output.verify.test.ts"
  cp "$proof/point-item-format1.fixture.ts.txt" "$journal/point-item-format1.fixture.ts"
  cp "$proof/point-item-format1.expected.ndjson" "$journal/"
  export HOME="$sandbox/home" TMPDIR="$sandbox/tmp" TAVRO_42C_SYNTHETIC_TMP="$sandbox/tmp"
  export TAVRO_42C_VERIFY_BINARY="$PWD/native/tavro-rust/.build/darwin-arm64/tavro-rust"
  timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
    --project node --maxWorkers=1 --no-file-parallelism --no-cache --silent=false \
    "$journal/journal-reader-rust-tool-output.verify.test.ts"
)
```

## 7. 参考

阶段项见 [RUST-03](../milestones/RUST-03.md) 的 4.2c。复核复用前序合成夹具与仓内原读池；Rust 侧复用现有 Codex 的 JSON 字符串解析和 Pi 的 JavaScript UTF-8 编码处理。
