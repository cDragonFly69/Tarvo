# RUST-03 4.2c：Journal 读池接入 Rust 工具正文校验

## 1. 结论

正式读池已经接上 Rust 工具正文校验，可在候选版本上显式启用。默认仍使用 Node 读路径。本轮只迁移符合协议的小型已完成工具正文，Journal 持久化整项尚未完成。

## 2. 做完了什么

`TAVRO_RUST_JOURNAL_POINT_ITEMS=strict` 在创建读池时启用。现有读线程在同一 WAL 快照内核定会话、纪元、可见条目及正文，先提交事务再回包。宿主调用随应用构建的 Rust 二进制，核对返回的原始 JSON 字节，再回填正文。程序路径不接受 Rust 通用测试覆盖，Rust 进程不接收数据库路径或会话 ID。

宿主使用既有读请求准入限制并发，并在关闭读池时取消和等待在途请求。缺二进制、超时和无效返回分别沿错误路径处理；错误不会被替换为一次 Node 成功读取。无法读取的旧正文、超出范围的正文和其他操作仍由原有规则处理。

## 3. 没做完什么

尚未在桌面 utility host、打包版 daemon 或 Windows/Linux 中走这条接入路径，也未测逐条起子进程的性能。本轮没有开启默认配置或重打桌面包。写入、修订、长文本正文和索引继续使用原实现。

## 4. 证据

[验证回执](assets/2026-12-10-rust-journal-reader/verification.json)记录了真实 SQLite 读池联验和旧库回归。联验暂停 Rust 子进程时，另一连接成功更改可见性并通过 WAL checkpoint；正在读的请求仍返回原快照，下一次读取才看到修改。测试也核对了四个范围外请求、存储键不匹配、子进程无法启动、改变回包和关闭时回收。

## 6. 复核

在具备 Node 24、pnpm 12.18.0、Rust 及依赖的独立 macOS arm64 checkout 运行。测试只打开自己生成的合成 SQLite 文件。

```sh
pnpm run build:rust-runtime
(
  set -eu
  slot=docs/reports/assets/2026-12-10-rust-journal-tool-output
  proof=docs/reports/assets/2026-12-10-rust-journal-reader
  journal=src/main/native-chat/agent-session-journal
  for f in journal-rust-point-items.verify.test.ts point-item-format1.fixture.ts point-item-format1.expected.ndjson; do
    test ! -e "$journal/$f"
  done
  sandbox=$(mktemp -d /private/tmp/tavro-journal-point.XXXXXXXX)
  trap 'rm -f "$journal/journal-rust-point-items.verify.test.ts" "$journal/point-item-format1.fixture.ts" "$journal/point-item-format1.expected.ndjson"; rm -rf "$sandbox"' EXIT
  mkdir "$sandbox/home" "$sandbox/tmp"
  cp "$proof/journal-rust-point-items.verify.test.ts.txt" "$journal/journal-rust-point-items.verify.test.ts"
  cp "$slot/point-item-format1.fixture.ts.txt" "$journal/point-item-format1.fixture.ts"
  cp "$slot/point-item-format1.expected.ndjson" "$journal/"
  export HOME="$sandbox/home" TMPDIR="$sandbox/tmp"
  export TAVRO_42C_VERIFY_BINARY="$PWD/native/tavro-rust/.build/darwin-arm64/tavro-rust"
  timeout 60 node node_modules/vitest/vitest.mjs run --config config/vitest.config.ts \
    --project node --maxWorkers=1 --no-file-parallelism --no-cache --silent=false \
    "$journal/journal-rust-point-items.verify.test.ts" "$journal/database/journal-legacy-reconcile.test.ts"
)
```

## 7. 参考

见 [RUST-03](../milestones/RUST-03.md) 的 4.2c 和[前一轮 Rust 协议验收](2026-12-10-rust-journal-tool-output.md)。
