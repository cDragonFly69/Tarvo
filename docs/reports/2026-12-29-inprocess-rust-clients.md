# 其余 Rust 调用改为进程内运行报告

日期：2026-12-29
范围：[消除主线程同步调用](../requirements.md#main-thread-sync-calls)第 2 步
结论：已实现并通过测试，经用户同意与第 1 步一起合入并安装

## 1. 一句话结论

窗口、菜单、通知、浏览器、密码、更新判断、代码编辑器和 SSH 的计算不再启动小程序。SSH 每发一帧占用主线程的时间从 17.2 毫秒降到 0.04 毫秒。

## 2. 做完了什么

**同步启动程序的文件从 12 个降到 2 个。** 改动后的调用都经过 `src/main/rust-runtime/rust-inprocess-module.ts`，应用启动时加载一次。原来为减少启动次数而写的预先批量计算代码已删除。

**Windows 路径规则改在 Rust 里明确写出。** WebAssembly 按 Unix 规则拆路径，会让更新包校验和代码编辑器的越界检查在 Windows 上出错。现在两处都同时识别 `/` 和 `\`，并有测试。

**五个小函数恢复为普通实现。** 拼 Windows 系统路径和判断 WSL 路径只有几行，却被 7 个程序和线程使用，直接复用了迁移到 Rust 之前的代码。

## 3. 没做完什么

**还有 2 处调用要读文件，留到第 3 步。** 分别是更新包校验和 SSH 配置的 `Include` 展开。之后还有 11 个同步读写磁盘的文件。

**Windows、WSL 和 Linux 没有实机验证。** 只在 Mac 上比较了计算结果。也没有连接真实的 SSH 主机。

**已有的失败没有处理。** 浏览器分区标识 2 项和代码编辑器进程 3 项测试，改动前同样失败。两项桌面流程测试也未通过：一项在找已改版的侧栏按钮，另一项因终端把长命令折行而数错次数，截图显示功能正常。

## 4. 证据

[耗时对比](assets/2026-12-29-inprocess-rust-clients/benchmark.txt)。`rust-inprocess-module.test.ts` 对 14 类请求逐字节比较进程内与独立程序的输出。隐藏窗口的桌面流程中，应用正常启动，窗口、终端、文件列表和文件编辑保存均可用。

## 6. 怎么自己复核

```sh
pnpm run build:rust-runtime
pnpm test src/main/rust-runtime/rust-inprocess-module.test.ts src/main/ssh/config --maxWorkers=2
```

## 7. 参考

关联 [R97](../requirements.md#main-thread-sync-calls)。
