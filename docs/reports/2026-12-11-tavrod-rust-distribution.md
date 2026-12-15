# Tavrod 分发包接入 Rust 运行时

## 一句话结论

Rust 已接入 Tavrod 分发链路。Linux ARM64 和 x64（glibc 2.28）的服务器包已打出并解包冒烟，Alpine ARM64 和 x64 均已生成并校验单目标分发模板。Windows 和 macOS 的原生验收还未通过，统一包尚未生成。

## 做完了什么

各平台用自己的工具链编译 Rust。文件随该平台的原生产物进入 Tavrod 包；安装清单、平台预构建清单、模板和版本哈希都覆盖这个可执行文件。glibc 2.17 兼容包只接受同一兼容槽的文件。

平台预构建和成品验收调用包内的 `workspace-search-paths`，用含中文名称的路径验证实际协议。Windows 缓存还绑定 Rust 源码和平台，并校验缓存中 exe 的 PE 架构。

Linux 成品验收发现 CLI 会在技能安装 dry-run 前触发旧配置迁移。修复后，解析出技能安装或更新的 dry-run 时不迁移。用空目录和带合成旧配置的目录复验，确认没有创建配置目录或搬动旧文件。分发专项 13 项测试和最终代码门禁 30 项通过。

Linux ARM64（glibc 2.28）用发布镜像构建并生成 `tavro-server-linux-arm64.tar.gz`（Tavrod `0.1.0+093b8e7b524b`）。解包后使用其自带 Node 和 Rust 跑过服务就绪、中文路径查询以及 dry-run。

Linux x64（glibc 2.28）用发布镜像生成 `tavro-server-linux-x64.tar.gz`（Tavrod `0.1.0+699088d7f46a`）。解包后，包内 Node 就绪、Rust 中文路径查询，以及保留旧配置的 CLI dry-run 均通过。在本机的 x64 模拟环境，单独运行 Node 也会创建 `.cache/rosetta`；独立成品冒烟确认 dry-run 除模拟器缓存外没有写入。该环境的 x64 Vitest 用例超过 60 秒，仍待原生 runner 复验。

Alpine ARM64 已在发布镜像内通过原生预构建、成品就绪和 13 项分发测试，单目标模板通过校验。重试时使用了原始下载地址和仓库固定的 SHA-256。当前发布脚本只为 Linux glibc 提供独立服务器压缩包；musl 目标随桌面分发模板交付。

Alpine x64 使用同版本 Alpine 3.24.2 基础镜像和经 SHA-256 校验的 Node 24.22.3，因为本地缺少发布镜像的一层。模拟环境中的成品通过 Rust 中文路径查询和 Node 服务就绪检查；独立 dry-run 探针确认保留旧配置，只出现 Rosetta 缓存。单目标模板的清单校验通过，完整原生 CI 仍待复验。

Linux x64 glibc 2.17 的兼容槽已在发布兼容镜像中通过检查：5 个原生文件符合 ABI 下限，包内 Node 24.22.3 下的 PTY、Rust 中文路径查询均通过。兼容槽已保存，等待统一模板合入。

## 没做完什么

Windows x64 和 ARM64 仍需要原生 runner。本机是 macOS ARM64，没有 Windows VM。

隔离候选已修复四项门禁：CLIProxyAPI 二进制探测和 Rust 本机／WSL 路径搜索改用异步文件读取，同时移除六个无引用的翻译键。专项测试 6/6，整仓门禁 40/40。远端原生验收尚未启动：GitHub CLI 未登录，当前可用连接器没有工作流触发入口。

macOS 暂存目录的 Rust 文件可运行。完整 Tavrod 构建和单平台模板均在文件监听器就绪检查超时；接入前的同一候选也有这个失败记录。复测时系统的 `fseventsd` 处于运行状态，同一个成品模块使用 FSEvents 仍未收到新建文件事件，改用 kqueue 的独立探针收到事件。

## 证据

[验收记录](assets/2026-12-11-tavrod-rust-distribution/qualification.txt) 记录候选基线、结果和仍缺失的验收；[Linux 冒烟输出](assets/2026-12-11-tavrod-rust-distribution/linux-resumed-smoke.txt) 保留了包内程序实际输出。分发改动基于 `ecdb2e69b` 独立提交。

## 用户怎么自己复核

在目标平台准备 Node 24、pnpm 12.18.0、Rust 1.100.1、本机编译工具和 `out/mobile-web`，然后依次运行：

```sh
pnpm build:tavrod-prebuilds
pnpm build:tavrod-prebuilds --smoke
pnpm build:tavrod
pnpm test:node-server --artifact
```

Linux glibc 使用工作流指定的镜像。候选提交位于远端后，用同一 ref 触发 `node-server-tests.yml`，设置 `build_template=true` 和 `fast_runners=false`。工作流将在各平台运行成品验收，通过后才合并模板。

## 参考

[RUST-03](../milestones/RUST-03.md)；[Tavrod 平台验收](../../.github/workflows/node-server-tests.yml)；[分发文件清单](../../src/shared/remote-runtime/tavrod-distribution/tavrod-artifacts.ts)。
