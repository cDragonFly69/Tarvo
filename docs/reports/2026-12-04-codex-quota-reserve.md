# Codex 账号保留 1% 额度

## 结论

额度保护已安装到新版 Tavro。GPT 官方账号的 5 小时或周额度任一剩余不高于 1% 时，Tavro 拦截后续执行，并暂停同账号的任务。新版已后台启动，被替换的旧应用已删除，用户数据保留。

## 做完了什么

保护在执行主机生效，读取同一 Codex app-server 的账号与额度信息，复用原窗口分类。API 来源和其他账号不受此订阅阈值影响，同一账号目录下的会话一起响应。

达到阈值后，暂停当前 turn 和目标，停止已知子任务；新消息、队列发送、继续、压缩、激活目标、询问卡片回答与建议提示生成均检查保护状态。停止无法确认时进入原有进程关闭和恢复链路，并保留明确错误。

额度通知与发送之间的竞争由最终写入前的同步检查拦截。部分通知不抹去另一窗口的低额度；过期或异常读数不能解锁，旧 RPC 回复不能覆盖更新的通知。额度恢复后必须手动继续，不接入官方额度耗尽的自动重试调度。

为完成可构建交付，另移除了更新器父子类重复的暂存安装字段与方法，将原有相同实现归入父类。这修复了本轮开始前已存在的三处 TypeScript 错误，没有改变安装判断条件。

## 验证边界

整仓门禁未通过：42 项检查中仍有 24 项因既有迁移基线、其他模块格式、翻译和质量约束失败。类型检查通过，门禁关联测试为 86 项通过、1 项失败；失败项是既有 Bot 启动错误文案末尾句号的断言。本轮新增代码的规范问题已修正，没有放宽门禁或覆盖其他会话改动。

没有故意耗尽真实账号进行验证。阈值和并发验证使用真实产品状态机与合成 app-server 数据；没有模拟供应商真实计费。上游通知延迟、整数读数和已经发出的请求可能使最终余额低于 1%，因此该功能保证检测到阈值后停止后续执行，不保证精确保留 1% 余额。

保护覆盖 Tavro 托管的 Codex 结构化会话。用户在外部 Codex 客户端或终端直接启动的任务由其自身管理。Windows、Linux 和远程主机未在实机验证；逻辑位于共享执行主机，移动端沿用同一准入和提示。

## 证据

定向测试共 [13 项通过](assets/2026-12-04-codex-quota-reserve/quota-state-machines.txt)，其中额度读取和写入边界 6 项，多会话、子任务及 journal 续接 4 项，暂停继续状态机 3 项。它们验证真实分类、状态变更与取消链路，不以耗尽真实余额证明功能。

可复核命令、门禁和构建回执保存在 [证据目录](assets/2026-12-04-codex-quota-reserve/)。暂停按钮的交互和截图见[暂停继续报告](2026-12-03-chat-pause-resume.md)。

## 构建与安装记录

2026-12-04 构建桌面、CLI、Web 和 Mobile Web 资源完成，构建期间被记录的源码未变。候选包通过固定 Apple Development 身份的深度严格签名验证，7,081 个打包文件与冻结产物一致，包含 CLIProxyAPI 的 MIT 许可和 NOTICE。

安装版本为 `1.4.214-local.1796355401221.8e3e73da8efe`，位置是 `/Applications/Tavro.app`。安装器先正常退出旧进程，原子替换后验证 ASAR 与签名，后台启动的新进程稳定运行超过 10 秒，再核对旧包哈希并删除本次备份；桌面快捷入口仍指向系统安装包。

[后台启动检查](assets/2026-12-04-codex-quota-reserve/packaged-startup.json)使用独立临时用户目录、1440 × 960 视口和真实生产安装包，确认版本、preload 通信、界面加载、零渲染异常及窗口隐藏。测试进程、调试会话和临时目录已关闭清理；常用安装版按用户要求保留后台运行。

[构建回执](assets/2026-12-04-codex-quota-reserve/build-javascript.result.json)、[包内容和签名](assets/2026-12-04-codex-quota-reserve/package-result.json)、[安装和删除回执](assets/2026-12-04-codex-quota-reserve/installation.json)、[整仓门禁原始结果](assets/2026-12-04-codex-quota-reserve/gate-delivery.txt)可分别复核。跨模型六组合在最终修正后[再次全部通过](assets/2026-12-04-codex-quota-reserve/native-matrix-final.txt)。

![安装包在独立临时目录中的启动界面](assets/2026-12-04-codex-quota-reserve/packaged-startup.png)

## 自己复核

在仓库根目录使用 Node 24 和 pnpm 12.18.0，执行以下定向验证。每个后端测试进程限制为 60 秒。

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 pnpm test src/main/codex/structured/catalog/codex-quota-reserve.test.ts src/main/codex/structured/session-lifecycle/codex-quota-protection.test.ts src/shared/native-chat/transcript/continuation/native-chat-paused-turn.test.ts --maxWorkers=2
```

正常使用时，触发保护后聊天显示额度保护提示；再次点击继续仍会读取额度，只有恢复到高于 1% 或切换到可用账号后才能继续。无需为验证把真实账号降到阈值。

## 参考

需求为 [R97 额度保护](../requirements.md#r97-codex-quota-reserve-20261204)，完成记录在 [OT](../milestones/OT-desktop.md#codex-quota-reserve-20261204)。主要源码为 `src/main/codex/structured/catalog/codex-quota-reserve.ts`、`src/main/codex/structured/session-lifecycle/codex-quota-protection.ts`。
