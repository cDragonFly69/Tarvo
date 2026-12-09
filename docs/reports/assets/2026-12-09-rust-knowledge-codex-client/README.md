# Codex 真实客户端知识库验收（RUST-03 3.3 子项）

本次使用已安装的 Codex CLI 的实际 app-server 客户端连接 Tavro Rust MCP。本地创建合成知识库，不读真实账号、不调用模型，macOS sandbox 强制禁止联网。验证搜索唯一卡片、按返回的版本两页读回 Unicode 正文、错误版本被拒绝。此结果只覆盖当前 macOS 和 Codex 版本；不代表隔离测试过的 SHA 已合入、其他 Agent、桌面交互、Windows、Linux、移动或远程通过。

从项目根运行：

```sh
python3 config/scripts/runtime-verification/rust-knowledge/verify-codex-knowledge-mcp.py --codex "$(command -v codex)" --runtime native/tavro-rust/.build/darwin-arm64/tavro-rust
```

运行权限：允许自身代码签名的二进制启动本地子进程、创建临时目录；不需要网络、OAuth、额度或用户 Codex 配置。只读取 stdout 中的结构化验收结果。
