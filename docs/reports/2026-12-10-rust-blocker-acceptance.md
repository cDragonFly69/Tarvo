# RUST-03 阻塞修复与统一验收记录

日期：2026-12-10  
范围：Rust 会话和工作区接线、关联产品修复、Headless 与移动端门禁、桌面候选。

## 1. 一句话结论

候选提交 `d7f326c95a6a174754bc8969c7e158a701fa3cca` 通过全部 54 项变更门禁。macOS ARM64 本地桌面包签名有效，隐藏窗口中四个 Rust 工作区入口实跑通过；同一提交的 macOS ARM64 Headless 模板也单独通过。未替换日常应用，未推送。

## 2. 做完了什么

**Codex 历史。** 候选保留默认 Node 路径，并在显式开启时让受支持的本机 Codex 历史使用 Rust。会话采用、重开和分叉共用路由判断；未派发前的拒绝有明确边界。历史、取消、编码和路径匹配的定向回归已通过。

**工作区。** ARM64 Rust 与锁定版 ripgrep 实跑了文件列表、Markdown 列表和全文搜索。Quick Open 的独立补丁也已合入候选，保留授权根、文件尺寸限制、取消及 Windows/WSL 路由。开发检出与本机已有改动分开；本机的宠物避让、额度池、切号和档位改动按明确的源码增量收入候选。

**Bot 切源。** 先复现仅有空闲 Bot 派发占位时无法切换供应商，再将占位与活跃任务区分。变更仍要求等待实际运行、排队、未完成交付或其他工作，原有租约核验保留。

**移动端与构建。** 恢复了旧配对链接和旧 APNs 载荷读取。独立重算证明固定加密向量属于旧协议域名，更新了当前协议的测试向量，生产加密实现未改。修正 Headless 预编译和模板两处失效的构建入口；本机原生编译使用按进程指定的完整 Xcode。

## 3. 没做完什么

**完整发布矩阵。** Windows、真实 Linux 文件语义、WSL/SSH 和移动实机仍需用同源制品跑验收。Headless 文件监听自检曾超时，最终用同一提交重建 ARM64 模板时通过；尚未确认该超时是否能稳定消除。ARM64 模板单独交付，未装入本地桌面包。完整模板矩阵未通过验收。

**Rust 领域的剩余验收。** Journal 事务回滚、重试和重开已有 Node 与测试适配器证据，Rust 生产持久化仍未闭合。旧新三客户端会话迁移、全会话冷启动恢复、原生 watcher、工作树生命周期及 Antigravity 性能预算仍按阶段台账分别验收。

## 4. 证据

以下记录区分通过时的源码范围、实际执行结果和环境；合成输入不含账号凭据或用户会话。

- [移动端测试统计](assets/2026-12-10-rust-blocker-acceptance/mobile-summary.txt)：Bun 244 项、Node 2 项。
- [当前和旧协议参考向量](assets/2026-12-10-rust-blocker-acceptance/e2ee-reference.txt)：独立 SHA-256/HMAC 参考计算分别复现新旧向量；不证明旧版与新版加密互通。
- [Rust 三入口 CLI 实跑](assets/2026-12-10-rust-blocker-acceptance/workspace-cli-smoke.txt)：实际 Rust 子命令与锁定版 ripgrep，使用两个临时文件。
- [Quick Open 接入审查](assets/2026-12-10-rust-blocker-acceptance/rust-quick-open-review.txt)：含原生专项、取消和兼容性验证范围。
- [Bot 切源验证](assets/2026-12-10-rust-blocker-acceptance/route-tests.txt)：包含空闲可切换与运行期间拒绝，17 项。
- [Headless ARM64](assets/2026-12-10-rust-blocker-acceptance/headless-slot.txt)：实际构建并核对单槽，Node 24.22.3 加载并启动成功。
- [Headless ARM64 模板最终验收](assets/2026-12-10-rust-blocker-acceptance/headless-template-arm64.txt)和[早期超时记录](assets/2026-12-10-rust-blocker-acceptance/headless-template-failure.txt)。
- [最终门禁](assets/2026-12-10-rust-blocker-acceptance/final-gate.txt)、[桌面包签名与哈希](assets/2026-12-10-rust-blocker-acceptance/desktop-package.txt)、[包内四条 Rust 路由结果](assets/2026-12-10-rust-blocker-acceptance/workspace-packaged.json)；[隐藏窗口复现脚本](assets/2026-12-10-rust-blocker-acceptance/verify-workspace-package.mts.txt)。

## 5. 怎么自己复核

在独立 checkout 使用 Node 24.22.3、pnpm 12.18.0，从记录指定的基线应用[候选源码补丁](assets/2026-12-10-rust-blocker-acceptance/candidate-source.patch.txt)。先安装锁定依赖，再执行对应测试；不要在有未提交改动的共享检出重放。

本机试用产物位于 `.dravion/rust-acceptance/d7f326c95a6a/`，其中 `Tavro.app` 是 Apple Development 签名的本地候选，`tavrod-template/` 仅验证了 ARM64 单目标。复现窗口验证时，把脚本放到隔离检出的 `.dravion/verify-workspace-package.mts`，传入候选 App 路径和输出 JSON 路径。

## 6. 参考

开发基线为 `82ae6e9bfba681384f26381e1a75c402459c527a`。阶段关闭条件见 [RUST-03 进度台账](../milestones/RUST-03-progress.md)。
