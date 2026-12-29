# 手机连接去除同步启动程序报告

日期：2026-12-29
范围：[消除主线程同步调用](../requirements.md#main-thread-sync-calls)第 1 步
结论：已实现并通过测试，经用户同意与第 2 步一起合入并安装

## 1. 一句话结论

手机每收发一帧数据，Tavro 原来要启动三四次小程序，现在直接在内存里完成。小数据每帧占用主线程的时间从约 11.3 毫秒降到 0.014 毫秒。

## 2. 做完了什么

**同一份 Rust 代码改为进程内运行。** 新增的 `native/tavro-rust/crates/tavro-inprocess` 把手机连接用到的 Rust 代码编译成 WebAssembly，业务逻辑没有改动。

**服务启动时加载一次。** 加载入口在 `src/main/rust-runtime/rust-inprocess-module.ts`，约 3 毫秒，早于任何手机连接。加载失败时应用照常启动，手机连接会明确报错。

**两项保护。** 含有密钥的收发缓冲区用完即清零。Rust 代码异常中断时丢弃当前实例，下次重新创建。

**打包。** 桌面版和远程服务端都会带上同一个约 0.9 MB 的文件，缺少时打包直接失败。

## 3. 没做完什么

**没有用真手机连过。** 测试覆盖了真实的加密握手、收发、防重放和中继流程，安装包也用命令行客户端连通过，但还没有用手机应用试过。

**还有 11 个客户端没改。** 属于后续步骤，相关的 3 项门禁仍未通过。

**构建要求变了。** 打包机器需要 Rust 的 `wasm32-unknown-unknown` 组件，脚本会在缺少时自动安装。Windows 和 Linux 没有实机验证。

## 4. 证据

[耗时对比](assets/2026-12-29-inprocess-rust-phone/benchmark.txt)。用打好的安装包在临时目录启动服务端，命令行客户端经真实的加密配对连接两次，均成功；桌面版也能在自带的 Electron 运行时中加载并调用该文件。

测试 `rust-remote-domain9-5.test.ts` 逐项比较了进程内与独立程序的结果，包括 300 KB 数据和被篡改的数据，两者一致。

## 6. 怎么自己复核

```sh
pnpm run build:rust-runtime
pnpm test src/main/runtime/rpc/mobile --maxWorkers=2
```

## 7. 参考

关联 [R97](../requirements.md#main-thread-sync-calls)。
