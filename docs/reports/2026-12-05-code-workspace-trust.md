# R97 Code 工作区信任持久化修复报告

日期：2026-12-05  
范围：OT 本机 Code 工作台，保留首次信任确认  
结论：源码修复与真实 Code 重启验证完成，当前安装版尚未替换。

## 1. 一句话结论

蓝色 Restricted Mode 是 Code 的未信任工作区提示，首次打开时保留这个保护。原来每次启动都会改变本机端口，导致已经确认的信任记录无法匹配；现在同一项目复用首次保存的地址。确认后关闭并重启编辑器仍保持信任，新目录和主动撤销仍受限。当前安装版尚未包含本次源码修复。

## 2. 做完了什么

**记住首次选择。** 首次启动仍由系统分配端口，在编辑器显示前保存到项目 Code profile 的 `user-data/workbench-port.json`，之后复用。信任和撤销继续由 Code 原生持久化存储负责，升级后需确认一次，不猜测迁移旧随机地址的授权。实现在 `src/main/code-workbench/code-server-origin.ts` 与 `src/main/code-workbench/code-server-session.ts`。

**异常明确失败。** 损坏记录、未分配的零端口、保存端口被占用及首次并发启动竞争都会明确报错，不能静默换地址。完整记录采用不覆盖的原子发布，保留独立认证密码、会话 cookie 和既有草稿保护。端口传递与错误处理在 `src/main/code-workbench/code-server-runtime.ts`、`src/main/code-workbench/code-server-process.ts`。

**保留项目边界。** 没有自动信任已注册项目、关闭工作区保护或另建信任账本。真实运行验证还强制让另一普通文件夹复用相同端口，确认它仍然受限；原生撤销授权后重启也仍受限。

## 3. 没做完什么

**当前安装版未更新。** 本轮完成的是源码修复及主进程生产构建，未替换或重启 `/Applications/Tavro.app`。共享工作区同时存在大量其他修改，完整增量门禁仍有失败；需要后续整合构建与安装包含本次修复，当前窗口才会使用新行为。信任策略已经确认，无需再次选择。

**完整 Tavro 窗口验收未覆盖。** 项目要求的 `$electron` skill 未在可用目录中找到，因此使用真实 Code 引擎、扩展桥与无界面 Chromium 验证。没有把该验证写成安装版或完整 Electron E2E 通过；Windows、Linux、远程与移动实机也未测，现有本机 Code 可用范围保持。

**全工作区门禁未通过。** 最终 49 项检查中 27 项失败，类型检查通过；本轮两处类型写法及证据脚本规范问题已修正，最终输出没有定位到本轮文件。剩余失败涉及其他模块的环境事务测试、翻译目录、迁移约束和删除中的旧模块，未扩大本次修复范围。

**扩展诊断仍保留。** 运行记录中有资源 404 与 TypeScript 扩展重复注册／激活失败。信任流程本身通过，本报告不宣称全部扩展健康，也没有通过吞掉错误使验证通过。

## 4. 证据

### 针对性验证

最终定向测试 2 个文件、5 项通过，命令总耗时 3.826 秒，测试执行器报告 196 毫秒。覆盖真实文件并发发布、重开不改写、项目隔离、损坏状态和零端口拒绝与既有启动参数约束；最终格式与 lint 检查通过。[测试记录](assets/2026-12-05-code-workspace-trust/targeted-delivery.txt)、[格式](assets/2026-12-05-code-workspace-trust/format-delivery.txt)、[lint](assets/2026-12-05-code-workspace-trust/lint-delivery.txt)均保存原命令与退出码。

真实 Code 最终复验用时 24.132 秒，六项通过：首开受限、原生确认后终端可用、完整重启记住信任、另一目录隔离、撤销后重启受限、端口占用明确拒绝。运行前后受检源码哈希一致，清理错误和残留 supervisor 均为空，临时目录已删除。[运行结果](assets/2026-12-05-code-workspace-trust/runtime-result.json)与[命令回执](assets/2026-12-05-code-workspace-trust/runtime-smoke-delivery.result.json)可复核。

### 构建与门禁

