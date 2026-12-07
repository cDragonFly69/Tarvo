# Codex 额度校验与思考等级保留

## 结论

已修复账号读取期间更新通知导致直接拒绝发送的竞态，以及同来源换模型时清除已选思考等级的路径。针对性测试和生产构建通过，尚未安装替换用户当前运行的应用，不能据此认定所有线上报错均已消失。

## 完成内容

额度校验遇到账号版本变化会自动重新读取，最多三次。旧账号的额度结果不能被用于放行新账号，持续变化、无效数据和真实低额度仍阻止发送。既有读取单飞机制继续保留，没有加入绕过额度校验的降级路径。

在同一来源切换模型时，保留显式选择且目标模型支持的思考等级。目标不支持的等级仍由原有能力校验排除；不强制修改客户端默认等级。

## 验证范围与限制

本机日志记录了 `Codex account type could not be verified.`，该异常原先同时涵盖类型无效与读取时账号版本变化。回归测试证明后一种竞态存在且本次已修复，但日志没有区分两种原因，因此不能证明用户每次报错都来自该竞态。

模型切换时清除思考等级可由源码确认；尚未复现所有自动变成 max 的交互场景。没有改写账号配置、会话数据库或用户偏好，也没有提交、推送或安装新应用。

## 证据

两份针对性测试共 11 项通过，覆盖读取期间账号更新、旧读取失效、低额度暂停和最终发送边界。三个修改文件的 lint 和格式检查通过。生产 main、preload、renderer 使用既有 electron-vite 配置，在隔离输出目录构建成功，耗时 24.65 秒。

结果和源码哈希见 [verification.json](assets/2026-12-04-codex-quota-effort-recovery/verification.json)，构建结果见 [build.json](assets/2026-12-04-codex-quota-effort-recovery/build.json)，详细构建输出见 [build.txt](assets/2026-12-04-codex-quota-effort-recovery/build.txt)。未保存包含会话信息的原始用户日志。

全仓 `pnpm check:changed --base=HEAD` 覆盖 713 个改动文件，46 项检查中 26 项失败，包含迁移 ratchet、国际化、导入边界、关联测试等。工作区包含大量本次开始前的未提交修改；本次没有扩大范围修复这些失败，也不宣称全仓通过。

## 复核

在仓库根目录，使用现有 Node 工具链与依赖执行以下命令。测试进程限制为 60 秒，不需要调用真实模型。

```sh
timeout 60 env TAVRO_BACKGROUND_LAUNCH=1 PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH" pnpm test src/main/codex/structured/catalog/codex-quota-reserve.test.ts src/main/codex/structured/session-lifecycle/codex-quota-protection.test.ts --maxWorkers=2
```

## 参考

实现位于 `src/main/codex/structured/catalog/codex-quota-reserve.ts` 与 `src/renderer/src/components/native-chat/session/options/controls/NativeChatSessionOptionPopover.tsx`。阶段记录见 [OT-desktop.md](../milestones/OT-desktop.md)。