最终主进程生产构建退出码 0，用时 6.889 秒，Vite 报告 6.28 秒，受检 Code 源码前后哈希一致。通过命令中的 `TAVRO_ELECTRON_VITE_TARGET=main` 限定目标，产物在 `.dravion/code-workspace-trust/main/main/`，随构建目录清理；持久证据保存在[构建回执](assets/2026-12-05-code-workspace-trust/main-build-delivery.result.json)与[构建日志](assets/2026-12-05-code-workspace-trust/main-build-delivery.txt)。这不是签名安装包。

最终执行 `timeout 900 pnpm check:changed --base=HEAD --timeout=1 --maxWorkers=2`，覆盖全工作区 1,152 个变化文件，耗时 86.757 秒，49 项中 27 项失败。桌面 Node／Web／CLI／Bot 类型检查通过；关联测试 60 项通过、环境事务相关 16 项失败，错误为无法识别 managed-hook installer 进程。本轮源码与验证脚本前后哈希一致，输出没有本轮文件的报错。[最终输出](assets/2026-12-05-code-workspace-trust/changed-gate-delivery.txt)与[回执](assets/2026-12-05-code-workspace-trust/changed-gate-delivery.result.json)保留完整结果。

共享工作区的变化文件数与其他模块检查结果会随并行修改变化。本报告只将本轮定向验证和真实流程记为通过，未把全仓门禁记为通过；最终文件指纹及结果归纳见[核验摘要](assets/2026-12-05-code-workspace-trust/validation.json)，本轮五个源码文件的变更见[源码差异](assets/2026-12-05-code-workspace-trust/source-changes.patch)。

### 截图

以下为真实 code-server 4.146.0／Code OSS 1.146.0 在 Chromium 151.0.7922.34、1440 × 960 视口下的截图。它们证明实际 Code 信任状态，不代表完整 Tavro 窗口验收。

首次打开仍保留受限提示：

![首次打开受限](assets/2026-12-05-code-workspace-trust/first-open-restricted.png)

确认后完全关闭并重启浏览器与服务器，仍显示已信任，顶部蓝条消失：

![重启后仍受信任](assets/2026-12-05-code-workspace-trust/restarted-trusted.png)

另一目录及撤销后的状态分别保存在[项目隔离截图](assets/2026-12-05-code-workspace-trust/other-project-restricted.png)与[撤销后重启截图](assets/2026-12-05-code-workspace-trust/revoked-after-restart.png)。

## 6. 怎么自己复核

在仓库根运行，前置为既有 Node 24.22.3／pnpm 12.18.0 工具链、依赖、固定 code-server 运行时及已安装的无界面 Chromium。证据包装器自动设置工具链 PATH、关闭运行前自动安装依赖，并设置后台启动。真实运行需允许监听本机回环端口；下面浏览器路径为本机已有版本，其他机器需替换为已安装的可执行路径。

```sh
cd /Users/dragonfly/codeproject/Tavro
python3 docs/reports/assets/2026-12-05-code-workspace-trust/run-check.py \
  --name targeted-review --timeout 60 -- timeout -k 2 58 pnpm test \
  src/main/code-workbench/code-server-origin.test.ts \
  src/main/code-workbench/code-server-runtime.test.ts --maxWorkers=2

python3 docs/reports/assets/2026-12-05-code-workspace-trust/run-check.py \
  --name runtime-review --timeout 240 -- \
  node docs/reports/assets/2026-12-05-code-workspace-trust/verify-trust.mjs \
  docs/reports/assets/2026-12-05-code-workspace-trust \
  /Users/dragonfly/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell

python3 docs/reports/assets/2026-12-05-code-workspace-trust/run-check.py \
  --name build-review --timeout 180 -- env TAVRO_ELECTRON_VITE_TARGET=main \
  node config/scripts/desktop-build/execution/run-electron-vite-build.mjs \
  --config config/electron-vite-target.config.cts \
  --outDir .dravion/code-workspace-trust/main
```

## 7. 参考

本次沿用现有 MIT Code 运行时和 Tavro 进程封装，没有引入第三方源码、依赖或改写运行时压缩代码。用户选择与原生信任边界记录在以下文档。

- [R97 补充需求](../requirements.md#r97-code-workspace-trust-20261205)
- [OT 完成记录](../milestones/OT-desktop.md#code-workspace-trust-20261205)
- [ADR-077](../decisions.md#adr-077) 与[源码来源](../source-provenance.md#code-server-20261128)
- [呈现规范](../reporting.md)

本轮未提交或推送，保留在原分支 `tavro-main`；没有清理或覆盖其他会话的改动。
